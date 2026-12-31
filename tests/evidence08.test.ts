import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { parallelMs } from "../src/core/collaboration.ts";
import { grantId } from "../src/core/room-state.ts";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";
import { approvedSharing } from "./sharing-fixture.ts";

async function run(t: TestContext, options: Partial<CreateInput> = {}) {
  const db = new DatabaseSync(":memory:");
  const room = new Session(() => {}, 1, new SqliteStore(db));
  t.after(() => room.dispose());
  room.create({
    ...approvedSharing(options), requestId: randomUUID(), request: "합성 자료 검토",
    assignment: "auto", writer: "codex", scenario: "normal", workflow: "cross", ...options,
  });
  for (let i = 0; i < 250; i++) {
    const { current: work, storageError } = room.snapshot();
    assert.equal(storageError, undefined);
    if (work && work.status !== "running") {
      assert.deepEqual(new SqliteStore(db).latest("project-a"), work);
      return { db, room, work };
    }
    await delay(5);
  }
  assert.fail("모의 조율 시간 초과");
}

function reject(db: DatabaseSync, work: RoomTask, alter: (copy: RoomTask) => void) {
  const copy = structuredClone(work);
  alter(copy);
  assert.notDeepEqual(copy, work);
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ?").run(JSON.stringify(copy), work.taskId);
    assert.throws(() => new SqliteStore(db), /작업 기록/);
  } finally {
    db.exec("ROLLBACK");
  }
}

test("08-1 인수 7 | 완료된 작업의 병렬 겹침 수치만 바꾸면 복구를 거절한다", async t => {
  const { db, work } = await run(t);
  assert.equal(work.status, "completed");
  assert.ok(work.automation!.overlapMs! > 0);
  reject(db, work, copy => { copy.automation!.overlapMs = work.automation!.overlapMs! + 5; });
});

test("08-1 재검토 6 | 겹침과 실행 길이를 함께 바꿔도 예약 이전·응답 이후 실행 거부", async t => {
  const { db, work } = await run(t);
  reject(db, work, copy => {
    const { codex, claude } = copy.automation!.intervals!;
    Object.assign(codex, { start: 1, end: 30001 });
    Object.assign(claude, { start: 1, end: 30001 });
    copy.automation!.overlapMs = 30000;
  });
});

for (const dropAll of [false, true]) {
  test("BUG-072 | 현행 승인에서 최초 단조 표본 누락 시 지문을 다시 계산해도 복원 거부 · " +
    (dropAll ? "전체 표본" : "최초만"), async t => {
    const { db, work } = await run(t);
    assert.equal(work.grant!.clockVersion, 2);
    reject(db, work, copy => {
      delete copy.grant!.issuedTick;
      if (dropAll) for (const event of copy.events) Reflect.deleteProperty(event, "tick");
      Object.assign(copy.events[0]!, { grantId: grantId(copy, copy.grant!) });
    });
  });
}

test("08-1 재검토 6 | 단조 시계 경계가 없는 과거 구간은 조회하되 병렬 증거가 아니다", async t => {
  const { db, work } = await run(t);
  reject(db, work, copy => {
    for (const event of copy.events) Reflect.deleteProperty(event, "tick");
  });
  // 신규 승인에서 단조 표본만 지운 경우와 당시의 실제 승인 형식을 구분한다.
  delete work.grant!.clockVersion;
  delete work.grant!.issuedTick;
  Object.assign(work.events[0]!, { grantId: grantId(work, work.grant!) });
  for (const event of work.events) Reflect.deleteProperty(event, "tick");
  db.prepare("UPDATE tasks SET snapshot=?").run(JSON.stringify(work));
  const old = new SqliteStore(db).latest("project-a")!;
  assert.deepEqual(old, work);
  assert.equal(parallelMs(old), undefined);
});

