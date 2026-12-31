import { mockIdentity, type Reason } from "../providers/mock-policy.ts";
import { data, matches } from "./records.ts";
import { routes, type ResearchRoute } from "./routes.ts";
import { assertDedicated, withReadGuard, type JournalDb } from "./journal.ts";

// 단독 시험의 reshare:false와 별개인 사전 검토다. 결과 본문이나 전송 수단을 받지 않는다.
const directions = ["toClaude", "toCodex"] as const;
const parties = ["sender", "receiver", "user"] as const;

function validPair(codex: ResearchRoute, claude: ResearchRoute, attempt: number) {
  return (codex === "codex-cli" || codex === "codex-app-server") &&
    (claude === "claude-cli" || claude === "claude-sdk") &&
    Number.isSafeInteger(attempt) && attempt > 0;
}

// 기존 예산 교차 검토와 같은 세 필드, 합성 작성자 GPT와 검토자 Claude, 한 회차만 모의한다.
export function syntheticTransfer(codex: ResearchRoute, claude: ResearchRoute, attempt: number) {
  if (!validPair(codex, claude, attempt)) throw new RangeError("합성 교차 검토 대상이 아닙니다.");
  function direction(from: ResearchRoute, to: ResearchRoute) {
    const sender = routes[from], receiver = routes[to];
    const review = sender.provider === "codex";
    const scope = {
      source: "synthetic", policy: "v1.2/07-transfer", build: "memory/1",
      projectId: "P07", taskId: "transfer-review", revision: 1, inputVersion: "budget-A/1", attempt,
      from, to, fromVersion: sender.simulationVersion, toVersion: receiver.simulationVersion,
      fromRevision: sender.revision, toRevision: receiver.revision,
      fromPolicy: sender.revision, toPolicy: receiver.revision,
      fromSubject: mockIdentity(sender.provider).subject, toSubject: mockIdentity(receiver.provider).subject,
      workspace: "personal", senderRole: review ? "writer" : "reviewer",
      recipientRole: review ? "reviewer" : "writer", purpose: review ? "recheck" : "revision",
      round: 1, fields: "eligible,amount,basis", issued: 1, expires: 100, state: "pass",
    };
    return {
      sender: { ...scope, issuer: from, permission: "automatic-export" },
      receiver: { ...scope, issuer: to, permission: "automatic-import" },
      user: { ...scope, issuer: "user", permission: "task-consent" },
    };
  }
  return { toClaude: direction(codex, claude), toCodex: direction(claude, codex) };
}

// 기존 단발성 진단 대역. 재시작을 다루는 시험은 아래의 prepareRecordedTransfer를 사용한다.
export function prepareTransfer(codex: ResearchRoute, claude: ResearchRoute, attempt: number) {
  return validator(codex, claude, attempt, new Map());
}

