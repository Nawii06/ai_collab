import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { defaultSharing } from "../src/core/collaboration.ts";
import { begin, prepare, record, resumeWork } from "../src/core/room-state.ts";
import type { CreateInput } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

const project = "project-a";
function input(options: Partial<CreateInput> = {}): CreateInput {
  return { requestId: randomUUID(), request: "합성 작업", projectId: project, workflow: "cross",
    sharing: defaultSharing("budget"), assignment: "manual", writer: "codex", scenario: "normal", ...options };
}
function setup(t: TestContext, db = new DatabaseSync(":memory:")) {
  const store = new SqliteStore(db);
  t.mock.method(store, "close", () => {});
  const room = new Session(() => {}, 5000, store);
  t.after(() => { if (db.isOpen) db.close(); });
  t.after(() => room.dispose());
  return { db, room };
}

for (const field of ["pending", "question", "both"] as const) {
  test("08-1 인수 1 | 역할 선택 대기 누락 거부 · " + field, t => {
    const { db, room } = setup(t);
    const work = room.create(input({ scenario: "permission" })).current!;
    const paused = setup(t, db).room.snapshot().current!;
    assert.equal(paused.pending, "role");
    if (field !== "question") delete paused.pending;
    if (field !== "pending") delete paused.question;
    db.prepare("UPDATE tasks SET snapshot=? WHERE task_id=?").run(JSON.stringify(paused), work.taskId);
    assert.throws(() => new SqliteStore(db));
    assert.throws(() => resumeWork(paused));
  });
}
for (const action of ["risk", "cancel"] as const) {
  test("08-1 인수 2 | " + action + " 중 상태 기록 실패 후 재개 금지", t => {
    const { db, room } = setup(t);
    const paused = room.pause(room.create(input()).current!).current!;
    db.exec("CREATE TRIGGER fail_write BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
    assert.throws(() => action === "risk" ? room.reportRisk("codex", "identity", paused) : room.cancel(paused), /저장/);
    db.exec("DROP TRIGGER fail_write");
    const reopened = setup(t, db).room;
    const work = reopened.snapshot().current!;
    assert.equal(work.stopIntent, action);
    assert.equal(work.status, "cancelled");
    if (action === "risk") assert.match(work.error!, /신원 변경/);
    assert.throws(() => reopened.resume(work));
  });
}
test("08-1 인수 3 | 다른 프로젝트를 보는 동안 원래 작업 철회 유지", t => {
  const { room } = setup(t);
  const a = room.create(input()).current!;
  room.selectProject("project-b");
  const b = room.create(input({ projectId: "project-b" })).current!;
  room.reportRisk("claude", "approval", a);
  assert.deepEqual(room.snapshot().current, b);
  const parked = room.selectProject(project).current!;
  assert.equal(parked.stopIntent, "risk");
  assert.match(parked.error!, /승인 범위/);
  assert.throws(() => room.resume(parked));
});
for (const provider of ["codex", "claude"] as const) {
  for (const condition of ["단조 시계 만료", "벽시계 역전"]) {
    test("08-1 인수 4 | " + provider + " 방향 " + condition, t => {
      const { room } = setup(t);
      let tick = 10, wall = Date.now();
      t.mock.method(performance, "now", () => tick);
      t.mock.method(Date, "now", () => wall);
      const sharing = defaultSharing("budget");
      sharing[provider].minutes = 1;
      const work = room.create(input({ sharing })).current!;
      tick += 1000;
      wall += 1000;
      room.pause(work);
      tick += condition === "단조 시계 만료" ? 60_000 : 20;
      wall += condition === "단조 시계 만료" ? 50 : -500;
      const next = room.resume(work).current!;
      assert.equal(next.stopIntent, "risk");
      assert.equal(next.calls, 0);
      if (tick > 60000) assert.ok(next.error!.startsWith(provider === "codex" ? "GPT" : "Claude"));
    });
  }
}
test("08-1 인수 5 | 프로그램 종료 후 재개 명령만으로는 과거 양방향 승인 재사용 불가", t => {
  const { room, db } = setup(t);
  room.create(input());
  const recovered = setup(t, db).room;
  const paused = recovered.snapshot().current!;
  assert.equal(paused.status, "paused");
  assert.throws(() => recovered.resume(paused), /재승인/);
  assert.equal(recovered.snapshot().current?.calls, 0);
});
for (const mode of ["mock", "live"] as const) {
  test("08-1 인수 9 | 과거 " + mode + " 중복 요청은 저장 오류 없이 처리", t => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE tasks(task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL, snapshot TEXT NOT NULL, UNIQUE(project_id,request_id)) STRICT; PRAGMA user_version=1");
    const data = input();
    const { revision, attempts, maxAttempts, ...old } = begin(data, project);
    Object.assign(old.task, { mode, workflow: "review" });
    db.prepare("INSERT INTO tasks VALUES(?,?,?,?)").run(old.taskId, project, old.requestId, JSON.stringify(old));
    const { room } = setup(t, db);
    if (mode === "mock") assert.deepEqual(room.create(data).receipt,
      { requestId: old.requestId, taskId: old.taskId, mode: "legacy", duplicate: true });
    else assert.throws(() => room.create(data), /격리/);
    assert.equal(room.snapshot().storageError, undefined);
    assert.equal(room.snapshot().current, null);
    assert.equal(room.create(input()).current?.status, "running");
  });
}