test("08-1 재검토 6 | 일부 단조 시각 누락과 실행 전후 경계 및 제어 사건에 섞인 단조 시각 거부", async t => {
  const { db, work } = await run(t);
  const { codex } = work.automation!.intervals!;
  const [reservation, reply] = work.events.filter(e => e.attemptId === codex.attemptId);
  for (const event of [reservation!, reply!]) {
    reject(db, work, copy => Reflect.deleteProperty(copy.events[event.seq - 1]!, "tick"));
    reject(db, work, copy => Object.assign(copy.events[event.seq - 1]!, { tick: -1 }));
  }
  reject(db, work, copy => Object.assign(copy.events[reservation!.seq - 1]!, { tick: codex.end }));
  reject(db, work, copy => Object.assign(copy.events[reply!.seq - 1]!, { tick: codex.start }));
  reject(db, work, copy => Object.assign(copy.events[0]!, { tick: 1 }));
});

test("08-1 재검토 6 | 같은 묶음에서 확정 순서가 반대인 단조 시각은 병렬 입증에서 제외한다", async t => {
  const { db, work } = await run(t);
  const replies = work.events.filter(e => e.tick !== undefined && e.kind !== "status");
  const forged = structuredClone(work);
  Object.assign(forged.events[replies[0]!.seq - 1]!, { tick: replies[1]!.tick! + 1 });
  reject(db, work, copy => Object.assign(copy, forged));
  assert.equal(parallelMs(forged), undefined);
});

test("08-1 재검토 7 | 신규 기록의 수정안 시각만 과거 형식으로 되돌릴 수 없다", async t => {
  const { db, work } = await run(t);
  const attempt = work.attempts.find(a => a.phase === "revision")!;
  reject(db, work, copy => {
    for (const e of copy.events) if (e.attemptId === attempt.attemptId) Reflect.deleteProperty(e, "tick");
  });
});

for (const phase of ["revision", "recheck"] as const) {
  for (const bad of ["예약 전", "승인 기한 경계", "시각 형식"] as const) {
    test("08-1 재검토 7 | " + phase + " 응답의 " + bad + " 위반 거부", async t => {
      const { sharing } = approvedSharing();
      sharing!.claude.minutes = 1;
      const { db, work } = await run(t, { sharing: sharing! });
      const attempt = work.attempts.find(a => a.phase === phase)!;
      const reservation = work.events.find(e => e.attemptId === attempt.attemptId && e.kind === "status")!;
      const at = bad === "시각 형식" ? "합성 오류" : new Date(bad === "예약 전"
        ? Date.parse(reservation.at) - 1 : work.grant!.issued + 60_000).toISOString();
      reject(db, work, copy => Object.assign(copy.events.find(e =>
        e.attemptId === attempt.attemptId && e.kind !== "status")!, { at }));
    });
  }
}

test("08-1 재검토 8 | 단독 실패의 최상위 오류와 공급자 사건을 대조한다", async t => {
  const { db, work } = await run(t, { scenario: "failure" });
  reject(db, work, copy => { copy.error = "검산에 성공하여 지급했습니다."; });
  reject(db, work, copy => { delete copy.error; });
});

test("08-1 재검토 7 | 실패 응답도 짧은 승인 기한과 단조 시각을 모두 확인한다", async t => {
  const { sharing } = approvedSharing();
  sharing!.codex.minutes = 1;
  const { db, work } = await run(t, { sharing: sharing!, scenario: "failure" });
  const failure = work.events.find(e => e.kind === "error")!;
  const reservation = work.events.find(e => e.attemptId === failure.attemptId && e.kind === "status")!;
  reject(db, work, copy => Object.assign(copy.events[failure.seq - 1]!,
    { at: new Date(work.grant!.issued + 60_000).toISOString() }));
  reject(db, work, copy => Object.assign(copy.events[failure.seq - 1]!, { tick: reservation.tick! + 60_000 }));
});

for (const scenario of ["auth", "expired"] as const) {
  test("08-1 재검토 8 | " + scenario + " 중단 후 공급자 상태 및 표시 단계 위조 거부", async t => {
    const { db, work } = await run(t, { scenario });
    reject(db, work, copy => { copy.providers[copy.task.writer].stage = "검증 성공"; });
    reject(db, work, copy => { copy.providers[copy.task.writer].status = "running"; });
  });
}

