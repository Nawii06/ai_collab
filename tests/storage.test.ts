import assert from "node:assert/strict";
import { approvedSharing } from "./sharing-fixture.ts";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { WorkEvent } from "../src/core/contracts.ts";
import type { Project, RoomTask } from "../src/core/room.ts";
import { accept, begin, pauseWork, prepare, stop } from "../src/core/room-state.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

function event(work: RoomTask, seq: number): WorkEvent {
  return {
    taskId: work.taskId, attemptId: work.attemptId, eventId: randomUUID(), seq,
    at: new Date().toISOString(), source: "system", kind: "status", summary: "합성 작업 진행",
  };
}

function active() {
  return begin({ requestId: randomUUID(), assignment: "auto", workflow: "cross",
    ...approvedSharing(),
    writer: "codex", request: "합성 예산 검산", scenario: "normal" }, "project-a");
}

function sample(projectId: Project = "project-a"): RoomTask {
  const taskId = randomUUID();
  const work: RoomTask = {
    taskId, requestId: randomUUID(), attemptId: randomUUID(), status: "running",
    subject: "budget", scenario: "normal", reason: "합성 예산 검토",
    revision: 1, maxAttempts: 6, attempts: [], calls: 0, rounds: 0, events: [], turns: [],
    task: {
      taskId, projectId, mode: "mock", assignment: "auto", workflow: "cross",
      writer: "codex", reviewer: "claude", request: "예산 검산", maxRounds: 2,
    },
    providers: {
      codex: { attemptId: randomUUID(), status: "completed", stage: "작성 완료" },
      claude: { attemptId: randomUUID(), status: "running", stage: "검토 중" },
    },
  };
  work.events = [event(work, 1)];
  return work;
}

