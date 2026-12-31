import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { defaultSharing } from "../src/core/collaboration.ts";
import { accept, begin, expiredApproval, pauseWork, prepare, ResponseClockError, resumeWork } from "../src/core/room-state.ts";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { readWork } from "../src/storage/ledger.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

const project = "project-a";
function sample(scenario: CreateInput["scenario"] = "normal"): CreateInput {
  const sharing = defaultSharing("budget");
  sharing.claude.minutes = 1;
  return { sharing, requestId: randomUUID(), request: "합성 검산", assignment: "auto",
    writer: "codex", workflow: "cross", scenario };
}

function setup(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => { if (db.isOpen) db.close(); });
  return { db, store };
}

function restored(work: RoomTask) {
  return readWork({ snapshot: JSON.stringify(work), project_id: project, task_id: work.taskId, request_id: work.requestId });
}

function reject(db: DatabaseSync, work: RoomTask, alter: (copy: RoomTask) => void) {
  const bad = structuredClone(work);
  alter(bad);
  assert.notDeepEqual(bad, work);
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ?").run(JSON.stringify(bad), work.taskId);
    assert.throws(() => new SqliteStore(db), /작업 기록/);
  } finally { db.exec("ROLLBACK"); }
  assert.deepEqual(new SqliteStore(db).latest(project), work);
}

for (const [phase, expected] of [["revision", "수정 실패"], ["recheck", "재검토 실패"]] as const) {
  test("BUG-066 | " + phase + " 단독 종료 실패의 실제 단계와 최상위·제공자·사건·복원 표시 일치", async t => {
    const { db, store } = setup(t);
    const room = new Session(() => {}, 1, store);
    const original = MockProcess.prototype.run;
    const driver = t.mock.method(MockProcess.prototype, "run", async function(this: MockProcess, ...args: Parameters<typeof original>) {
      if (JSON.parse(args[0].input).phase === phase) return 1;
      return original.apply(this, args);
    });
    room.create(sample());
    for (let i = 0; i < 200 && room.snapshot().current?.status === "running"; i++) await delay(5);
    const work = room.snapshot().current!;
    assert.equal(room.snapshot().storageError, undefined);
    assert.equal(work.status, "failed");
    assert.equal(driver.mock.callCount(), phase === "revision" ? 3 : 4);
    const latest = work.attempts.at(-1)!;
    const state = work.providers[latest.provider];
    assert.equal(latest.phase, phase);
    assert.equal(state.stage, expected);
    assert.ok(work.error?.includes(expected));
    assert.equal(state.error, work.error);
    assert.equal(work.events.at(-1)?.summary, state.error);
    assert.deepEqual(new SqliteStore(db).latest(project), work);
    reject(db, work, copy => { copy.providers[latest.provider].stage = latest.role === "writer" ? "초안 작성 실패" : "검토 실패"; });
    room.dispose();
  });
}

for (const step of ["접수", "승인 대기", "역할 대기", "예약 전 정지", "예약 후 정지", "재개 직후"] as const) {
  test("BUG-066 | " + step + " · 제공자 상태와 표시 문구를 임의로 바꾼 저장본 거부", t => {
    const { db, store } = setup(t);
    const work = begin(sample(step === "승인 대기" ? "approval" : step === "역할 대기" ? "permission" : "normal"), project);
    store.save(work);
    if (step === "예약 후 정지" || step === "재개 직후") {
      prepare(work);
      store.save(work);
    }
    if (step.endsWith("정지") || step === "재개 직후") {
      pauseWork(work, false);
      store.save(work);
    }
    if (step === "재개 직후") {
      resumeWork(work);
      store.save(work);
    }
    for (const key of ["codex", "claude"] as const) {
      reject(db, work, copy => { copy.providers[key].stage = "위조된 검증 완료"; });
      reject(db, work, copy => { copy.providers[key].status = work.status === "running" ? "paused" : "running"; });
      if (work.attempts.length) reject(db, work, copy => { copy.providers[key].attemptId = randomUUID(); });
    }
  });
}

for (const phase of ["revision", "recheck"] as const) {
  test("BUG-065 | " + phase + " 예약과 응답을 함께 이동해 누적 1분을 넘기면 복원 거부", async t => {
    const { db, store } = setup(t);
    const work = begin(sample(), project);
    store.save(work);
    while (work.status === "running") {
      const jobs = prepare(work);
      store.save(work);
      if (jobs.length) store.arm(work);
      for (const job of jobs) {
        store.checkStart(work, job.attemptId!, true);
        accept(work, job, await mockAnswer(job, false, new AbortController().signal, 0));
        store.save(work);
      }
    }
    assert.equal(work.status, "completed");
    reject(db, work, copy => {
      const first = copy.attempts.find(a => a.phase === phase)!;
      const index = copy.events.findIndex(e => e.attemptId === first.attemptId);
      assert.ok(index > 0);
      for (const e of copy.events.slice(index)) if (e.tick !== undefined) Object.assign(e, { tick: e.tick + 61_000 });
    });
  });
}