test("08-1 재검토 8 | 실패 전 시도 없는 공급자의 허위 오류 표시 거부", async t => {
  const { db, work } = await run(t, { scenario: "auth" });
  reject(db, work, copy => { copy.providers[copy.task.writer].error = "검토 실패"; });
});

test("08-1 인수 8 | 공동조율의 근거 차이를 실제 제안과 다르게 바꾸면 복구를 거절한다", async t => {
  const { db, work } = await run(t);
  reject(db, work, copy => Object.assign(copy.events.find(e => e.source === "system" && e.kind === "objection")!,
    { summary: "근거 차이 · 작성자 99명 · 검토자 98명" }));
});

test("08-1 인수 8 | 추가 지시의 문구를 임의로 바꾸면 복구를 거절한다", async t => {
  const { db, room, work } = await run(t);
  const changed = room.changeFormat({ ...work, format: "summary" }).current!;
  reject(db, changed, copy => Object.assign(copy.events.at(-1)!, { summary: "추가 지시 · 원문을 전송했습니다." }));
});

test("08-1 인수 8 | 추가 지시 내용과 최종 표시 범위가 다르면 복구를 거절한다", async t => {
  const { db, room, work } = await run(t);
  const changed = room.changeFormat({ ...work, format: "summary" }).current!;
  reject(db, changed, copy => { copy.format = "detail"; });
});

test("08-1 인수 8 | 전달 요약은 같아도 예약 순번·단계가 다르면 복구를 거절한다", async t => {
  const { db, work } = await run(t);
  reject(db, work, copy => {
    const status = copy.events.find(e => e.source === "claude" && e.kind === "status")!;
    Object.assign(status, { summary: "시도 77/99 예약 · 무단 승인" + status.summary.slice(status.summary.indexOf(" · 전달 · ")) });
  });
});

test("08-1 인수 8 | 독립 확인 자료와 실제 선택 자료가 다르면 복구를 거절한다", async t => {
  const { db, work } = await run(t);
  reject(db, work, copy => Object.assign(copy.events.find(e => e.source === "system" && e.kind === "evidence")!,
    { summary: "독립 확인 자료 · 합성 공지 B" }));
});

test("08-1 인수 8 | 사용자 판단 질문의 검산 금액을 바꾸면 복구를 거절한다", async t => {
  const { db, work } = await run(t, { scenario: "wrong" });
  assert.equal(work.status, "waiting_decision");
  reject(db, work, copy => {
    copy.question = "적용할 기준을 선택하세요. 로컬 검증 결과는 7명 · 14,000,000원입니다.";
    Object.assign(copy.events.at(-1)!, { summary: copy.question });
  });
});

test("08-1 인수 7 | 서로 다른 최초 시도 두 구간을 대조하고 누락·다른 회차·시간 역전·시간 초과를 거절한다", async t => {
  const { db, work } = await run(t, { subject: "notice" });
  const { intervals, overlapMs } = work.automation!;
  const { codex, claude } = intervals!;
  const expected = Math.min(codex.end, claude.end) - Math.max(codex.start, claude.start);
  assert.ok(expected > 0);
  assert.equal(overlapMs, expected);
  assert.equal(parallelMs(work), expected);
  assert.equal(work.events.filter(e => e.source === "user").length, 0);
  for (const provider of ["codex", "claude"] as const) {
    const slot = intervals![provider];
    const other = provider === "codex" ? claude : codex;
    const later = work.attempts.slice(2).find(a => a.provider === provider)!;
    for (const bad of [{ attemptId: other.attemptId }, { attemptId: later.attemptId }, { start: -1 },
      { start: slot.end }, { end: slot.start - 1 }, { end: slot.start + 300_001 }, { unlisted: true }]) {
      reject(db, work, copy => Object.assign(copy.automation!.intervals![provider], bad));
    }
  }
  reject(db, work, copy => { delete copy.automation!.overlapMs; });
  reject(db, work, copy => { Object.assign(copy.automation!, { intervals: { codex } }); });
  reject(db, work, copy => { Object.assign(copy.automation!.intervals!, { extra: true }); });
});

