import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { defaultSharing } from "../src/core/collaboration.ts";
import { accept, begin, clockRisk, pauseWork, prepare } from "../src/core/room-state.ts";
import type { CreateInput, Project } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

const a = "project-a", b = "project-b";
function sample(projectId: Project = a): CreateInput {
  const sharing = defaultSharing("budget");
  sharing.claude.minutes = 1;
  return { projectId, sharing, requestId: randomUUID(), request: "합성 합산", assignment: "auto",
    writer: "codex", workflow: "cross", scenario: "normal" };
}

function setup(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  t.after(() => { if (db.isOpen) db.close(); });
  function open() {
    const store = new SqliteStore(db);
    t.mock.method(store, "close", () => {});
    const room = new Session(() => {}, 1, store);
    t.after(() => room.dispose());
    return { store, room };
  }
  return { db, open };
}

async function settled(room: Session) {
  for (let i = 0; i < 200; i++) {
    const { current, storageError } = room.snapshot();
    assert.equal(storageError, undefined);
    if (current && current.status !== "running" && current.status !== "stopping") return current;
    await delay(5);
  }
  assert.fail("종료되지 않은 모의 작업");
}

for (const rollback of ["벽시계", "단조시계"] as const) {
  test("BUG-071 | 자격 검사 뒤 50ms " + rollback + " 역전을 정상 예약 범위 안에서도 감지하고 두 프로젝트 철회", async t => {
    const { open } = setup(t);
    const base = Date.now();
    let armed = false, samples = 0;
    const jump = () => !armed ? 0 : ++samples === 2 ? 50 : 100;
    if (rollback === "벽시계") t.mock.method(Date, "now", () => base + jump());
    else t.mock.method(performance, "now", () => 10 + jump());
    const { room } = open();
    room.create({ ...sample(), scenario: "approval" });
    room.selectProject(b);
    const read = MockProcess.prototype.readModel;
    t.mock.method(MockProcess.prototype, "readModel", async function(this: MockProcess, ...args: Parameters<typeof read>) {
      const reply = await read.apply(this, args);
      armed = true;
      return reply;
    });
    room.create(sample(b));
    const stopped = await settled(room);
    assert.ok(samples >= 2);
    assert.equal(stopped.error, clockRisk);
    assert.equal(stopped.turns.length, 0);
    room.dispose();
    const after = open().room;
    assert.equal(after.snapshot().current?.error, clockRisk);
    assert.equal(after.selectProject(a).current?.error, clockRisk);
  });
}

for (const where of ["재승인 대기", "실행 직전", "정지 직전", "프로젝트 전환", "재승인 뒤 재시작", "재승인 중 UTC 전진"] as const) {
  test("BUG-072 | " + where + "의 시간은 재시작 전 소비와 합산하고 최초 한도에서 새 실행 0건", async t => {
    let wall = Date.now();
    let tick = 100;
    t.mock.method(Date, "now", () => wall);
    t.mock.method(performance, "now", () => tick);
    const { db, open } = setup(t);
    const seed = new SqliteStore(db);
    const work = begin(sample(), a);
    seed.save(work);
    const jobs = prepare(work);
    seed.save(work);
    seed.arm(work);
    for (const job of jobs) seed.checkStart(work, job.attemptId!, true);
    tick += where === "정지 직전" || where === "프로젝트 전환" ? 10_000 : 40_000;
    for (const job of jobs) {
      accept(work, job, await mockAnswer(job, false, new AbortController().signal, 0));
      seed.save(work);
    }
    if (where === "정지 직전") tick += 30_000;
    pauseWork(work, false);
    seed.save(work);
    tick = 5;
    let { room, store } = open();
    if (where === "프로젝트 전환" || where === "재승인 뒤 재시작") {
      const start = room.snapshot();
      if (where === "재승인 뒤 재시작") tick += 10_000;
      const resumed = room.resume({ ...start.current!, reapproval: start.reapproval! });
      assert.equal(resumed.current?.status, "running");
      if (where === "프로젝트 전환") {
        tick += 30_000;
        room.selectProject(b);
        room.selectProject(a);
      } else room.pause(resumed.current!);
      room.dispose();
      tick = 2;
      ({ room, store } = open());
    }
    const launch = t.mock.method(MockProcess.prototype, "run");
    const state = room.snapshot();
    assert.ok(state.reapproval);
    if (where === "실행 직전" || where === "재승인 중 UTC 전진") {
      const arm = store.arm.bind(store);
      t.mock.method(store, "arm", (item: typeof work) => {
        arm(item);
        tick += 200;
      });
      if (where === "재승인 중 UTC 전진") wall += 19_900;
      else tick += 19_900;
    } else tick += where === "재승인 뒤 재시작" ? 10_000 : 20_000;
    room.resume({ ...state.current!, reapproval: state.reapproval });
    const stopped = await settled(room);
    assert.equal(launch.mock.callCount(), 0);
    assert.match(stopped.error ?? "", /Claude.*유효 시간/);
    assert.equal(stopped.stopIntent, "risk");
    assert.equal(stopped.turns.length, 2);
    assert.deepEqual(new SqliteStore(db).latest(a), stopped);
  });
}

test("BUG-071 | 복원 판정과 복구 사건 사이 시각 역전도 재기동 시 영구 철회", t => {
  const { open } = setup(t);
  const { room } = open();
  room.create(sample());
  room.dispose();
  const wall = Date.now() + 100;
  let step = 0;
  t.mock.method(Date, "now", () => ++step === 2 ? wall - 50 : wall);
  const first = open().room;
  assert.equal(first.snapshot().current?.error, clockRisk);
  first.dispose();
  assert.equal(open().room.snapshot().current?.error, clockRisk);
});

for (const stage of ["decision", "result"] as const) {
  for (const jump of ["역전", "기한"] as const) {
    test("BUG-076 | 최종 " + stage + " 사건의 " + jump + " 위반은 원장 복구 거부", async t => {
      const { db, open } = setup(t);
      const { room } = open();
      room.create(sample());
      const done = await settled(room);
      assert.equal(done.status, "completed");
      const event = done.events.findLast(row => row.kind === stage)!;
      const at = jump === "역전" ? Date.parse(done.events[event.seq - 2]!.at) - 1 : done.grant!.issued + 60_000;
      Object.assign(event, { at: new Date(at).toISOString() });
      db.prepare("UPDATE tasks SET snapshot=? WHERE task_id=?").run(JSON.stringify(done), done.taskId);
      assert.throws(() => new SqliteStore(db), /작업 기록/);
    });
  }
}