// 방향별 송신·수신 정책과 사용자 승인을 모두 요구한다. 한 항목만 철회돼도 이 계획은 폐기된다.
type Windows = Map<string, { issued: number; expires: number }>;
function validator(codex: ResearchRoute, claude: ResearchRoute, attempt: number, times: Windows) {
  const plan = validPair(codex, claude, attempt) ? syntheticTransfer(codex, claude, attempt) : null;
  let last = 0;
  let revoked = false;
  let checking = false;
  return (evidence: unknown, now: number) => {
    const reasons: Reason[] = [];
    function reject(field: string, label: string, unknown = false) {
      reasons.push({ field, label, state: unknown ? "unknown" : "fail" });
    }
    if (!plan) reject("pair", "허용되지 않은 경로 조합 또는 시도");
    if (revoked) reject("revoked", "이전 거부로 교차 검토 계획 폐기");
    if (checking) reject("reentry", "승인 검사 중 중복 판정");
    if (!Number.isSafeInteger(now) || now < last) reject("clock", "시계 역전·오류");
    if (plan && !reasons.length) {
      checking = true;
      last = now;
      const observations = data(evidence);
      if (Object.keys(observations).length !== directions.length) reject("schema", "두 방향의 승인만 허용");
      for (const direction of directions) {
        const proofs = data(observations[direction]);
        if (Object.keys(proofs).length !== parties.length) reject(direction, "송신·수신·사용자 승인만 허용");
        for (const party of parties) {
          const key = direction + "." + party;
          const proof = data(proofs[party]);
          const { issued, expires } = proof;
          const scope = plan[direction][party];
          if (!matches(proof, { ...scope, issued, expires })) {
            reject(key, "발행 주체·방향·경로·버전·목적·필드별 허용 확인 필요",
              proof.state == null || proof.state === "unknown");
          }
          const pinned = times.get(key);
          if (typeof issued !== "number" || typeof expires !== "number" ||
              !Number.isSafeInteger(issued) || !Number.isSafeInteger(expires) ||
              issued < scope.issued || issued > now || expires <= now || expires > scope.expires ||
              pinned && (issued !== pinned.issued || expires !== pinned.expires)) {
            reject(key + ".time", "승인 기한 오류·만료·변경", issued == null || expires == null);
          } else if (!pinned) times.set(key, { issued, expires });
        }
      }
      checking = false;
      if (revoked) reject("revoked", "검사 중 교차 검토 계획 폐기");
    }
    revoked = reasons.length !== 0;
    return {
      source: "synthetic", status: revoked ? "BLOCKED" : "PASS", reasons,
      sent: 0, actual: "BLOCKED",
    } as const;
  };
}

const transferId = 0x41495437; // AIT7. 단독 실행 원장 및 앱 DB와 분리한다.
type Stop = "revoked" | "clock" | "restart" | "journal" | "reentry" | "pair";
type Mark = "PASS" | "FAIL";
type Stamp = {
  scope: string; seq: number; state: "active" | "revoked" | "clock" | "restart"; tick: number; windows: string;
};
type Guard = {
  cause: Stop | "active"; detail: string; journal: Mark; cleanup: Mark;
};
type Check = ReturnType<ReturnType<typeof prepareTransfer>>;
type Recorded = Check & Omit<Guard, "cause"> & { firstStop: Stop | null; durable: boolean };
type Inspect = (observe: () => unknown, clock: () => number) => Recorded;
const clean: Guard = { cause: "active", detail: "", journal: "PASS", cleanup: "PASS" };

function report(guard: Guard, durable: boolean, checked?: Check): Recorded {
  const { cause, detail, journal, cleanup } = guard;
  const firstStop = cause === "active" ? null : cause;
  const reasons: Reason[] = [...(checked?.reasons ?? [])];
  function add(field: string, label: string) {
    if (field && !reasons.some(r => r.field === field)) reasons.push({ field, state: "fail", label });
  }
  if (firstStop) {
    if (firstStop === "reentry" && checked) add("revoked", "중복 검사로 공유 승인 철회");
    add(firstStop, "교차 검토 승인 동결 · 이전 계획 재사용 금지");
    add(detail, "최초 중단 근거");
  }
  if (journal === "FAIL") add("journal", "공유 승인 기록 또는 대조 실패");
  if (cleanup === "FAIL") add("cleanup", "공유 승인 원장 정리 실패");
  if (!durable) add("unconfirmed", "동결 원인 저장 미확인");
  return { source: "synthetic", status: firstStop ? "BLOCKED" : "PASS", reasons, sent: 0, actual: "BLOCKED",
    firstStop, detail, journal, cleanup, durable };
}

function requireState(value: unknown): asserts value {
  if (!value) throw new Error("합성 전달 승인 원장 불일치");
}

