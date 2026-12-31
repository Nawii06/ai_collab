import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { accept, begin, markUncertain, prepare, startStopping, stop } from "../src/core/room-state.ts";
import type { CreateInput, Project } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { setTimeout as delay } from "node:timers/promises";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";
import { approvedSharing } from "./sharing-fixture.ts";

function input(projectId: Project): CreateInput {
  return { ...approvedSharing(), projectId, requestId: randomUUID(), request: "합성 자료",
    workflow: "cross", writer: "codex", scenario: "normal", assignment: "auto" };
}

function open(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  function reserve(id: Project) {
    const task = begin(input(id), id);
    store.save(task);
    const jobs = prepare(task);
    store.save(task);
    return { task, jobs };
  }
  function hide(id: Project) {
    const { task } = reserve(id);
    startStopping(task, "pause");
    store.save(task);
    markUncertain(task);
    store.save(task);
    assert.equal(store.hasUnconfirmed(), true);
    db.prepare("UPDATE task_ledger SET status='failed' WHERE task_id=?").run(task.taskId);
    db.prepare("UPDATE attempts SET status='failed' WHERE task_id=?").run(task.taskId);
    return task;
  }
  return { db, store, reserve, hide };
}

const lost = "UPDATE run_fence SET task_id=NULL, ids=NULL";
for (const point of ["철회", "만료"] as const) {
  test("BUG-086 예약 확정 후 모델 입구 직전 " + point + "이면 양쪽 대역 호출 0건", async t => {
    const { store } = open(t);
    let mono = 100;
    t.mock.method(performance, "now", () => mono);
    const drivers: MockProcess[] = [];
    const read = MockProcess.prototype.readModel;
    t.mock.method(MockProcess.prototype, "readModel", function(this: MockProcess, ...args: Parameters<typeof read>) {
      drivers.push(this);
      if (point === "만료") mono += 600_000;
      else {
        const stopWork = store.latest("project-a")!;
        stop(stopWork, "취소");
        store.stageStop(stopWork);
      }
      return read.apply(this, args);
    });
    const room = new Session(() => {}, 1, store);
    room.create(input("project-a"));
    for (let i = 0; i < 100 && !drivers.length; i++) await delay(5);
    assert.ok(drivers.length);
    assert.equal(drivers.reduce((n, d) => n + d.modelCalls, 0), 0);
    assert.ok(room.snapshot().storageError || room.snapshot().current?.stopIntent === "risk");
    room.dispose();
  });
}

test("BUG-081 실행 준비 후 실제 진입이 없는 응답 확정도 거부한다", async t => {
  const { store, reserve } = open(t);
  const { task, jobs } = reserve("project-a");
  store.arm(task);
  accept(task, jobs[0]!, await mockAnswer(jobs[0]!, false, new AbortController().signal));
  assert.throws(() => store.save(task), /실행/);
});

for (const fault of ["과거 형식", "커밋 직전 진입 취소", "커밋 직전 표식 삭제"] as const) {
  test("BUG-081 첫 답변이 확정된 병렬 작업과 실행 증거 대조 · " + fault, async t => {
    const { db, store, reserve } = open(t);
    const { task, jobs } = reserve("project-a");
    const job = jobs[0]!;
    store.arm(task);
    store.checkStart(task, job.attemptId!, true);
    accept(task, job, await mockAnswer(job, false, new AbortController().signal));
    if (fault === "과거 형식") {
      store.save(task);
      db.exec("DROP TABLE execution_proof; DROP INDEX execution_proof_v1;" +
        lost + "; DELETE FROM run_dispatch; INSERT INTO run_dispatch VALUES(NULL)");
      assert.throws(() => new SqliteStore(db), /실행/);
    } else {
      const change = fault.endsWith("삭제") ? "DELETE FROM execution_proof" : "UPDATE execution_proof SET entered=0";
      db.exec("CREATE TRIGGER strip AFTER UPDATE ON tasks BEGIN " + change + " WHERE entered=1; END");
      assert.throws(() => store.save(task), /실행/);
      assert.equal(store.latest("project-a")!.turns.length, 0);
      assert.equal(db.prepare("SELECT count(*) n FROM execution_proof WHERE entered=1").get()?.n, 1);
    }
  });
}

test("BUG-081 실행 표식 없는 응답은 예약만으로 확정 불가", async t => {
  const { store, reserve } = open(t);
  const { task, jobs } = reserve("project-a");
  accept(task, jobs[0]!, await mockAnswer(jobs[0]!, false, new AbortController().signal));
  assert.throws(() => store.save(task), /실행/);
  assert.equal(store.latest("project-a")!.turns.length, 0);
});

