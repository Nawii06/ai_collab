import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { CreateInput } from "../src/core/room.ts";
import { begin, cancelled, prepare, startStopping, stop } from "../src/core/room-state.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";
import { approvedSharing } from "./sharing-fixture.ts";

const project = "project-a";
function input(): CreateInput {
  return { ...approvedSharing(), requestId: randomUUID(), projectId: project, request: "합성 예약 검증",
    workflow: "cross", assignment: "auto", writer: "codex", scenario: "normal" };
}

function setup(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  return { db, store };
}

function reopen(db: DatabaseSync) {
  db.exec("DROP TRIGGER fault");
  assert.equal(db.isTransaction, false);
  assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  return new SqliteStore(db);
}

for (const table of ["tasks", "task_ledger", "events"]) {
  test("08-1 · T04-C | 최초 " + table + " 삽입 무시 시 접수 전체 취소", t => {
    const { db, store } = setup(t);
    const work = begin(input(), project);
    db.exec("CREATE TRIGGER fault BEFORE INSERT ON " + table + " BEGIN SELECT RAISE(IGNORE); END");
    assert.throws(() => store.save(work));
    const restored = reopen(db);
    assert.equal(restored.hasRequest(project, work.requestId), false);
    restored.save(work);
    assert.deepEqual(restored.latest(project), work);
  });
}

// 마지막 사건의 트리거가 앞선 쓰기를 바꾸는 경우는 각 명령의 변경 건수만으로 잡히지 않는다.
const lastEvent = "AFTER INSERT ON events WHEN NEW.seq=4 BEGIN ";
for (const [label, fault] of [
  ["두 번째 예약 무시", "BEFORE INSERT ON attempts WHEN NEW.ordinal=2 BEGIN SELECT RAISE(IGNORE)"],
  ["두 번째 예약 사건 무시", "BEFORE INSERT ON events WHEN NEW.seq=3 BEGIN SELECT RAISE(IGNORE)"],
  ["시도 차감 무시", "BEFORE UPDATE ON task_ledger BEGIN SELECT RAISE(IGNORE)"],
  ["예약 유실", lastEvent + "DELETE FROM attempts WHERE ordinal=1"],
  ["사건 변조", lastEvent + "UPDATE events SET seq=10 WHERE seq=1"],
  ["차감 변조", lastEvent + "UPDATE task_ledger SET used=1"],
  ["작업 변조", lastEvent + "UPDATE tasks SET snapshot='{}'"],
] as const) {
  test("08-1 · T04-C | " + label + " 시 두 대역 실행 전 예약·차감·사건 롤백", async t => {
    const { db, store } = setup(t);
    const calls = t.mock.method(MockProcess.prototype, "run");
    const room = new Session(() => {}, 1, store);
    t.after(() => room.dispose());
    const initial = room.create(input()).current!;
    db.exec("CREATE TRIGGER fault " + fault + "; END");
    for (let i = 0; i < 100 && !room.snapshot().storageError && !calls.mock.callCount(); i++) await delay(5);
    assert.equal(calls.mock.callCount(), 0);
    assert.ok(room.snapshot().storageError);
    assert.deepEqual(reopen(db).latest(project), initial);
  });
}

for (const [label, fault] of [
  ["보조행 삭제 무시", "BEFORE DELETE ON stop_fences BEGIN SELECT RAISE(IGNORE)"],
  ["중단 사건 무시", "BEFORE INSERT ON events BEGIN SELECT RAISE(IGNORE)"],
  ["보조행 재삽입", "AFTER DELETE ON stop_fences BEGIN INSERT INTO stop_fences VALUES(OLD.task_id,OLD.previous,OLD.intent,OLD.reason)"],
] as const) {
  test("08-1 · T04-C | " + label + " 시 중단 의도 보존, 다시 열 때 한 번만 반영", t => {
    const { db, store } = setup(t);
    const work = begin(input(), project);
    store.save(work);
    const next = structuredClone(work);
    stop(next, cancelled);
    store.stageStop(next);
    const fence = db.prepare("SELECT * FROM stop_fences").all();
    db.exec("CREATE TRIGGER fault " + fault + "; END");
    assert.throws(() => store.save(next));
    assert.deepEqual(store.latest(project), work);
    assert.deepEqual(db.prepare("SELECT * FROM stop_fences").all(), fence);
    const recovered = reopen(db).latest(project)!;
    assert.equal(recovered.stopIntent, "cancel");
    assert.equal(recovered.status, "cancelled");
    assert.equal(recovered.events.length, next.events.length);
    assert.deepEqual(db.prepare("SELECT * FROM stop_fences").all(), []);
    assert.deepEqual(new SqliteStore(db).latest(project), recovered);
  });
}

