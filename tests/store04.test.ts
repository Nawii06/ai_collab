import assert from "node:assert/strict";
import { approvedSharing } from "./sharing-fixture.ts";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { Project } from "../src/core/room.ts";
import { accept, begin, pauseWork, prepare, record, resumeWork, stop, startStopping, markUncertain } from "../src/core/room-state.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { ManualDesk } from "../src/main/manual.ts";
import { SlotBusyError, SqliteStore } from "../src/storage/sqlite.ts";

function task(projectId: Project) {
  return begin({
    ...approvedSharing(),
    requestId: randomUUID(), projectId, request: "합성 예산 검토", assignment: "auto",
    writer: "codex", workflow: "cross", maxRounds: 2, scenario: "normal",
  }, projectId);
}

function legacyDB() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE tasks(task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
             request_id TEXT NOT NULL, snapshot TEXT NOT NULL, UNIQUE(project_id, request_id)) STRICT;
           CREATE TABLE events(event_id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(task_id),
             seq INTEGER NOT NULL, UNIQUE(task_id, seq)) STRICT;
           CREATE TABLE selection(id INTEGER PRIMARY KEY, project_id TEXT NOT NULL) STRICT;
           INSERT INTO selection VALUES (1, 'project-b');
           PRAGMA user_version = 2`);
  for (const workflow of ["review", "debate", "unsupported"]) {
    const { attempts, revision, maxAttempts, ...work } = task("project-a");
    const old = { ...work, task: { ...work.task, workflow }, status: workflow === "review" ? "completed" : "running",
      calls: 4, rounds: 1 };
    db.prepare("INSERT INTO tasks VALUES(?,?,?,?)").run(work.taskId, "project-a", work.requestId, JSON.stringify(old));
    for (const e of work.events) db.prepare("INSERT INTO events VALUES(?,?,?)").run(e.eventId, e.taskId, e.seq);
  }
  return db;
}

test("T04-C | v2 과거 완료·진행은 이력으로만 이관하고 미상 방식은 원문 보존·격리한다", t => {
  const db = legacyDB();
  t.after(() => db.close());
  const old = db.prepare("SELECT * FROM tasks WHERE rowid = 3").get();
  const store = new SqliteStore(db);
  assert.equal(store.selected(), "project-b");
  assert.equal(store.latest("project-a"), null);
  assert.equal(store.latestManual("project-a"), null);
  const history = store.history("project-a");
  assert.deepEqual(history.map(w => w.task.workflow), ["consensus", "cross"]);
  assert.deepEqual(history.map(w => w.status), ["running", "completed"]);
  assert.ok(history.every(w => w.legacy && w.revision === 0 && w.calls === 4 && !w.attempts.length));
  assert.throws(() => store.save(history[0]!));
  assert.equal(db.prepare("SELECT count(*) AS n FROM quarantine").get()?.n, 1);
  assert.deepEqual(db.prepare("SELECT * FROM tasks WHERE rowid = 3").get(), old);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 4);
  const current = task("project-a");
  store.save(current);
  assert.deepEqual(new SqliteStore(db).latest("project-a"), current);
});

test("T04-C | v2 사건 색인 불일치는 이관 전체를 취소하고 이전 작업과 버전을 유지한다", t => {
  const db = legacyDB();
  t.after(() => db.close());
  db.exec("UPDATE events SET seq = 2 WHERE rowid = 2");
  const before = db.prepare("SELECT * FROM tasks").all();
  assert.throws(() => new SqliteStore(db), /사건 기록/);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 2);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'attempts'").get(), undefined);
  assert.deepEqual(db.prepare("SELECT * FROM tasks").all(), before);
});

test("T04-A/C | 다른 프로젝트가 두 번째 공급사를 점유하면 첫 자리·차감·사건까지 돌아간다", async t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  const a = task("project-a");
  const b = task("project-b");
  store.save(a);
  store.save(b);
  const jobs = prepare(a);
  store.save(a);
  store.arm(a);
  const first = jobs[0]!;
  store.checkStart(a, first.attemptId!, true);
  accept(a, first, await mockAnswer(first, false, new AbortController().signal));
  store.save(a);
  const start = structuredClone(b);
  prepare(b);
  assert.throws(() => store.save(b), SlotBusyError);
  assert.deepEqual(store.latest("project-b"), start);
  assert.equal(db.prepare("SELECT count(*) n FROM attempts WHERE task_id=?").get(b.taskId)?.n, 0);
  assert.equal(db.prepare("SELECT used FROM task_ledger WHERE task_id=?").get(b.taskId)?.used, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM events WHERE task_id=?").get(b.taskId)?.n, start.events.length);
  pauseWork(a, true);
  store.save(a);
  store.save(b);
  assert.deepEqual(new SqliteStore(db).latest("project-b"), b);
  assert.deepEqual(store.latest("project-a")?.attempts.map(a => a.status), ["succeeded", "interrupted"]);
  assert.equal(store.latest("project-a")?.calls, 2);
});

test("T04-C | 저장 직후 재시작 시 확정분·소비량 보존, 지연 도착·오래된 예약·버전 교체 거부", async t => {
  const db = new DatabaseSync(":memory:");
  let store = new SqliteStore(db);
  t.after(() => store.close());
  const work = task("project-a");
  store.save(work);
  const [a, b] = prepare(work);
  store.save(work);
  store.arm(work);
  store.checkStart(work, a!.attemptId!, true);
  accept(work, a!, await mockAnswer(a!, false, new AbortController().signal));
  store.save(work);
  const late = structuredClone(work);
  accept(late, b!, await mockAnswer(b!, false, new AbortController().signal));
  // 종료가 확인된 일시정지만 재승인할 수 있다. 실행 중 강제 종료는 별도로 미확정 동결한다.
  pauseWork(work, false);
  store.save(work);
  store = new SqliteStore(db);
  const restored = store.latest("project-a")!;
  pauseWork(restored, true);
  store.save(restored);
  assert.throws(() => store.save(late));
  assert.throws(() => resumeWork(restored), /재승인/);
  resumeWork(restored, restored.events.at(-1)!.eventId);
  store.save(restored);
  const [retry] = prepare(restored);
  store.save(restored);
  assert.equal(restored.calls, 3);
  assert.equal(restored.turns.length, 1);
  assert.equal(retry?.stepId, b!.stepId);
  assert.notEqual(retry?.attemptId, b!.attemptId);
  assert.throws(() => store.save(late));
  assert.throws(() => store.save({ ...restored, revision: 2 }));
  assert.throws(() => store.save({ ...restored, maxAttempts: 4 }));
  assert.throws(() => store.save({ ...restored, attempts: [...restored.attempts].reverse() }));
  assert.deepEqual(store.latest("project-a"), restored);
  stop(restored, "취소");
  store.save(restored);
  assert.throws(() => store.save(late));
});

test("T04-C | 중단 대기·미확정은 새 예약을 막고 미확정 시도는 재시작 뒤에도 슬롯을 차지한다", t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  const work = task("project-a");
  store.save(work);
  prepare(work);
  store.save(work);
  startStopping(work, "cancel");
  store.save(work);
  assert.throws(() => store.save({ ...work, status: "running" }));
  markUncertain(work);
  store.save(work);
  const other = task("project-b");
  const opened = new SqliteStore(db);
  opened.save(other);
  prepare(other);
  assert.throws(() => opened.save(other), SlotBusyError);
  assert.equal(opened.latest("project-a")?.status, "uncertain");
  assert.equal(opened.latest("project-b")?.calls, 0);
});

test("T04-C | 스냅숏과 원장의 상한·순번·시도 ID 불일치는 자동 보정하지 않는다", t => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  t.after(() => store.close());
  const work = task("project-a");
  store.save(work);
  prepare(work);
  store.save(work);
  for (const sql of ["UPDATE task_ledger SET used = 0", "UPDATE attempts SET ordinal = ordinal + 2",
    "UPDATE attempts SET attempt_id = 'other' WHERE ordinal = 1"]) {
    db.exec("BEGIN");
    db.exec(sql);
    assert.throws(() => new SqliteStore(db), /원장/);
    db.exec("ROLLBACK");
  }
  assert.deepEqual(store.latest("project-a"), work);
});

test("T04-A/C | 수동 미결은 재시작 후에도 공급사를 점유하고 원문 없이 승인 만료·사용량을 보존한다", t => {
  const db = new DatabaseSync(":memory:");
  let store = new SqliteStore(db);
  t.after(() => store.close());
  const first = task("project-a");
  stop(first, "취소");
  store.save(first);
  const desk = new ManualDesk();
  desk.start({ requestId: randomUUID(), projectId: "project-a", subject: "budget",
    request: "저장하지 않을 합성 요청문", assignment: "manual", writer: "codex", workflow: "cross",
    aliases: { codex: "A", claude: "B" } }, "project-a");
  const start = desk.persist()!;
  assert.throws(() => store.saveManual(desk.snapshot()!));
  store.saveManual(start);
  assert.equal(store.hasRequest("project-a", start.requestId, "handoff"), true);
  assert.equal(store.hasRequest("project-a", start.requestId, "mock"), false);
  assert.equal(store.latest("project-a"), null);
  assert.deepEqual(store.history("project-a"), [first]);
  const { taskId, revision } = start;
  desk.act({ action: "issue", taskId, revision, provider: "claude", reviewed: true,
    subscriptionOnly: true, previewId: start.cards.claude.preview.previewId }, "project-a");
  store.saveManual(desk.persist()!);
  store = new SqliteStore(db);
  const restored = new ManualDesk();
  restored.restore(store.latestManual("project-a")!);
  const expired = restored.persist()!;
  store.saveManual(expired);
  assert.equal(expired.status, "paused");
  assert.equal(expired.cards.claude.confirmAgain, true);
  assert.equal(expired.used, 1);
  const b = task("project-b");
  store.save(b);
  prepare(b);
  assert.throws(() => store.save(b), SlotBusyError);
  assert.equal(store.latest("project-b")?.calls, 0);
  restored.act({ action: "cancel", taskId, revision: expired.revision }, "project-a");
  store.saveManual(restored.persist()!);
  store.save(b);
  assert.equal(store.latest("project-b")?.calls, 2);
  assert.equal(store.latestManual("project-b"), null);
  const recent = task("project-a");
  store.save(recent);
  assert.equal(store.latestManual("project-a"), null);
  assert.equal(store.manualHistory("project-a")[0]?.used, 1);
  const json = db.prepare("SELECT snapshot FROM tasks WHERE task_id = ?").get(taskId)?.snapshot;
  assert.ok(typeof json === "string" && !json.includes("저장하지 않을 합성 요청문"));
});

test("T04-C | 두 건 반입 뒤 형식 불명은 기존 시도를 다시 열지 않고 새 요청만 허용한다", t => {
  const store = new SqliteStore(":memory:");
  t.after(() => store.close());
  const desk = new ManualDesk();
  desk.start({ requestId: randomUUID(), projectId: "project-a", subject: "budget", request: "합성 요청",
    assignment: "manual", writer: "codex", aliases: { codex: "A", claude: "B" } }, "project-a");
  const start = desk.persist()!;
  store.saveManual(start);
  const { taskId, revision } = start;
  for (const provider of ["codex", "claude"] as const) {
    desk.act({ action: "issue", taskId, revision, provider, reviewed: true, subscriptionOnly: true,
      previewId: start.cards[provider].preview.previewId }, "project-a");
    store.saveManual(desk.persist()!);
    desk.act({ action: "paste", taskId, revision, provider,
      attemptId: desk.snapshot()!.cards[provider].ticket!.attemptId,
      text: provider === "codex" ? "형식 미상 합성 반입" : "9명, 18000000원" }, "project-a");
    store.saveManual(desk.persist()!);
  }
  assert.equal(store.latestManual("project-a")?.status, "uncertain");
  assert.throws(() => store.saveManual(start));
  store.save(task("project-a"));
  assert.equal(store.latestManual("project-a"), null);
  assert.equal(store.manualHistory("project-a")[0]?.imported, 2);
});
