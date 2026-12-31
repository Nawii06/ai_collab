import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { defaultSharing } from "../src/core/collaboration.ts";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

function input(projectId: CreateInput["projectId"] = "project-a"): CreateInput {
  return { requestId: randomUUID(), request: "합성 작업", projectId, workflow: "cross",
    sharing: defaultSharing("budget"), assignment: "auto", writer: "codex", scenario: "normal" };
}
function setup(t: TestContext, db = new DatabaseSync(":memory:")) {
  const store = new SqliteStore(db);
  t.mock.method(store, "close", () => {});
  const room = new Session(() => {}, 5000, store);
  t.after(() => { room.dispose(); if (db.isOpen) db.close(); });
  return { db, room, store };
}

for (const scenario of ["normal", "approval", "permission"] as const) {
  test("08-1 시각 역전 뒤 복구 사건·시계 복원으로 무효 상태 해제 금지 · " + scenario, t => {
    let wall = Date.now();
    t.mock.method(Date, "now", () => wall);
    const { room, db } = setup(t);
    room.create({ ...input(), scenario });
    room.dispose();
    wall -= 10_000;
    const again = setup(t, db).room;
    wall += 15_000;
    const { current, reapproval } = again.snapshot();
    const after = current!.status === "paused" ?
      again.resume({ ...current!, reapproval: reapproval! }).current! : current!;
    assert.equal(after.stopIntent, "risk");
    assert.equal(after.calls, 0);
    assert.equal(setup(t, db).room.snapshot().current?.stopIntent, "risk");
  });
}

function projects(t: TestContext) {
  const state = setup(t);
  const a = state.room.create(input()).current!;
  state.room.selectProject("project-b");
  const b = state.room.create(input("project-b")).current!;
  return { ...state, a, b };
}

test("08-1 중단 원장의 미등록 위험 사유는 표시·복구 차단", t => {
  const { db, room } = setup(t);
  const work = room.create(input()).current!;
  db.exec("CREATE TRIGGER locked BEFORE UPDATE ON tasks BEGIN SELECT RAISE(IGNORE); END");
  assert.throws(() => room.reportRisk("claude", "cost", work), /저장/);
  db.exec("DROP TRIGGER locked");
  db.prepare("UPDATE stop_fences SET reason=?").run("Claude 모의 자격 상실 · 지급 승인 완료 · 양쪽 중단");
  assert.throws(() => new SqliteStore(db), /중단 원장/);
});

test("08-1 중단 요약과 오류를 함께 임의 문구로 바꿔도 거부", t => {
  const { db, room } = setup(t);
  const work = room.create(input()).current!;
  room.reportRisk("claude", "cost", work);
  const stopped = room.snapshot().current!;
  stopped.error = "지급을 승인했습니다.";
  Object.assign(stopped.events.at(-1)!, { summary: stopped.error });
  db.prepare("UPDATE tasks SET snapshot=?").run(JSON.stringify(stopped));
  assert.throws(() => new SqliteStore(db), /작업 기록/);
});

for (const close of [false, true]) {
  test("BUG-080 공통 철회 두 원장 동시 불능 뒤 " + (close ? "잠금 해소·정상 종료" : "즉시 복구"), t => {
    const { db, store, room } = projects(t);
    const fail = () => { throw new Error("합성 쓰기 경합"); };
    const stage = t.mock.method(store, "stageStops", fail);
    const save = t.mock.method(store, "saveStops", fail);
    assert.throws(() => room.reportRisk("claude", "cost"), /저장/);
    assert.ok(room.snapshot().storageError);
    stage.mock.restore();
    save.mock.restore();
    if (close) room.dispose();
    for (let i = 0; i < 2; i++) {
      const after = setup(t, db).room;
      for (const state of [after.snapshot(), after.selectProject("project-a")]) {
        assert.equal(state.current?.stopIntent, "risk");
        assert.match(state.current!.error!, /비용/);
        assert.equal(state.reapproval, undefined);
      }
    }
  });
}

