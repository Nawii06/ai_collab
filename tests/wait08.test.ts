import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { defaultSharing } from "../src/core/collaboration.ts";
import { begin, clockRisk, expiredApproval, grantId, pauseWork, prepare, resumeWork } from "../src/core/room-state.ts";
import type { CreateInput, Project } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

const a = "project-a", b = "project-b";
function input(projectId: Project = a): CreateInput {
  const sharing = defaultSharing("budget");
  sharing.claude.minutes = 1;
  return { projectId, sharing, requestId: randomUUID(), request: "합성 대기 시간", assignment: "auto",
    writer: "codex", workflow: "cross", scenario: "normal" };
}

function setup(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  const sessions: Session[] = [];
  t.after(() => {
    for (const room of sessions) room.dispose();
    db.close();
  });
  function open() {
    const store = new SqliteStore(db);
    t.mock.method(store, "close", () => {});
    const room = new Session(() => {}, 1, store);
    sessions.push(room);
    return room;
  }
  return { db, open, store: new SqliteStore(db) };
}

for (const scenario of ["만료 후 시각 복원", "기한 전 시각 역전", "단조 대기 누적", "비활성 작업의 단조 대기"] as const) {
  test("BUG-082 | 재승인 없이 반복 기동 · " + scenario, async t => {
    const start = Date.now();
    let wall = start, tick = 100;
    t.mock.method(Date, "now", () => wall);
    t.mock.method(performance, "now", () => tick);
    const { open, store } = setup(t);
    const work = begin(input(), a);
    store.save(work);
    wall += 40_000;
    tick += 40_000;
    pauseWork(work, true);
    store.save(work);
    if (scenario === "비활성 작업의 단조 대기") store.select(b);
    const launch = t.mock.method(MockProcess.prototype, "run");
    const reverse = scenario.includes("시각");
    const expired = scenario === "만료 후 시각 복원";
    for (let i = 0; i < 2; i++) {
      tick = 5;
      wall = start + (expired ? 61_000 : reverse ? 50_000 : 41_000);
      const room = open();
      if (!reverse) tick += 10_000;
      room.dispose();
    }
    tick = 1;
    if (reverse) wall -= 4_000;
    const after = open();
    const state = after.selectProject(a);
    if (state.current?.status === "paused") {
      after.resume({ ...state.current, reapproval: state.reapproval! });
    }
    await delay(20);
    assert.equal(launch.mock.callCount(), 0);
    const stopped = after.snapshot().current!;
    assert.equal(stopped.stopIntent, "risk");
    assert.match(stopped.error!, reverse && !expired ? /시각 이상/ : /시각 이상|Claude.*유효 시간/);
    assert.deepEqual(store.latest(a), stopped);
    assert.equal(open().snapshot().reapproval, undefined);
  });
}

test("BUG-082 | 창 정리를 생략한 재기동도 이미 관측한 최고 UTC보다 이르면 공통 철회", t => {
  let wall = Date.now();
  t.mock.method(Date, "now", () => wall);
  const { open, store } = setup(t);
  for (const id of [a, b] as const) {
    const work = begin(input(id), id);
    store.save(work);
    pauseWork(work, true);
    store.save(work);
  }
  wall += 50_000;
  assert.ok(open().snapshot().reapproval);
  // 기존 창의 dispose 없이 이미 저장된 DB만 보고 다시 시작한다.
  wall--;
  const again = open();
  assert.equal(again.snapshot().current?.error, clockRisk);
  assert.equal(again.selectProject(b).current?.error, clockRisk);
});

test("BUG-082 | 재기동 전후 UTC·단조 대기를 중복 차감하지 않고 59,999ms까지 재승인 가능", t => {
  const start = Date.now();
  let tick = 0, wall = start;
  t.mock.method(Date, "now", () => wall);
  t.mock.method(performance, "now", () => tick);
  const { open, store } = setup(t);
  const work = begin(input(), a);
  store.save(work);
  wall += 40_000;
  tick += 40_000;
  pauseWork(work, true);
  store.save(work);
  tick = 1;
  wall += 1_000;
  const first = open();
  tick += 7_000;
  wall += 7_000;
  first.dispose();
  wall += 2_000;
  tick = 10;
  const next = open();
  tick += 9_999;
  wall += 9_999;
  assert.equal(wall, start + 59_999);
  const state = next.snapshot();
  const resumed = next.resume({ ...state.current!, reapproval: state.reapproval! }).current!;
  assert.equal(resumed.status, "running");
  assert.equal(resumed.events.findLast(e => e.renewal === expiredApproval(state.current!))?.elapsedMs, 59_999);
  next.pause(resumed);
  next.dispose();
});

