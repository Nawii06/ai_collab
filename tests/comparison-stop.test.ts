import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { defaultSharing } from "../src/core/collaboration.ts";
import { comparisonSource } from "../src/core/comparison.ts";
import type { CreateInput, Project } from "../src/core/room.ts";
import { begin, cancelled, prepare, riskMessage, risks, startStopping, unconfirmed } from "../src/core/room-state.ts";
import { Session } from "../src/main/session.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

function input(projectId: Project): CreateInput {
  return { requestId: randomUUID(), projectId, subject: "comparison", request: "합성 판본",
    document: comparisonSource("comparison").binding, assignment: "auto", writer: "codex",
    workflow: "cross", scenario: "normal", sharing: defaultSharing("comparison") };
}

async function paused(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const store = new SqliteStore(db);
  t.mock.method(store, "close", () => {});
  const room = new Session(({ current }) => {
    if (current?.status === "running" && current.turns.length === 2) room.pause(current);
  }, 1, store);
  t.after(() => room.dispose());
  room.selectProject("project-b");
  const peer = room.create(input("project-b")).current!;
  room.selectProject("project-a");
  room.create(input("project-a"));
  for (let n = 0; n < 300 && room.snapshot().current?.status !== "paused"; n++) await wait(5);
  const work = room.snapshot().current!;
  assert.equal(work.status, "paused");
  assert.equal(work.turns.length, 2);
  assert.ok(work.attempts.every(a => a.status === "succeeded"));
  return { db, store, room, work, peer };
}

test("08-1 문서 | 전환 직전 유효한 참조도 첫 조회 잠금 시 해당 작업만 철회", async t => {
  const { db, store, room, work, peer } = await paused(t);
  room.selectProject("project-b");
  assert.notEqual(store.latest("project-a")!.attemptId, work.attemptId);
  const lock = t.mock.method(store, "latest", () => { throw new Error("배타 잠금"); });
  assert.throws(() => room.reportRisk("claude", "approval", work), /저장/);
  lock.mock.restore();
  const reopened = new SqliteStore(db);
  assert.equal(reopened.latest("project-a")?.stopIntent, "risk");
  assert.equal(reopened.latest("project-b")?.taskId, peer.taskId);
  assert.equal(reopened.latest("project-b")?.stopIntent, undefined);
});

test("08-1 문서 | 취소 처리 중 같은 의도 중복 기록 후 재시작은 종료 미확정으로 유지", t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const store = new SqliteStore(db);
  const work = begin(input("project-a"), "project-a");
  store.save(work);
  prepare(work);
  store.save(work);
  store.arm(work);
  startStopping(work, "cancel");
  store.save(work);
  store.hold(cancelled);
  for (let n = 0; n < 2; n++) {
    const reopened = new SqliteStore(db);
    assert.equal(reopened.latest("project-a")?.status, "uncertain");
    assert.equal(reopened.latest("project-a")?.stopIntent, "cancel");
    assert.equal(reopened.latest("project-a")?.error, unconfirmed);
    assert.ok(reopened.hasUnconfirmed());
  }
});

for (const action of ["codex", "cancel"] as const) {
  test(`08-1 문서 | ${action} 보조 기록만 불능이면 본 기록에 일치하는 중단만 남김`, async t => {
    const { db, store, room, work } = await paused(t);
    t.mock.method(store, "stageStops", () => { throw new Error("보조 장애"); });
    if (action === "cancel") room.cancel(work);
    else room.reportRisk(action, "approval", work);
    assert.equal(room.snapshot().current?.status, "cancelled");
    assert.equal(room.snapshot().storageError, undefined);
    assert.equal(store.hasUnconfirmed(), false);
    assert.equal(new SqliteStore(db).latest("project-a")?.stopIntent, action === "cancel" ? "cancel" : "risk");
  });
}

for (const action of ["codex", "claude", "cancel"] as const) {
  for (const close of [false, true]) {
    test(`08-1 문서 | ${action} 중단 두 기록 실패 · ${close ? "정상 종료" : "즉시 복구"} 후 같은 작업 재개 금지`, async t => {
      const { db, store, room, work, peer } = await paused(t);
      const stage = t.mock.method(store, "stageStops", () => { throw new Error("보조 기록 장애"); });
      db.exec("CREATE TRIGGER reject_stop BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT,'본 기록 장애'); END");
      assert.throws(() => action === "cancel" ? room.cancel(work) : room.reportRisk(action, "approval", work), /저장/);
      assert.ok(room.snapshot().storageError);
      assert.ok(stage.mock.callCount() > 0);
      assert.equal(store.latest("project-a")?.status, "paused");
      stage.mock.restore();
      db.exec("DROP TRIGGER reject_stop");
      if (close) room.dispose();
      for (let n = 0; n < 2; n++) {
        const reopened = new SqliteStore(db);
        t.mock.method(reopened, "close", () => {});
        const after = new Session(() => {}, 5000, reopened);
        const state = after.snapshot();
        assert.equal(state.current?.taskId, work.taskId);
        assert.equal(state.current.status, "cancelled");
        assert.equal(state.current.stopIntent, action === "cancel" ? "cancel" : "risk");
        if (action !== "cancel") assert.equal(state.current.error, riskMessage(action, risks.approval));
        assert.equal(state.reapproval, undefined);
        assert.throws(() => after.resume(work));
        assert.equal(state.current.calls, 2);
        assert.deepEqual(state.current.turns, work.turns);
        const other = reopened.latest("project-b")!;
        assert.equal(other.taskId, peer.taskId);
        assert.equal(other.stopIntent, undefined);
        assert.equal(other.status, "paused");
        after.dispose();
      }
    });
  }
}
