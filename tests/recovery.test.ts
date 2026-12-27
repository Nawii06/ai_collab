import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

function input(fields: Partial<CreateInput>): CreateInput {
  return {
    requestId: randomUUID(), request: "합성 자료 점검", assignment: "auto", writer: "codex",
    workflow: "review", scenario: "normal", projectId: "project-a", ...fields,
  };
}

// 메모리 DB 연결만 시험 종료까지 유지한다. 재시작마다 세션과 저장소를 모두 새로 만든다.
function setup(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  function open() {
    const store = new SqliteStore(db);
    t.mock.method(store, "close", () => {});
    return new Session(() => {}, 2, store);
  }
  let room = open();
  t.after(() => {
    room.dispose();
    if (db.isOpen) db.close();
  });
  return {
    db, get room() { return room; },
    restart() {
      room.dispose();
      room = open();
      return room.snapshot().current!;
    },
  };
}

async function until(room: Session, done: (work: RoomTask) => boolean) {
  for (let i = 0; i < 100; i++) {
    const work = room.snapshot().current;
    if (work && done(work)) return work;
    await delay(2);
  }
  assert.fail("예상한 모의 복구 상태에 이르지 못했습니다.");
}

test("T04-C | 판단 대기를 복원하고 새 선택과 추가 지시에 기존 응답만 사용한다", async t => {
  const app = setup(t);
  const calls = t.mock.method(MockProcess.prototype, "run");
  const request = input({ subject: "uncertain" });
  app.room.create(request);
  const before = await until(app.room, w => w.status === "waiting_approval");
  assert.equal(before.pending, "decision");
  assert.equal(before.calls, 2);
  const paused = app.restart();
  assert.equal(paused.status, "paused");
  assert.notEqual(paused.attemptId, before.attemptId);
  assert.throws(() => app.room.resume(before));
  const waiting = app.room.resume(paused).current!;
  assert.equal(waiting.pending, "decision");
  assert.throws(() => app.room.resolve({ ...waiting, approved: true }));
  assert.throws(() => app.room.choose({ ...before, choice: "original" }));
  assert.throws(() => app.room.choose({ ...waiting, choice: "verified" }));
  assert.deepEqual(app.room.snapshot().current, waiting);
  const done = app.room.choose({ ...waiting, choice: "extension" }).current!;
  assert.equal(done.status, "completed");
  assert.match(done.notice!.title, /3월 19일/);
  assert.match(done.notice!.body, /3월 19일/);
  const short = app.room.changeFormat({ ...done, format: "summary" });
  assert.equal(short.current?.format, "summary");
  assert.deepEqual(short.current?.notice, done.notice);
  assert.deepEqual(short.current?.turns, before.turns);
  assert.deepEqual(app.room.changeFormat({ ...done, format: "summary" }), short);
  assert.deepEqual(app.restart(), short.current);
  const restored = app.room.snapshot();
  assert.deepEqual(app.room.create(request), restored);
  assert.equal(restored.history.length, 1);
  assert.equal(calls.mock.callCount(), 2);
});

test("T04-C | 프로젝트 전환 중 늦은 응답은 폐기하고 다시 승인하면 미완료 쪽만 실행한다", async t => {
  const app = setup(t);
  const request = input({ scenario: "approval", workflow: "parallel" });
  const run = MockProcess.prototype.run;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  t.after(release);
  const calls = t.mock.method(MockProcess.prototype, "run", async function (
    this: MockProcess, ...[command, signal, output]: Parameters<MockProcess["run"]>
  ) {
    if (command.provider === "claude") {
      await held;
      return run.call(this, command, new AbortController().signal, output);
    }
    return run.call(this, command, signal, output);
  });
  const approved = app.room.create(request).current!;
  app.room.resolve({ ...approved, approved: true });
  const partial = await until(app.room, w => w.turns.length === 1);
  assert.equal(partial.calls, 2);
  assert.equal(partial.providers.codex.status, "completed");
  const empty = app.room.selectProject("project-b");
  assert.deepEqual(empty.history, []);
  assert.equal(empty.current, null);
  assert.throws(() => app.room.create(request));
  const b = app.room.create({ ...request, projectId: "project-b" });
  release();
  await delay(10);
  assert.deepEqual(app.room.snapshot(), b);
  assert.equal(app.restart().taskId, b.current?.taskId);
  assert.equal(app.room.snapshot().projectId, "project-b");
  const back = app.room.selectProject("project-a");
  const paused = back.current!;
  assert.equal(paused.status, "paused");
  assert.equal(paused.pending, "share");
  assert.match(paused.recovery!, /만료/);
  assert.equal(paused.calls, 2);
  assert.deepEqual(paused.turns, partial.turns);
  assert.deepEqual(back.history, [paused]);
  assert.deepEqual(app.room.create(request), back);
  assert.throws(() => app.room.resume(partial));
  const fresh = app.room.resume(paused).current!;
  assert.equal(fresh.status, "waiting_approval");
  assert.throws(() => app.room.resolve({ ...approved, approved: true }));
  assert.throws(() => app.room.resolve({ ...b.current!, approved: true }));
  assert.equal(calls.mock.callCount(), 2);
  app.room.resolve({ ...fresh, approved: true });
  const done = await until(app.room, w => w.status === "completed");
  assert.equal(done.calls, 3);
  assert.deepEqual(done.providers.codex, partial.providers.codex);
  assert.equal(done.result?.amount, 18_000_000);
  assert.deepEqual(calls.mock.calls.map(c => c.arguments[0].provider), ["codex", "claude", "claude"]);
});