test("08-1 공통 철회는 첫 본 기록 직전에 두 작업 모두 영속화", t => {
  const { db, room, store, a, b } = projects(t);
  let ids: unknown[] | undefined;
  t.mock.method(store, "saveStops", (works: readonly RoomTask[]) => {
    ids ??= db.prepare("SELECT task_id FROM stop_fences").all().map(row => row.task_id);
    SqliteStore.prototype.saveStops.call(store, works);
  });
  room.reportRisk("codex", "cost");
  assert.deepEqual(ids?.sort(), [a.taskId, b.taskId].sort());
  assert.equal(room.snapshot().current?.stopIntent, "risk");
  assert.equal(room.selectProject("project-a").current?.stopIntent, "risk");
});

for (const common of [true, false]) {
  test("08-1 저장 장애 잠금 뒤 후속 철회 보존 · " + (common ? "전체" : "다른 프로젝트"), t => {
    const { db, room, a, b } = projects(t);
    db.exec("CREATE TRIGGER fail_stop BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
    assert.throws(() => room.cancel(b), /저장/);
    room.reportRisk("claude", common ? "cost" : "approval", common ? undefined : a);
    room.reportRisk("codex", common ? "identity" : "approval", a);
    assert.ok(room.snapshot().storageError);
    db.exec("DROP TRIGGER fail_stop");
    const reopened = setup(t, db).room;
    assert.equal(reopened.snapshot().current?.stopIntent, common ? "risk" : "cancel");
    const prior = reopened.selectProject("project-a").current!;
    assert.equal(prior.stopIntent, "risk");
    assert.match(prior.error!, common ? /비용/ : /승인 범위/);
    assert.equal(prior.calls, 0);
  });
}

test("08-1 공통 철회 중 두 번째 본 기록이 실패해도 둘 다 잠금 후 일괄 복구", t => {
  const { db, room, store, a, b } = projects(t);
  db.exec("CREATE TRIGGER fail_last BEFORE UPDATE ON tasks WHEN NEW.project_id='project-a' BEGIN SELECT RAISE(IGNORE); END");
  assert.throws(() => room.reportRisk("claude", "identity"), /저장/);
  for (const task of [a, b]) {
    assert.equal(store.pendingStop(task.taskId)?.intent, "risk");
    assert.equal(store.latest(task.task.projectId)?.stopIntent, undefined);
  }
  db.exec("DROP TRIGGER fail_last");
  const after = setup(t, db).room;
  for (const snapshot of [after.snapshot(), after.selectProject("project-a")]) {
    assert.equal(snapshot.current?.stopIntent, "risk");
    assert.match(snapshot.current!.error!, /신원 변경/);
  }
});

test("08-1 공통 보조 기록 실패 시 일괄 본 기록으로만 대체", t => {
  const { db, room, store } = projects(t);
  t.mock.method(store, "stageStops", () => { throw new Error("합성 보조 장애"); });
  room.reportRisk("codex", "quota");
  const after = setup(t, db).room;
  for (const snapshot of [after.snapshot(), after.selectProject("project-a")]) {
    assert.equal(snapshot.current?.stopIntent, "risk");
    assert.match(snapshot.current!.error!, /한도 소진/);
  }
});

test("08-1 이전 철회가 보존된 채 저장 장애 이후 공통 철회로 나머지 작업만 중단", t => {
  const { db, room, a } = projects(t);
  db.exec("CREATE TRIGGER locked BEFORE UPDATE ON tasks BEGIN SELECT RAISE(IGNORE); END");
  assert.throws(() => room.reportRisk("claude", "approval", a), /저장/);
  room.reportRisk("codex", "quota");
  assert.throws(() => room.create(input()), /저장|요청|진행/);
  db.exec("DROP TRIGGER locked");
  const after = setup(t, db).room;
  assert.match(after.snapshot().current!.error!, /한도 소진/);
  assert.match(after.selectProject("project-a").current!.error!, /승인 범위/);
});

test("08-1 비활성 프로젝트도 다시 열 때 역전이 확인되면 두 번째 재시작까지 중단 유지", t => {
  let wall = Date.now();
  t.mock.method(Date, "now", () => wall);
  const { db, room } = projects(t);
  room.dispose();
  wall -= 1000;
  setup(t, db).room.dispose();
  wall += 2000;
  const after = setup(t, db).room;
  for (const snapshot of [after.snapshot(), after.selectProject("project-a")]) {
    assert.equal(snapshot.current?.stopIntent, "risk");
    assert.match(snapshot.current!.error!, /시각/);
    assert.equal(snapshot.reapproval, undefined);
  }
});
