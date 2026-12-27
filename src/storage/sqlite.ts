import { randomUUID } from "node:crypto";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { callLimit } from "../core/collaboration.ts";
import type { Project, RoomStore, RoomTask } from "../core/room.ts";

type Row = Record<string, SQLOutputValue>;
const statuses = new Set(["queued", "running", "waiting_approval", "paused", "completed", "failed", "cancelled"]);
const providers = new Set(["codex", "claude"]);
const allTasks = "SELECT task_id, project_id, request_id, snapshot FROM tasks ORDER BY rowid";

function project(value: unknown): Project {
  if (value !== "project-a" && value !== "project-b") throw new Error("프로젝트를 확인하세요.");
  return value;
}

function transaction(db: DatabaseSync, write: () => void) {
  db.exec("BEGIN IMMEDIATE");
  try {
    write();
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

// 행의 소유권과 JSON의 소유권을 함께 확인한다. 원문이 포함될 수 있는 JSON 오류는 전달하지 않는다.
function readTask(row: Row): RoomTask {
  try {
    if (typeof row.snapshot !== "string") throw new Error();
    const work: RoomTask = JSON.parse(row.snapshot);
    if (work.task.projectId !== project(row.project_id) || work.task.mode !== "mock" ||
        !work.taskId || work.taskId !== row.task_id || work.taskId !== work.task.taskId ||
        !work.requestId || work.requestId !== row.request_id || !work.attemptId ||
        typeof work.task.request !== "string" || work.task.request.length > 2000 || !statuses.has(work.status) ||
        !["budget", "notice", "uncertain"].includes(work.subject) ||
        !["normal", "auth", "failure", "approval", "permission", "conflict"].includes(work.scenario) ||
        !["auto", "manual"].includes(work.task.assignment) ||
        !["parallel", "review", "debate"].includes(work.task.workflow) ||
        !providers.has(work.task.writer) || !providers.has(work.task.reviewer) || work.task.writer === work.task.reviewer ||
        (work.status === "waiting_approval" && (!work.pending || !work.question)) ||
        (work.pending !== undefined && !["share", "role", "decision"].includes(work.pending)) ||
        !statuses.has(work.providers.codex.status) || !statuses.has(work.providers.claude.status) ||
        !Number.isInteger(work.calls) || work.calls < 0 || work.calls > callLimit ||
        ![1, 2].includes(work.task.maxRounds) ||
        !Number.isInteger(work.rounds) || work.rounds < 0 || work.rounds > work.task.maxRounds ||
        !Array.isArray(work.turns) || work.turns.length > work.calls || !Array.isArray(work.events) ||
        work.turns.some(t => !providers.has(t.provider) || !["initial", "challenge", "revision"].includes(t.phase) ||
          !Number.isInteger(t.round) || t.round < 0 || t.round > work.task.maxRounds || !t.answer) ||
        work.events.some((e, i) => e.taskId !== work.taskId || e.seq !== i + 1 ||
          !["codex", "claude", "user", "system"].includes(e.source) ||
          !e.eventId || !e.attemptId || typeof e.summary !== "string")) throw new Error();
    return work;
  } catch {
    throw new Error("작업 기록의 형식 또는 소유권을 확인할 수 없습니다.");
  }
}

function appendEvents(db: DatabaseSync, work: RoomTask, offset: number) {
  const insert = db.prepare("INSERT INTO events(event_id, task_id, seq) VALUES (?, ?, ?)");
  for (const event of work.events.slice(offset)) insert.run(event.eventId, work.taskId, event.seq);
}

function initialize(db: DatabaseSync) {
  db.exec("PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF");
  const version = db.prepare("PRAGMA user_version").get()?.user_version;
  if (version !== 0 && version !== 1 && version !== 2) throw new Error("지원하지 않는 저장소 버전입니다.");
  if (db.prepare("PRAGMA quick_check(1)").get()?.quick_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()) throw new Error("저장소가 손상되었습니다.");
  if (version === 2) {
    // 현재 형식은 읽기만 한다. 테이블 부재나 손상을 자동 초기화로 덮지 않는다.
    project(db.prepare("SELECT project_id FROM selection WHERE id = 1").get()?.project_id);
    const index = db.prepare("SELECT event_id, seq FROM events WHERE task_id = ? ORDER BY seq");
    for (const row of db.prepare(allTasks).iterate()) {
      const work = readTask(row);
      const entries = index.all(work.taskId);
      if (entries.length !== work.events.length || entries.some((entry, i) =>
        entry.event_id !== work.events[i]?.eventId || entry.seq !== work.events[i]?.seq)) {
        throw new Error("사건 기록이 일치하지 않습니다.");
      }
    }
    return;
  }
  if (version === 0 && db.prepare("SELECT 1 FROM sqlite_schema").get()) {
    throw new Error("다른 형식의 저장소를 초기화할 수 없습니다.");
  }
  const location = db.location();
  if (version === 1 && location) {
    // SQLite가 직접 일관된 사본을 만든 뒤에만 이관한다. 실패하면 원본을 변경하지 않는다.
    db.prepare("VACUUM INTO ?").run(location + ".v1-" + randomUUID() + ".sqlite");
  }
  transaction(db, () => {
    if (version === 0) {
      db.exec(`CREATE TABLE tasks(
        task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL,
        snapshot TEXT NOT NULL, UNIQUE(project_id, request_id)
      ) STRICT`);
    }
    // v1의 작업 사본은 그대로 두고 조회 인덱스, 사건 중복 제약과 프로젝트 선택만 추가한다.
    db.exec(`
      CREATE INDEX tasks_by_project ON tasks(project_id);
      CREATE TABLE events(
        event_id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(task_id),
        seq INTEGER NOT NULL CHECK(seq > 0), UNIQUE(task_id, seq)
      ) STRICT;
      CREATE TABLE selection(
        id INTEGER PRIMARY KEY CHECK(id = 1),
        project_id TEXT NOT NULL CHECK(project_id IN ('project-a', 'project-b'))
      ) STRICT;
      INSERT INTO selection VALUES (1, 'project-a');
    `);
    for (const row of db.prepare(allTasks).iterate()) appendEvents(db, readTask(row), 0);
    db.exec("PRAGMA user_version = 2");
  });
}

export class SqliteStore implements RoomStore {
  readonly #db: DatabaseSync;

  constructor(filename: string | DatabaseSync) {
    this.#db = typeof filename === "string" ? new DatabaseSync(filename) : filename;
    try {
      initialize(this.#db);
    } catch (error) {
      if (typeof filename === "string") this.#db.close();
      throw error;
    }
  }

  save(work: RoomTask): void {
    const db = this.#db;
    const { taskId, requestId } = work;
    const projectId = project(work.task.projectId);
    const snapshot = JSON.stringify(work);
    const next = readTask({ task_id: taskId, request_id: requestId, project_id: projectId, snapshot });
    transaction(db, () => {
      const previous = db.prepare("SELECT * FROM tasks WHERE task_id = ?").get(taskId);
      if (!previous) {
        db.prepare("INSERT INTO tasks(task_id, project_id, request_id, snapshot) VALUES (?, ?, ?, ?)")
          .run(taskId, projectId, requestId, snapshot);
        appendEvents(db, next, 0);
        return;
      }
      const saved = readTask(previous);
      if (saved.task.projectId !== projectId || saved.requestId !== requestId ||
          next.calls < saved.calls || next.rounds < saved.rounds ||
          ((saved.status === "completed" || saved.status === "cancelled") && next.status !== saved.status) ||
          !isDeepStrictEqual(saved.turns, next.turns.slice(0, saved.turns.length)) ||
          !isDeepStrictEqual(saved.events, next.events.slice(0, saved.events.length))) {
        throw new Error("기존 작업의 소유권이나 사건 이력을 바꿀 수 없습니다.");
      }
      db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ? AND project_id = ?")
        .run(snapshot, taskId, projectId);
      appendEvents(db, next, saved.events.length);
    });
  }

  latest(projectId: string): RoomTask | null {
    const row = this.#db.prepare("SELECT * FROM tasks WHERE project_id = ? ORDER BY rowid DESC LIMIT 1")
      .get(project(projectId));
    return row ? readTask(row) : null;
  }

  history(projectId: string): RoomTask[] {
    return this.#db.prepare("SELECT * FROM tasks WHERE project_id = ? ORDER BY rowid DESC LIMIT 20")
      .all(project(projectId)).map(readTask);
  }

  hasRequest(projectId: string, requestId: string): boolean {
    return Boolean(this.#db.prepare("SELECT 1 FROM tasks WHERE project_id = ? AND request_id = ?")
      .get(project(projectId), requestId));
  }

  selected(): Project {
    return project(this.#db.prepare("SELECT project_id FROM selection WHERE id = 1").get()?.project_id);
  }

  select(projectId: string): void {
    this.#db.prepare("UPDATE selection SET project_id = ? WHERE id = 1").run(project(projectId));
  }

  close(): void {
    if (this.#db.isOpen) this.#db.close();
  }
}
