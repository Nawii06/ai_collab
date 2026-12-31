import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { begin, cancelled, prepare, startStopping, stop } from "../src/core/room-state.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";
import { approvedSharing } from "./sharing-fixture.ts";

const reason = "GPT 모의 자격 상실 · 신원 변경 · 양쪽 중단";

function projects(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  const works = (["project-a", "project-b"] as const).map(projectId => {
    const work = begin({ ...approvedSharing(), projectId, requestId: randomUUID(), request: "합성 작업",
      assignment: "auto", writer: "codex", scenario: "normal", workflow: "cross" }, projectId);
    store.save(work);
    return work;
  });
  const stopped = works.map(work => {
    const next = structuredClone(work);
    stop(next, reason, "system");
    return next;
  });
  return { db, store, works, stopped };
}

for (const fault of ["첫 행 유실", "둘째 행 유실", "전체 유실", "사유 교체", "취소로 변경"]) {
  test("08-1 · BUG-064 | 공통 철회 일부 유실과 변조 시 복구 차단 · " + fault, t => {
    const { db, store, works, stopped } = projects(t);
    store.stageStops(stopped);
    const task = works[0]!.taskId;
    if (fault === "전체 유실") db.exec("DELETE FROM stop_fences");
    else if (fault === "사유 교체") db.prepare("UPDATE stop_fences SET reason=? WHERE task_id=?")
      .run("Claude 모의 자격 상실 · 한도 소진 · 양쪽 중단", task);
    else if (fault === "취소로 변경") db.prepare("UPDATE stop_fences SET intent='cancel', reason=? WHERE task_id=?")
      .run(cancelled, task);
    else db.prepare("DELETE FROM stop_fences WHERE task_id=?").run(works[fault === "첫 행 유실" ? 0 : 1]!.taskId);
    assert.throws(() => new SqliteStore(db), /중단 원장/);
    assert.throws(() => store.pendingStop(task), /중단 원장/);
    assert.throws(() => store.saveStops(stopped), /중단 원장/);
    assert.deepEqual(store.latest("project-a"), works[0]);
    assert.deepEqual(store.latest("project-b"), works[1]);
  });
}

test("08-1 · BUG-064 | 두 건을 함께 철회한 뒤 한 건만 본 원장에 반영 금지", t => {
  const { db, store, stopped } = projects(t);
  store.stageStops(stopped);
  assert.throws(() => store.saveStops([stopped[0]!]), /중단 원장/);
  const restored = new SqliteStore(db);
  for (const project of ["project-a", "project-b"] as const) assert.equal(restored.latest(project)?.error, reason);
});

for (const method of ["stageStops", "saveStops"] as const) {
  test("08-1 · BUG-064 | 공통 위험 최초 기록에서 대상 누락과 중복 차단 · " + method, t => {
    const { store, stopped, works } = projects(t);
    assert.throws(() => store[method]([stopped[0]!]), /중단 원장/);
    assert.throws(() => store[method]([stopped[1]!, stopped[1]!]), /중단 원장/);
    const other = structuredClone(works[1]!);
    stop(other, "Claude 모의 자격 상실 · 한도 소진 · 양쪽 중단", "system");
    assert.throws(() => store[method]([stopped[0]!, other]), /중단 원장/);
    assert.equal(store.pendingStop(stopped[0]!.taskId), undefined);
    assert.deepEqual(store.latest("project-a"), works[0]);
    assert.deepEqual(store.latest("project-b"), works[1]);
  });
}

test("08-1 · BUG-064 | 종료 미확정 보조 기록 유실도 복구 차단", t => {
  const { db, store, works } = projects(t);
  const work = works[0]!;
  prepare(work);
  store.save(work);
  startStopping(work, "pause");
  store.stageUncertain(work);
  db.exec("DELETE FROM cleanup_fences");
  assert.throws(() => new SqliteStore(db), /중단 원장/);
  assert.throws(() => store.hasUnconfirmed(), /중단 원장/);
});

