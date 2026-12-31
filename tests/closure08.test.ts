import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { defaultSharing } from "../src/core/collaboration.ts";
import { begin, prepare, startStopping, markUncertain, clockRisk } from "../src/core/room-state.ts";
import type { CreateInput, Project } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { CleanupFailure, CliFailure } from "../src/providers/failure.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

const a = "project-a", b = "project-b";

test("08-1 시작 전 인증 필요도 다른 프로젝트의 미결 승인을 철회한다", t => {
  const { room, db } = setup(t);
  room.create(input(a, "approval"));
  room.selectProject(b);
  const failed = room.create(input(b, "auth")).current!;
  assert.equal(failed.status, "failed");
  assert.equal(failed.calls, 0);
  const parked = setup(t, db).room.selectProject(a).current!;
  assert.equal(parked.stopIntent, "risk");
  assert.match(parked.error!, /Claude.*인증 필요/);
  assert.equal(parked.calls, 0);
});

test("08-1 취소 기록 실패와 종료 미확정 뒤 지연 철회도 첫 위험과 동결을 함께 표시", async t => {
  const { room, db } = setup(t, undefined, 2);
  const driver = t.mock.method(MockProcess.prototype, "run", async (...[, signal]: Parameters<MockProcess["run"]>) => {
    await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
    throw new CleanupFailure(["close_timeout"]);
  });
  const active = room.create(input(a)).current!;
  for (let i = 0; i < 100 && driver.mock.callCount() < 2; i++) await delay(5);
  assert.equal(driver.mock.callCount(), 2);
  db.exec("CREATE TRIGGER fault BEFORE UPDATE ON tasks BEGIN SELECT RAISE(IGNORE); END");
  assert.throws(() => room.cancel(active), /저장/);
  room.reportRisk("claude", "quota", active);
  room.reportRisk("codex", "cost", active);
  const current = room.snapshot().current!;
  assert.equal(current.status, "uncertain");
  assert.match(current.error!, /Claude.*한도 소진.*종료 미확정/);
  db.exec("DROP TRIGGER fault");
  const restored = setup(t, db).room.snapshot().current!;
  assert.equal(restored.error, current.error);
  assert.equal(restored.status, current.status);
  assert.equal(restored.stopIntent, "risk");
});
function input(projectId: Project, scenario: CreateInput["scenario"] = "normal"): CreateInput {
  return { projectId, scenario, requestId: randomUUID(), request: "합성 검산", assignment: "auto",
    writer: "codex", workflow: "cross", sharing: defaultSharing("budget") };
}
function setup(t: TestContext, db = new DatabaseSync(":memory:"), ms = 5000) {
  const store = new SqliteStore(db);
  t.mock.method(store, "close", () => {});
  const room = new Session(() => {}, ms, store);
  t.after(() => { room.dispose(); if (db.isOpen) db.close(); });
  return { room, db, store };
}

for (const risk of ["cost", "expired", "quota", "identity", "isolation"] as const) {
  test("08-1 공통 자격 · 작업 참조를 포함해도 두 미결 작업 중단 · " + risk, t => {
    const { room, db } = setup(t);
    const work = room.create(input(a)).current!;
    room.selectProject(b);
    room.create(input(b, "permission"));
    room.reportRisk("claude", risk, work);
    const current = room.snapshot().current!;
    assert.equal(current.stopIntent, "risk");
    const after = setup(t, db).room;
    assert.equal(after.snapshot().current?.error, current.error);
    const other = after.selectProject(a).current!;
    assert.equal(other.error, current.error);
    assert.throws(() => after.resume(other));
  });
}

for (const fault of ["expired", "credits_required", "auth_error", "allowed_warning"] as const) {
  test("08-1 조율기 · 제공자 위험을 수신한 뒤 비활성 작업에도 전파 · " + fault, async t => {
    const { room, db } = setup(t, undefined, 2);
    room.create(input(a, "approval"));
    room.selectProject(b);
    const original = MockProcess.prototype.run;
    const run = t.mock.method(MockProcess.prototype, "run", async function(this: MockProcess, ...args: Parameters<typeof original>) {
      if (fault === "expired" || args[0].provider !== "claude") return original.apply(this, args);
      await Promise.resolve();
      args[2]("stdout", Buffer.from(JSON.stringify({ type: fault }) + "\n"));
      return 1;
    });
    room.create(input(b, fault === "expired" ? fault : "normal"));
    for (let i = 0; i < 100 && room.snapshot().current?.status !== "cancelled"; i++) await delay(5);
    const current = room.snapshot().current!;
    assert.equal(current.status, "cancelled");
    assert.match(current.error!, fault === "credits_required" ? /비용 차단/ : fault === "allowed_warning" ? /한도 경고/ : /인증 만료/);
    if (fault === "allowed_warning") assert.doesNotMatch(current.error!, /소진/);
    assert.equal(run.mock.callCount(), 2);
    const after = setup(t, db).room.selectProject(a);
    assert.equal(after.current?.stopIntent, "risk");
    assert.equal(after.current?.error, current.error);
    assert.equal(after.current?.calls, 0);
    assert.equal(after.reapproval, undefined);
  });
}

