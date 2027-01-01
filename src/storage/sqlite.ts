import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { CopyLedger, installCopies } from "./copies.ts";
import {
  cancelled, clockRisk, knownRisk, lostExecution, markUncertain, riskMessage, risks, startStopping, stop, unconfirmed,
} from "../core/room-state.ts";
import { hasScope, revocable } from "../core/collaboration.ts";
import { isComparison } from "../core/comparison.ts";
import type { ManualView } from "../core/manual.ts";
import { canStartNewTask, type ManualRecord, type Project, type RoomStore, type RoomTask, type TaskRef } from "../core/room.ts";
import { attemptRow, ledger, project, readWork, unknownLegacy, verifyUpdate, type Work } from "./ledger.ts";

const allTasks = "SELECT task_id, project_id, request_id, snapshot FROM tasks ORDER BY rowid";
const rows = `SELECT t.*, l.mode FROM tasks t JOIN task_ledger l USING(task_id) WHERE project_id = ?`;
const latest = rows + " ORDER BY t.rowid DESC LIMIT 1";

type StopFence = { previous: string; intent: "cancel" | "risk"; reason: string };

function readFences(db: DatabaseSync) {
  const fences = new Map<string, StopFence>();
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='stop_fences'").get()) return fences;
  for (const { task_id, previous, intent, reason } of db.prepare("SELECT * FROM stop_fences").all()) {
    if (typeof task_id !== "string" || fences.has(task_id) || typeof previous !== "string" ||
        typeof reason !== "string" || (intent !== "risk" && intent !== "cancel") ||
        (intent === "risk" ? !knownRisk(reason) : reason !== cancelled)) throw new Error("중단 원장이 일치하지 않습니다.");
    fences.set(task_id, { previous, intent, reason });
  }
  return fences;
}

// 종료 미확정은 취소나 자격 철회와 동시에 발생할 수 있다. 이전 사건에 묶어 별도 보존한다.
type CleanupFence = { previous: string; intent: "pause" | "cancel" | "risk"; reason: string };
function readCleanup(db: DatabaseSync) {
  const entries = new Map<string, CleanupFence>();
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='cleanup_fences'").get()) return entries;
  for (const { task_id, previous, intent, reason } of db.prepare("SELECT * FROM cleanup_fences").all()) {
    if (typeof task_id !== "string" || entries.has(task_id) || typeof previous !== "string" ||
        (intent !== "pause" && intent !== "cancel" && intent !== "risk") || typeof reason !== "string" ||
        (intent === "risk" ? !knownRisk(reason) && reason !== "모의 자격 상실" : reason !== "")) {
      throw new Error("종료 미확정 기록을 확인하세요.");
    }
    entries.set(task_id, { previous, intent, reason });
  }
  return entries;
}

type Pending = { fences: Map<string, StopFence>; cleanup: Map<string, CleanupFence> };
const invalidGroup = () => new Error("중단 원장의 대상 또는 사유가 일치하지 않습니다.");

// 이전 사건과 중단·정리 의도를 프로젝트별로 고정한다. 작업 본문과 답변은 복제하지 않는다.
function manifest(db: DatabaseSync, { fences, cleanup }: Pending) {
  const ids = [...new Set([...fences.keys(), ...cleanup.keys()])].sort();
  const entries = ids.map(id => {
    const row = db.prepare("SELECT project_id FROM tasks WHERE task_id=?").get(id);
    if (!row) throw invalidGroup();
    return [project(row.project_id), id, fences.get(id) ?? null, cleanup.get(id) ?? null];
  });
  if (new Set(entries.map(e => e[0])).size !== ids.length) throw invalidGroup();
  return { targets: ids.length, entries: JSON.stringify(entries) };
}

// v4의 최초 보조 기록부터 빈 명세도 유지한다. 별도 표식인 동결 조회 색인과 표가 한쪽만 남으면 거부한다.
function readPending(db: DatabaseSync) {
  const pending = { fences: readFences(db), cleanup: readCleanup(db) };
  const installed = db.prepare(`SELECT name FROM sqlite_schema
    WHERE (type='table' AND name='stop_manifest') OR
          (type='index' AND name='stop_manifest_v1' AND tbl_name='task_ledger')`).all();
  if (!installed.length) return { ...pending, prior: null };
  if (installed.length !== 2) throw invalidGroup();
  const rows = db.prepare("SELECT * FROM stop_manifest").all();
  const prior = manifest(db, pending);
  if (rows.length !== 1 || !isDeepStrictEqual({ ...rows[0] }, { id: 1, ...prior })) throw invalidGroup();
  return { ...pending, prior };
}

// 트랜잭션 시작 시 읽은 명세를 조건으로 갱신한다. 이후 트리거까지 반영된 실제 행을 다시 대조한다.
function commitPending(db: DatabaseSync, pending: ReturnType<typeof readPending>, stage = false) {
  const { prior, fences, cleanup } = pending;
  const next = stage || prior ? manifest(db, pending) : null;
  if (next && !prior) {
    db.exec(`CREATE TABLE stop_manifest(
      id INTEGER PRIMARY KEY CHECK(id=1), targets INTEGER NOT NULL CHECK(targets BETWEEN 0 AND 2),
      entries TEXT NOT NULL) STRICT;
      CREATE INDEX stop_manifest_v1 ON task_ledger(mode) WHERE status='uncertain'`);
    requireOne(db.prepare("INSERT INTO stop_manifest VALUES(1,?,?)").run(next.targets, next.entries));
  } else if (next && prior && next.entries !== prior.entries) {
    requireOne(db.prepare("UPDATE stop_manifest SET targets=?,entries=? WHERE id=1 AND targets=? AND entries=?")
      .run(next.targets, next.entries, prior.targets, prior.entries));
  }
  const actual = readPending(db);
  if (!isDeepStrictEqual(actual.fences, fences) || !isDeepStrictEqual(actual.prior, next)) throw invalidGroup();
  if (!isDeepStrictEqual(actual.cleanup, cleanup)) throw new Error("종료 미확정 기록이 일치하지 않습니다.");
}

const sharedReasons = new Set([clockRisk, ...Object.values(risks)
  .filter(detail => detail !== risks.approval && detail !== risks.deadline && detail !== risks.protocol)
  .flatMap(detail => [riskMessage("codex", detail), riskMessage("claude", detail)])]);

// 보조 원장과 본 원장이 같은 SQLite 잠금을 공유한다. 잠금 밖에는 허용된 중단 문구만 남긴다.
// 메모리 DB는 연결 객체가 곧 저장 매체다. 파일 DB는 배타 생성하고 불완전한 표식은 열지 않는다.
const memoryHolds = new WeakMap<DatabaseSync, string>();
function held(db: DatabaseSync): string | undefined {
  const path = db.location();
  if (!path) return memoryHolds.get(db);
  const file = path + ".risk-hold";
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isFile() || info.nlink !== 1 || info.size > 1024) throw invalidGroup();
  const reason = readFileSync(file, "utf8");
  if (!sharedReasons.has(reason)) throw invalidGroup();
  return reason;
}

