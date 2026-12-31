import type { DatabaseSync } from "node:sqlite";
import type { CopyRecord, CopyState, ToolRef } from "../core/tools.ts";
import { copyAgreed, copyGrant, sameTask, toolRef, validTarget } from "../core/tools.ts";
import { renderCopy } from "../tools/formats.ts";
import { digest as hash, sourceBytes } from "../tools/workspace.ts";
import { readWork, type Work } from "./ledger.ts";

export type Space = { fileId: string; version: string; stamp: string };
export type Ticket = Omit<CopyRecord, "state"> & ToolRef & {
  fileId: string; version: string; stamp: string; agreed: boolean; contentHash: string;
  expires: number; fingerprint: string;
  // 기존 v4 표에는 당시 사건과 대상 경로 해시가 없었다. 신규 발급은 두 항목 모두 필수다.
  eventId?: string; targetHash?: string; grantId?: string;
};

export const copyLifetime = 120_000;
export function copyFingerprint(fixed: Omit<Ticket, "fingerprint">, source: string) {
  return hash(JSON.stringify({ action: "create_copy", role: "writer", fixed, source }));
}

export function installCopies(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE file_spaces(
      task_id TEXT PRIMARY KEY REFERENCES task_ledger(task_id),
      file_id TEXT UNIQUE NOT NULL, version TEXT NOT NULL, stamp TEXT NOT NULL
    ) STRICT;
    CREATE TABLE copy_orders(
      id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES file_spaces(task_id),
      ticket TEXT NOT NULL, state TEXT NOT NULL, consumed INTEGER NOT NULL CHECK(consumed IN (0,1))
    ) STRICT;
    CREATE UNIQUE INDEX pending_copy ON copy_orders(task_id) WHERE state='pending';
    CREATE TABLE copy_events(
      id TEXT NOT NULL REFERENCES copy_orders(id), seq INTEGER NOT NULL, state TEXT NOT NULL,
      at INTEGER NOT NULL, PRIMARY KEY(id,seq), UNIQUE(id,state)
    ) STRICT;
  `);
}

const next: Partial<Record<CopyState, readonly CopyState[]>> = {
  pending: ["declined", "cancelled", "expired", "blocked", "intent", "conflict"],
  intent: ["writing", "failed", "blocked"],
  writing: ["saved", "failed", "uncertain", "conflict", "blocked", "matched"],
};

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("사본 승인 기록을 확인하세요.");
}
const uuid = (value: string) => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const digest = (value: string) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const ticketFields = new Set<string>([
  "id", "taskId", "projectId", "mode", "revision", "writer", "subject", "agreed", "fileId", "name", "format",
  "bytes", "expires", "fingerprint", "contentHash", "version", "stamp", "eventId", "targetHash", "grantId",
] satisfies (keyof Ticket)[]);

function decode(text: unknown, id: unknown, task: unknown): Ticket {
  check(typeof text === "string" && text.length <= 4096);
  let t: Ticket;
  try { t = JSON.parse(text); } catch { throw new Error("잘못된 사본 기록입니다."); }
  check(t && JSON.stringify(t) === text && Object.keys(t).every(k => ticketFields.has(k)) &&
    (t.grantId === undefined || digest(t.grantId)) &&
    (t.eventId === undefined && t.targetHash === undefined ||
      t.eventId !== undefined && uuid(t.eventId) && t.targetHash !== undefined && digest(t.targetHash)) &&
    t.id === id && uuid(t.id) && t.taskId === task && uuid(t.taskId) && uuid(t.fileId) &&
    (t.projectId === "project-a" || t.projectId === "project-b") && (t.mode === "mock" || t.mode === "handoff") &&
    Number.isSafeInteger(t.revision) && t.revision > 0 && (t.writer === "codex" || t.writer === "claude") &&
    typeof t.agreed === "boolean" && validTarget(t.subject, t.format, t.name) &&
    Number.isSafeInteger(t.bytes) && t.bytes > 0 && t.bytes <= 1048576 && Number.isSafeInteger(t.expires) &&
    t.expires > copyLifetime &&
    [t.fingerprint, t.contentHash, t.version, t.stamp].every(digest));
  return t;
}

type Origin = { ref: ToolRef; agreed: boolean; events: string[]; space: Space; grantId: string | undefined };
function verifyTicket(t: Ticket, { ref, agreed, events, space, grantId }: Origin) {
  check(sameTask(t, ref) && t.agreed === agreed && t.fileId === space.fileId && t.version === space.version &&
    t.grantId === grantId && (ref.subject === "budget" || ref.subject === "budgetB"));
  const body = renderCopy(ref.subject, t.format, ref.mode, agreed);
  check(Buffer.byteLength(body) === t.bytes && hash(body) === t.contentHash);
  if (t.eventId === undefined) {
    check(grantId === undefined);
  } else {
    const { fingerprint, ...fixed } = t;
    check(events.includes(t.eventId) && copyFingerprint(fixed, space.stamp) === fingerprint);
  }
}

// 승인 소비·쓰기 의도를 먼저 커밋한다. 최종 대조와 로컬 배타 생성만 별도 잠금으로 묶는다.
export class CopyLedger {
  readonly #db: DatabaseSync;
  readonly #verifyLedger: (db: DatabaseSync, work: Work) => void;
  readonly #checkWritable: (db: DatabaseSync) => void;
  constructor(db: DatabaseSync, verifyLedger: (db: DatabaseSync, work: Work) => void,
    checkWritable: (db: DatabaseSync) => void) {
    this.#db = db;
    this.#verifyLedger = verifyLedger;
    this.#checkWritable = checkWritable;
  }

  #write<T>(fn: () => T) {
    const db = this.#db;
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw new Error("사본 상태를 기록하지 못했습니다. 다시 쓰기 전에 기록을 대조하세요.");
    }
  }

  // 과거 작업의 사본도 해당 작업으로 대조한다. 최신 작업이나 화면의 선택값으로 추정하지 않는다.
  #origin(taskId: string, space = this.space(taskId)): Origin {
    const row = this.#db.prepare(`SELECT t.*,l.mode,l.revision,l.status FROM tasks t
      JOIN task_ledger l USING(task_id) WHERE t.task_id=?
      AND NOT EXISTS(SELECT 1 FROM quarantine q WHERE q.task_id=t.task_id)`).get(taskId);
    check(row && space && row.status === "completed");
    const work = readWork(row);
    this.#verifyLedger(this.#db, work);
    const ref = toolRef(work);
    check(row.mode === ref.mode && row.revision === ref.revision &&
      work.attempts.every(a => a.status !== "reserved" && a.status !== "uncertain") &&
      (ref.subject === "budget" || ref.subject === "budgetB") && hash(sourceBytes(ref.subject)) === space.version);
    // 완료 후 표시 형식을 바꿔도 이미 승인한 사본의 사건은 남는다.
    const completed = "mode" in work ? work.events.length - 1 :
      work.events.findLastIndex(e => e.source === "system" && e.kind === "result");
    check(completed >= 0);
    return {
      ref, agreed: copyAgreed(work), events: work.events.slice(completed).map(e => e.eventId), space,
      grantId: copyGrant(work),
    };
  }

  #owner(ref: ToolRef, space?: Space) {
    const row = this.#db.prepare(`SELECT t.task_id FROM tasks t JOIN selection s ON s.project_id=t.project_id
      WHERE t.project_id=? ORDER BY t.rowid DESC LIMIT 1`).get(ref.projectId);
    const origin = this.#origin(ref.taskId, space);
    check(row?.task_id === ref.taskId && sameTask(ref, origin.ref));
    return origin;
  }

  #current(t: Ticket) {
    const origin = this.#owner(t);
    check(t.eventId === origin.events.at(-1));
    verifyTicket(t, origin);
  }

  // 과거 v4 지문은 실제 대상 경로까지 있어야 재계산할 수 있다. 대조 전 파일은 열지 않는다.
  verifyTarget(t: Ticket, target: string) {
    const origin = this.#origin(t.taskId);
    verifyTicket(t, origin);
    if (t.eventId !== undefined) return check(t.targetHash === hash(target));
    const { fingerprint, ...fixed } = t;
    check(origin.events.some(event => hash(JSON.stringify({
      action: "create_copy", role: "writer", event, fixed, source: origin.space.stamp, target,
    })) === fingerprint));
  }

  space(taskId: string): Space | null {
    const row = this.#db.prepare("SELECT * FROM file_spaces WHERE task_id=?").get(taskId);
    if (!row) return null;
    const space = { fileId: String(row.file_id), version: String(row.version), stamp: String(row.stamp) };
    check(uuid(space.fileId) && digest(space.version) && digest(space.stamp));
    return space;
  }

  register(ref: ToolRef, space: Space) {
    this.#write(() => {
      this.#owner(ref, space);
      check(uuid(space.fileId) && digest(space.version) && digest(space.stamp));
      const result = this.#db.prepare("INSERT INTO file_spaces VALUES(?,?,?,?)")
        .run(ref.taskId, space.fileId, space.version, space.stamp);
      check(result.changes === 1);
      const saved = this.#owner(ref).space;
      check(saved.fileId === space.fileId && saved.version === space.version && saved.stamp === space.stamp);
    });
  }

  #event(id: string, state: CopyState | "approved", at: number) {
    const result = this.#db.prepare(`INSERT INTO copy_events SELECT ?,COUNT(*)+1,?,? FROM copy_events WHERE id=?`)
      .run(id, state, at, id);
    check(result.changes === 1);
  }

  // 쓰기 직전의 트랜잭션과 재시작 검사가 같은 규칙을 사용한다. 결과 대조는 만료 후에도 가능하다.
  #history(ticket: Ticket, state: unknown, consumed: unknown) {
    const history = this.#db.prepare("SELECT seq,state,at FROM copy_events WHERE id=? ORDER BY seq").all(ticket.id);
    const states = history.map(e => e.state as CopyState | "approved");
    check(states[0] === "pending" && states.at(-1) === state &&
      consumed === Number(states.includes("intent")) &&
      (states.includes("intent") ? states[1] === "approved" && states[2] === "intent" : !states.includes("approved")));
    const path = states.filter(s => s !== "approved");
    check(path.slice(1).every((s, i) => next[path[i]!]?.includes(s)));
    let lastAt = ticket.expires - copyLifetime;
    const times: number[] = [];
    for (const [i, e] of history.entries()) {
      check(e.seq === i + 1 && typeof e.at === "number" && Number.isSafeInteger(e.at) && e.at >= lastAt);
      // 승인과 실행 의도는 한 번의 소비다. 복구 때도 두 시각이 같아야 한다.
      if (e.state === "intent") check(e.at === lastAt);
      if (e.state === "pending" || e.state === "approved" || e.state === "intent" || e.state === "writing") {
        check(e.at < ticket.expires);
      }
      lastAt = e.at;
      times.push(lastAt);
    }
    return { lastAt, times };
  }

  // 마지막 사건 삽입 트리거가 본행·소유 작업·선행 승인까지 바꿀 수 있다.
  // 소비를 진행할 때만 현재 프로젝트와 최신 작업을 요구해 과거 작업의 복구는 보존한다.
  #confirm(t: Ticket, state: CopyState, consumed: number, expectedTimes: readonly number[]) {
    check(this.#db.prepare(`SELECT 1 FROM copy_orders
      WHERE id=? AND task_id=? AND state=? AND consumed=? AND ticket=?`)
      .get(t.id, t.taskId, state, consumed, JSON.stringify(t)));
    if (state === "pending" || state === "intent" || state === "writing") this.#current(t);
    else verifyTicket(t, this.#origin(t.taskId));
    if (state === "intent" || state === "writing") this.#checkWritable(this.#db);
    const { times } = this.#history(t, state, consumed);
    check(times.length === expectedTimes.length && times.every((at, i) => at === expectedTimes[i]));
  }

  withWriting(t: Ticket, target: string, offeredAt: number, intentAt: number, writingAt: number,
    write: () => CopyState): CopyState {
    // 이 트랜잭션이 중단돼도 앞서 커밋한 writing은 남는다. 결과는 재기동 시 읽기 대조만 한다.
    return this.#write(() => {
      const times = [offeredAt, intentAt, intentAt, writingAt];
      this.#confirm(t, "writing", 1, times);
      check(t.targetHash === hash(target));
      const outcome = write();
      check(this.#db.isTransaction);
      this.#confirm(t, "writing", 1, times);
      return outcome;
    });
  }

  offer(t: Ticket) {
    const data = JSON.stringify(t);
    decode(data, t.id, t.taskId);
    return this.#write(() => {
      this.#current(t);
      const result = this.#db.prepare("INSERT INTO copy_orders VALUES(?,?,?,'pending',0)").run(t.id, t.taskId, data);
      check(result.changes === 1);
      const at = Date.now();
      this.#event(t.id, "pending", at);
      this.#confirm(t, "pending", 0, [at]);
      return at;
    });
  }

  move(t: Ticket, from: CopyState, to: CopyState) {
    check(next[from]?.includes(to));
    return this.#write(() => {
      const consume = to === "intent";
      if (consume || to === "writing") this.#current(t);
      const { lastAt, times } = this.#history(t, from, Number(from !== "pending"));
      const now = Date.now();
      // 시계가 역전되면 만료·실패에만 직전 사건 시각으로 권한을 닫는다. 승인·쓰기·성공은 보정하지 않는다.
      const at = to === "expired" || to === "failed" ? Math.max(lastAt, now) : now;
      const consumed = Number(from !== "pending" || consume);
      const result = this.#db.prepare(`UPDATE copy_orders SET state=?, consumed=?
        WHERE id=? AND task_id=? AND state=? AND consumed=? AND ticket=?`).run(
        to, consumed, t.id, t.taskId, from, Number(from !== "pending"), JSON.stringify(t));
      check(result.changes === 1);
      if (consume) this.#event(t.id, "approved", at);
      this.#event(t.id, to, at);
      this.#confirm(t, to, consumed, consume ? [...times, at, at] : [...times, at]);
      return at;
    });
  }

  records(taskId?: string) {
    const rows = taskId === undefined
      ? this.#db.prepare("SELECT * FROM copy_orders WHERE state IN ('pending','intent','writing')").all()
      : this.#db.prepare("SELECT * FROM copy_orders WHERE task_id=? ORDER BY rowid DESC").all(taskId);
    const origins = new Map<string, Origin>();
    return rows.map(row => {
      const ticket = decode(row.ticket, row.id, row.task_id);
      const origin = origins.get(ticket.taskId) ?? this.#origin(ticket.taskId);
      origins.set(ticket.taskId, origin);
      verifyTicket(ticket, origin);
      const { lastAt } = this.#history(ticket, row.state, row.consumed);
      return { ticket, state: row.state as CopyState, consumed: row.consumed === 1, lastAt };
    });
  }

  validate() {
    this.#db.prepare("SELECT id,seq,state FROM copy_events LIMIT 0").all();
    this.#db.prepare("SELECT id,task_id,ticket,state,consumed FROM copy_orders LIMIT 0").all();
    if (!this.#db.prepare("SELECT 1 FROM pragma_index_list('copy_orders') WHERE name='pending_copy' AND [unique]=1 AND partial=1").get()) {
      throw new Error("승인 대기 제약을 확인하세요.");
    }
    for (const row of this.#db.prepare("SELECT task_id FROM file_spaces").all()) {
      const id = String(row.task_id);
      if (!this.records(id).length) this.#origin(id);
    }
  }
}