test("08-1 저장 장애 뒤 철회로 승격하면 화면과 재시작의 중단 원인이 같다", t => {
  const { room, db } = setup(t);
  const active = room.create(input(a)).current!;
  db.exec("CREATE TRIGGER fault BEFORE UPDATE ON tasks BEGIN SELECT RAISE(IGNORE); END");
  assert.throws(() => room.cancel(active), /저장/);
  room.reportRisk("claude", "cost");
  room.reportRisk("codex", "identity");
  const locked = room.snapshot();
  assert.ok(locked.storageError);
  assert.equal(locked.current?.stopIntent, "risk");
  assert.match(locked.current!.error!, /비용/);
  db.exec("DROP TRIGGER fault");
  assert.equal(setup(t, db).room.snapshot().current?.error, locked.current!.error);
});

for (const intent of ["pause", "cancel", "risk"] as const) {
  test("08-1 종료 동결 · 미확정 갱신만 실패한 뒤 재시작 · " + intent, t => {
    const { db, store } = setup(t);
    const work = begin(input(a), a);
    store.save(work);
    prepare(work);
    store.save(work);
    if (intent === "risk") work.error = clockRisk;
    startStopping(work, intent);
    store.save(work);
    markUncertain(work);
    db.exec("CREATE TRIGGER fault BEFORE UPDATE ON tasks WHEN json_extract(NEW.snapshot,'$.status')='uncertain' BEGIN SELECT RAISE(IGNORE); END");
    assert.throws(() => store.save(work));
    db.exec("DROP TRIGGER fault");
    const after = setup(t, db).room;
    const restored = after.snapshot().current!;
    assert.equal(restored.status, "uncertain");
    assert.equal(restored.stopIntent, intent);
    assert.equal(restored.error, work.error);
    assert.equal(restored.attempts.filter(x => x.status === "uncertain").length, 2);
    assert.throws(() => after.resume(restored));
    after.selectProject(b);
    assert.throws(() => after.create(input(b)), /종료 미확정/);
    assert.equal(after.snapshot().current, null);
  });
}

test("08-1 시각 역전 · 첫 작업의 본 기록 실패 후 두 작업의 철회를 함께 복구", t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { room, db } = setup(t);
  room.create(input(a));
  room.selectProject(b);
  room.create(input(b));
  room.dispose();
  db.exec("CREATE TRIGGER fault BEFORE UPDATE ON tasks WHEN NEW.project_id='project-a' BEGIN SELECT RAISE(IGNORE); END");
  now -= 1000;
  assert.throws(() => setup(t, db));
  db.exec("DROP TRIGGER fault");
  now += 2000;
  const after = setup(t, db).room;
  for (const view of [after.snapshot(), after.selectProject(a)]) {
    assert.equal(view.current?.error, clockRisk);
    assert.equal(view.current?.status, "cancelled");
    assert.equal(view.reapproval, undefined);
  }
});

for (const phase of ["stopping", "uncertain"] as const) {
  test("08-1 정리 미확정과 " + phase + " 기록 실패 · 양쪽 동결과 최초 위험 보존", async t => {
    const { room, db, store } = setup(t, undefined, 2);
    const original = MockProcess.prototype.run;
    const run = t.mock.method(MockProcess.prototype, "run", async function(this: MockProcess, ...args: Parameters<typeof original>) {
      if (args[0].provider === "codex") return original.apply(this, args);
      await Promise.resolve();
      try { args[2]("stdout", Buffer.from('{"type":"credits_required"}\n')); }
      catch { assert.ok(args[1].aborted); }
      throw new CleanupFailure(["close_timeout"], new CliFailure("exit"));
    });
    room.create(input(a, "approval"));
    room.selectProject(b);
    db.exec("CREATE TRIGGER fault BEFORE UPDATE ON tasks WHEN json_extract(NEW.snapshot,'$.status')='" + phase +
      "' BEGIN SELECT RAISE(IGNORE); END");
    room.create(input(b));
    for (let i = 0; i < 100 && !room.snapshot().storageError; i++) await delay(5);
    assert.ok(room.snapshot().storageError);
    assert.equal(store.hasUnconfirmed(), true);
    assert.equal(room.snapshot().current?.status, "uncertain");
    const reason = room.snapshot().current!.error!;
    assert.match(reason, /Claude.*비용.*종료 미확정/);
    db.exec("DROP TRIGGER fault");
    db.exec("CREATE TRIGGER repeat BEFORE DELETE ON cleanup_fences BEGIN SELECT RAISE(IGNORE); END");
    assert.throws(() => new SqliteStore(db));
    assert.equal(db.prepare("SELECT count(*) n FROM cleanup_fences").get()?.n, 1);
    db.exec("DROP TRIGGER repeat");
    const after = setup(t, db).room;
    assert.equal(after.snapshot().current?.error, reason);
    assert.equal(after.snapshot().current?.status, "uncertain");
    assert.equal(after.snapshot().current?.attempts.filter(a => a.status === "uncertain").length, 2);
    const parked = after.selectProject(a);
    assert.match(parked.executionBlocked!, /종료 미확정/);
    assert.match(parked.current!.error!, /Claude.*비용/);
    assert.throws(() => after.create(input(a)), /종료 미확정/);
    assert.equal(run.mock.callCount(), 2);
  });
}

test("08-1 두 프로젝트의 시각 역전 · 활성 작업 재개 시 두 승인 모두 영구 철회", t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { room, db } = setup(t);
  room.create(input(a, "approval"));
  room.selectProject(b);
  const active = room.create(input(b)).current!;
  const paused = room.pause(active).current!;
  now -= 500;
  assert.equal(room.resume(paused).current?.error, clockRisk);
  now += 1000;
  const after = setup(t, db).room;
  assert.equal(after.snapshot().current?.error, clockRisk);
  assert.equal(after.selectProject(a).current?.error, clockRisk);
});