// 두 원장에 같은 잠금이 걸릴 때만 사용한다. 파일 이름은 고정하고 업무 내용은 남기지 않는다.
// 취소 후 승인 철회가 도착해도 먼저 남긴 기록을 덮어쓰지 않는다.
const projects = ["project-a", "project-b"] as const;
const localReasons = [riskMessage("codex", risks.approval), riskMessage("claude", risks.approval)];
const localSlots = ["risk", "cancel"] as const;
const localMemory = new WeakMap<DatabaseSync, Map<string, string>>();
function ownerOf(work: RoomTask, previous = work.events.at(-1)!.eventId) {
  return { projectId: project(work.task.projectId), taskId: work.taskId, attemptId: work.attemptId,
    revision: work.revision, previous };
}
function localRecord(db: DatabaseSync, id: Project, intent: StopFence["intent"]) {
  const suffix = "." + id + "." + intent + "-hold";
  const path = db.location();
  const read = () => {
    if (!path) return localMemory.get(db)?.get(suffix);
    const info = lstatSync(path + suffix, { throwIfNoEntry: false });
    if (!info) return;
    if (!info.isFile() || info.nlink !== 1 || !info.size || info.size > 1024) throw invalidGroup();
    return readFileSync(path + suffix, "utf8");
  };
  return { read,
    create(value: string) {
      if (read() !== undefined) return;
      if (path) writeFileSync(path + suffix, value, { flag: "wx", flush: true });
      else {
        if (!localMemory.has(db)) localMemory.set(db, new Map());
        localMemory.get(db)!.set(suffix, value);
      }
      if (read() !== value) throw invalidGroup();
    },
    remove(value: string) {
      if (read() !== value) throw invalidGroup();
      if (path) unlinkSync(path + suffix);
      else localMemory.get(db)?.delete(suffix);
    },
  };
}
function pendingLocal(db: DatabaseSync) {
  return projects.some(id => localSlots.some(intent => localRecord(db, id, intent).read() !== undefined));
}

// 손상된 원장 행이나 임의 격리 표식으로 최신 작업을 가릴 수 없도록 작업부터 조회한다.
function checkedLatest(db: DatabaseSync, projectId: string) {
  const rows = db.prepare(`SELECT t.*,q.task_id AS excluded FROM tasks t LEFT JOIN quarantine q USING(task_id)
    WHERE t.project_id=? ORDER BY t.rowid DESC`);
  for (const row of rows.iterate(projectId)) {
    if (row.excluded !== null) {
      if (!unknownLegacy(row) || db.prepare("SELECT 1 FROM task_ledger WHERE task_id=?").get(row.task_id!)) {
        throw new Error("격리된 기록이 일치하지 않습니다.");
      }
      continue;
    }
    const work = readWork(row);
    verifyLedger(db, work);
    return work;
  }
}

// 세션이 넘긴 목록 자체도 검증한다. 이전의 다른 위험으로 이미 철회된 작업은 최초 사유를 유지한다.
function verifyTargets(db: DatabaseSync, works: readonly Work[], fences: Map<string, StopFence>) {
  const risksById = new Map<string, string>();
  if (new Set(works.map(w => w.taskId)).size !== works.length) throw invalidGroup();
  for (const work of works) {
    if ("mode" in work || work.stopIntent !== "risk" || !work.error) continue;
    const reason = work.status === "uncertain" ? work.error.slice(0, -(" · " + unconfirmed).length) : work.error;
    risksById.set(work.taskId, reason);
  }
  for (const reason of new Set(risksById.values())) {
    if (!sharedReasons.has(reason)) continue;
    for (const projectId of ["project-a", "project-b"]) {
      const before = checkedLatest(db, projectId);
      if (!before || "mode" in before || before.legacy || !revocable(before) ||
          (reason === clockRisk && before.stopIntent === "cancel")) continue;
      const prior = fences.get(before.taskId);
      if (prior?.intent === "risk" && prior.reason !== reason) continue;
      if (risksById.get(before.taskId) !== reason) throw invalidGroup();
    }
  }
}

// 실행기를 만들기 전에 미결 예약을 고정한다. 응답 확정과 함께 해당 슬롯만 해제한다.
// 단순 예약 후 종료와 실행 도중 강제 종료를 구분하며 빈 행도 삭제하지 않는다.
function dispatched(work: Work) {
  const ids = work.attempts.filter(a => a.status === "reserved").map(a => a.attemptId);
  return ids.length ? { taskId: work.taskId, ids } : null;
}

const invalidRun = () => new Error("실행 기록과 예약이 일치하지 않습니다.");

// run_fence의 두 열을 함께 잃어도 비실행 예약으로 오인하지 않도록 실행 시도마다 독립 표식을 둔다.
// 표식은 예약 시점이 아니라 실행 직전에 추가하고, 해당 시도의 확정과 같은 트랜잭션에서 지운다.
function markDispatch(db: DatabaseSync, ids: string[]) {
  requireOne(db.prepare("DELETE FROM run_dispatch WHERE attempt_id IS NULL").run());
  const mark = db.prepare("INSERT INTO run_dispatch(attempt_id) VALUES(?)");
  for (const id of ids) requireOne(mark.run(id));
}

// 빈 테이블은 대기 상태가 아니다. 두 원장에서 실행 내용만 함께 유실된 경우도 감지한다.
function markIdle(db: DatabaseSync) {
  requireOne(db.prepare("INSERT INTO run_dispatch(attempt_id) VALUES(NULL)").run());
}

function installDispatch(db: DatabaseSync) {
  db.exec(`CREATE TABLE run_dispatch(attempt_id TEXT UNIQUE REFERENCES attempts(attempt_id)) STRICT;
    CREATE INDEX run_dispatch_v1 ON task_ledger(task_id) WHERE mode='mock' AND status='running'`);
  markIdle(db);
}

function readMarkers(db: DatabaseSync) {
  const installed = db.prepare(`SELECT name FROM sqlite_schema WHERE
    (type='table' AND name='run_fence') OR
    (type='index' AND name='run_fence_v1' AND tbl_name='attempts') OR
    (type='table' AND name='run_dispatch') OR
    (type='index' AND name='run_dispatch_v1' AND tbl_name='task_ledger')`).all().map(r => r.name);
  if (!installed.length) return;
  if (!installed.includes("run_fence") || !installed.includes("run_fence_v1") ||
      installed.includes("run_dispatch") !== installed.includes("run_dispatch_v1")) throw invalidRun();
  const rows = db.prepare("SELECT * FROM run_fence").all();
  const row = rows[0];
  if (rows.length !== 1 || !row || row.id !== 1) throw new Error("실행 기록이 누락됐습니다.");
  const marks = installed.includes("run_dispatch") ?
    db.prepare("SELECT attempt_id FROM run_dispatch").all().map(r => r.attempt_id) : undefined;
  if (row.task_id === null && row.ids === null) {
    // 구 v4에서 표식이 비었는데 모의 예약이 남았다면 실행 전인지 실행 중인지 판정할 수 없다.
    if (marks ? marks.length !== 1 || marks[0] !== null : db.prepare(`SELECT 1 FROM attempts a JOIN task_ledger l USING(task_id)
      WHERE a.status='reserved' AND l.mode='mock' LIMIT 1`).get()) throw invalidRun();
    return null;
  }
  if (typeof row.task_id !== "string") throw new Error("실행 작업을 확인하세요.");
  const ids = db.prepare("SELECT attempt_id FROM attempts WHERE task_id=? AND status='reserved' ORDER BY ordinal")
    .all(row.task_id).map(r => {
      if (typeof r.attempt_id !== "string") throw invalidRun();
      return r.attempt_id;
    });
  if (!ids.length || row.ids !== JSON.stringify(ids) ||
      (marks && (marks.length !== ids.length || ids.some(id => !marks.includes(id))))) throw invalidRun();
  return { taskId: row.task_id, ids };
}