test("08-1 인수 1 | 권한 대기 질문과 사유의 동시 교체, 실행 상태 위장 거부", t => {
  const { db, room } = setup(t);
  const pending = room.create(input({ assignment: "auto", scenario: "permission" })).current!;
  for (const change of ["문구", "실행"]) {
    const forged = structuredClone(pending);
    if (change === "문구") {
      forged.question = forged.reason = "변경하지 않아도 됨";
      Object.assign(forged.events[0]!, { summary: "모의 자동 조율 · " + forged.question });
    } else {
      forged.status = "running";
      delete forged.question;
      delete forged.pending;
      assert.throws(() => prepare(forged));
    }
    db.prepare("UPDATE tasks SET snapshot=?").run(JSON.stringify(forged));
    assert.throws(() => new SqliteStore(db));
  }
  db.prepare("UPDATE tasks SET snapshot=?").run(JSON.stringify(pending));
  const restored = setup(t, db).room;
  const { current, reapproval } = restored.snapshot();
  assert.throws(() => restored.resume(current!), /재승인/);
  const waiting = restored.resume({ ...current!, reapproval: reapproval! }).current!;
  assert.equal(waiting.pending, "role");
  const swapped = restored.choose({ ...waiting, choice: "reassign" }).current!;
  assert.equal(swapped.revision, 2);
  assert.equal(swapped.task.writer, "claude");
  assert.equal(swapped.grant?.issued, pending.grant?.issued);
});

for (const cause of ["ABORT, '합성 오류'", "IGNORE"]) {
  test("08-1 인수 2 | 중단 보조 기록 실패 시 기존 상태 원장으로 중단 확정 · " + cause, t => {
    const { room, db } = setup(t);
    room.cancel(room.create(input()).current!);
    const work = room.pause(room.create(input()).current!).current!;
    db.exec("CREATE TRIGGER fail_fence BEFORE INSERT ON stop_fences BEGIN SELECT RAISE(" + cause + "); END");
    room.reportRisk("claude", "identity", work);
    assert.equal(room.snapshot().current?.status, "cancelled");
    db.exec("DROP TRIGGER fail_fence");
    const reopened = setup(t, db).room;
    const after = reopened.snapshot().current!;
    assert.equal(after.stopIntent, "risk");
    assert.match(after.error!, /신원 변경/);
    assert.throws(() => reopened.resume(after));
  });
}

test("08-1 인수 3 | 작업이 지정되지 않은 제공자 철회도 전환 중인 작업에 적용", t => {
  const { room } = setup(t);
  room.create(input());
  room.selectProject("project-b");
  room.reportRisk("claude", "identity");
  assert.equal(room.selectProject(project).current?.stopIntent, "risk");
});