test("08-1 인수 7 | v4의 요약 수치만 남은 작업은 조회하되 병렬 입증으로 사용하지 않는다", async t => {
  const { db, work } = await run(t);
  const old = structuredClone(work);
  delete old.automation!.intervals;
  db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ?").run(JSON.stringify(old), work.taskId);
  const restored = new SqliteStore(db).latest("project-a")!;
  assert.deepEqual(restored, old);
  assert.equal(restored.result?.amount, 18_000_000);
  assert.equal(parallelMs(restored), undefined);
});

test("08-1 인수 7 | 경계만 닿은 구간은 동시 실행이 아니며, 검산 성공과 독립 판정한다", async t => {
  const { db, work } = await run(t, { workflow: "parallel" });
  const serial = structuredClone(work);
  const { codex, claude } = serial.automation!.intervals!;
  const base = serial.grant!.issuedTick!;
  Object.assign(codex, { start: base + 1, end: base + 3 });
  Object.assign(claude, { start: base + 3, end: base + 4 });
  for (const event of serial.events) {
    if (event.tick !== undefined) Object.assign(event, { tick: base + (event.kind === "status" ? 0 : 5) });
  }
  delete serial.automation!.overlapMs;
  db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ?").run(JSON.stringify(serial), work.taskId);
  const restored = new SqliteStore(db).latest("project-a")!;
  assert.equal(parallelMs(restored), 0);
  assert.equal(restored.result?.amount, 18_000_000);
  reject(db, restored, copy => { copy.automation!.overlapMs = 0.01; });
});

test("08-1 인수 8 | 공지 이견 누락, 발신자·시도 바꿔치기, 예약 직전 외 위치를 거절한다", async t => {
  const { db, work } = await run(t, { subject: "notice" });
  const index = work.events.findIndex(e => e.source === "system" && e.kind === "objection");
  assert.ok(index > 0);
  for (const bad of [{ kind: "status" }, { source: "user" }, { attemptId: randomUUID() },
    { summary: work.events[index]!.summary.replace("3월 19일", "3월 20일") }]) {
    reject(db, work, copy => Object.assign(copy.events[index]!, bad));
  }
  reject(db, work, copy => {
    const { source, kind, summary, attemptId } = copy.events[index]!;
    Object.assign(copy.events.at(-2)!, { source, kind, summary, attemptId });
  });
});

test("08-1 인수 8 | 표시 변경 지시를 순서대로 재생해 요약·상세 반복을 복구하고 중복을 거절한다", async t => {
  const { db, room, work } = await run(t);
  const summary = room.changeFormat({ ...work, format: "summary" }).current!;
  const detail = room.changeFormat({ ...work, format: "detail" }).current!;
  assert.equal(detail.calls, work.calls);
  assert.deepEqual(new SqliteStore(db).latest("project-a"), detail);
  reject(db, detail, copy => Object.assign(copy.events.at(-1)!, { summary: summary.events.at(-1)!.summary }));
  reject(db, detail, copy => { copy.events = copy.events.slice(0, -2); });
  reject(db, detail, copy => { delete copy.format; });
});

test("08-1 인수 8 | 판단 질문과 저장된 질문·기한을 대조하고 선택 후에도 중간 사건을 검사한다", async t => {
  const { db, room, work } = await run(t, { subject: "uncertain" });
  assert.equal(work.status, "waiting_decision");
  reject(db, work, copy => { copy.question = "기한이 확정됐습니다."; });
  const done = room.choose({ ...work, choice: "extension" }).current!;
  assert.match(done.notice!.body, /3월 19일/);
  reject(db, done, copy => Object.assign(copy.events[work.events.length - 1]!, { summary: "기한이 확정됐습니다." }));
});