for (const [fault, sql] of [
  ["명세 행", "DELETE FROM stop_manifest"],
  ["명세 표", "DROP TABLE stop_manifest"],
  ["동결 조회 색인", "DROP INDEX stop_manifest_v1"],
  ["대상 수", "UPDATE stop_manifest SET targets=1"],
  ["작업·사유 명세", "UPDATE stop_manifest SET entries='[]'"],
  ["직전 사건", "UPDATE stop_fences SET previous=(SELECT min(previous) FROM stop_fences)"],
] as const) {
  test("08-1 · BUG-064 | 명세 대조 실패는 재기록으로 덮지 않음 · " + fault, t => {
    const { db, store, stopped } = projects(t);
    store.stageStops(stopped);
    db.exec(sql);
    assert.throws(() => store.stageStops(stopped), /중단 원장/);
    assert.throws(() => store.saveStops(stopped), /중단 원장/);
    assert.throws(() => new SqliteStore(db), /중단 원장/);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM stop_fences").get()?.n, 2);
  });
}

for (const [fault, sql] of [
  ["명세 갱신 누락", "BEFORE UPDATE ON stop_manifest BEGIN SELECT RAISE(IGNORE)"],
  ["커밋 직전 작업 변경", "AFTER UPDATE ON stop_manifest BEGIN UPDATE task_ledger SET status='running'"],
  ["커밋 직전 사유 유실", "AFTER UPDATE ON stop_manifest BEGIN UPDATE stop_manifest SET entries='손상'"],
  ["커밋 직전 실행 표식 유실", "AFTER UPDATE ON stop_manifest BEGIN DELETE FROM run_fence"],
] as const) {
  test("08-1 · BUG-064 | 종료 미확정과 두 프로젝트 복구를 함께 롤백 · " + fault, t => {
    const { db, store, works, stopped } = projects(t);
    const a = works[0]!;
    prepare(a);
    store.save(a);
    store.arm(a);
    const first = structuredClone(a);
    first.error = reason;
    startStopping(first, "risk");
    store.stageStops([first, stopped[1]!]);
    db.exec("CREATE TRIGGER fault " + sql + "; END");
    assert.throws(() => new SqliteStore(db));
    assert.equal(db.prepare("SELECT targets FROM stop_manifest").get()?.targets, 2);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM stop_fences").get()?.n, 2);
    assert.deepEqual(store.latest("project-a"), a);
    assert.deepEqual(store.latest("project-b"), works[1]);
    db.exec("DROP TRIGGER fault");
    const restored = new SqliteStore(db);
    assert.equal(restored.latest("project-a")?.status, "uncertain");
    assert.equal(restored.latest("project-b")?.error, reason);
    assert.equal(restored.hasUnconfirmed(), true);
    assert.equal(db.prepare("SELECT targets FROM stop_manifest").get()?.targets, 0);
    assert.equal(new SqliteStore(db).hasUnconfirmed(), true);
  });
}

for (const count of [1, 2]) {
  test("08-1 · BUG-064 | 명세 도입 전 v4 공통 위험도 대상 대조 · " + count + "건", t => {
    const { db, works } = projects(t);
    db.exec(`CREATE TABLE stop_fences(task_id TEXT PRIMARY KEY REFERENCES tasks(task_id),
      previous TEXT NOT NULL REFERENCES events(event_id),
      intent TEXT NOT NULL CHECK(intent IN ('cancel','risk')), reason TEXT NOT NULL) STRICT`);
    for (const work of works.slice(0, count)) db.prepare("INSERT INTO stop_fences VALUES(?,?,'risk',?)")
      .run(work.taskId, work.events.at(-1)!.eventId, reason);
    if (count === 1) assert.throws(() => new SqliteStore(db), /중단 원장/);
    else {
      const restored = new SqliteStore(db);
      assert.equal(restored.latest("project-a")?.error, reason);
      assert.equal(restored.latest("project-b")?.error, reason);
    }
    assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 4);
  });
}