test("08-1 인수 2·3 | 양쪽 프로젝트 본 기록이 모두 실패해도 제공자 공통 철회는 모두 보존", t => {
  const { room, db } = setup(t);
  room.create(input());
  room.selectProject("project-b");
  room.create(input({ projectId: "project-b" }));
  db.exec("CREATE TRIGGER fail_all BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
  assert.throws(() => room.reportRisk("codex", "cost"), /저장/);
  db.exec("DROP TRIGGER fail_all");
  const restored = setup(t, db).room;
  for (const state of [restored.snapshot(), restored.selectProject(project)]) {
    assert.equal(state.current?.stopIntent, "risk");
    assert.match(state.current!.error!, /비용/);
    assert.equal(state.current!.calls, 0);
  }
});

test("08-1 인수 4 | 다시 여는 시점의 시각 역전은 나중에 시계를 돌려도 무효", t => {
  let wall = Date.now();
  t.mock.method(Date, "now", () => wall);
  const { room, db } = setup(t);
  const task = room.create(input()).current!;
  wall += 20_000;
  room.pause(task);
  wall -= 10_000;
  const again = setup(t, db).room;
  wall += 15_000;
  const { current, reapproval } = again.snapshot();
  const after = current!.status === "paused" ?
    again.resume({ ...current!, reapproval: reapproval! }).current! : current!;
  assert.equal(after.stopIntent, "risk");
  assert.equal(after.calls, 0);
});

test("08-1 인수 2·3 | 비활성 프로젝트의 중단 저장 무시와 복구 실패에도 최초 철회 우선", t => {
  const { db, room } = setup(t);
  const a = room.create(input()).current!;
  room.selectProject("project-b");
  const other = new SqliteStore(db);
  const parked = other.latest(project)!;
  db.exec("CREATE TRIGGER ignore_stop BEFORE UPDATE ON tasks BEGIN SELECT RAISE(IGNORE); END");
  assert.throws(() => room.reportRisk("claude", "cost", a), /저장/);
  assert.throws(() => new SqliteStore(db));
  assert.throws(() => other.save(parked), /중단/);
  db.exec("DROP TRIGGER ignore_stop");
  const restored = setup(t, db).room;
  assert.equal(restored.snapshot().current, null);
  const stopped = restored.selectProject(project).current!;
  assert.equal(stopped.status, "cancelled");
  assert.match(stopped.error!, /Claude.*비용/);
  assert.equal(stopped.calls, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM stop_fences").get()?.n, 0);
});

test("08-1 인수 3 | 전환 직전 참조의 철회가 돌아온 뒤 도착해도 보존", t => {
  const { room } = setup(t);
  const a = room.create(input()).current!;
  room.selectProject("project-b");
  room.selectProject(project);
  room.reportRisk("codex", "quota", a);
  assert.match(room.snapshot().current!.error!, /한도/);
  assert.equal(room.snapshot().current!.stopIntent, "risk");
});

test("08-1 인수 4 | 프로젝트 복귀 시 짧은 방향의 단조 기한은 재승인으로 연장 불가", t => {
  const { room } = setup(t);
  let tick = 5;
  t.mock.method(performance, "now", () => tick);
  const sharing = defaultSharing("budget");
  sharing.claude.minutes = 1;
  room.create(input({ sharing }));
  room.selectProject("project-b");
  tick += 60000;
  const back = room.selectProject(project);
  const denied = room.resume({ ...back.current!, reapproval: back.reapproval! }).current!;
  assert.equal(denied.stopIntent, "risk");
  assert.match(denied.error!, /Claude.*유효 시간/);
  assert.equal(denied.calls, 0);
});

test("08-1 인수 5 | 창을 다시 열 때마다 확인값을 교체하고 승인 사건 위장·재사용 차단", t => {
  const { db, room } = setup(t);
  const task = room.create(input()).current!;
  room.pause(task);
  const first = setup(t, db).room.snapshot();
  const restored = setup(t, db).room;
  const { current, reapproval } = restored.snapshot();
  assert.ok(first.reapproval && reapproval && first.reapproval !== reapproval);
  assert.throws(() => restored.resume({ ...current!, reapproval: first.reapproval! }), /재승인/);
  assert.throws(() => resumeWork(structuredClone(current!)), /재승인/);
  const forged = structuredClone(current!);
  forged.status = "running";
  record(forged, "user", "status", "복구 후 전달 범위 재승인 · 기존 필드와 최초 기한 유지");
  assert.throws(() => new SqliteStore(db).save(forged));
  const confirmed = restored.resume({ ...current!, reapproval });
  assert.equal(confirmed.current?.status, "running");
  assert.equal(confirmed.reapproval, undefined);
  assert.deepEqual(confirmed.current?.grant, task.grant);
  assert.ok(!JSON.stringify(confirmed).includes(reapproval));
  const again = restored.pause(confirmed.current!).current!;
  assert.throws(() => restored.resume({ ...again, reapproval }), /재승인/);
  const event = again.events.find(e => e.renewal === current!.events.at(-1)?.eventId)!;
  assert.equal(event.source, "user");
  Object.assign(event, { renewal: randomUUID() });
  db.prepare("UPDATE tasks SET snapshot=?").run(JSON.stringify(again));
  assert.throws(() => new SqliteStore(db));
});