test("08-1 인수 8 | 첫 배정 사건의 합성 자료와 실제 작업의 불일치를 거절한다", async t => {
  const { db, work } = await run(t, { subject: "budgetB" });
  reject(db, work, copy => Object.assign(copy.events[0]!, { summary: "모의 자동 조율 · 합성 예산 A · " + copy.reason }));
});

test("08-1 인수 8 | 승인 질문의 표시 범위를 임의로 넓힌 기록은 대기 중에도 복구할 수 없다", async t => {
  const { db, work } = await run(t, { scenario: "approval" });
  assert.equal(work.status, "waiting_approval");
  reject(db, work, copy => { copy.question = "모든 자료를 전송합니까?"; });
  reject(db, work, copy => Object.assign(copy.events[0]!, { summary: "모의 자동 조율 · 모든 자료 전송" }));
});

for (const sender of ["codex", "claude"] as const) {
  test("08-1 재검토 6 | " + sender + "의 짧은 기한과 늦은 최초 예약을 기준으로 전체 실행 폭을 검사한다", async t => {
    const { sharing } = approvedSharing();
    sharing![sender].minutes = 1;
    const { db, work } = await run(t, { sharing: sharing! });
    const changed = structuredClone(work);
    const { codex, claude } = changed.automation!.intervals!;
    const base = Math.ceil(changed.grant!.issuedTick!);
    Object.assign(codex, { start: base + 100, end: base + 850 });
    Object.assign(claude, { start: base + 600, end: base + 1_100 });
    changed.automation!.overlapMs = 250;
    const issued = changed.grant!.issued;
    // 첫 예약까지 58초, 두 번째 예약까지 59초 경과. 겹침은 250ms지만 총 1초를 확보해야 한다.
    for (const e of changed.events.slice(1)) {
      const offset = e.seq === 2 ? 58_000 : e.seq <= 4 ? 59_000 : 59_999;
      Object.assign(e, { at: new Date(issued + offset).toISOString() });
      if (e.tick !== undefined) Object.assign(e, { tick: base + (e.seq <= 3 ? 100 : 1099) });
    }
    assert.equal(parallelMs(changed), undefined);
    reject(db, work, copy => Object.assign(copy, changed));
    // 승인 경계 안에서 두 실행을 마치면 같은 겹침도 유효하다.
    claude.end--;
    assert.equal(parallelMs(changed), 250);
    db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ?").run(JSON.stringify(changed), work.taskId);
    assert.deepEqual(new SqliteStore(db).latest("project-a"), changed);
  });
}

test("08-1 재검토 6 | 응답이 예약 전이거나 기한이 끝난 뒤라면 병렬 실행으로 복구하지 않는다", async t => {
  const { db, work } = await run(t);
  for (const attempt of work.attempts.slice(0, 2)) {
    const reservation = work.events.find(e => e.attemptId === attempt.attemptId && e.kind === "status")!;
    for (const time of [Date.parse(reservation.at) - 1, work.grant!.issued + 300_000]) {
      const copy = structuredClone(work);
      const reply = copy.events.find(e => e.attemptId === attempt.attemptId && e.kind !== "status")!;
      Object.assign(reply, { at: new Date(time).toISOString() });
      reject(db, work, other => Object.assign(other, copy));
      assert.equal(parallelMs(copy), undefined);
    }
  }
});

for (const subject of ["budget", "notice"] as const) {
  test("08-1 재검토 7 | " + subject + " 완료 후 최초 응답을 최신 확정 응답으로 표시할 수 없다", async t => {
    const { db, work } = await run(t, { subject });
    for (const provider of ["codex", "claude"] as const) {
      const initial = work.attempts.find(a => a.provider === provider)!;
      const latest = work.attempts.findLast(a => a.provider === provider)!;
      assert.equal(work.providers[provider].attemptId, latest.attemptId);
      assert.notEqual(initial.attemptId, latest.attemptId);
      for (const bad of [{ attemptId: initial.attemptId }, { attemptId: randomUUID() },
        { status: "failed" }, { stage: "초안 작성 중" }, { error: "확정되지 않은 오류" }]) {
        reject(db, work, copy => Object.assign(copy.providers[provider], bad));
      }
    }
  });
}