test("BUG-082 | 재승인 대기 저장 무시 후 정상 종료도 두 작업을 동결한다", t => {
  let tick = 10;
  t.mock.method(performance, "now", () => tick);
  const { db, open, store } = setup(t);
  for (const id of [a, b] as const) {
    const work = begin(input(id), id);
    store.save(work);
    pauseWork(work, true);
    store.save(work);
  }
  const before = open();
  db.exec("CREATE TRIGGER suppress_wait BEFORE UPDATE ON wait_clock BEGIN SELECT RAISE(IGNORE); END");
  tick += 61_000;
  before.dispose();
  db.exec("DROP TRIGGER suppress_wait");
  tick = 5;
  for (let i = 0; i < 2; i++) {
    const again = open();
    for (const id of [a, b] as const) {
      const restored = again.selectProject(id);
      assert.equal(restored.current?.error, clockRisk);
      assert.equal(restored.reapproval, undefined);
    }
    again.dispose();
  }
});

for (const fault of [
  "DELETE FROM wait_clock WHERE project_id='project-a'",
  "UPDATE wait_clock SET elapsed=elapsed+1 WHERE project_id='project-a'",
  "UPDATE wait_clock SET task_id=NULL,event_id=NULL,wall=NULL,elapsed=NULL WHERE project_id='project-a'",
  "DROP TABLE wait_clock",
]) {
  test("BUG-082 | 대기 시각 증거 유실·변조 차단 · " + fault, t => {
    const { db, open, store } = setup(t);
    const work = begin(input(), a);
    store.save(work);
    pauseWork(work, true);
    store.save(work);
    open().dispose();
    db.exec(fault);
    assert.throws(() => open(), /승인 대기/);
  });
}

for (const reverse of ["UTC", "단조"] as const) {
  test("BUG-083 | 일시정지 사건 한 번만 " + reverse + " 역전하면 두 작업 모두 영구 철회", async t => {
    const { open } = setup(t);
    const base = Date.now();
    let stopping = false, samples = 0;
    const jump = () => !stopping ? 0 : ++samples === 2 ? 50 : 100;
    if (reverse === "UTC") t.mock.method(Date, "now", () => base + jump());
    else t.mock.method(performance, "now", () => 10 + jump());
    const driver = t.mock.method(MockProcess.prototype, "run", async (...[, signal]: Parameters<MockProcess["run"]>) => {
      await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
      return 1;
    });
    const room = open();
    room.create({ ...input(), scenario: "approval" });
    room.selectProject(b);
    const work = room.create(input(b)).current!;
    for (let i = 0; i < 100 && driver.mock.callCount() < 2; i++) await delay(2);
    assert.equal(driver.mock.callCount(), 2);
    stopping = true;
    room.pause(work);
    await delay(15);
    assert.equal(room.snapshot().current?.error, clockRisk);
    room.dispose();
    const again = open();
    assert.equal(again.snapshot().current?.error, clockRisk);
    assert.equal(again.selectProject(a).current?.error, clockRisk);
    assert.equal(driver.mock.callCount(), 2);
  });
}

for (const firstTick of [false, true]) {
  test("BUG-085 | 누적 시간 계약 없는 구형 승인 조회 전용 · 최초 표본 " + firstTick, t => {
    const { db, open, store } = setup(t);
    const work = begin(input(), a);
    store.save(work);
    delete work.grant!.clockVersion;
    if (!firstTick) delete work.grant!.issuedTick;
    Object.assign(work.events[0]!, { grantId: grantId(work, work.grant!) });
    db.prepare("UPDATE tasks SET snapshot=?").run(JSON.stringify(work));
    const runner = t.mock.method(MockProcess.prototype, "run");
    const room = open();
    const { current, reapproval } = room.snapshot();
    assert.equal(current?.taskId, work.taskId);
    assert.equal(reapproval, undefined);
    assert.throws(() => room.resume(current!));
    assert.throws(() => resumeWork(structuredClone(current!), expiredApproval(current!)));
    assert.throws(() => prepare(work));
    assert.equal(runner.mock.callCount(), 0);
    assert.equal(room.cancel(current!).current!.status, "cancelled");
  });
}
