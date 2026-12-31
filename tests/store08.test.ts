import assert from "node:assert/strict";
import { approvedSharing } from "./sharing-fixture.ts";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import { accept, approveSharing, begin, choose, pauseWork, prepare, record, resumeWork } from "../src/core/room-state.ts";
import { Session } from "../src/main/session.ts";
import { markUncertain, startStopping } from "../src/core/room-state.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

const project = "project-a";
function task(options: Partial<CreateInput> = {}) {
  return begin({
    ...approvedSharing(options),
    requestId: randomUUID(), projectId: project, request: "합성 자료 검토", assignment: "auto",
    writer: "codex", workflow: "cross", maxRounds: 2, scenario: "normal", ...options,
  }, project);
}

test("08-1 재검토 7 | 최초 응답 확정 직전에도 양방향 중 짧은 승인 기한과 시각 역전을 확인한다", async t => {
  const { sharing } = approvedSharing();
  sharing!.claude.minutes = 1;
  const issued = Date.now();
  let now = issued;
  t.mock.method(Date, "now", () => now);
  const work = task({ sharing: sharing! });
  now += 1_000;
  const [job] = prepare(work);
  const reply = await mockAnswer(job!, false, new AbortController().signal, 1);
  const before = structuredClone(work);
  for (const offset of [60_000, 999]) {
    now = issued + offset;
    assert.throws(() => accept(work, job!, reply));
    assert.deepEqual(work, before);
  }
});

test("08-1 재검토 8 | 중단 대기와 종료 미확정의 공급자 표시 단계 위조 거부", t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  const work = task();
  store.save(work);
  prepare(work);
  store.save(work);
  for (const change of [() => startStopping(work, "cancel"), () => markUncertain(work)]) {
    change();
    store.save(work);
    const altered = structuredClone(work);
    altered.providers.codex.stage = "검증 완료";
    db.exec("BEGIN");
    try {
      db.prepare("UPDATE tasks SET snapshot=? WHERE task_id=?").run(JSON.stringify(altered), work.taskId);
      assert.throws(() => new SqliteStore(db), /작업 기록/);
    } finally {
      db.exec("ROLLBACK");
    }
  }
});

// 초기 응답을 예약 역순으로 넣어도 제공자·역할·선행 시도 연결로 복구해야 한다.
async function step(store: SqliteStore, work: RoomTask) {
  const jobs = prepare(work);
  store.save(work);
  if (jobs.length) store.arm(work);
  for (const job of jobs.reverse()) {
    store.checkStart(work, job.attemptId!, true);
    accept(work, job, await mockAnswer(job, false, new AbortController().signal, 1));
    store.save(work);
  }
}

async function finish(store: SqliteStore, work: RoomTask, expected: "completed" | "waiting_decision" = "completed") {
  store.save(work);
  for (let i = 0; i <= work.maxAttempts && work.status === "running"; i++) await step(store, work);
  assert.equal(work.status, expected);
}

test("08-1 대역 | 예산·공지의 역순 도착, 양방향 전달과 검산을 SQLite에서 다시 확인한다", async t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  for (const work of [task(), task({ subject: "notice", assignment: "manual", writer: "claude" })]) {
    await finish(store, work);
    const restored = new SqliteStore(db).latest(project)!;
    assert.deepEqual(restored, work);
    assert.deepEqual(restored.automation, { version: 1 });
    const [review, draft, revision, recheck] = restored.turns;
    assert.equal(restored.calls, 4);
    assert.equal(restored.rounds, 1);
    assert.equal(review!.provider, restored.task.reviewer);
    assert.equal(draft!.provider, restored.task.writer);
    assert.equal(revision!.replyTo, review!.attemptId);
    assert.equal(recheck!.replyTo, revision!.attemptId);
    assert.deepEqual(restored.turns.map(turn => turn.exchange?.action), [undefined, undefined, "adopt", "confirm"]);
    assert.equal(restored.events.filter(e => e.source === "user").length, 0);
    if (work.subject === "notice") assert.match(restored.notice!.body, /3월 19일/);
    else assert.deepEqual(restored.result, { eligible: 9, amount: 18_000_000, reduction: 2_000_000 });
  }
});

test("08-1 대역 | 동일 오답·두 회 이견의 검증 보류를 복구하고 선택 없는 합의로 바꾸지 않는다", async t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  for (const scenario of ["wrong", "conflict"] as const) {
    const work = task({ scenario });
    await finish(store, work, "waiting_decision");
    const reopened = new SqliteStore(db);
    const waiting = reopened.latest(project)!;
    assert.equal(waiting.calls, scenario === "wrong" ? 2 : 6);
    assert.ok(waiting.turns.slice(2).every(turn => turn.exchange?.action === "dispute"));
    assert.equal(waiting.result, undefined);
    choose(waiting, "verified");
    assert.match(waiting.verification!, /미합의/);
    const forged = structuredClone(waiting);
    const decision = forged.events.find(e => e.source === "user" && e.kind === "decision")!;
    Object.assign(decision, { source: "system" });
    assert.throws(() => reopened.save(forged));
    reopened.save(waiting);
    assert.deepEqual(new SqliteStore(db).latest(project), waiting);
  }
});