test("BUG-066 | 재개 사건 없이 정지한 작업과 양쪽 표시를 모두 진행 중으로 바꾼 저장본 거부", () => {
  const work = begin(sample(), project);
  prepare(work);
  pauseWork(work, false);
  assert.deepEqual(restored(work), work);
  work.status = "running";
  delete work.recovery;
  for (const state of Object.values(work.providers)) state.status = "running";
  assert.throws(() => restored(work), /작업 기록/);
});

test("BUG-066 | 승인 대기를 작업과 양쪽에서 판단 대기로 바꾸거나 미실행 제공자에 제어 ID를 붙인 기록 거부", () => {
  const work = begin(sample("approval"), project);
  const wrong = structuredClone(work);
  wrong.status = "waiting_decision";
  for (const state of Object.values(wrong.providers)) state.status = "waiting_decision";
  assert.throws(() => restored(wrong), /작업 기록/);
  work.providers.claude.attemptId = work.attemptId;
  assert.throws(() => restored(work), /작업 기록/);
});

test("BUG-065 | 재승인 시계 표본 유실과 이전 프로세스 원점으로의 변조를 구분해 거절한다", t => {
  let tick = 150_000;
  t.mock.method(performance, "now", () => tick);
  const work = begin(sample(), project);
  pauseWork(work, true);
  tick = 5;
  resumeWork(work, expiredApproval(work));
  prepare(work);
  assert.deepEqual(restored(work), work);
  const renewal = work.events.find(e => e.renewal && e.renewal !== "expired")!;
  Object.assign(renewal, { tick: 150_000 });
  assert.throws(() => restored(work), /작업 기록/);
  Reflect.deleteProperty(renewal, "tick");
  assert.throws(() => restored(work), /작업 기록/);
});

test("BUG-065 | 첫 예약 전 대기도 최초 승인부터 합산하고 저장본의 확정 기준 삭제·변조를 거절한다", t => {
  const wall = Date.now();
  let tick = 20;
  t.mock.method(Date, "now", () => wall);
  t.mock.method(performance, "now", () => tick);
  const work = begin(sample(), project);
  tick += 60_000;
  assert.throws(() => prepare(work), (e: unknown) => e instanceof ResponseClockError && !e.reversed);
  assert.equal(work.calls, 0);
  tick--;
  prepare(work);
  assert.deepEqual(restored(work), work);
  for (const value of [undefined, 0, 21, -1, null]) {
    const copy = structuredClone(work);
    Object.assign(copy.grant!, { issuedTick: value });
    assert.throws(() => restored(copy), /작업 기록/);
  }
  const late = structuredClone(work);
  for (const e of late.events) if (e.tick !== undefined) Object.assign(e, { tick: e.tick + 1 });
  assert.throws(() => restored(late), /작업 기록/);
});

for (const restarted of [false, true]) {
  test("BUG-065 | " + (restarted ? "재기동 후 재승인" : "통상 재개") + " 시에도 이전 단조 소비량과 이후 대기를 합산한다", async t => {
    const wall = Date.now();
    let tick = 100;
    t.mock.method(Date, "now", () => wall);
    t.mock.method(performance, "now", () => tick);
    const work = begin(sample(), project);
    const jobs = prepare(work);
    tick += 40_000;
    for (const job of jobs) accept(work, job, await mockAnswer(job, false, new AbortController().signal, 0));
    pauseWork(work, restarted);
    if (restarted) tick = 5;
    resumeWork(work, expiredApproval(work));
    assert.deepEqual(restored(work), work);
    tick += 10_000;
    const [revision] = prepare(work);
    assert.equal(revision?.phase, "revision");
    const answer = await mockAnswer(revision!, false, new AbortController().signal, 0);
    const before = structuredClone(work);
    tick += 10_000;
    assert.throws(() => accept(work, revision!, answer), (e: unknown) => e instanceof ResponseClockError && !e.reversed);
    assert.deepEqual(work, before);
    tick--;
    accept(work, revision!, answer);
    assert.deepEqual(restored(work), work);
    tick++;
    assert.throws(() => prepare(work), (e: unknown) => e instanceof ResponseClockError && !e.reversed);
  });
}