test("08-1 재검토 7 | 반복 일시정지·재개를 보존하고 상태 문구·표시할 복구 근거 변조를 거부한다", t => {
  const db = new DatabaseSync(":memory:");
  const room = new Session(() => {}, 10, new SqliteStore(db));
  t.after(() => room.dispose());
  let work = room.create({ ...approvedSharing(), requestId: randomUUID(), request: "합성 자료 검토",
    assignment: "auto", writer: "codex", scenario: "normal", workflow: "cross" }).current!;
  for (let i = 0; i < 2; i++) {
    work = room.pause(work).current!;
    work = room.resume(work).current!;
  }
  work = room.pause(work).current!;
  assert.deepEqual(new SqliteStore(db).latest("project-a"), work);
  const states = work.events.filter(e => e.source === "user" && e.kind === "status");
  assert.equal(states.length, 5);
  for (const event of states.reverse()) {
    for (const bad of [{ summary: "근거 차이 · 작성자 99명 · 검토자 98명" }, { kind: "artifact" },
      { source: "system" }, { attemptId: randomUUID() }]) {
      reject(db, work, copy => Object.assign(copy.events[event.seq - 1]!, bad));
    }
  }
  reject(db, work, copy => { copy.recovery = "검증이 끝나 지급했습니다."; });
});

test("08-1 재검토 7 | 단독 실패 후 검토만 재시도하며 조율 이력의 오류와 재시도 대상을 대조한다", async t => {
  const { db, room, work } = await run(t, { scenario: "failure" });
  assert.equal(work.status, "failed");
  const retried = room.retry(work).current!;
  assert.equal(retried.status, "running");
  assert.deepEqual(new SqliteStore(db).latest("project-a"), retried);
  reject(db, retried, copy => Object.assign(copy.events.at(-1)!, { summary: "두 초안을 다시 전달했습니다." }));
  reject(db, retried, copy => Object.assign(copy.events.find(e => e.kind === "error")!, { summary: "검증 완료" }));
});

test("08-1 재검토 7 | 실패한 검토의 최신 시도와 오류 단계를 다시 연 뒤에도 확인한다", async t => {
  const { db, work } = await run(t, { scenario: "failure" });
  const { reviewer } = work.task;
  assert.equal(work.providers[reviewer].status, "failed");
  for (const bad of [{ attemptId: randomUUID() }, { error: "미확인 기록" }, { stage: "검토 완료" }]) {
    reject(db, work, copy => Object.assign(copy.providers[reviewer], bad));
  }
});

test("08-1 재검토 7 | 예약 전 인증 실패의 사유를 일반 상태나 승인 완료로 바꿀 수 없다", async t => {
  const { db, work } = await run(t, { scenario: "auth" });
  assert.equal(work.calls, 0);
  reject(db, work, copy => Object.assign(copy.events[0]!, {
    kind: "status", source: "system", summary: "모의 자동 조율 · 인증 승인 완료",
  }));
  reject(db, work, copy => Object.assign(copy.events[0]!, { summary: "모의 자동 조율 · 인증 성공" }));
});

test("08-1 재검토 7 | 공유 거절과 사용자 판단 보류의 취소 문구를 승인·지급 완료로 바꾸지 못한다", async t => {
  for (const scenario of ["approval", "wrong"] as const) {
    const { db, room, work } = await run(t, { scenario });
    const cancelled = (scenario === "approval" ? room.resolve({ ...work, approved: false })
      : room.choose({ ...work, choice: "cancel" })).current!;
    assert.equal(cancelled.status, "cancelled");
    assert.deepEqual(new SqliteStore(db).latest("project-a"), cancelled);
    reject(db, cancelled, copy => Object.assign(copy.events.at(-1)!, { summary: "모든 자료를 승인하고 지급했습니다." }));
  }
});