test("08-1 대역 | 저장본의 자동 표식·공유 항목·근거·반영·결과·단계·순서 위조를 재개 전에 차단한다", async t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  const work = task();
  await finish(store, work);
  const corruptions: Record<string, (copy: RoomTask) => void> = {
    downgrade: copy => { delete copy.automation; },
    version: copy => Object.assign(copy.automation!, { version: 2 }),
    grant: copy => Object.assign(copy.automation!, { approved: true }),
    attempt: copy => Object.assign(copy.attempts[2]!, { approved: true }),
    provider: copy => Object.assign(copy.providers.claude, { token: "합성" }),
    event: copy => Object.assign(copy.events[1]!, { raw: "합성" }),
    missing: copy => { delete copy.turns[2]!.exchange; },
    extra: copy => Object.assign(copy.turns[3]!.exchange!, { marker: "합성" }),
    first: copy => { copy.turns[0]!.exchange = copy.turns[2]!.exchange!; },
    field: copy => copy.turns[3]!.exchange!.fields.push("요청 원문"),
    basis: copy => { copy.turns[2]!.exchange!.basis = "별도 기준"; },
    action: copy => { copy.turns[3]!.exchange!.action = "adopt"; },
    reply: copy => { copy.turns[3]!.replyTo = copy.turns[0]!.attemptId!; },
    revision: copy => { copy.turns[2]!.revision = 2; },
    result: copy => Object.assign(copy.result!, { amount: 20_000_000 }),
    order: copy => { copy.turns = [copy.turns[1]!, copy.turns[0]!, ...copy.turns.slice(2)]; },
    reservation: copy => Object.assign(copy.events.find(e => e.kind === "status" &&
      e.attemptId === copy.turns[2]!.attemptId)!, { summary: "다른 전달 내용" }),
  };
  for (const [name, corrupt] of Object.entries(corruptions)) {
    const copy = structuredClone(work);
    corrupt(copy);
    db.exec("BEGIN");
    try {
      db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ?").run(JSON.stringify(copy), work.taskId);
      assert.throws(() => new SqliteStore(db), /작업 기록/, name);
    } finally {
      db.exec("ROLLBACK");
    }
  }
  assert.deepEqual(new SqliteStore(db).latest(project), work);
});

test("08-1 대역 | 수정 예약 중 재시작은 확정분 유지·승인 만료·재전송 0건, 취소 후 지연 성공 거절", async t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  const work = task({ scenario: "approval" });
  store.save(work);
  approveSharing(work, true);
  store.save(work);
  await step(store, work);
  const [revision] = prepare(work);
  store.save(work);
  const late = structuredClone(work);
  accept(late, revision!, await mockAnswer(revision!, false, new AbortController().signal, 1));
  const session = new Session(() => {}, 1, new SqliteStore(db));
  t.after(() => session.dispose());
  const paused = session.snapshot().current!;
  assert.equal(paused.status, "paused");
  assert.notEqual(paused.attemptId, work.attemptId);
  assert.deepEqual(paused.turns, work.turns);
  assert.deepEqual(paused.attempts.map(a => a.status), ["succeeded", "succeeded", "interrupted"]);
  assert.throws(() => store.save(late));
  assert.throws(() => session.resume(work));
  assert.throws(() => session.resume(paused), /재승인/);
  const waiting = session.resume({ ...paused, reapproval: session.snapshot().reapproval! }).current!;
  assert.equal(waiting.status, "waiting_approval");
  assert.throws(() => session.resolve({ taskId: work.taskId, attemptId: work.attemptId, approved: true }));
  const forged = structuredClone(waiting);
  delete forged.pending;
  delete forged.question;
  forged.status = "running";
  record(forged, "user", "status", "승인 없이 재개");
  assert.throws(() => store.save(forged));
  await delay(15);
  assert.deepEqual(store.latest(project), waiting);
  session.resolve({ taskId: waiting.taskId, attemptId: waiting.attemptId, approved: false });
  assert.throws(() => store.save(late));
  const cancelled = new SqliteStore(db).latest(project)!;
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.calls, 3);
  assert.deepEqual(cancelled.turns, work.turns);
});

test("08-1 대역 | 새 승인을 받은 뒤에도 중단된 수정 시도와 이전 티켓의 승인을 재사용하지 않는다", async t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  const work = task({ scenario: "approval", subject: "budgetB" });
  store.save(work);
  approveSharing(work, true);
  store.save(work);
  await step(store, work);
  const [interrupted] = prepare(work);
  store.save(work);
  const oldTicket = work.attemptId;
  pauseWork(work, true);
  store.save(work);
  assert.throws(() => resumeWork(work), /재승인/);
  resumeWork(work, work.events.at(-1)!.eventId);
  store.save(work);
  approveSharing(work, true);
  const stale = structuredClone(work);
  Object.assign(stale.events.at(-1)!, { attemptId: oldTicket });
  assert.throws(() => store.save(stale));
  const forged = structuredClone(work);
  Object.assign(forged.events.at(-1)!, { summary: "다른 자료까지 허용" });
  assert.throws(() => store.save(forged));
  await finish(store, work);
  const restored = new SqliteStore(db).latest(project)!;
  assert.equal(restored.calls, 5);
  assert.equal(restored.attempts[2]!.status, "interrupted");
  assert.notEqual(restored.turns[2]!.attemptId, interrupted!.attemptId);
  assert.equal(restored.turns[2]!.replyTo, interrupted!.replyTo);
  assert.equal(restored.turns[2]!.exchange?.action, "adopt");
  assert.equal(restored.result!.amount, 1_500_000);
});