for (const received of [0, 1]) {
  test("BUG-081 두 실행 표식을 모두 대기 형태로 바꾼 경우 · 응답 " + received, async t => {
    const { db, store, reserve } = open(t);
    const { task, jobs } = reserve("project-a");
    store.arm(task);
    if (received) {
      store.checkStart(task, jobs[0]!.attemptId!, true);
      accept(task, jobs[0]!, await mockAnswer(jobs[0]!, false, new AbortController().signal));
      store.save(task);
    }
    db.exec(lost + "; DELETE FROM run_dispatch; INSERT INTO run_dispatch VALUES(NULL)");
    for (let i = 0; i < 2; i++) assert.throws(() => new SqliteStore(db), /실행/);
    assert.throws(() => store.arm(task), /실행/);
  });
}

for (const received of [0, 1]) {
  test("BUG-069 | 실행 행이 대기 상태로 바뀌면 재시작 연속 차단 · 응답 " + received + "건", async t => {
    const { db, store, reserve } = open(t);
    const { task, jobs } = reserve("project-a");
    store.arm(task);
    if (received) {
      const first = jobs[0]!;
      store.checkStart(task, first.attemptId!, true);
      accept(task, first, await mockAnswer(first, false, new AbortController().signal));
      store.save(task);
    }
    db.exec(lost);
    for (let i = 0; i < 2; i++) assert.throws(() => new SqliteStore(db), /실행/);
    assert.deepEqual(store.latest("project-a"), task);
  });
}

test("BUG-069 | 실행 기록 유실 후 같은 예약을 다시 실행할 수 없다", t => {
  const { db, store, reserve } = open(t);
  const { task } = reserve("project-b");
  store.arm(task);
  db.exec(lost);
  assert.throws(() => store.arm(task), /실행/);
  assert.equal(db.prepare("SELECT task_id FROM run_fence").get()?.task_id, null);
});

for (const fault of [
  "DELETE FROM run_dispatch WHERE rowid=(SELECT min(rowid) FROM run_dispatch)",
  "DELETE FROM run_dispatch",
  lost + "; DELETE FROM run_dispatch",
  "DROP TABLE run_dispatch",
  "DROP INDEX run_dispatch_v1",
  "DROP TABLE run_fence; DROP INDEX run_fence_v1",
]) {
  test("BUG-069 | 실행 표식·기존 원장 부분 유실 시 작업 원본 보존 · " + fault, t => {
    const { db, store, reserve } = open(t);
    const { task } = reserve("project-b");
    store.arm(task);
    db.exec(fault);
    assert.throws(() => new SqliteStore(db), /실행/);
    assert.throws(() => store.hasUnconfirmed(), /실행/);
    assert.deepEqual(store.latest("project-b"), task);
  });
}

test("BUG-069 | 표식 일부 기록 누락·정리 유실은 예약 또는 재시작 동결과 함께 롤백", t => {
  const { db, store, reserve } = open(t);
  const { task: first } = reserve("project-a");
  store.arm(first);
  stop(first, "취소");
  store.save(first);
  const { task } = reserve("project-b");
  db.exec("CREATE TRIGGER missing BEFORE INSERT ON run_dispatch WHEN (SELECT count(*) FROM run_dispatch)=1 BEGIN SELECT RAISE(IGNORE); END");
  assert.throws(() => store.arm(task), /건수/);
  assert.equal(db.prepare("SELECT task_id FROM run_fence").get()?.task_id, null);
  assert.equal(db.prepare("SELECT count(attempt_id) n FROM run_dispatch").get()?.n, 0);
  db.exec("DROP TRIGGER missing");
  store.arm(task);
  db.exec("CREATE TRIGGER missing BEFORE DELETE ON run_dispatch BEGIN SELECT RAISE(IGNORE); END");
  assert.throws(() => new SqliteStore(db), /건수/);
  assert.deepEqual(store.latest("project-b"), task);
  assert.equal(db.prepare("SELECT count(*) n FROM run_dispatch").get()?.n, 2);
  db.exec("DROP TRIGGER missing");
  const restored = new SqliteStore(db);
  assert.equal(restored.latest("project-b")?.status, "uncertain");
  assert.equal(db.prepare("SELECT count(attempt_id) n FROM run_dispatch").get()?.n, 0);
  assert.equal(new SqliteStore(db).hasUnconfirmed(), true);
});