// 완료 후 지워지는 실행 표식과 달리, 어느 시도가 실행 대상으로 고정됐는지는 보존한다.
// 두 표식이 동시에 정상 대기 행으로 바뀌어도 미결 시도의 이력과 모순되면 열지 않는다.
function readRun(db: DatabaseSync) {
  const run = readMarkers(db);
  // 구형 DB도 최초 두 예약은 한 묶음이다. 한쪽 성공 이후 상대의 첫 예약이
  // 남았다면 전송 전 대기일 수 없다. 이후 별도의 재시도 예약은 이 조건에 속하지 않는다.
  if (!run && db.prepare(`SELECT 1 FROM attempts a JOIN task_ledger l USING(task_id)
    JOIN attempts peer ON peer.task_id=a.task_id AND peer.ordinal<=2 AND peer.status='succeeded'
    WHERE l.mode='mock' AND a.status='reserved' AND a.ordinal<=2 LIMIT 1`).get()) throw invalidRun();
  const schema = db.prepare(`SELECT name FROM sqlite_schema WHERE
    (type='table' AND name='execution_proof') OR
    (type='index' AND name='execution_proof_v1' AND tbl_name='attempts')`).all();
  if (schema.length === 1) throw invalidRun();
  if (schema.length) {
    if (db.prepare(`SELECT 1 FROM execution_proof p JOIN attempts a USING(attempt_id)
        WHERE p.entered=0 AND a.status='succeeded' LIMIT 1`).get()) throw invalidRun();
    const active = db.prepare(`SELECT a.task_id, a.attempt_id FROM attempts a
      JOIN execution_proof p ON p.attempt_id=a.attempt_id WHERE a.status='reserved' ORDER BY a.ordinal`).all();
    if (active.length !== (run?.ids.length ?? 0) ||
        active.some((r, i) => !run || r.task_id !== run.taskId || r.attempt_id !== run.ids[i])) throw invalidRun();
  }
  return run;
}

function verifyRun(db: DatabaseSync, expected: ReturnType<typeof readRun>) {
  if (!isDeepStrictEqual(readRun(db), expected)) throw new Error("실행 중인 작업이 일치하지 않습니다.");
}

function verifyProjectLedgers(db: DatabaseSync) {
  // 요약 두 곳이 동시에 바뀌어도 비활성 프로젝트의 원본 작업과 사건까지 대조한다.
  if (db.prepare("SELECT 1 FROM tasks WHERE project_id NOT IN ('project-a','project-b') LIMIT 1").get()) {
    throw new Error("프로젝트 원장이 일치하지 않습니다.");
  }
  for (const id of ["project-a", "project-b"]) checkedLatest(db, id);
}

function unconfirmedTask(db: DatabaseSync) {
  verifyProjectLedgers(db);
  return !!db.prepare("SELECT 1 FROM task_ledger WHERE mode='mock' AND status='uncertain' LIMIT 1").get() ||
    !!db.prepare("SELECT 1 FROM attempts WHERE status='uncertain' LIMIT 1").get();
}

function checkExecutionWritable(db: DatabaseSync) {
  if (held(db) || pendingLocal(db)) throw invalidGroup();
  const { fences, cleanup } = readPending(db);
  if (fences.size || cleanup.size || unconfirmedTask(db)) throw new Error("중단 또는 종료 미확정 상태를 확인하세요.");
}

function checkCopyWritable(db: DatabaseSync) {
  checkExecutionWritable(db);
  if (readRun(db)) throw new Error("미결 실행이 있습니다.");
}

export class SlotBusyError extends Error {
  constructor() { super("다른 작업에서 같은 제공자를 사용 중입니다."); }
}