test("08-1 대역 | 자격 상실·종료 미확정은 재시작 후 재개와 재시도를 막는다", async t => {
  for (const state of ["uncertain", "cancelled"] as const) {
    const db = new DatabaseSync(":memory:");
    const store = new SqliteStore(db);
    const work = task({ scenario: state === "cancelled" ? "expired" : "normal" });
    store.save(work);
    prepare(work);
    store.save(work);
    work.error = "모의 자격 상실";
    startStopping(work, "risk");
    store.save(work);
    const paused = structuredClone(work);
    delete paused.error;
    assert.throws(() => pauseWork(paused, true), /자격 상실/);
    assert.throws(() => store.save(paused));
    if (state === "uncertain") {
      markUncertain(work);
      store.save(work);
    }
    const session = new Session(() => {}, 1, new SqliteStore(db));
    t.after(() => session.dispose());
    const stopped = session.snapshot().current!;
    assert.equal(stopped.status, state);
    assert.equal(stopped.error, work.error);
    assert.equal(stopped.events.filter(e => e.source === "system" && e.kind === "error").length, 1);
    assert.equal(stopped.calls, 2);
    assert.ok(stopped.attempts.every(a => a.status === (state === "uncertain" ? "uncertain" : "interrupted")));
    assert.throws(() => session.resume(stopped));
    assert.throws(() => session.retry(stopped));
    const forged = structuredClone(stopped);
    forged.status = "running";
    record(forged, "user", "status", "강제 재개");
    assert.throws(() => store.save(forged));
    await delay(15);
    assert.deepEqual(session.snapshot().current, stopped);
    assert.deepEqual(store.latest(project), stopped);
  }
});

test("08-1 대역 | 초기 병렬 겹침은 첫 두 시도 성공 시점에만 추가하고 변경·삭제·소급할 수 없다", async t => {
  const store = new SqliteStore(":memory:");
  t.after(() => store.close());
  let tick = 0;
  t.mock.method(performance, "now", () => tick);
  for (const overlapMs of [1.25, undefined]) {
    tick = 0;
    const work = task({ workflow: "parallel" });
    store.save(work);
    const jobs = prepare(work);
    store.save(work);
    store.arm(work);
    for (const job of jobs) {
      store.checkStart(work, job.attemptId!, true);
      tick = 5 + work.turns.length;
      accept(work, job, await mockAnswer(job, false, new AbortController().signal, 1));
      const invalid = work.turns.length === 1 ? [1] : [0, -1, Infinity, NaN];
      for (const value of invalid) {
        assert.throws(() => store.save({ ...work, automation: { version: 1, overlapMs: value } }));
      }
      if (work.turns.length === 2 && overlapMs !== undefined) {
        assert.throws(() => store.save({ ...work, automation: { version: 1, overlapMs } }));
        work.automation = { version: 1, overlapMs, intervals: {
          codex: { attemptId: work.providers.codex.attemptId, start: 1, end: 3.25 },
          claude: { attemptId: work.providers.claude.attemptId, start: 2, end: 4 },
        } };
      }
      store.save(work);
    }
    prepare(work);
    assert.throws(() => store.save({ ...work, automation: { version: 1, overlapMs: 2.5 } }));
    if (overlapMs !== undefined) assert.throws(() => store.save({ ...work, automation: { version: 1 } }));
    store.save(work);
    assert.equal(store.latest(project)?.automation?.overlapMs, overlapMs);
  }
});

test("08-1 대역 | 자동 표식 없는 v4 교차 검토는 조회를 유지하고 자동 인수로 승격하지 않는다", async t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  const old = task();
  await finish(store, old);
  // 당시 완료된 DB를 구성한다. 현행 예약기에 구형 작업을 통과시키지 않는다.
  delete old.automation;
  delete old.grant;
  old.events = old.events.map(({ grantId, ...e }) => ({ ...e, summary: e.summary.replace(/^모의 자동 조율 · /, "") }));
  for (const turn of old.turns) delete turn.exchange;
  db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ?").run(JSON.stringify(old), old.taskId);
  const reopened = new SqliteStore(db);
  assert.deepEqual(reopened.latest(project), old);
  assert.ok(old.turns.every(turn => !turn.exchange));
  assert.throws(() => reopened.save({ ...old, automation: { version: 1 } }));
  await finish(reopened, task());
  assert.deepEqual(reopened.history(project).map(work => work.automation?.version), [1, undefined]);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 4);
});