// 저장에는 고정된 범위, 시각, 검사 항목명과 독립 판정만 사용한다. 원문·예외 메시지는 제외한다.
function read(db: JournalDb, scope: string) {
  requireState(db.prepare("PRAGMA main.application_id").all()[0]?.application_id === transferId);
  const rows = db.prepare("SELECT scope,seq,state,tick,windows FROM main.transfer_plan").all();
  const row = rows[0] as Stamp | undefined;
  requireState(rows.length === 1 && row?.scope === scope && Number.isSafeInteger(row.seq) &&
    Number.isSafeInteger(row.tick) && typeof row.windows === "string" &&
    (row.state === "active" || row.state === "clock" || row.state === "revoked" || row.state === "restart"));
  const history = db.prepare("SELECT scope,seq,state,tick,windows FROM main.transfer_events ORDER BY seq").all();
  const serial = db.prepare("SELECT seq FROM main.sqlite_sequence WHERE name='transfer_events'").all();
  requireState(history.length === row.seq && matches(history.at(-1), row) &&
    serial.length === 1 && serial[0]?.seq === row.seq);
  let last = 0;
  for (const [index, event] of history.entries()) {
    requireState(event.scope === scope && event.seq === index + 1 &&
      (event.state === "active" || index === history.length - 1) &&
      typeof event.tick === "number" && Number.isSafeInteger(event.tick) && event.tick >= last);
    if (!index) requireState(event.tick === 0 && event.windows === "[]" && event.state === "active");
    else if (event.state === "active") {
      requireState(event.tick > 0 && event.windows === row.windows && event.windows !== "[]");
      const bounds: unknown = JSON.parse(row.windows);
      requireState(Array.isArray(bounds) && bounds.length === 6 && bounds.every(bound => {
        const { issued, expires } = data(bound);
        return matches(bound, { issued, expires }) && typeof issued === "number" && typeof expires === "number" &&
          Number.isSafeInteger(issued) && Number.isSafeInteger(expires) && issued >= 1 && expires <= 100 &&
          issued <= (event.tick as number) && expires > (event.tick as number);
      }));
    } else requireState(event.windows === history[index - 1]?.windows);
    last = event.tick;
  }
  const guards = db.prepare("SELECT scope,seq,cause,detail,journal,cleanup FROM main.transfer_stop").all();
  const guard = guards[0];
  requireState(guards.length === 1 && guard?.scope === scope && guard.seq === row.seq);
  const { cause, detail, journal, cleanup } = guard as Guard;
  requireState(["active", "revoked", "clock", "restart", "journal", "reentry"].includes(cause));
  if (cause === "revoked") {
    requireState(typeof detail === "string" &&
      /^(?:schema|to(?:Claude|Codex)(?:\.(?:sender|receiver|user)(?:\.time)?)?)$/.test(detail));
  } else if (cause === "clock" || cause === "reentry") requireState(detail === cause);
  else requireState(detail === "");
  if (journal === "PASS") {
    requireState(cleanup === "PASS" && row.state === (cause === "reentry" ? "revoked" : cause));
  } else {
    requireState(journal === "FAIL" && (cleanup === "PASS" || cleanup === "FAIL") &&
      cause !== "active" && row.state === "active");
  }
  // 중단 후 바뀌지 않는 별도 판정 행과 대조한다. 허용 목록 안의 다른 값으로 바뀐 경우도 거절한다.
  const terminal = db.prepare("SELECT scope,seq,cause,detail,journal,cleanup FROM main.transfer_stop_evidence").all();
  requireState(cause === "active" ? terminal.length === 0 :
    terminal.length === 1 && matches(terminal[0], guard));
  return { stamp: row, guard: { cause, detail, journal, cleanup } };
}

function persist(db: JournalDb, next: Stamp, guard: Guard, onlyStop = false) {
  const { scope, seq, state, tick, windows } = next;
  const { cause, detail, journal, cleanup } = guard;
  const creating = seq === 1 && !onlyStop;
  if (!onlyStop) {
    requireState(db.prepare("INSERT INTO main.transfer_events(scope,state,tick,windows) VALUES(?,?,?,?)")
      .run(scope, state, tick, windows).changes === 1);
    const changed = creating
      ? db.prepare("INSERT INTO main.transfer_plan(id,scope,seq,state,tick,windows) VALUES(1,?,?,?,?,?)")
        .run(scope, seq, state, tick, windows)
      : db.prepare("UPDATE main.transfer_plan SET seq=?,state=?,tick=?,windows=? WHERE id=1 AND scope=? AND seq=? AND state='active'")
        .run(seq, state, tick, windows, scope, seq - 1);
    requireState(changed.changes === 1);
  }
  const stop = creating
    ? db.prepare("INSERT INTO main.transfer_stop(id,scope,seq,cause,detail,journal,cleanup) VALUES(1,?,?,?,?,?,?)")
      .run(scope, seq, cause, detail, journal, cleanup)
    : db.prepare("UPDATE main.transfer_stop SET seq=?,cause=?,detail=?,journal=?,cleanup=? WHERE id=1 AND scope=? AND seq=? AND cause='active'")
      .run(seq, cause, detail, journal, cleanup, scope, onlyStop ? seq : seq - 1);
  requireState(stop.changes === 1);
  if (cause !== "active") {
    requireState(db.prepare("INSERT INTO main.transfer_stop_evidence(id,scope,seq,cause,detail,journal,cleanup) VALUES(1,?,?,?,?,?,?)")
      .run(scope, seq, cause, detail, journal, cleanup).changes === 1);
  }
  const saved = read(db, scope);
  requireState(matches(saved.stamp, next) && matches(saved.guard, guard));
}