const reason = "GPT 모의 자격 상실 · 신원 변경 · 양쪽 중단";
function projects(t: TestContext) {
  const { db, store } = setup(t);
  const a = begin(input(), project);
  const b = begin({ ...input(), projectId: "project-b" }, "project-b");
  store.save(a);
  store.save(b);
  const first = structuredClone(a), second = structuredClone(b);
  stop(first, reason, "system");
  stop(second, reason, "system");
  return { db, store, a, b, first, second };
}

test("08-1 · T04-C | 공통 중단의 두 번째 보조행이 첫 행을 지우면 취소 승격도 함께 롤백", t => {
  const { db, store, a, b, first, second } = projects(t);
  const cancel = structuredClone(a);
  stop(cancel, cancelled);
  store.stageStop(cancel);
  db.exec(`CREATE TRIGGER fault AFTER INSERT ON stop_fences
    BEGIN DELETE FROM stop_fences WHERE task_id<>NEW.task_id; END`);
  assert.throws(() => store.stageStops([first, second]), /중단 원장/);
  assert.equal(store.pendingStop(a.taskId)?.intent, "cancel");
  assert.equal(store.pendingStop(b.taskId), undefined);
  db.exec("DROP TRIGGER fault");
  store.stageStops([first, second]);
  store.stageStops([first, second]);
  const changed = structuredClone(b);
  stop(changed, "Claude 모의 자격 상실 · 한도 소진 · 양쪽 중단", "system");
  assert.throws(() => store.stageStop(changed), /중단/);
  assert.throws(() => store.stageStop(cancel), /중단/);
  for (const work of [a, b]) assert.deepEqual(store.pendingStop(work.taskId), { intent: "risk", reason });
  db.exec("CREATE TRIGGER fault BEFORE UPDATE ON tasks WHEN NEW.project_id='project-b' BEGIN SELECT RAISE(IGNORE); END");
  assert.throws(() => new SqliteStore(db));
  assert.deepEqual(store.latest(project), a);
  assert.deepEqual(store.latest("project-b"), b);
  const restored = reopen(db);
  for (const id of [project, "project-b"]) {
    const work = restored.latest(id)!;
    assert.equal(work.error, reason);
    assert.equal(work.stopIntent, "risk");
    assert.equal(restored.pendingStop(work.taskId), undefined);
  }
});

test("08-1 · T04-C | 두 번째 작업이 앞선 중단 원장을 바꾼 경우 두 본 기록 모두 롤백", t => {
  const { db, store, a, b, second } = projects(t);
  prepare(a);
  store.save(a);
  const stopping = structuredClone(a);
  stopping.error = reason;
  startStopping(stopping, "risk");
  db.exec(`CREATE TRIGGER fault AFTER UPDATE ON tasks WHEN NEW.project_id='project-b'
    BEGIN UPDATE task_ledger SET status='running' WHERE task_id<>NEW.task_id; END`);
  assert.throws(() => store.saveStops([stopping, second]), /원장/);
  const restored = reopen(db);
  assert.deepEqual(restored.latest(project), a);
  assert.deepEqual(restored.latest("project-b"), b);
  restored.saveStops([stopping, second]);
  assert.deepEqual(restored.latest(project), stopping);
  assert.deepEqual(restored.latest("project-b"), second);
});

test("08-1 · T04-C | 원장의 값이 이전과 같더라도 작업 갱신 무시는 거부", t => {
  const { db, store } = setup(t);
  const work = begin(input(), project);
  store.save(work);
  db.exec("CREATE TRIGGER fault BEFORE UPDATE ON task_ledger BEGIN SELECT RAISE(IGNORE); END");
  assert.throws(() => store.save(work));
  assert.deepEqual(reopen(db).latest(project), work);
});

for (const [label, fault] of [
  ["무시", "BEFORE UPDATE ON selection BEGIN SELECT RAISE(IGNORE)"],
  ["변조", "AFTER UPDATE ON selection WHEN NEW.project_id='project-b' BEGIN UPDATE selection SET project_id='project-a'"],
] as const) {
  test("08-1 · T04-C | 프로젝트 선택 갱신 " + label + " 시 전환 거부", t => {
    const { db, store } = setup(t);
    db.exec("CREATE TRIGGER fault " + fault + "; END");
    assert.throws(() => store.select("project-b"));
    const restored = reopen(db);
    assert.equal(restored.selected(), project);
    restored.select("project-b");
    assert.equal(new SqliteStore(db).selected(), "project-b");
  });
}