test("T04-C | 조율 상한에 도달한 이견은 재시작 후에도 자동으로 재요청하지 않는다", async t => {
  const app = setup(t);
  const calls = t.mock.method(MockProcess.prototype, "run");
  app.room.create(input({ workflow: "debate", scenario: "conflict" }));
  const pending = await until(app.room, w => w.status === "waiting_approval");
  assert.equal(pending.rounds, 2);
  assert.equal(pending.calls, 6);
  const paused = app.restart();
  const choice = app.room.resume(paused).current!;
  assert.equal(choice.rounds, 2);
  assert.equal(choice.calls, 6);
  assert.throws(() => app.room.choose({ ...choice, choice: "extension" }));
  const done = app.room.choose({ ...choice, choice: "verified" }).current!;
  assert.equal(done.status, "completed");
  assert.deepEqual(done.turns, pending.turns);
  assert.equal(calls.mock.callCount(), 6);
});

test("T04-C | 실패한 검토를 여러 차례 복원해도 이전 시도까지 합쳐 6건에서 멈춘다", async t => {
  const app = setup(t);
  const run = MockProcess.prototype.run;
  const calls = t.mock.method(MockProcess.prototype, "run", async function (
    this: MockProcess, ...args: Parameters<MockProcess["run"]>
  ) {
    return args[0].provider === "claude" ? 1 : run.apply(this, args);
  });
  app.room.create(input({ scenario: "failure" }));
  for (let count = 2; count <= 6; count++) {
    const failed = await until(app.room, w => w.status === "failed");
    assert.equal(failed.calls, count);
    assert.equal(failed.turns.length, 1);
    assert.deepEqual(app.restart(), failed);
    if (count < 6) {
      app.room.retry(failed);
      assert.throws(() => app.room.cancel(failed));
    } else {
      assert.throws(() => app.room.retry(failed));
    }
  }
  assert.equal(calls.mock.callCount(), 6);
  assert.equal(calls.mock.calls.filter(c => c.arguments[0].provider === "codex").length, 1);
});

test("T04-C | 호출 수 저장 실패 시 실행 전에 멈추고 복구 시 마지막 커밋만 불러온다", async t => {
  const app = setup(t);
  const calls = t.mock.method(MockProcess.prototype, "run");
  app.db.exec("CREATE TRIGGER fail_write BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
  const initial = app.room.create(input({})).current!;
  const failed = await until(app.room, w => w.status === "failed");
  assert.match(failed.error!, /저장/);
  assert.equal(failed.calls, 0);
  assert.throws(() => app.room.create(input({})));
  assert.throws(() => app.room.selectProject("project-b"));
  app.db.exec("DROP TRIGGER fail_write");
  const restored = app.restart();
  assert.equal(restored.taskId, initial.taskId);
  assert.equal(restored.status, "paused");
  assert.equal(restored.calls, 0);
  await delay(10);
  assert.equal(calls.mock.callCount(), 0);
});

test("T04-C | 새 요청 최초 저장 오류는 직전 완료 결과와 기록을 바꾸지 않는다", async t => {
  const app = setup(t);
  app.room.create(input({ workflow: "parallel" }));
  const completed = await until(app.room, w => w.status === "completed");
  app.db.exec("CREATE TRIGGER fail_new BEFORE INSERT ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
  assert.throws(() => app.room.create(input({})), /저장/);
  const stopped = app.room.snapshot();
  assert.deepEqual(stopped.current, completed);
  assert.match(stopped.storageError!, /저장/);
  assert.doesNotMatch(stopped.storageError!, /합성 오류/);
  assert.deepEqual(app.restart(), completed);
  assert.deepEqual(app.room.snapshot().history, [completed]);
});

for (const action of ["취소", "일시정지", "프로젝트 전환"] as const) {
  test("T04-C | " + action + " 기록에 한 번만 실패해도 예약한 실행을 중지한다", async t => {
    const app = setup(t);
    const calls = t.mock.method(MockProcess.prototype, "run");
    const initial = app.room.create(input({})).current!;
    app.db.exec("CREATE TRIGGER fail_stop BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
    assert.throws(() => {
      if (action === "취소") return app.room.cancel(initial);
      if (action === "일시정지") return app.room.pause(initial);
      return app.room.selectProject("project-b");
    });
    app.db.exec("DROP TRIGGER fail_stop");
    await delay(20);
    assert.equal(calls.mock.callCount(), 0);
    assert.throws(() => app.room.create(input({})));
    assert.equal(app.restart().status, "paused");
  });
}