function transaction<T>(db: JournalDb, failure: { cleanup: Mark }, run: () => T, mode: "write" | "inspect" = "write"): T {
  assertDedicated(db);
  requireState(!db.isTransaction);
  try {
    db.exec(mode === "write" ? "BEGIN IMMEDIATE" : "BEGIN");
    requireState(db.isTransaction);
    const result = run();
    requireState(db.isTransaction);
    db.exec(mode === "write" ? "COMMIT" : "ROLLBACK");
    requireState(!db.isTransaction);
    return result;
  } finally {
    if (db.isTransaction) {
      try { db.exec("ROLLBACK"); }
      catch {
        failure.cleanup = "FAIL";
        // 이 함수가 연 트랜잭션이 아직 남은 경우에 한해 정리를 한 번 더 시도한다.
        // 응답·승인 판정이나 본 기록 쓰기는 재실행하지 않는다.
        if (db.isTransaction) {
          try { db.exec("ROLLBACK"); } catch { /* 미정리 상태에서는 보조 쓰기도 거부된다. */ }
        }
      }
      if (db.isTransaction) failure.cleanup = "FAIL";
    }
  }
}

function initialize(db: JournalDb, scope: string, mode: "create" | "restore") {
  if (mode === "restore") {
    const { stamp, guard } = read(db, scope);
    if (guard.cause !== "active") return { stamp, guard };
    // 종료 전 정상 이력도 복구만으로 재승인하지 않는다. 다른 연결의 기존 판정기도 무효다.
    const frozen = { ...stamp, seq: stamp.seq + 1, state: "restart" } as const;
    const restart = { ...clean, cause: "restart" } as const;
    persist(db, frozen, restart);
    return { stamp: frozen, guard: restart };
  }
  requireState(db.prepare("PRAGMA main.application_id").all()[0]?.application_id === 0 &&
    db.prepare("PRAGMA main.schema_version").all()[0]?.schema_version === 0 &&
    db.prepare("PRAGMA main.user_version").all()[0]?.user_version === 0 &&
    !db.prepare("SELECT name FROM main.sqlite_schema").all().length);
  db.exec(`PRAGMA main.application_id = ${transferId};
    CREATE TABLE main.transfer_plan (
      id INTEGER PRIMARY KEY CHECK(id=1), scope TEXT NOT NULL, seq INTEGER NOT NULL,
      state TEXT NOT NULL, tick INTEGER NOT NULL, windows TEXT NOT NULL
    ) STRICT;
    CREATE TABLE main.transfer_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL,
      state TEXT NOT NULL, tick INTEGER NOT NULL, windows TEXT NOT NULL
    ) STRICT;
    CREATE TABLE main.transfer_stop (
      id INTEGER PRIMARY KEY CHECK(id=1), scope TEXT NOT NULL, seq INTEGER NOT NULL, cause TEXT NOT NULL,
      detail TEXT NOT NULL, journal TEXT NOT NULL, cleanup TEXT NOT NULL
    ) STRICT;
    CREATE TABLE main.transfer_stop_evidence (
      id INTEGER PRIMARY KEY CHECK(id=1), scope TEXT NOT NULL, seq INTEGER NOT NULL, cause TEXT NOT NULL,
      detail TEXT NOT NULL, journal TEXT NOT NULL, cleanup TEXT NOT NULL
    ) STRICT;`);
  const stamp: Stamp = { scope, seq: 1, state: "active", tick: 0, windows: "[]" };
  persist(db, stamp, clean);
  return { stamp, guard: clean };
}