for (const state of ["실행", "대기", "불명"] as const) {
  test("BUG-069 | 시도 표식 이전 v4의 실행·대기·유실 구분 · " + state, t => {
    const { db, store, reserve } = open(t);
    const { task } = reserve("project-a");
    store.arm(task);
    if (state === "대기") {
      stop(task, "취소");
      store.save(task);
    }
    db.exec("DROP TABLE run_dispatch; DROP INDEX run_dispatch_v1");
    if (state === "불명") {
      db.exec(lost);
      assert.throws(() => new SqliteStore(db), /실행/);
      assert.deepEqual(store.latest("project-a"), task);
    } else {
      const next = new SqliteStore(db);
      assert.equal(next.latest("project-a")?.status, state === "실행" ? "uncertain" : "cancelled");
      assert.equal(next.hasUnconfirmed(), state === "실행");
      assert.equal(db.prepare("SELECT count(attempt_id) n FROM run_dispatch").get()?.n, 0);
      if (state === "대기") {
        const { task: unsent } = reserve("project-b");
        assert.deepEqual(new SqliteStore(db).latest("project-b"), unsent);
      }
    }
    assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 4);
  });
}

test("BUG-069 | 이전 v4의 종료 미확정 기록 실패는 시도 표식 이관도 함께 취소한다", t => {
  const { db, store, reserve } = open(t);
  const { task } = reserve("project-a");
  store.arm(task);
  db.exec(`DROP TABLE run_dispatch; DROP INDEX run_dispatch_v1;
    CREATE TRIGGER fault BEFORE UPDATE ON run_fence BEGIN SELECT RAISE(IGNORE); END`);
  assert.throws(() => new SqliteStore(db), /건수/);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='run_dispatch'").get(), undefined);
  assert.deepEqual(store.latest("project-a"), task);
  db.exec("DROP TRIGGER fault");
  assert.equal(new SqliteStore(db).latest("project-a")?.status, "uncertain");
});

for (const active of ["project-a", "project-b"] as const) {
  const other = active === "project-a" ? "project-b" : "project-a";
  for (const operation of ["상태", "접수", "인계", "예약", "실행"] as const) {
    test("BUG-070 | 상대 프로젝트 동결을 두 요약에서 숨겨도 차단 · " + active + " " + operation, t => {
      const { db, store, hide, reserve } = open(t);
      store.select(active);
      const room = new Session(() => {}, 5000, store);
      t.after(() => room.dispose());
      const task = begin(input(active), active);
      if (operation === "예약") store.save(task);
      const frozen = hide(other);
      if (operation === "상태") assert.throws(() => store.hasUnconfirmed(), /원장/);
      if (operation === "접수") assert.throws(() => room.create(input(active)), /원장|미확정/);
      if (operation === "인계") assert.throws(() => room.prepareHandoff({
        requestId: randomUUID(), projectId: active, subject: "budget", request: "합성 인계",
        assignment: "auto", writer: "codex", aliases: { codex: "A", claude: "B" },
      }), /원장|미확정/);
      if (operation === "예약") {
        prepare(task);
        assert.throws(() => store.save(task), /원장/);
        assert.equal(store.latest(active)?.calls, 0);
      }
      if (operation === "실행") {
        assert.throws(() => store.arm(reserve(active).task), /원장/);
        assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='run_fence'").get(), undefined);
      }
      assert.deepEqual(store.latest(other), frozen);
    });
  }
}

test("BUG-070 | 예약이 끝난 뒤 상대 프로젝트 원장이 변해도 실행기 생성 전에 거부", t => {
  const { store, db, reserve } = open(t);
  const { task: prior } = reserve("project-a");
  stop(prior, "취소");
  store.save(prior);
  const { task: active } = reserve("project-b");
  db.prepare("UPDATE task_ledger SET status='failed' WHERE task_id=?").run(prior.taskId);
  assert.throws(() => store.arm(active), /원장/);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='run_fence'").get(), undefined);
});

for (const phase of ["예약", "실행"] as const) {
  test("BUG-070 | 커밋 직전 다른 프로젝트 원장 손상도 전체 롤백 · " + phase, t => {
    const { db, store, reserve } = open(t);
    const { task: prior } = reserve("project-b");
    store.arm(prior);
    stop(prior, "취소");
    store.save(prior);
    const active = begin(input("project-a"), "project-a");
    store.save(active);
    prepare(active);
    if (phase === "실행") store.save(active);
    const target = phase === "실행" ? "UPDATE ON run_fence" : "INSERT ON attempts";
    db.exec(`CREATE TRIGGER fault AFTER ${target} BEGIN
      UPDATE task_ledger SET used=0 WHERE task_id IN (SELECT task_id FROM tasks WHERE project_id='project-b'); END`);
    assert.throws(() => phase === "실행" ? store.arm(active) : store.save(active), /원장/);
    assert.equal(db.prepare("SELECT used FROM task_ledger WHERE task_id=?").get(prior.taskId)?.used, 2);
    assert.equal(db.prepare("SELECT task_id FROM run_fence").get()?.task_id, null);
    assert.equal(store.latest("project-a")?.calls, phase === "실행" ? 2 : 0);
  });
}