function transaction(db: DatabaseSync, write: () => void) {
  db.exec("BEGIN IMMEDIATE");
  try {
    write();
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

function requireOne(result: { changes: number | bigint }) {
  if (result.changes !== 1) throw new Error("저장한 기록 건수가 일치하지 않습니다.");
}

function appendEvents(db: DatabaseSync, work: Work, offset: number) {
  const insert = db.prepare("INSERT INTO events(event_id, task_id, seq) VALUES (?, ?, ?)");
  for (const event of work.events.slice(offset)) requireOne(insert.run(event.eventId, work.taskId, event.seq));
}

function verifyEvents(db: DatabaseSync, work: Work) {
  const entries = db.prepare("SELECT event_id, seq FROM events WHERE task_id = ? ORDER BY seq").all(work.taskId);
  if (entries.length !== work.events.length || entries.some((entry, i) =>
    entry.event_id !== work.events[i]?.eventId || entry.seq !== work.events[i]?.seq)) {
    throw new Error("사건 기록이 일치하지 않습니다.");
  }
}

function verifyLedger(db: DatabaseSync, work: Work) {
  const entry = db.prepare("SELECT * FROM task_ledger WHERE task_id = ?").get(work.taskId);
  const attempts = db.prepare("SELECT * FROM attempts WHERE task_id = ? ORDER BY ordinal").all(work.taskId);
  if (!isDeepStrictEqual({ ...entry }, ledger(work)) || attempts.length !== work.attempts.length ||
      attempts.some((a, i) => !isDeepStrictEqual({ ...a }, attemptRow(work.taskId, work.attempts[i]!, i)))) {
    throw new Error("시도 원장이 작업 기록과 일치하지 않습니다.");
  }
  verifyEvents(db, work);
  // compare/v1부터는 과거 성공도 모두 진입 증거가 필요하다. 실행 중인 슬롯만
  // 대조하면 재개·수정 예약·최종 확정 사이에 사라진 이전 증거를 놓친다.
  if (!("mode" in work) && isComparison(work.subject) && work.attempts.some(a => a.status === "succeeded")) {
    if (db.prepare(`SELECT name FROM sqlite_schema WHERE
      (type='table' AND name='execution_proof') OR
      (type='index' AND name='execution_proof_v1' AND tbl_name='attempts')`).all().length !== 2) throw invalidRun();
    const proof = db.prepare("SELECT entered FROM execution_proof WHERE attempt_id=?");
    for (const a of work.attempts) {
      if (a.status !== "succeeded") continue;
      const rows = proof.all(a.attemptId);
      if (rows.length !== 1 || rows[0]?.entered !== 1) throw invalidRun();
    }
  }
}

// 변경 건수가 맞아도 후속 명령으로 앞선 기록이 바뀔 수 있어 마지막 쓰기 뒤 다시 대조한다.
function verifyStored(db: DatabaseSync, work: Work, snapshot: unknown) {
  const projectId = "mode" in work ? work.projectId : work.task.projectId;
  const row = db.prepare(latest).get(projectId);
  if (!row || row.task_id !== work.taskId || row.request_id !== work.requestId || row.snapshot !== snapshot) {
    throw new Error("저장된 작업이 요청과 일치하지 않습니다.");
  }
  verifyLedger(db, work);
}

function writeLedger(db: DatabaseSync, next: Work, before?: Work) {
  requireOne(db.prepare(`INSERT INTO task_ledger VALUES
    ($task_id, $mode, $workflow, $revision, $max_rounds, $max_attempts, $used, $status)
    ON CONFLICT(task_id) DO UPDATE SET
      revision = excluded.revision, used = excluded.used, status = excluded.status`).run(ledger(next)));
  const settle = db.prepare("UPDATE attempts SET status = ? WHERE task_id = ? AND attempt_id = ? AND status = 'reserved'");
  const reserve = db.prepare(`INSERT INTO attempts VALUES
    ($task_id, $ordinal, $attempt_id, $revision, $step_id, $provider, $role, $phase, $round, $status, $reply_to)`);
  const busy = db.prepare("SELECT 1 FROM attempts WHERE provider = ? AND status IN ('reserved','uncertain')");
  for (const [i, attempt] of next.attempts.entries()) {
    const previous = before?.attempts[i];
    if (!previous) {
      if (["reserved", "uncertain"].includes(attempt.status) && busy.get(attempt.provider)) throw new SlotBusyError();
      requireOne(reserve.run(attemptRow(next.taskId, attempt, i)));
    } else if (previous.status !== attempt.status) {
      if (settle.run(attempt.status, next.taskId, attempt.attemptId).changes !== 1) {
        throw new Error("이미 처리된 시도입니다.");
      }
    }
  }
}

function createLedger(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE quarantine(task_id TEXT PRIMARY KEY REFERENCES tasks(task_id)) STRICT;
    CREATE TABLE task_ledger(
      task_id TEXT PRIMARY KEY REFERENCES tasks(task_id),
      mode TEXT NOT NULL CHECK(mode IN ('mock','handoff','legacy')),
      workflow TEXT NOT NULL CHECK(workflow IN ('parallel','cross','consensus')),
      revision INTEGER NOT NULL CHECK((mode = 'legacy' AND revision = 0) OR (mode <> 'legacy' AND revision > 0)),
      max_rounds INTEGER NOT NULL CHECK(max_rounds IN (1,2)),
      max_attempts INTEGER NOT NULL CHECK(max_attempts BETWEEN 2 AND 6),
      used INTEGER NOT NULL CHECK(used BETWEEN 0 AND max_attempts),
      status TEXT NOT NULL,
      CHECK(mode = 'legacy' OR max_attempts = CASE workflow WHEN 'parallel' THEN 2 ELSE 2 + max_rounds * 2 END)
    ) STRICT;
    CREATE TABLE attempts(
      task_id TEXT NOT NULL REFERENCES task_ledger(task_id), ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 1 AND 6),
      attempt_id TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision > 0),
      step_id TEXT NOT NULL, provider TEXT NOT NULL CHECK(provider IN ('codex','claude')),
      role TEXT NOT NULL CHECK(role IN ('writer','reviewer')),
      phase TEXT NOT NULL CHECK(phase IN ('initial','revision','recheck')),
      round INTEGER NOT NULL CHECK(round BETWEEN 0 AND 2),
      status TEXT NOT NULL CHECK(status IN ('reserved','succeeded','failed','interrupted','uncertain')),
      reply_to TEXT REFERENCES attempts(attempt_id),
      CHECK((phase = 'initial') = (reply_to IS NULL)),
      UNIQUE(task_id, ordinal)
    ) STRICT;
    CREATE UNIQUE INDEX active_provider ON attempts(provider) WHERE status IN ('reserved','uncertain');
  `);
}

function validateCurrent(db: DatabaseSync) {
  project(db.prepare("SELECT project_id FROM selection WHERE id = 1").get()?.project_id);
  const quarantined = db.prepare("SELECT 1 FROM quarantine WHERE task_id = ?");
  const active = db.prepare("SELECT 1 FROM task_ledger WHERE task_id = ?");
  // 빈 DB에서도 누락된 테이블·활성 제약을 자동 생성해 손상을 덮지 않는다.
  db.prepare("SELECT event_id, seq FROM events LIMIT 0").all();
  if (!db.prepare("SELECT 1 FROM pragma_index_list('attempts') WHERE name='active_provider' AND [unique]=1 AND partial=1").get()) {
    throw new Error("제공자별 활성 제약이 없습니다.");
  }
  for (const row of db.prepare(allTasks).iterate()) {
    if (quarantined.get(row.task_id!)) {
      if (active.get(row.task_id!) || !unknownLegacy(row)) throw new Error("격리된 기록이 일치하지 않습니다.");
      continue;
    }
    verifyLedger(db, readWork(row));
  }
}

function initialize(db: DatabaseSync, existing: boolean) {
  db.exec("PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF");
  const version = db.prepare("PRAGMA user_version").get()?.user_version;
  if (version !== 0 && version !== 1 && version !== 2 && version !== 3 && version !== 4) throw new Error("지원하지 않는 저장소 버전입니다.");
  if (db.prepare("PRAGMA quick_check(1)").get()?.quick_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()) throw new Error("저장소가 손상되었습니다.");
  if (version === 4) {
    validateCurrent(db);
    return new CopyLedger(db, verifyLedger, checkCopyWritable).validate();
  }
  if (version === 0 && (existing || db.prepare("SELECT 1 FROM sqlite_schema").get())) {
    throw new Error("다른 형식의 저장소를 초기화할 수 없습니다.");
  }
  const location = db.location();
  if (version && location) {
    // SQLite 일관 사본을 만든 뒤에만 이관한다. 이관 오류는 스키마 버전까지 함께 롤백한다.
    db.prepare("VACUUM INTO ?").run(location + ".v" + version + "-" + randomUUID() + ".sqlite");
  }
  transaction(db, () => {
    if (version === 3) {
      validateCurrent(db);
      installCopies(db);
      db.exec("PRAGMA user_version = 4");
      return;
    }
    if (version === 0) {
      db.exec(`CREATE TABLE tasks(
        task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL,
        snapshot TEXT NOT NULL, UNIQUE(project_id, request_id)
      ) STRICT`);
    }
    if (version < 2) db.exec(`
      CREATE INDEX tasks_by_project ON tasks(project_id);
      CREATE TABLE events(
        event_id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(task_id),
        seq INTEGER NOT NULL CHECK(seq > 0), UNIQUE(task_id, seq)
      ) STRICT;
      CREATE TABLE selection(
        id INTEGER PRIMARY KEY CHECK(id = 1),
        project_id TEXT NOT NULL CHECK(project_id IN ('project-a', 'project-b'))
      ) STRICT;
      INSERT INTO selection VALUES (1, 'project-a');
    `);
    createLedger(db);
    for (const row of db.prepare(allTasks).iterate()) {
      if (unknownLegacy(row)) {
        requireOne(db.prepare("INSERT INTO quarantine VALUES (?)").run(row.task_id!));
        continue;
      }
      const work = readWork(row, true);
      if (!("mode" in work) && work.legacy) {
        requireOne(db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ?").run(JSON.stringify(work), work.taskId));
      }
      if (version === 1) appendEvents(db, work, 0);
      writeLedger(db, work);
    }
    validateCurrent(db);
    installCopies(db);
    db.exec("PRAGMA user_version = 4");
  });
}

export class SqliteStore implements RoomStore {
  readonly #db: DatabaseSync;
  readonly copies: CopyLedger;
  // 배타 잠금으로 첫 조회도 막히는 경우에 대비해 마지막 확정 시점의 식별자만 기억한다.
  readonly #owners = new Map<Project, ReturnType<typeof ownerOf>>();

  #remember(id: Project, work: Work | null) {
    if (work && !("mode" in work) && revocable(work)) this.#owners.set(id, ownerOf(work));
    else this.#owners.delete(id);
  }

  constructor(filename: string | DatabaseSync) {
    // 신규 경로에서만 빈 저장소를 만든다. 손상된 기존 파일이나 연결된 다른 파일을 초기화하지 않는다.
    const existing = typeof filename === "string" && filename !== ":memory:"
      ? lstatSync(filename, { throwIfNoEntry: false }) : undefined;
    if (existing && (!existing.isFile() || existing.nlink !== 1 || !existing.size)) {
      throw new Error("기존 저장 파일의 상태를 확인하세요. 자동으로 초기화하지 않습니다.");
    }
    this.#db = typeof filename === "string" ? new DatabaseSync(filename) : filename;
    try {
      initialize(this.#db, !!existing);
      this.recoverHold();
      this.#recoverStops();
      this.copies = new CopyLedger(this.#db, verifyLedger, checkCopyWritable);
    } catch (error) {
      if (typeof filename === "string") this.#db.close();
      throw error;
    }
  }

  // 상태 갱신과 같은 트랜잭션에 두면 UPDATE 실패 시 철회도 사라진다.
  // v4 기록은 그대로 두고 첫 중단 시에만 작은 보조 원장을 만든다.
  stageStop(work: RoomTask) {
    this.stageStops([work]);
  }

  // 재승인 대기 중에는 업무 사건이 생기지 않는다. 두 프로젝트의 마지막 관측만
  // 별도 보존하고, 같은 작업의 같은 마지막 사건에 대해서만 복원한다.
  waitClock(work: RoomTask) {
    const db = this.#db;
    const installed = db.prepare("SELECT name FROM sqlite_schema WHERE name IN ('wait_clock','wait_clock_v1')").all();
    if (!installed.length) return;
    if (installed.length !== 2) throw new Error("승인 대기 원장이 누락되었습니다.");
    const rows = db.prepare("SELECT * FROM wait_clock").all();
    const row = rows.find(r => r.project_id === work.task.projectId);
    if (!row || rows.length !== 2 || rows.some(r => r.evidence !== (r.task_id === null ? r.project_id :
      JSON.stringify([r.project_id, r.task_id, r.event_id, r.wall, r.elapsed])))) {
      throw new Error("승인 대기 원장의 표본과 소유권이 일치하지 않습니다.");
    }
    if (row.task_id !== work.taskId || row.event_id !== work.events.at(-1)?.eventId) return;
    const { wall, elapsed } = row;
    if (typeof wall !== "number" || !Number.isSafeInteger(wall) || wall < Date.parse(work.events.at(-1)!.at) ||
        typeof elapsed !== "number" || !Number.isFinite(elapsed) || elapsed < wall - work.grant!.issued ||
        elapsed > Number.MAX_SAFE_INTEGER) throw new Error("승인 대기 시각을 확인하세요.");
    return { wall, elapsed };
  }

  saveWaitClocks(samples: readonly { work: RoomTask; wall: number; elapsed: number }[]) {
    if (!samples.length) return;
    const db = this.#db;
    transaction(db, () => {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name IN ('wait_clock','wait_clock_v1')").get()) {
        db.exec(`CREATE TABLE wait_clock(
          project_id TEXT PRIMARY KEY CHECK(project_id IN ('project-a','project-b')),
          task_id TEXT REFERENCES tasks(task_id), event_id TEXT REFERENCES events(event_id),
          wall INTEGER, elapsed REAL, evidence TEXT NOT NULL,
          CHECK((task_id IS NULL)=(event_id IS NULL) AND (task_id IS NULL)=(wall IS NULL) AND (wall IS NULL)=(elapsed IS NULL))
        ) STRICT;
        CREATE INDEX wait_clock_v1 ON events(task_id) WHERE seq=1;
        INSERT INTO wait_clock(project_id,evidence) VALUES('project-a','project-a'),('project-b','project-b')`);
      }
      for (const { work, wall, elapsed } of samples) {
        const previous = this.waitClock(work);
        if (previous && (wall < previous.wall || elapsed < previous.elapsed)) throw new Error("승인 대기 시간이 역전됐습니다.");
        const projectId = work.task.projectId;
        const eventId = work.events.at(-1)!.eventId;
        const evidence = JSON.stringify([projectId, work.taskId, eventId, wall, elapsed]);
        requireOne(db.prepare("UPDATE wait_clock SET task_id=?,event_id=?,wall=?,elapsed=?,evidence=? WHERE project_id=?")
          .run(work.taskId, eventId, wall, elapsed, evidence, projectId));
      }
      for (const { work, wall, elapsed } of samples) {
        verifyStored(db, work, JSON.stringify(work));
        if (!isDeepStrictEqual(this.waitClock(work), { wall, elapsed })) throw new Error("승인 대기 시간 저장에 실패했습니다.");
      }
    });
  }

  pendingStop(taskId: string): { intent: "cancel" | "risk"; reason: string } | undefined {
    const entry = readPending(this.#db).fences.get(taskId);
    return entry && { intent: entry.intent, reason: entry.reason };
  }

  hasUnconfirmed() {
    if (held(this.#db) || pendingLocal(this.#db)) return true;
    const { cleanup, fences } = readPending(this.#db);
    readRun(this.#db);
    return cleanup.size > 0 || fences.size > 0 || unconfirmedTask(this.#db);
  }

  hold(reason: string, ref?: TaskRef) {
    const db = this.#db;
    if (reason === cancelled || localReasons.includes(reason)) {
      if (held(db)) return; // 선행 공통 철회를 우선한다.
      const intent = reason === cancelled ? "cancel" : "risk";
      for (const owner of this.#owners.values()) {
        if (ref && (ref.taskId !== owner.taskId || ref.attemptId !== owner.attemptId)) continue;
        localRecord(db, owner.projectId, intent).create(JSON.stringify({ ...owner, reason }));
      }
      return;
    }
    if (!sharedReasons.has(reason) || held(db)) return;
    const path = db.location();
    if (path) writeFileSync(path + ".risk-hold", reason, { flag: "wx", flush: true });
    else memoryHolds.set(db, reason);
    if (held(db) !== reason) throw invalidGroup();
  }

  recoverHold() {
    const db = this.#db;
    // 중단 의도를 SQLite로 넘기기 전에 종료되면 다음 열기에서 다시 대조한다.
    // 본 기록만 성공한 경우에도 직전 사건과 중단 사유가 일치해야 표식을 지운다.
    for (const id of projects) for (const intent of localSlots) {
      const slot = localRecord(db, id, intent);
      const value = slot.read();
      if (value === undefined) continue;
      const work = checkedLatest(db, id);
      if (!work || "mode" in work || !work.grant) throw invalidGroup();
      const applied = work.stopIntent === intent || (intent === "cancel" && work.stopIntent === "risk");
      // 취소를 이미 저장한 실행기의 정리 단계에서 같은 취소가 반복될 수 있다.
      // 이때도 실행 표식을 직접 해제하지 않고 #recoverStops에서 미확정을 판정한다.
      const owners = [ownerOf(work)];
      if (applied && work.events.length >= 2) owners.push(ownerOf(work, work.events.at(-2)!.eventId));
      const reason = (intent === "cancel" ? [cancelled] : localReasons)
        .find(r => owners.some(owner => value === JSON.stringify({ ...owner, reason: r })));
      if (!reason) throw invalidGroup();
      if (applied) {
        if (intent === "risk" && work.error !== reason) throw invalidGroup();
      } else {
        if (!revocable(work)) throw invalidGroup();
        const prior = this.pendingStop(work.taskId);
        if (prior?.intent !== "risk" && prior?.intent !== intent) {
          stop(work, reason, intent === "risk" ? "system" : "user");
          this.stageStop(work);
        }
        const saved = this.pendingStop(work.taskId);
        if (!saved || (saved.intent !== "risk" && saved.intent !== intent) ||
            (intent === "risk" && saved.reason !== reason && prior?.intent !== "risk")) throw invalidGroup();
      }
      slot.remove(value);
    }
    const reason = held(db);
    if (!reason) return;
    const pending = readPending(db);
    const targets: RoomTask[] = [];
    for (const id of ["project-a", "project-b"]) {
      const work = checkedLatest(db, id);
      if (!work || "mode" in work || !revocable(work) ||
          (reason === clockRisk && work.stopIntent === "cancel") ||
          pending.fences.get(work.taskId)?.intent === "risk") continue;
      stop(work, reason, "system");
      targets.push(work);
    }
    // 실행 중이던 슬롯은 여기서 해제하지 않는다. 기존 복구 절차가 종료 미확정으로 확정한다.
    if (targets.length) this.stageStops(targets);
    for (const task of targets) {
      const entry = this.pendingStop(task.taskId);
      if (entry?.intent !== "risk" || entry.reason !== reason) throw invalidGroup();
    }
    if (held(db) !== reason) throw invalidGroup();
    const path = db.location();
    if (path) unlinkSync(path + ".risk-hold");
    else memoryHolds.delete(db);
  }

  arm(work: RoomTask) {
    const db = this.#db;
    const run = dispatched(work);
    if (!run || work.status !== "running" || !hasScope(work) || work.stopIntent) throw new Error("실행 예약을 확인하세요.");
    transaction(db, () => {
      const prior = readRun(db);
      if (prior) throw new Error("미결 실행이 있습니다.");
      const snapshot = JSON.stringify(work);
      verifyStored(db, work, snapshot);
      checkExecutionWritable(db);
      if (prior === undefined) {
        db.exec(`CREATE TABLE run_fence(id INTEGER PRIMARY KEY CHECK(id=1),
          task_id TEXT REFERENCES tasks(task_id), ids TEXT) STRICT;
          CREATE INDEX run_fence_v1 ON attempts(task_id,ordinal) WHERE status='reserved'`);
        installDispatch(db);
        requireOne(db.prepare("INSERT INTO run_fence VALUES(1,?,?)").run(run.taskId, JSON.stringify(run.ids)));
      } else {
        requireOne(db.prepare("UPDATE run_fence SET task_id=?,ids=? WHERE id=1 AND task_id IS NULL").run(run.taskId, JSON.stringify(run.ids)));
      }
      markDispatch(db, run.ids);
      db.exec(`CREATE TABLE IF NOT EXISTS execution_proof(
        attempt_id TEXT PRIMARY KEY REFERENCES attempts(attempt_id),
        entered INTEGER NOT NULL CHECK(entered IN (0,1))) STRICT;
        CREATE INDEX IF NOT EXISTS execution_proof_v1 ON attempts(ordinal) WHERE status='reserved'`);
      const record = db.prepare("INSERT INTO execution_proof VALUES (?,0)");
      for (const id of run.ids) requireOne(record.run(id));
      verifyRun(db, run);
      checkExecutionWritable(db);
      verifyStored(db, work, snapshot);
    });
  }

  checkStart(work: RoomTask, attemptId: string, entered = false) {
    const db = this.#db;
    const run = dispatched(work);
    if (!run?.ids.includes(attemptId) || work.status !== "running" || !hasScope(work) || work.stopIntent) throw invalidRun();
    transaction(db, () => {
      verifyRun(db, run);
      checkExecutionWritable(db);
      verifyStored(db, work, JSON.stringify(work));
      if (db.prepare("SELECT entered FROM execution_proof WHERE attempt_id=?").get(attemptId)?.entered !== 0) throw invalidRun();
      if (entered) {
        requireOne(db.prepare("UPDATE execution_proof SET entered=1 WHERE attempt_id=? AND entered=0").run(attemptId));
        verifyRun(db, run);
        checkExecutionWritable(db);
        verifyStored(db, work, JSON.stringify(work));
        if (db.prepare("SELECT entered FROM execution_proof WHERE attempt_id=?").get(attemptId)?.entered !== 1) throw invalidRun();
      }
    });
  }

  confirmed(history: readonly RoomTask[]): Record<string, string[]> {
    const db = this.#db;
    const proof = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='execution_proof'").get()
      ? db.prepare("SELECT entered FROM execution_proof WHERE attempt_id=?") : undefined;
    const result: Record<string, string[]> = Object.create(null);
    for (const work of history) {
      if (!hasScope(work)) continue;
      const ids: string[] = [];
      let unknown = false;
      for (const attempt of work.attempts) {
        const row = proof?.get(attempt.attemptId);
        if (row?.entered === 1) ids.push(attempt.attemptId);
        if (!row && !["reserved", "interrupted"].includes(attempt.status)) unknown = true;
      }
      if (!unknown) result[work.taskId] = ids;
    }
    return result;
  }

  stageUncertain(work: RoomTask) {
    const db = this.#db;
    const { taskId, stopIntent: intent } = work;
    if (!intent || (work.status !== "uncertain" && work.status !== "stopping")) throw new Error("종료 상태를 확인하세요.");
    const reason = intent !== "risk" ? "" : work.status === "stopping"
      ? work.error! : work.error!.slice(0, -(" · " + unconfirmed).length);
    transaction(db, () => {
      const row = db.prepare(latest).get(project(work.task.projectId));
      const before = row && readWork(row);
      if (!row || !before || "mode" in before || before.taskId !== taskId || !before.grant ||
          !before.attempts.some(a => a.status === "reserved")) throw new Error("미결 예약을 확인하세요.");
      verifyLedger(db, before);
      verifyUpdate(before, work);
      const previous = before.events.at(-1)!.eventId;
      const run = readRun(db);
      const markers = readPending(db);
      const pending = markers.cleanup;
      if (!pending.has(taskId)) {
        db.exec(`CREATE TABLE IF NOT EXISTS cleanup_fences(
          task_id TEXT PRIMARY KEY REFERENCES tasks(task_id), previous TEXT NOT NULL REFERENCES events(event_id),
          intent TEXT NOT NULL CHECK(intent IN ('pause','cancel','risk')), reason TEXT NOT NULL) STRICT`);
        requireOne(db.prepare("INSERT INTO cleanup_fences VALUES(?,?,?,?)").run(taskId, previous, intent, reason));
      }
      pending.set(taskId, { previous, intent, reason });
      commitPending(db, markers, true);
      verifyRun(db, run);
      verifyStored(db, before, row.snapshot);
    });
  }

  stageStops(works: readonly RoomTask[]): void {
    const db = this.#db;
    if (!works.length) return;
    transaction(db, () => {
      const markers = readPending(db);
      const run = readRun(db);
      const { fences } = markers;
      verifyTargets(db, works, fences);
      const originals = works.map(work => {
        const row = db.prepare(latest).get(project(work.task.projectId));
        if (!row || row.task_id !== work.taskId) throw new Error("현재 작업을 확인하세요.");
        const before = readWork(row);
        if ("mode" in before || !before.grant) throw new Error("모의 작업을 확인하세요.");
        verifyLedger(db, before);
        verifyUpdate(before, work);
        return { before, snapshot: row.snapshot, work };
      });
      db.exec(`CREATE TABLE IF NOT EXISTS stop_fences(
        task_id TEXT PRIMARY KEY REFERENCES tasks(task_id),
        previous TEXT NOT NULL REFERENCES events(event_id),
        intent TEXT NOT NULL CHECK(intent IN ('cancel','risk')), reason TEXT NOT NULL
      ) STRICT`);
      for (const { before, work } of originals) {
        const { taskId, stopIntent: intent } = work;
        if (intent !== "risk" && intent !== "cancel") throw new Error("중단 요청을 확인하세요.");
        const previous = before.events.at(-1)!.eventId;
        const reason = intent === "risk" ? work.error : cancelled;
        const prior = fences.get(taskId);
        if (!prior && before.status === "stopping" && before.stopIntent === intent) continue;
        if (!reason || (prior && prior.previous !== previous)) throw new Error("중단 근거를 확인하세요.");
        if (prior) {
          if (prior.intent === intent && prior.reason === reason) continue;
          // 취소 대기 중의 철회는 우선한다. 이미 기록한 첫 위험은 바꿀 수 없다.
          if (prior.intent === "risk" || intent !== "risk") throw new Error("미반영 중단 요청이 있습니다.");
          requireOne(db.prepare("UPDATE stop_fences SET intent=?, reason=? WHERE task_id=?")
            .run(intent, reason, taskId));
        } else {
          requireOne(db.prepare("INSERT INTO stop_fences VALUES(?,?,?,?)").run(taskId, previous, intent, reason));
        }
        fences.set(taskId, { previous, intent, reason });
      }
      commitPending(db, markers, true);
      verifyRun(db, run);
      for (const { before, snapshot } of originals) verifyStored(db, before, snapshot);
    });
  }

  #recoverStops() {
    const db = this.#db;
    const stopped: RoomTask[] = [];
    const { fences, cleanup } = readPending(db);
    const run = readRun(db);
    const migration = run !== undefined && !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='run_dispatch'").get()
      ? run : undefined;
    for (const taskId of new Set([...fences.keys(), ...cleanup.keys(), ...(run ? [run.taskId] : [])])) {
      const entry = fences.get(taskId);
      const pending = cleanup.get(taskId);
      const row = db.prepare("SELECT * FROM tasks WHERE task_id=?").get(taskId);
      const work = row && readWork(row);
      if (!work || "mode" in work || !work.grant ||
          (entry && entry.previous !== work.events.at(-1)?.eventId) ||
          (pending && pending.previous !== work.events.at(-1)?.eventId)) {
        throw new Error("중단 원장이 일치하지 않습니다.");
      }
      if (pending || run?.taskId === taskId) {
        const signal = entry?.intent === "risk" ? entry : pending ?? entry ?? {
          intent: work.stopIntent ?? "risk", reason: work.error ?? lostExecution,
        };
        if (!work.attempts.some(a => a.status === "reserved") ||
            (work.status !== "running" && work.status !== "stopping") ||
            (work.stopIntent === "risk" && (work.error !== signal.reason || signal.intent !== "risk")) ||
            (work.stopIntent === "cancel" && signal.intent === "pause")) throw new Error("종료 미확정 근거가 없습니다.");
        if (work.stopIntent !== signal.intent) {
          if (signal.intent === "risk") work.error = signal.reason;
          startStopping(work, signal.intent);
        }
        markUncertain(work);
      } else if (entry) stop(work, entry.reason, entry.intent === "risk" ? "system" : "user");
      stopped.push(work);
    }
    if (stopped.length || migration !== undefined) this.#save(stopped, true, migration);
  }

  save(work: RoomTask): void {
    if ("mode" in work || work.legacy) throw new Error("모의 작업만 저장할 수 있습니다.");
    if (work.status === "uncertain") {
      readWork({ task_id: work.taskId, request_id: work.requestId, project_id: work.task.projectId, snapshot: JSON.stringify(work) });
      // 보조 기록만 실패하면 아래 본 기록으로 동결을 시도한다.
      if (!readPending(this.#db).cleanup.has(work.taskId)) {
        try { this.stageUncertain(work); } catch { /* 본 기록의 검증과 커밋은 생략하지 않는다. */ }
      }
    }
    this.#save([work]);
  }

  saveStops(works: readonly RoomTask[]): void {
    if (!works.length) return;
    if (works.some(work => "mode" in work || work.legacy || !work.grant ||
        (work.stopIntent !== "risk" && work.stopIntent !== "cancel") ||
        (work.status !== "stopping" && work.status !== "cancelled"))) throw new Error("중단 요청을 확인하세요.");
    this.#save(works, true);
  }

  saveManual(view: ManualView): void {
    if (view.mode !== "handoff") throw new Error("수동 인계만 저장할 수 있습니다.");
    this.#save([view]);
  }

  #save(works: readonly Work[], stopsOnly = false, migration?: ReturnType<typeof readRun>): void {
    const db = this.#db;
    const entries = works.map(work => {
      const projectId = project("mode" in work ? work.projectId : work.task.projectId);
      const next = readWork({
        task_id: work.taskId, project_id: projectId, request_id: work.requestId, snapshot: JSON.stringify(work),
      });
      return { next, projectId, snapshot: JSON.stringify(next) };
    });
    transaction(db, () => {
      const markers = readPending(db);
      const { fences, cleanup } = markers;
      verifyTargets(db, entries.map(entry => entry.next), fences);
      let run = readRun(db);
      const armed = run;
      // 표식 도입 전 v4의 실행 근거가 유효할 때만 이관하고, 동결 실패 시 이관도 되돌린다.
      if (migration !== undefined) {
        if (!isDeepStrictEqual(run, migration)) throw invalidRun();
        installDispatch(db);
        if (migration) markDispatch(db, migration.ids);
        verifyRun(db, migration);
      }
      const verifyProjects = !stopsOnly && entries.some(({ next }) => "mode" in next || next.status === "running");
      if (verifyProjects) verifyProjectLedgers(db);
      for (const { next, projectId, snapshot } of entries) {
        const pending = cleanup.get(next.taskId);
        if (pending) {
          const signal = fences.get(next.taskId);
          const expected = signal?.intent === "risk" ? signal : pending;
          const before = db.prepare(latest).get(projectId);
          if ("mode" in next || next.status !== "uncertain" || next.stopIntent !== expected.intent ||
              next.error !== (expected.intent === "risk" ? expected.reason + " · " : "") + unconfirmed ||
              !before || readWork(before).events.at(-1)?.eventId !== pending.previous) {
            throw new Error("미확정 상태는 실행으로 바꿀 수 없습니다.");
          }
          requireOne(db.prepare("DELETE FROM cleanup_fences WHERE task_id=?").run(next.taskId));
          cleanup.delete(next.taskId);
        }
        this.#write(next, projectId, snapshot, fences, stopsOnly);
        if (run?.taskId === next.taskId) {
          const after = dispatched(next);
          requireOne(db.prepare("UPDATE run_fence SET task_id=?,ids=? WHERE id=1 AND task_id=? AND ids=?")
            .run(after?.taskId ?? null, after ? JSON.stringify(after.ids) : null, run.taskId, JSON.stringify(run.ids)));
          const clear = db.prepare("DELETE FROM run_dispatch WHERE attempt_id=?");
          for (const id of run.ids) if (!after?.ids.includes(id)) requireOne(clear.run(id));
          if (!after) markIdle(db);
          run = after;
        }
      }
      commitPending(db, markers);
      verifyRun(db, run);
      for (const { next, snapshot } of entries) {
        verifyStored(db, next, snapshot);
        if (armed?.taskId === next.taskId) {
          for (const a of next.attempts) {
            if (a.status === "succeeded" && armed.ids.includes(a.attemptId) &&
                db.prepare("SELECT entered FROM execution_proof WHERE attempt_id=?").get(a.attemptId)?.entered !== 1) {
              throw invalidRun();
            }
          }
        }
      }
      if (verifyProjects) verifyProjectLedgers(db);
    });
    for (const { projectId, next } of entries) this.#remember(projectId, next);
  }

  #write(next: Work, projectId: Project, snapshot: string, fences: Map<string, StopFence>, stopsOnly: boolean) {
    const db = this.#db;
    // 다른 연결에 아직 보이는 옛 작업으로 대기·재개·완료를 덮어쓸 수 없다.
    for (const intent of localSlots) {
      if (localRecord(db, projectId, intent).read() !== undefined &&
          ("mode" in next || (next.stopIntent !== "risk" && next.stopIntent !== intent))) throw invalidGroup();
    }
    const { taskId, requestId } = next;
    const current = db.prepare(latest).get(projectId);
    const row = db.prepare("SELECT * FROM tasks WHERE task_id = ?").get(taskId);
    const before = row && readWork(row);
    const fence = current && fences.get(String(current.task_id));
    if (fence) {
      if (current?.task_id !== taskId || "mode" in next ||
          (next.stopIntent !== fence.intent && !(fence.intent === "cancel" && next.stopIntent === "risk")) ||
          !["stopping", "cancelled", "uncertain"].includes(next.status) || before?.events.at(-1)?.eventId !== fence.previous ||
          (fence.intent === "risk" && fence.reason + (next.status === "uncertain" ? " · " + unconfirmed : "") !== next.error)) {
        throw new Error("미반영 중단 요청이 있습니다.");
      }
      requireOne(db.prepare("DELETE FROM stop_fences WHERE task_id=?").run(taskId));
      fences.delete(taskId);
    }
    if (!before) {
      if (stopsOnly) throw new Error("중단할 작업을 확인하세요.");
      if (current && current.mode !== "legacy" && !canStartNewTask(readWork(current))) {
        throw new Error("이 프로젝트에서 미결 작업을 먼저 확인하세요.");
      }
      if (next.attempts.length) throw new Error("시도 예약 전에 작업의 소유권을 저장하세요.");
      requireOne(db.prepare("INSERT INTO tasks(task_id, project_id, request_id, snapshot) VALUES (?, ?, ?, ?)")
        .run(taskId, projectId, requestId, snapshot));
    } else {
      if (current?.task_id !== taskId) throw new Error("현재 작업의 기록만 변경할 수 있습니다.");
      verifyLedger(db, before);
      verifyUpdate(before, next);
      if (!("mode" in next)) {
        const run = readRun(db);
        for (const [index, old] of before.attempts.entries()) {
          const after = next.attempts[index]!;
          if (old.status === "reserved" && (after.status === "succeeded" || after.status === "failed") &&
              (run?.taskId !== taskId || !run.ids.includes(old.attemptId))) throw invalidRun();
          if (old.status === "reserved" && after.status === "succeeded" &&
              db.prepare("SELECT entered FROM execution_proof WHERE attempt_id=?").get(old.attemptId)?.entered !== 1) {
            throw invalidRun();
          }
        }
      }
      if (next.attempts.length > before.attempts.length && this.hasUnconfirmed()) throw new SlotBusyError();
      const update = db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ? AND project_id = ?")
        .run(snapshot, taskId, projectId);
      if (update.changes !== 1) throw new Error("작업 저장을 확인할 수 없습니다.");
    }
    // 두 초기 슬롯·차감·예약 사건 중 하나라도 실패하면 스냅숏까지 함께 복원한다.
    writeLedger(db, next, before);
    appendEvents(db, next, before?.events.length ?? 0);
  }

  latest(projectId: string): RoomTask | null {
    const row = this.#db.prepare(latest).get(project(projectId));
    if (row?.mode !== "mock") return null;
    const work = readWork(row);
    if ("mode" in work || work.legacy) throw new Error("모의 작업 기록이 일치하지 않습니다.");
    this.#remember(project(projectId), work);
    return work;
  }

  latestManual(projectId: string): ManualView | null {
    const row = this.#db.prepare(latest).get(project(projectId));
    if (row?.mode !== "handoff") return null;
    const work = readWork(row);
    if (!("mode" in work)) throw new Error("수동 인계 기록이 일치하지 않습니다.");
    return work;
  }

  history(projectId: string): RoomTask[] {
    return this.#db.prepare(rows + " AND l.mode IN ('mock','legacy') ORDER BY t.rowid DESC LIMIT 20")
      .all(project(projectId)).map(row => {
        const work = readWork(row);
        if ("mode" in work) throw new Error("모의 작업 기록이 일치하지 않습니다.");
        return work;
      });
  }

  manualHistory(projectId: string): ManualRecord[] {
    return this.#db.prepare(rows + " AND l.mode = 'handoff' ORDER BY t.rowid DESC LIMIT 20")
      .all(project(projectId)).map(row => {
        const work = readWork(row);
        if (!("mode" in work)) throw new Error("수동 인계 기록이 일치하지 않습니다.");
        const { taskId, projectId, subject, status, used, summary, mode } = work;
        return { taskId, projectId, subject, status, used, summary, mode, at: work.events[0]!.at,
          imported: work.attempts.filter(a => a.status === "succeeded").length };
      });
  }

  hasRequest(projectId: string, requestId: string, mode?: "mock" | "handoff"): boolean {
    const row = this.#db.prepare(`SELECT l.mode FROM tasks t LEFT JOIN task_ledger l USING(task_id)
      WHERE project_id = ? AND request_id = ?`).get(project(projectId), requestId);
    return Boolean(row && (mode === undefined || row.mode === mode));
  }

  receiptId(projectId: string, requestId: string, mode: "mock" | "handoff" | "legacy") {
    const row = this.#db.prepare(`SELECT t.task_id FROM tasks t JOIN task_ledger l USING(task_id)
      WHERE project_id = ? AND request_id = ? AND l.mode = ?`).get(project(projectId), requestId, mode);
    return typeof row?.task_id === "string" ? row.task_id : undefined;
  }

  selected(): Project {
    return project(this.#db.prepare("SELECT project_id FROM selection WHERE id = 1").get()?.project_id);
  }

  select(projectId: string): void {
    const id = project(projectId);
    transaction(this.#db, () => {
      requireOne(this.#db.prepare("UPDATE selection SET project_id = ? WHERE id = 1").run(id));
      if (this.selected() !== id) throw new Error("저장된 프로젝트가 선택과 일치하지 않습니다.");
    });
  }

  close(): void {
    if (this.#db.isOpen) this.#db.close();
  }
}