// 숫자 시각이나 증거 복사본을 한 번만 받으면 SQLite 대기 중 철회와 만료를 판독할 수 없다.
export function prepareRecordedTransfer(codex: ResearchRoute, claude: ResearchRoute, attempt: number,
  db: JournalDb, mode: "create" | "restore"): Inspect {
  if (!validPair(codex, claude, attempt)) return () => report({ ...clean, cause: "pair" }, false);
  const { user } = syntheticTransfer(codex, claude, attempt).toClaude;
  const scope = JSON.stringify([user.policy, user.projectId, user.taskId, user.revision, user.inputVersion,
    codex, claude, user.fromVersion, user.toVersion, user.fromRevision, user.toRevision, user.fields, attempt]);
  const failure: { cleanup: Mark } = { cleanup: "PASS" };
  let stamp: Stamp, guard: Guard;
  try {
    requireState(mode === "create" || mode === "restore");
    ({ stamp, guard } = transaction(db, failure, () => initialize(db, scope, mode)));
  } catch {
    return () => report({ ...clean, cause: "journal", journal: "FAIL", ...failure }, false);
  }
  const times: Windows = new Map();
  const validate = validator(codex, claude, attempt, times);
  let checking = false, durable = true;
  return (observe, clock) => {
    if (checking) {
      if (guard.cause === "active") guard = { ...clean, cause: "reentry", detail: "reentry" };
      return report(guard, false);
    }
    if (guard.cause !== "active") return report(guard, durable);
    checking = true;
    let checked: Check | undefined;
    let tick = stamp.tick;
    let pendingActive: Stamp | undefined;
    let pendingStop: Stamp | undefined;

    // COMMIT 반환을 받지 못하면 같은 범위·연번·시각·판정과 별도 중단 증거가
    // 모두 확인된 경우에만 보존을 인정한다. 조회 중에는 판정·쓰기·승인을 재시도하지 않는다.
    function stopConfirmed() {
      if (!pendingStop || guard.cause === "active" || db.isTransaction) return false;
      try {
        const saved = transaction(db, failure, () => read(db, scope), "inspect");
        return matches(saved.stamp, pendingStop) && matches(saved.guard, guard);
      } catch { return false; }
    }

    function readClock() {
      try { return clock(); }
      catch { return NaN; } // 미확인 시계는 숫자 역전과 동일하게 차단한다.
    }

    function snapshot(input: unknown) {
      const evidence = data(input);
      for (const direction of directions) {
        const proofs = data(evidence[direction]);
        for (const party of parties) {
          if (Object.hasOwn(proofs, party)) proofs[party] = data(proofs[party]);
        }
        if (Object.hasOwn(evidence, direction)) evidence[direction] = proofs;
      }
      return evidence;
    }

    function sample() {
      if (guard.cause !== "active") return;
      try {
        // 시계 조회 전의 근거와 직후의 새 근거를 모두 검사한다. 마지막 관측에
        // 걸린 시간까지 반영하고, 시계 조회 중 원본이 바뀌어도 첫 거절을 보존한다.
        const evidence = snapshot(observe());
        let now = readClock();
        checked = validate(evidence, now);
        if (checked.status === "PASS" && guard.cause === "active") {
          tick = now;
          const observed = observe();
          const final = snapshot(observed);
          checked = validate(final, now);
          if (checked.status === "PASS" && guard.cause === "active") {
            now = readClock();
            checked = validate(final, now);
            if (checked.status === "PASS") checked = validate(observed, now);
            // 원본을 바꾸지 않고 송신·수신·사용자 승인 묶음 전체를 교체한 경우도
            // 마지막 시각과 이미 고정한 여섯 기한으로 판정한다. 이전 거절은 유지한다.
            if (checked.status === "PASS" && guard.cause === "active") {
              checked = validate(snapshot(observe()), now);
            }
          }
        }
        if (guard.cause !== "active") return;
        const clockError = checked.reasons.some(r => r.field === "clock");
        if (!clockError) tick = now;
        if (checked.status === "BLOCKED") guard = {
          ...clean, cause: clockError ? "clock" : "revoked", detail: checked.reasons[0]?.field ?? "schema",
        };
      } catch {
        if (guard.cause === "active") guard = { ...clean, cause: "revoked", detail: "schema" };
      }
    }

    function lockedSample() {
      if (guard.cause !== "active") return;
      // query_only만으로는 COMMIT·ROLLBACK·SAVEPOINT를 막을 수 없다.
      const mode = () => db.prepare("PRAGMA query_only").all()[0]?.query_only;
      requireState(mode() === 0);
      try {
        db.exec("PRAGMA query_only=ON");
        requireState(mode() === 1);
        withReadGuard(db, sample);
        requireState(db.isTransaction && mode() === 1);
      } finally {
        try {
          if (mode() !== 0) db.exec("PRAGMA query_only=OFF");
          requireState(mode() === 0);
        } catch {
          failure.cleanup = "FAIL";
          // 정리 실패만 한 번 더 복구한다. 판정이나 기록은 다시 실행하지 않는다.
          if (mode() !== 0) db.exec("PRAGMA query_only=OFF");
          throw new Error("공유 검사 정리 실패");
        }
      }
    }

    try {
      sample();
      stamp = transaction(db, failure, () => {
        const current = read(db, scope);
        requireState(current.guard.cause === "active" && matches(current.stamp, stamp));
        lockedSample();
        // 기한 내 시각만 이동한 경우에도 최종 상한 시각을 남긴다. 안정되지 않으면 거절한다.
        for (let step = 0; step < 3; step++) {
          const next: Stamp = {
            ...stamp, seq: stamp.seq + 1, tick, state: "active", windows: JSON.stringify([...times.values()]),
          };
          if (guard.cause !== "active") {
            next.state = guard.cause === "clock" ? "clock" : "revoked";
            next.windows = stamp.windows;
            persist(db, next, guard);
            pendingStop = next;
            return next;
          }
          db.exec("SAVEPOINT pending_share");
          persist(db, next, clean);
          lockedSample();
          if (guard.cause === "active" && tick === next.tick) {
            const saved = read(db, scope);
            requireState(matches(saved.stamp, next) && matches(saved.guard, clean));
            pendingActive = next;
            return next;
          }
          db.exec("ROLLBACK TO pending_share; RELEASE pending_share");
          if (step === 1 && guard.cause === "active") guard = { ...clean, cause: "clock", detail: "clock" };
        }
        throw new Error("공유 검사 미확정");
      });
      return report(guard, true, checked);
    } catch {
      if (stopConfirmed()) return report(guard, true, checked);
      pendingStop = undefined;
      // 사건 기록·커밋 실패 후에는 실행을 재시도하지 않고 별도 상태 행에 최초 원인만 남긴다.
      if (!db.isTransaction && guard.cause === "active") sample();
      const cause: Stop = guard.cause === "active" ? "journal" : guard.cause;
      guard = { ...guard, cause, journal: "FAIL", cleanup: failure.cleanup };
      durable = false;
      try {
        transaction(db, failure, () => {
          const current = read(db, scope);
          // COMMIT이 적용된 뒤 반환만 실패할 수도 있다. 이전 행 또는 이번에 대조한
          // 정확한 잠정 행에만 정지 근거를 붙이고 새 승인 검사나 공유는 하지 않는다.
          requireState(current.guard.cause === "active" && (matches(current.stamp, stamp) ||
            pendingActive && matches(current.stamp, pendingActive)));
          persist(db, current.stamp, guard, true);
          pendingStop = current.stamp;
        });
        durable = true;
      } catch {
        durable = stopConfirmed();
        guard = { ...guard, cleanup: failure.cleanup };
      }
      return report(guard, durable, checked);
    } finally { checking = false; }
  };
}