function versionOne(...tasks: RoomTask[]) {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE tasks(
    task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL,
    snapshot TEXT NOT NULL, UNIQUE(project_id, request_id)
  ) STRICT; PRAGMA user_version = 1`);
  const insert = db.prepare("INSERT INTO tasks VALUES (?, ?, ?, ?)");
  for (const work of tasks) insert.run(work.taskId, work.task.projectId, work.requestId, JSON.stringify(work));
  return db;
}

test("T04-C | 조회, 요청 중복, 소유권과 선택을 프로젝트별로 구분한다", t => {
  const store = new SqliteStore(":memory:");
  t.after(() => store.close());
  const a = sample();
  const b = { ...sample("project-b"), requestId: a.requestId };
  store.save(a);
  assert.equal(store.selected(), "project-a");
  assert.equal(store.latest("project-b"), null);
  assert.deepEqual(store.history("project-b"), []);
  assert.equal(store.hasRequest("project-a", a.requestId), true);
  assert.equal(store.hasRequest("project-b", a.requestId), false);
  assert.throws(() => store.save({ ...sample(), requestId: a.requestId }));
  assert.throws(() => store.save({ ...a, task: { ...a.task, projectId: "project-b" } }));
  assert.throws(() => store.save({ ...a, requestId: randomUUID() }));
  store.save(b);
  store.select("project-b");
  assert.throws(() => store.select("project-c"));
  assert.equal(store.selected(), "project-b");
  assert.deepEqual(store.history("project-a"), [a]);
  assert.deepEqual(store.history("project-b"), [b]);
  assert.throws(() => store.history("project-a' OR 1=1 --"));
});

test("T04-C | 최근 작업 20개만 새 작업 순서로 표시하고 오래된 요청도 기억한다", t => {
  const store = new SqliteStore(":memory:");
  t.after(() => store.close());
  const first = { ...sample(), status: "cancelled" } as const;
  store.save(first);
  const tasks = Array.from({ length: 20 }, () => ({ ...sample(), status: "cancelled" } as const));
  for (const work of tasks) store.save(work);
  store.save(tasks.at(-1)!);
  assert.deepEqual(store.latest("project-a"), tasks.at(-1));
  assert.deepEqual(store.history("project-a"), tasks.reverse());
  assert.ok(store.hasRequest("project-a", first.requestId));
});

test("T04-C | 기존 사건의 수정·삭제와 종료 후 상태 변경, 호출 수 되돌리기를 거부한다", async t => {
  const store = new SqliteStore(":memory:");
  t.after(() => store.close());
  const work = active();
  store.save(work);
  const job = prepare(work)[0]!;
  store.save(work);
  store.arm(work);
  store.checkStart(work, job.attemptId!, true);
  accept(work, job, await mockAnswer(job, false, new AbortController().signal));
  store.save(work);
  store.save(work);
  assert.throws(() => store.save({ ...work, turns: [] }));
  const first = work.events[0]!;
  const next = work.events.length + 1;
  for (const events of [
    [], [{ ...first, summary: "변경" }, ...work.events.slice(1)],
    [...work.events, event(work, 1)], [...work.events, event(work, next + 1)],
    [...work.events, event(sample("project-b"), next)],
    [...work.events, { ...event(work, next), attemptId: randomUUID() }],
    [...work.events, { ...work.events.at(-1)!, eventId: randomUUID(), seq: next }],
  ]) assert.throws(() => store.save({ ...work, events }));
  assert.throws(() => store.save({ ...work, status: "stopping" }));
  assert.throws(() => store.save({ ...work, calls: 0 }));
  assert.throws(() => store.save({ ...work, calls: 7 }));
  assert.throws(() => store.save({ ...work, rounds: 3 }));
  const stopped = structuredClone(work);
  stop(stopped, "시험 중단");
  store.save(stopped);
  assert.throws(() => store.save({ ...stopped, status: "completed" }));
  assert.deepEqual(store.latest("project-a"), stopped);
});

test("08-1 재검토 7 | 임의의 시스템 진행 문구를 실제 조율 상태로 저장하지 않는다", t => {
  const store = new SqliteStore(":memory:");
  t.after(() => store.close());
  const work = active();
  store.save(work);
  assert.throws(() => store.save({ ...work, events: [...work.events, event(work, 2)] }), /작업 기록/);
  assert.deepEqual(store.latest("project-a"), work);
});

test("T04-C | 후속 사건 저장이 실패하면 같은 트랜잭션의 상태 변경과 선행 사건도 취소한다", t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  const a = active();
  const b = sample("project-b");
  store.save(a);
  store.save(b);
  const paused = structuredClone(a);
  pauseWork(paused, false);
  const invalid = structuredClone(paused);
  stop(invalid, "시험 취소");
  Object.assign(invalid.events[2]!, { eventId: b.events[0]!.eventId });
  assert.throws(() => store.save(invalid), /UNIQUE/);
  assert.equal(db.isTransaction, false);
  assert.deepEqual(store.latest("project-a"), a);
  assert.deepEqual(store.latest("project-b"), b);
  assert.equal(db.prepare("SELECT count(*) AS n FROM events").get()?.n, 2);
  assert.throws(() => db.prepare("INSERT INTO events VALUES (?, ?, ?)").run(randomUUID(), a.taskId, 1));
  store.save(paused);
  assert.equal(db.prepare("SELECT count(*) AS n FROM events").get()?.n, 3);
});

test("T04-C | v1 작업을 보존하며 v3로 이관하고 다시 열어도 선택과 이력이 유지된다", t => {
  const a = sample();
  const b = sample("project-b");
  const db = versionOne(a, b);
  t.after(() => db.close());
  const store = new SqliteStore(db);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 4);
  assert.equal(db.prepare("SELECT count(*) AS n FROM events").get()?.n, 2);
  assert.deepEqual(store.latest("project-a"), a);
  assert.deepEqual(store.latest("project-b"), b);
  store.select("project-b");
  const restored = new SqliteStore(db);
  assert.equal(restored.selected(), "project-b");
  assert.deepEqual(restored.history("project-b"), [b]);
  assert.equal(restored.latest("project-a")?.providers.codex.status, "completed");
});

test("T04-C | 이관 중 사건 충돌이 발생하면 기존 버전과 작업을 보존한다", t => {
  const a = sample();
  const b = sample("project-b");
  b.events = [{ ...event(b, 1), eventId: a.events[0]!.eventId }];
  const db = versionOne(a, b);
  t.after(() => db.close());
  const before = db.prepare("SELECT * FROM tasks").all();
  assert.throws(() => new SqliteStore(db));
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 1);
  assert.deepEqual(db.prepare("SELECT * FROM tasks").all(), before);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'events'").get(), undefined);
});

test("T04-C | 알 수 없는 버전, 다른 DB, 손상된 기록은 덮어쓰지 않는다", t => {
  const db = versionOne(sample());
  t.after(() => db.close());
  for (const version of [99, 0]) {
    db.exec("PRAGMA user_version = " + version);
    assert.throws(() => new SqliteStore(db));
    assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, version);
  }
  db.exec("PRAGMA user_version = 1");
  const store = new SqliteStore(db);
  for (const [path, value] of [["$.subject", "unknown"], ["$.task.reviewer", "codex"], ["$.task.mode", "live"]] as const) {
    db.exec("BEGIN");
    db.prepare("UPDATE tasks SET snapshot = json_set(snapshot, ?, ?)").run(path, value);
    assert.throws(() => new SqliteStore(db), /작업 기록/);
    db.exec("ROLLBACK");
  }
  db.exec("UPDATE tasks SET snapshot = '잘못된 합성 데이터'");
  assert.throws(() => new SqliteStore(db), /작업 기록/);
  assert.throws(() => store.latest("project-a"), /작업 기록/);
  assert.equal(db.prepare("SELECT snapshot FROM tasks").get()?.snapshot, "잘못된 합성 데이터");
});
