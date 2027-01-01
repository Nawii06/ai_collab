import type { ResearchRoute } from "./routes.ts";
import { data } from "./records.ts";
import { authorizedOutcome } from "./trial.ts";
import { targetFor } from "./policy.ts";
import { routeInfo } from "./routes.ts";
import { readAnchor, settlementAt, type Anchor } from "./settlement.ts";

// 합성 DB의 생성자는 격리한 시험 쪽에서만 주입한다. 연구 모듈은 DB 드라이버를 가져오지 않는다.
export interface JournalDb {
  readonly isTransaction: boolean;
  exec(sql: string): void;
  setAuthorizer?(callback: ((code: number, name: string | null, value: string | null) => number) | null): void;
  prepare(sql: string): {
    all(): Record<string, unknown>[];
    iterate(...args: (number | string)[]): IterableIterator<Record<string, unknown>>;
    run(...args: (number | string)[]): { changes: number | bigint };
  };
}

type Outcome = "PASS" | "BLOCKED" | "FAIL";
type Entry = { route: ResearchRoute; attempt: number; outcome: Outcome | "CHECKING" | "IN_FLIGHT" };
const fields = ["response", "terminal", "exit", "cleanup", "verification", "billing"] as const;
export type Marks = Readonly<Record<typeof fields[number], Outcome | "NOT_RUN">>;
export type Phase = Readonly<{ created: number; sent: number; received: number; stopped: boolean }>;
type Proof = Marks & Entry & { outcome: Outcome };
export interface Lease {
  reserve(): void;
  assertReserved(): void;
  withReservation(operation: () => void, ready?: () => boolean): void;
  finish(outcome: Outcome, evidence: Marks, finalCheck?: () => boolean): void;
}

// 일회용 권한은 같은 경로·번호라도 발급을 요청한 호출과 원장에만 귀속된다.
// 등록한 실제 임대 객체만 허용한다. 래퍼·사본·이전 발급 함수는 권한을 계승하지 않는다.
const issuing = new WeakMap<ResearchJournal, symbol>();
const issuedTrials = new WeakMap<Lease, {
  journal: ResearchJournal; route: ResearchRoute; attempt: number; grant: symbol;
  current: () => boolean; bound?: { binding: unknown; request: symbol };
}>();
export function issueForTrial(journal: ResearchJournal, route: ResearchRoute, attempt: number) {
  check(!issuing.has(journal));
  const grant = Symbol();
  issuing.set(journal, grant);
  let claim: () => Lease;
  try { claim = journal.issue(route, attempt); } finally { issuing.delete(journal); }
  let pending = true;
  return (binding: unknown, request: symbol) => {
    check(pending && typeof request === "symbol");
    pending = false;
    const lease = claim();
    const entry = issuedTrials.get(lease);
    check(entry && entry.grant === grant && entry.journal === journal && !entry.bound &&
      entry.route === route && entry.attempt === attempt && entry.current());
    entry.bound = { binding, request };
    return lease;
  };
}
const applicationId = 0x41494337; // AIC7
const error = "연구 시도 원장을 확인할 수 없어 실행을 차단했습니다.";
// SQLite의 REPLACE는 일반 삭제 트리거를 거치지 않을 수 있어 삽입 전에도 중복을 확인한다.
const admissionRules = [
  "keep_admission_delete BEFORE DELETE ON research_admissions",
  `keep_admission_insert BEFORE INSERT ON research_admissions
    WHEN EXISTS(SELECT 1 FROM research_admissions WHERE id=NEW.id OR (route=NEW.route AND attempt=NEW.attempt))`,
  "keep_admission_update BEFORE UPDATE ON research_admissions",
].map(rule => `CREATE TRIGGER ${rule} BEGIN SELECT RAISE(ABORT,'승인 이력 변경 금지'); END`);

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error(error);
}

// 연구 전용 주입 연결에서만 사용한다. SQLite C API의 고정 authorizer 값으로
// 읽기 쿼리와 원장 집계만 허용한다. 실제 DB 모듈은 연구 빌드에 포함하지 않는다.
const sql = { allow: 0, deny: 1, insert: 18, pragma: 19, read: 20, select: 21, transaction: 22, update: 23, fn: 31, savepoint: 32 };
const compromised = new WeakSet<JournalDb>();
const owners = new WeakMap<JournalDb, {
  verify(): void; restore(): void;
  acknowledge(event: Entry, generation: number, confirm: () => boolean): void;
}>();
// 전용 연결에서도 최종 판정 작성은 원장의 단일 INSERT 문에만 허용한다.
const confirming = new WeakSet<JournalDb>();
const adjusting = new WeakSet<JournalDb>();
const adjustmentTable = `CREATE TABLE research_adjustments (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, instance TEXT NOT NULL, position INTEGER NOT NULL,
  event TEXT NOT NULL, UNIQUE(instance,position)
) STRICT`;
const committingProof = new WeakMap<JournalDb, () => boolean>();

// SQLite에서 이전 authorizer를 돌려받을 수 없다. 타인 소유 연결은 인수하지 않고
// 시험에서 직접 생성하는 새 연결에만 소유 확인용 권한 함수를 처음부터 설치한다.
export function dedicatedDatabase<A extends unknown[], T extends JournalDb>(Base: new (...args: A) => T) {
  return new Proxy(Base, {
    construct(ctor, args: A) {
      const db = new ctor(...args);
      check(!owners.has(db) && typeof db.setAuthorizer === "function");
      const set = db.setAuthorizer;
      const prepare = db.prepare.bind(db);
      let acknowledging = false;
      let selects = 0;
      const owner = (code: number, name: string | null, column: string | null) => {
        if (code === sql.select) selects++;
        if (name === "research_adjustments") {
          if (code === sql.insert && !adjusting.delete(db)) return sql.deny;
          if (code === sql.update || code === 9 /* SQLITE_DELETE */) return sql.deny;
        }
        if (name === "research_finalized") {
          if (code === sql.insert && !confirming.delete(db)) return sql.deny;
          if (code === sql.update && column === "verdict") return sql.deny;
        }
        if (name === "research_success") {
          if (code === sql.insert) {
            if (!acknowledging) return sql.deny;
            acknowledging = false;
          }
          if (code === sql.update || code === 9 /* SQLITE_DELETE */) return sql.deny;
        }
        // SQL 실행 직전에 발생한 취소까지 반영한다. 이 콜백에서는 DB를 다시 열지 않는다.
        if (code === sql.transaction && name === "COMMIT" && committingProof.get(db)?.() === false) return sql.deny;
        return sql.allow;
      };
      const restore = () => set.call(db, owner);
      restore();
      owners.set(db, { restore, acknowledge(event, generation, confirm) {
        // 본 COMMIT 반환과 취소 확인이 끝난 뒤 전용 연결에서만 한 문장으로 수신을 확정한다.
        // 승인과 쓰기 사이에 주입된 JS 콜백이나 SQL 트리거를 실행하지 않는다.
        check(!db.isTransaction && !acknowledging && event.outcome === "PASS");
        acknowledging = true;
        try {
          const statement = prepare(`INSERT INTO main.research_success(route,attempt)
            SELECT route,attempt FROM main.research_guard
            WHERE id=1 AND route=? AND attempt=? AND outcome='PASS'
              AND EXISTS(SELECT 1 FROM main.research_session WHERE id=1 AND generation=? AND quarantined=0)
              AND NOT EXISTS(SELECT 1 FROM main.research_quarantine)
              AND NOT EXISTS(SELECT 1 FROM main.sqlite_schema WHERE type='trigger' AND tbl_name='research_success')
              AND NOT EXISTS(SELECT 1 FROM temp.sqlite_schema WHERE type='trigger' AND tbl_name='research_success')`);
          check(!acknowledging && confirm());
          check(statement.run(event.route, event.attempt, generation).changes === 1);
        } finally { acknowledging = false; }
      }, verify() {
        const before = selects;
        check(db.setAuthorizer === set);
        db.prepare("SELECT 1");
        check(selects > before);
      } });
      return db;
    },
  });
}

export function assertDedicated(db: JournalDb) {
  const owner = owners.get(db);
  check(owner && !compromised.has(db));
  owner.verify();
}

let observation: (() => void) | undefined;
export function assertObservationSafe() {
  check(observation);
  observation();
}

export function withReadGuard<T>(db: JournalDb, run: () => T): T {
  check(!observation && db.isTransaction && typeof db.setAuthorizer === "function");
  assertDedicated(db);
  const set = db.setAuthorizer.bind(db);
  const previous = Object.getOwnPropertyDescriptor(db, "setAuthorizer");
  const prepare = db.prepare.bind(db);
  let tainted = false, selects = 0;
  const reject = () => {
    tainted = true;
    throw new Error(error);
  };
  // 메서드 덮어쓰기 차단만으로는 예전에 보관한 네이티브 함수 참조를 감지할 수 없다.
  // 읽기 전용 문장의 컴파일을 실제 권한 함수가 검사했는지 진입 직전과 복귀 시 대조한다.
  observation = () => {
    const before = selects;
    try { prepare("SELECT 1"); } catch { tainted = true; }
    if (selects === before || !db.isTransaction) {
      compromised.add(db);
      tainted = true;
    }
    check(!tainted && db.setAuthorizer === reject);
  };
  try {
    // 사전 준비한 COMMIT도 권한 변경 후 다시 검사된다. 제어문을 예외 처리로
    // 숨겨도 생성을 허용하지 않도록 같은 관측의 차단 상태를 끝까지 보존한다.
    set((code, name, value) => {
      if (code === sql.select) selects++;
      if (code === sql.read || code === sql.select ||
          (code === sql.fn && ["glob", "count", "min", "max"].includes(value ?? "")) ||
          (code === sql.pragma && value === null && ["query_only", "application_id"].includes(name ?? ""))) return sql.allow;
      if (code === sql.transaction || code === sql.savepoint || code === sql.pragma) tainted = true;
      return sql.deny;
    });
    Object.defineProperty(db, "setAuthorizer", { configurable: true, get: () => reject, set: reject });
    try {
      const result = run();
      check(!(result instanceof Promise));
      return result;
    } finally { assertObservationSafe(); }
  } finally {
    observation = undefined;
    // 검사 도중 다른 소유자가 바꾼 정책은 지우지 않는다. 그 연결은 다시 쓰지 않는다.
    try { if (!compromised.has(db)) owners.get(db)!.restore(); } finally {
      if (previous) Object.defineProperty(db, "setAuthorizer", previous);
      else check(Reflect.deleteProperty(db, "setAuthorizer"));
    }
  }
}

function valid(route: unknown, attempt: unknown): void {
  check(route === "codex-cli" || route === "codex-app-server" || route === "claude-cli" || route === "claude-sdk");
  check(typeof attempt === "number" && Number.isSafeInteger(attempt) && attempt > 0);
}

// 원시 답변이나 계정 자료는 받지 않는다. 같은 순서의 고정 판정값만 사건과 개별 증거에 남긴다.
function verdict(input: unknown, outcome: Outcome): Marks {
  const row = data(input);
  check(Object.keys(row).length === fields.length);
  const values = fields.map(key => {
    const value = row[key];
    check(value === "PASS" || value === "BLOCKED" || value === "NOT_RUN" || value === "FAIL");
    check(outcome !== "PASS" || value === "PASS");
    return [key, value];
  });
  return Object.freeze(Object.fromEntries(values)) as Marks;
}

// 중단해도 완료한 검토와 미실행 단계를 혼동하지 않는다. 정상 정산 후의
// 자격 철회처럼 6종 판정이 모두 정상인 보류도 별도 중단 사실이 있어야 한다.
function execution(input: unknown, route: ResearchRoute, reserved: boolean, marks: Marks, outcome: Outcome): Phase {
  const row = data(input);
  const { created, sent, received, stopped } = row;
  check(Object.keys(row).length === 4 && (created === 0 || created === 1) &&
    (sent === 0 || sent === 1) && sent <= created && typeof received === "number" &&
    Number.isSafeInteger(received) && received >= 0 && received <= 65 && typeof stopped === "boolean");
  check((reserved || !created) && (sent || !received) && stopped === (outcome !== "PASS"));
  const { response, terminal, exit, cleanup, verification, billing } = marks;
  check((exit !== "NOT_RUN") === !!created && (cleanup !== "NOT_RUN") === !!created &&
    (billing !== "NOT_RUN") === !!sent && response !== "BLOCKED" && terminal !== "BLOCKED" &&
    verification !== "BLOCKED");
  check(received > 0 || terminal === "NOT_RUN");
  check(received >= 2 || response === "NOT_RUN");
  check(response !== "FAIL" || terminal === "FAIL");
  if (terminal === "PASS") check(response === "PASS" && received >= 3 && verification !== "NOT_RUN");
  else check(verification === "NOT_RUN");
  // Codex는 한 답변, SDK는 세 개 이하의 비어 있지 않은 블록, Claude CLI만
  // 추가 증분을 허용한다. 완성 답변 뒤에는 종료 한 건과 최초 오류만 소비할 수 있다.
  const codex = route === "codex-cli" || route === "codex-app-server";
  const maxAnswer = codex ? 2 : route === "claude-sdk" ? 4 : 64;
  if (response === "PASS") {
    if (terminal === "FAIL") check(received >= 3 && received <= maxAnswer + 2);
    else if (received < 65) check(received <= maxAnswer + (terminal === "PASS" ? 1 : 0));
  } else if (response === "FAIL") {
    // SDK는 세 블록을 다 받은 직후에도 중복 필드를 가진 네 번째 블록을 오류로 판정한다.
    check(received <= (codex ? 2 : route === "claude-sdk" ? 5 : 64));
  } else if (route !== "claude-cli") {
    // 불완전 답변은 세 항목 중 최대 두 항목. 첫 실패는 그 다음 사건일 수 있다.
    check(received <= maxAnswer - 1 + (terminal === "FAIL" ? 1 : 0));
  }
  // 65번째는 프로토콜에 넣기 전 중단하므로 그 사건이 원인이 된 형식 오류는 불가능하다.
  if (received === 65) check(route === "claude-cli" && terminal !== "FAIL" && outcome === "FAIL");
  check((outcome === "FAIL") === (received > 64 || fields.some(k => marks[k] === "FAIL")));
  return Object.freeze({ created, sent, received, stopped });
}

function apply(rows: Entry[], event: Entry) {
  const { route, attempt, outcome } = event;
  valid(route, attempt);
  const latest = rows.at(-1);
  if (latest?.outcome === "CHECKING") {
    check(latest.route === route && latest.attempt === attempt && (outcome === "IN_FLIGHT" || outcome === "BLOCKED"));
    latest.outcome = outcome;
  } else if (outcome === "CHECKING" || outcome === "IN_FLIGHT") {
    // 한 원장은 한 단독 시험 세트다. 미확정·중단 후 공급사나 경로만 바꾼 재시도도 거절한다.
    check(!latest || latest.outcome === "PASS");
    check((rows.findLast(row => row.route === route)?.attempt ?? 0) < attempt);
    rows.push({ route, attempt, outcome });
  } else {
    check(outcome === "PASS" || outcome === "BLOCKED" || outcome === "FAIL");
    check(latest?.route === route && latest.attempt === attempt && latest.outcome === "IN_FLIGHT");
    latest.outcome = outcome;
  }
}

export class ResearchJournal {
  #db: JournalDb;
  // 예약 소유권은 복원하지 않는다. 실행 중 재시작하거나 종료 기록에 실패하면 계속 동결한다.
  #owned = new Map<ResearchRoute, number>();
  #readingInside = false;
  #checkingProof = false;
  #pendingSuccess: Entry | undefined;
  #frozen = false;
  #cleanupFailed = false;
  #generation = 0;

  constructor(db: JournalDb, mode: "open" | "restore" = "open") {
    this.#db = db;
    check(mode === "open" || mode === "restore");
    this.#transaction(true, () => {
      if (db.prepare("PRAGMA main.application_id").all()[0]?.application_id === 0) {
        check(mode === "open" && db.prepare("PRAGMA main.schema_version").all()[0]?.schema_version === 0);
        check(db.prepare("SELECT name FROM main.sqlite_schema").all().length === 0);
        check(db.prepare("PRAGMA main.user_version").all()[0]?.user_version === 0);
        db.exec(`
          PRAGMA main.application_id = ${applicationId};
          CREATE TABLE main.research_events (
            seq INTEGER PRIMARY KEY AUTOINCREMENT, route TEXT NOT NULL, attempt INTEGER NOT NULL, outcome TEXT NOT NULL,
            verdict TEXT NOT NULL
          ) STRICT;
          CREATE TABLE main.research_attempts (
            route TEXT NOT NULL, attempt INTEGER NOT NULL, outcome TEXT NOT NULL, PRIMARY KEY(route, attempt)
          ) STRICT;
          CREATE TABLE main.research_guard (
            id INTEGER PRIMARY KEY CHECK(id=1), seq INTEGER NOT NULL, route TEXT NOT NULL,
            attempt INTEGER NOT NULL, outcome TEXT NOT NULL
          ) STRICT;
          CREATE TABLE main.research_admissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT, route TEXT NOT NULL, attempt INTEGER NOT NULL,
            origin TEXT NOT NULL, UNIQUE(route,attempt)
          ) STRICT;
          CREATE TABLE main.research_intents (
            id INTEGER PRIMARY KEY AUTOINCREMENT, route TEXT NOT NULL, attempt INTEGER NOT NULL,
            origin TEXT NOT NULL, UNIQUE(route,attempt)
          ) STRICT;
          CREATE TABLE main.research_highwater (
            route TEXT PRIMARY KEY, attempt INTEGER NOT NULL, admission INTEGER NOT NULL UNIQUE
          ) STRICT;
          CREATE TABLE main.research_quarantine (id INTEGER PRIMARY KEY CHECK(id=1)) STRICT;
          CREATE TABLE main.research_session (
            id INTEGER PRIMARY KEY CHECK(id=1), generation INTEGER NOT NULL, quarantined INTEGER NOT NULL
          ) STRICT;
          INSERT INTO main.research_session VALUES(1,1,0);
          CREATE TABLE main.research_epochs (generation INTEGER PRIMARY KEY AUTOINCREMENT) STRICT;
          INSERT INTO main.research_epochs DEFAULT VALUES;
          CREATE TABLE main.research_finalized (
            route TEXT NOT NULL, attempt INTEGER NOT NULL, outcome TEXT NOT NULL,
            verdict TEXT NOT NULL, PRIMARY KEY(route, attempt)
          ) STRICT;
          CREATE TABLE main.research_success (
            route TEXT NOT NULL, attempt INTEGER NOT NULL, PRIMARY KEY(route, attempt)
          ) STRICT;
          CREATE TABLE main.research_proofs (
            route TEXT NOT NULL, attempt INTEGER NOT NULL, outcome TEXT NOT NULL,
            response TEXT NOT NULL, terminal TEXT NOT NULL, exit TEXT NOT NULL, cleanup TEXT NOT NULL,
            verification TEXT NOT NULL, billing TEXT NOT NULL, phase TEXT NOT NULL, PRIMARY KEY(route, attempt)
          ) STRICT;
        `);
        for (const rule of admissionRules) db.exec(rule);
      }
      this.#generation = this.#epoch();
      this.#read();
      if (mode === "restore") {
        // 이전 프로세스의 종료를 가정하지 않는다. 발급·예약·확정 수단은 모두 이전 세대에 묶인다.
        check(db.prepare("INSERT INTO main.research_epochs DEFAULT VALUES").run().changes === 1);
        check(db.prepare("UPDATE main.research_session SET generation=generation+1 WHERE id=1 AND generation=?")
          .run(this.#generation).changes === 1);
        this.#generation++;
        this.#read();
      }
    });
  }

  claim(route: ResearchRoute, attempt: number): Lease {
    return this.issue(route, attempt)();
  }

  // 실행권을 반환하기 전에 발급 이력을 확정한다. 미사용·유실된 발급도 재시작으로 회수하지 않는다.
  issue(route: ResearchRoute, attempt: number): () => Lease {
    const grant = issuing.get(this);
    const event: Entry = { route, attempt, outcome: "CHECKING" };
    this.#admit(event);
    let pending = true;
    return () => {
      check(pending);
      pending = false;
      this.#append(event, true);
      return this.#acquire(route, attempt, true, grant);
    };
  }

  // 원장 장애 재현용 직접 예약은 성공으로 전환할 수 없다.
  reserve(route: ResearchRoute, attempt: number): Lease {
    const event: Entry = { route, attempt, outcome: "IN_FLIGHT" };
    this.#admit(event);
    this.#append(event, true);
    return this.#acquire(route, attempt, false);
  }

  #acquire(route: ResearchRoute, attempt: number, issued: boolean, grant?: symbol): Lease {
    this.#owned.set(route, attempt);
    let used = false, busy = false, nested = false;
    const once = <T>(work: () => T) => {
      if (busy) nested = true;
      check(!busy && !used && !nested && this.#owned.get(route) === attempt);
      busy = true;
      try {
        const result = work();
        check(!nested);
        return result;
      } finally { busy = false; }
    };
    let reserved = !issued;
    // 원장 참조만으로는 다른 소유자의 확정 함수를 취득할 수 없다.
    const lease: Lease = {
      reserve: () => once(() => {
        check(issued && !reserved);
        this.#append({ route, attempt, outcome: "IN_FLIGHT" }, false);
        reserved = true;
      }),
      assertReserved: () => {
        check(!used && !nested && reserved);
        this.assertReserved(route, attempt);
      },
      withReservation: (operation, ready) => once(() => this.#withReservation(route, attempt, () => {
        if (ready && ready() !== true) return;
        // 관측자가 중첩 호출의 예외를 삼켜도 이 임대의 폐기 상태는 남는다.
        // 마지막 SQL 권한 검사 뒤, 다른 콜백 없이 생성·송신 직전에 확인한다.
        assertObservationSafe();
        check(!nested && !used && reserved && this.#owned.get(route) === attempt);
        return operation();
      })),
      finish: (outcome, evidence, finalCheck) => once(() => {
        used = true;
        this.#owned.delete(route);
        check(outcome === "PASS" || outcome === "BLOCKED" || outcome === "FAIL");
        const record = issuedTrials.get(lease);
        issuedTrials.delete(lease);
        check(record?.bound && issued && typeof finalCheck === "function");
        const marks = verdict(evidence, outcome);
        const grant = authorizedOutcome(lease, outcome, evidence, finalCheck, record.bound.binding, record.bound.request);
        check(grant);
        const phase = execution(grant.phase, route, reserved, marks, outcome);
        check(!nested);
        const settlement = grant.schedule && { route, attempt, generation: this.#generation, schedule: grant.schedule };
        this.#append({ route, attempt, outcome }, false, { marks, phase, settlement },
          () => outcome !== "PASS" || finalCheck() === true,
          () => !nested && (outcome !== "PASS" || !grant.signal.aborted));
      }),
    };
    if (grant) {
      const generation = this.#generation;
      issuedTrials.set(lease, { journal: this, route, attempt, grant, current: () =>
        !busy && !used && !nested && !reserved && !this.#frozen &&
        this.#generation === generation && this.#owned.get(route) === attempt });
    }
    return Object.freeze(lease);
  }

  assertReserved(route: ResearchRoute, attempt: number): void {
    check(this.#owned.get(route) === attempt);
    const last = this.inspect().at(-1);
    check(last?.route === route && last.attempt === attempt && last.outcome === "IN_FLIGHT");
  }

  // 생성·제출 경계에서 다른 연결의 쓰기를 막는다. 소유권은 이 인스턴스에만 있다.
  #withReservation<T>(route: ResearchRoute, attempt: number, operation: () => T): T {
    return this.#transaction(true, () => this.#inside(() => {
      this.assertReserved(route, attempt);
      const result = operation();
      check(!(result instanceof Promise));
      this.assertReserved(route, attempt);
      return result;
    }));
  }

  inspect(): Entry[] {
    if (this.#readingInside) {
      check(this.#db.isTransaction);
      return this.#read("none");
    }
    return this.#transaction(false, () => this.#read());
  }

  audit() {
    return this.#transaction(false, () => {
      const { freeze, proofs } = this.#snapshot();
      return { generation: this.#generation, freeze, proofs };
    });
  }

  // 원래 사건·성공 수신표·단계별 증거는 변경하지 않는다. 복원 자체는 후속 수신을 진행하지 않는다.
  settlements() {
    return this.#transaction(false, () => this.#snapshot().settlements);
  }

  // 호출자는 이미 종료한 시도만 지정한다. 수치·판정·영수증·확정 콜백은 받지 않는다.
  advanceSettlement(route: ResearchRoute, attempt: number) {
    valid(route, attempt);
    let pending: string | undefined;
    return this.#transaction(true, () => {
      const snapshot = this.#snapshot();
      const index = snapshot.anchors.findIndex(a => a.route === route && a.attempt === attempt);
      const anchor = snapshot.anchors[index], current = snapshot.settlements[index];
      check(anchor && current && current.remaining > 0);
      const position = current.events.length + 1;
      const expected = settlementAt(anchor, current.original, position);
      const db = this.#db;
      const event = JSON.stringify(expected.events.at(-1));
      let statement: ReturnType<JournalDb["prepare"]>;
      adjusting.add(db);
      try {
        statement = db.prepare("INSERT INTO main.research_adjustments(instance,position,event) VALUES(?,?,?)");
        check(!adjusting.has(db));
      } finally { adjusting.delete(db); }
      check(statement.run(anchor.schedule.instance, position, event).changes === 1);
      const written = this.#snapshot();
      check(JSON.stringify(written.settlements[index]) === JSON.stringify(expected));
      check(JSON.stringify(written.proofs) === JSON.stringify(snapshot.proofs));
      pending = JSON.stringify(written);
      return expected;
    }, undefined, undefined, () => this.#transaction(false, () => {
      const restored = this.#snapshot();
      check(pending && JSON.stringify(restored) === pending);
      const result = restored.settlements.find(s => s.route === route && s.attempt === attempt);
      check(result);
      return result;
    }));
  }

  // 실행기의 정리 결과와 원장 연결 정리 결과는 서로 덮어쓰지 않는다.
  cleanup() { return this.#cleanupFailed ? "FAIL" as const : "PASS" as const; }

  #inside<T>(run: () => T): T {
    // BEGIN IMMEDIATE는 다른 연결만 막는다. 같은 연결을 보유한 합성 관측자도 여기서는 읽기만 한다.
    const db = this.#db;
    const previous = db.prepare("PRAGMA query_only").all()[0]?.query_only;
    check(previous === 0 || previous === 1);
    try {
      if (!previous) db.exec("PRAGMA query_only=ON");
      check(db.prepare("PRAGMA query_only").all()[0]?.query_only === 1);
      this.#readingInside = true;
      return withReadGuard(db, run);
    } finally {
      this.#readingInside = false;
      let restored = false, fault = false;
      for (let retry = 0; retry < 2 && !restored; retry++) {
        try {
          db.exec(previous ? "PRAGMA query_only=ON" : "PRAGMA query_only=OFF");
          restored = db.prepare("PRAGMA query_only").all()[0]?.query_only === previous;
        } catch { fault = true; }
      }
      if (!restored) this.#frozen = true;
      if (fault || !restored) {
        this.#cleanupFailed = true;
        throw new Error(error);
      }
    }
  }

  #quarantine() {
    const db = this.#db;
    this.#frozen = true;
    if (db.isTransaction) return;
    // 두 문장은 각각 자동 확정한다. 한 쪽 기록 장애가 다른 표식을 취소하지 않는다.
    try {
      check(db.prepare("UPDATE main.research_session SET quarantined=1 WHERE id=1").run().changes === 1);
      check(db.prepare("SELECT quarantined FROM main.research_session").all()[0]?.quarantined === 1);
    } catch { this.#cleanupFailed = true; }
    try {
      check(db.prepare("INSERT INTO main.research_quarantine(id) VALUES(1)").run().changes === 1);
      check(db.prepare("SELECT id FROM main.research_quarantine").all()[0]?.id === 1);
    } catch { this.#cleanupFailed = true; }
  }

  // 발급을 시작하기 전에 의도를 별도로 확정한다. 발급 취소 직후에 프로세스가
  // 종료되어 두 격리 표식을 쓸 수 없어도 미완료 의도가 있으면 복구를 거부한다.
  #admit(event: Entry) {
    const db = this.#db;
    let writing = false;
    const { route, attempt, outcome } = event;
    try {
      const prior = this.#transaction(true, () => {
        const snapshot = this.#snapshot("none");
        check(snapshot.freeze === null);
        const rows = snapshot.rows;
        const expected = [...rows];
        check(rows.at(-1)?.outcome !== "CHECKING");
        apply(expected, event);
        writing = true;
        check(db.prepare("INSERT INTO main.research_intents(route,attempt,origin) VALUES(?,?,?)")
          .run(route, attempt, outcome).changes === 1);
        check(JSON.stringify(this.#snapshot("none", event).rows) === JSON.stringify(rows));
        return rows;
      });
      this.#transaction(true, () => {
        const rows = this.#snapshot("none", event).rows;
        check(JSON.stringify(rows) === JSON.stringify(prior));
        check(db.prepare("INSERT INTO main.research_admissions(route,attempt,origin) VALUES(?,?,?)")
          .run(route, attempt, outcome).changes === 1);
        check(db.prepare(`INSERT INTO main.research_highwater(route,attempt,admission) VALUES(?,?,?)
            ON CONFLICT(route) DO UPDATE SET attempt=excluded.attempt,admission=excluded.admission
            WHERE excluded.attempt > research_highwater.attempt`)
          .run(route, attempt, rows.length + 1).changes === 1);
        check(JSON.stringify(this.#read(event)) === JSON.stringify(rows));
      });
    } catch {
      if (writing) this.#quarantine();
      throw new Error(error);
    }
  }

  #append(event: Entry, starting: boolean, proof?: { marks: Marks; phase: Phase; settlement?: Anchor | undefined },
    finalCheck?: () => boolean, exclusive?: () => boolean) {
    this.#transaction(true, () => {
      const expected = this.#read(starting ? event : "none");
      const previous = expected.at(-1)?.outcome;
      if (previous === "CHECKING" && event.outcome === "IN_FLIGHT") {
        check(this.#owned.get(event.route) === event.attempt);
      }
      const count = expected.length;
      apply(expected, event);
      check((expected.length > count) === starting);
      const { route, attempt, outcome } = event;
      const db = this.#db;
      // 기존 07-2 DB는 그대로 읽고 첫 합성 정산 표본과 같은 거래에서만 확장한다.
      if (proof?.settlement && !db.prepare("SELECT name FROM main.sqlite_schema WHERE name='research_adjustments'").all().length) {
        db.exec(adjustmentTable);
      }
      const write = expected.length > count
        ? db.prepare("INSERT INTO main.research_attempts(outcome,route,attempt) VALUES(?,?,?)").run(outcome, route, attempt)
        : db.prepare("UPDATE main.research_attempts SET outcome=? WHERE route=? AND attempt=? AND outcome=?")
          .run(outcome, route, attempt, previous!);
      check(write.changes === 1);
      check(db.prepare("INSERT INTO main.research_events(route,attempt,outcome,verdict) VALUES(?,?,?,?)")
        .run(route, attempt, outcome, proof ? JSON.stringify(proof) : "").changes === 1);
      check(db.prepare(`INSERT INTO main.research_guard(id,seq,route,attempt,outcome)
          VALUES(1,(SELECT seq FROM main.sqlite_sequence WHERE name='research_events'),?,?,?)
          ON CONFLICT(id) DO UPDATE SET seq=excluded.seq,route=excluded.route,
            attempt=excluded.attempt,outcome=excluded.outcome`).run(route, attempt, outcome).changes === 1);
      if (proof) {
        check(db.prepare(`INSERT INTO main.research_proofs
          (route,attempt,outcome,response,terminal,exit,cleanup,verification,billing,phase) VALUES(?,?,?,?,?,?,?,?,?,?)`)
          .run(route, attempt, outcome, ...fields.map(key => proof.marks[key]), JSON.stringify(proof.phase)).changes === 1);
      }
      // 최종 검사 중 거래가 먼저 끝나도 다른 연결에서 미확정 판정을 채택할 수 없다.
      // 현재 검사 소유자만 마지막 한 행을 잠정 상태로 읽는다.
      this.#checkingProof = !!proof;
      this.#pendingSuccess = outcome === "PASS" ? event : undefined;
      try {
        const written = this.#snapshot("none");
        check(JSON.stringify(written.rows) === JSON.stringify(expected));
        if (proof) {
          check(fields.every(key => written.proofs.at(-1)?.[key] === proof.marks[key]));
          check(written.lastPhase === JSON.stringify(proof.phase));
          check(finalCheck && exclusive && this.#inside(finalCheck) === true && exclusive() && db.isTransaction);
          this.#checkingProof = false;
          // 쓰기 문장을 끝내기 전 트리거의 영향과 최종 자격을 함께 확인한다.
          // RETURNING 커서가 열려 있어 권한 설정을 잃어도 중간 COMMIT은 불가능하다.
          // 사건과 단계별 증거가 동시에 바뀌어도 확정 시점의 원본과 대조한다.
          // 원시 응답·수치·인증 자료는 저장하지 않는다.
          let cursor: IterableIterator<Record<string, unknown>>;
          confirming.add(db);
          try {
            cursor = db.prepare(`INSERT INTO main.research_finalized(route,attempt,outcome,verdict)
              VALUES(?,?,?,?) RETURNING route,attempt,outcome`).iterate(route, attempt, outcome, JSON.stringify(proof));
            check(!confirming.has(db));
          } finally { confirming.delete(db); }
          let confirmed = false;
          for (const row of cursor) {
            check(!confirmed && row.route === route && row.attempt === attempt && row.outcome === outcome);
            check(JSON.stringify(this.#snapshot("none")) === JSON.stringify(written));
            check(exclusive() && this.#inside(finalCheck) === true && exclusive() && db.isTransaction);
            confirmed = true;
          }
          check(confirmed && db.prepare("SELECT changes() AS n").all()[0]?.n === 1 && exclusive());
        }
      } finally {
        this.#pendingSuccess = undefined;
        this.#checkingProof = false;
      }
    }, exclusive, event.outcome === "PASS" ? event : undefined);
  }

  #epoch(): number {
    const db = this.#db;
    const rows = db.prepare("SELECT id,generation,quarantined FROM main.research_session").all();
    const row = rows[0];
    check(rows.length === 1 && row?.id === 1 && row.quarantined === 0);
    const generation = row.generation;
    check(typeof generation === "number" && Number.isSafeInteger(generation) && generation > 0);
    const epochs = db.prepare("SELECT COUNT(*) AS n, MIN(generation) AS lo, MAX(generation) AS hi FROM main.research_epochs").all()[0];
    const seq = db.prepare("SELECT seq FROM main.sqlite_sequence WHERE name='research_epochs'").all();
    check(epochs?.n === generation && epochs.lo === 1 && epochs.hi === generation &&
      seq.length === 1 && seq[0]?.seq === generation);
    return generation;
  }

  #read(pending?: Entry | "none"): Entry[] {
    return this.#snapshot(pending).rows;
  }

  #snapshot(pending?: Entry | "none", intent?: Entry) {
    const db = this.#db;
    check(db.prepare("PRAGMA main.application_id").all()[0]?.application_id === applicationId);
    check(!this.#frozen && db.prepare("SELECT id FROM main.research_quarantine").all().length === 0);
    check(this.#generation === this.#epoch());
    const events = db.prepare("SELECT seq,route,attempt,outcome,verdict FROM main.research_events ORDER BY seq").all();
    const receipts = db.prepare(`SELECT route,attempt,outcome,response,terminal,exit,cleanup,verification,billing,phase
      FROM main.research_proofs ORDER BY rowid`).all();
    const seq = db.prepare("SELECT seq FROM main.sqlite_sequence WHERE name='research_events'").all();
    check(events.length === 0 ? !seq.length : seq.length === 1 && seq[0]?.seq === events.length);
    const guard = db.prepare("SELECT id,seq,route,attempt,outcome FROM main.research_guard").all();
    const last = events.at(-1);
    check(last ? guard.length === 1 && guard[0]?.id === 1 && guard[0].seq === last.seq &&
      guard[0].route === last.route && guard[0].attempt === last.attempt && guard[0].outcome === last.outcome
      : guard.length === 0);
    const rows: Entry[] = [];
    const origins: Entry[] = [];
    const proofs: Proof[] = [];
    const anchors: Anchor[] = [];
    const verdicts: string[] = [];
    for (const [index, event] of events.entries()) {
      check(event.seq === index + 1);
      const reserved = rows.at(-1)?.outcome === "IN_FLIGHT";
      apply(rows, event as Entry);
      if (rows.length > origins.length) origins.push(event as Entry);
      const { route, attempt, outcome } = event as Entry;
      if (outcome === "CHECKING" || outcome === "IN_FLIGHT") {
        check(event.verdict === "");
        continue;
      }
      // 장애 재현용 직접 예약은 정상 발급 절차를 거친 시도가 아니다.
      check(origins.at(-1)?.outcome === "CHECKING");
      const proof = receipts[proofs.length];
      check(proof?.route === route && proof.attempt === attempt && proof.outcome === outcome);
      const marks = verdict(Object.fromEntries(fields.map(key => [key, proof[key]])), outcome);
      check(typeof proof.phase === "string" && proof.phase.length < 128);
      const phase = execution(JSON.parse(proof.phase), route, reserved, marks, outcome);
      check(proof.phase === JSON.stringify(phase));
      if (event.verdict !== JSON.stringify({ marks, phase })) {
        check(phase.sent === 1 && typeof event.verdict === "string" && event.verdict.length < 32768);
        const target = targetFor(routeInfo(route).provider, attempt, route);
        const settlement = readAnchor(data(JSON.parse(event.verdict)).settlement, target, this.#generation);
        check(event.verdict === JSON.stringify({ marks, phase, settlement }));
        check(!(settlement.schedule.pending || settlement.schedule.uncertain) || marks.billing !== "PASS");
        check(settlement.generation >= (anchors.at(-1)?.generation ?? 1));
        anchors.push(settlement);
      }
      verdicts.push(event.verdict);
      proofs.push({ route, attempt, outcome, ...marks });
    }
    check(proofs.length === receipts.length);
    const confirmations = db.prepare("SELECT route,attempt,outcome,verdict FROM main.research_finalized ORDER BY rowid").all();
    check(confirmations.length + (this.#checkingProof ? 1 : 0) === proofs.length);
    for (const [i, item] of confirmations.entries()) {
      const proof = proofs[i]!;
      check(item.route === proof.route && item.attempt === proof.attempt && item.outcome === proof.outcome);
      check(item.verdict === verdicts[i]);
    }
    // PASS만으로 다음 발급을 열지 않는다. 격리 표식 두 곳이 모두 비어도 본 거래만
    // 끝난 성공은 미확정이다. 쓰는 중인 마지막 한 건만 이 검사의 예외다.
    const successes = db.prepare("SELECT route,attempt FROM main.research_success ORDER BY rowid").all();
    const accepted = proofs.filter(proof => proof.outcome === "PASS");
    if (this.#pendingSuccess) {
      const last = accepted.pop();
      check(db.isTransaction && last && last === proofs.at(-1) &&
        last.route === this.#pendingSuccess.route && last.attempt === this.#pendingSuccess.attempt);
    }
    check(accepted.length === successes.length && accepted.every((proof, index) =>
      successes[index]?.route === proof.route && successes[index]?.attempt === proof.attempt));
    const stored = db.prepare("SELECT route,attempt,outcome FROM main.research_attempts ORDER BY rowid").all();
    check(rows.length === stored.length && rows.every(({ route, attempt, outcome }, i) =>
      stored[i]?.route === route && stored[i]?.attempt === attempt && stored[i]?.outcome === outcome));
    const latest = rows.at(-1);
    this.#verifyAdmissions(origins, latest, pending, intent);
    const settlements = this.#adjustments(anchors, proofs);
    const hold = settlements.find(item => item.freeze);
    // 미처리·귀속 불명·충돌·실패 뒤에는 다른 경로에도 발급·예약·확정 이력이 생길 수 없다.
    if (hold) check(hold.route === latest?.route && hold.attempt === latest.attempt && origins.length === rows.length);
    const base = origins.length > rows.length ? "ISSUED" as const :
      latest && latest.outcome !== "PASS" ? latest.outcome : null;
    const freeze = base === "FAIL" ? base : hold?.freeze ?? base;
    return { rows, proofs, freeze, lastPhase: receipts.at(-1)?.phase, anchors, settlements };
  }

  #adjustments(anchors: Anchor[], proofs: Proof[]) {
    const db = this.#db;
    const schema = db.prepare("SELECT sql FROM main.sqlite_schema WHERE name='research_adjustments'").all();
    if (!anchors.length) {
      check(!schema.length);
      return [];
    }
    check(schema.length === 1 && schema[0]?.sql === adjustmentTable);
    const rows = db.prepare("SELECT seq,instance,position,event FROM main.research_adjustments ORDER BY seq").all();
    const high = db.prepare("SELECT seq FROM main.sqlite_sequence WHERE name='research_adjustments'").all();
    check(rows.length ? high.length === 1 && high[0]?.seq === rows.length : !high.length);
    const ids = new Set<string>();
    let offset = 0;
    const status = anchors.map(anchor => {
      const { instance } = anchor.schedule;
      check(!ids.has(instance));
      ids.add(instance);
      const proof = proofs.find(p => p.route === anchor.route && p.attempt === anchor.attempt);
      check(proof && proof.billing !== "NOT_RUN");
      const start = offset;
      while (rows[offset]?.instance === instance) offset++;
      const state = settlementAt(anchor, proof.billing, offset - start);
      for (const [i, event] of state.events.entries()) {
        const row = rows[start + i]!;
        check(row.seq === start + i + 1 && row.position === i + 1 && row.event === JSON.stringify(event));
      }
      return state;
    });
    check(offset === rows.length);
    return status;
  }

  // 사건과 시도가 과거의 같은 번호·경로로 함께 바뀌어도 승인 이력 및 경로별 최고 번호와 대조한다.
  #verifyAdmissions(origins: Entry[], latest: Entry | undefined, pending?: Entry | "none", intent?: Entry) {
    const db = this.#db;
    const rules = db.prepare(`SELECT sql FROM main.sqlite_schema WHERE type='trigger'
      AND tbl_name='research_admissions' AND name GLOB 'keep_admission_*' ORDER BY name`).all();
    check(rules.length === admissionRules.length && rules.every((row, i) => row.sql === admissionRules[i]));
    const records = db.prepare("SELECT id,route,attempt,origin FROM main.research_admissions ORDER BY id").all();
    const intents = db.prepare("SELECT id,route,attempt,origin FROM main.research_intents ORDER BY id").all();
    const maximumIntent = db.prepare("SELECT seq FROM main.sqlite_sequence WHERE name='research_intents'").all();
    check(intents.length === records.length + (intent ? 1 : 0));
    check(!intents.length ? !maximumIntent.length : maximumIntent.length === 1 && maximumIntent[0]?.seq === intents.length);
    for (const [index, row] of intents.entries()) {
      const expected = records[index] ?? (intent && { ...intent, origin: intent.outcome });
      check(expected && row.id === index + 1 && row.route === expected.route &&
        row.attempt === expected.attempt && row.origin === expected.origin);
    }
    const seq = db.prepare("SELECT seq FROM main.sqlite_sequence WHERE name='research_admissions'").all();
    check(records.length === 0 ? !seq.length : seq.length === 1 && seq[0]?.seq === records.length);
    if (records.length !== origins.length) {
      check(records.length === origins.length + 1 && pending !== "none" && (!latest || latest.outcome === "PASS"));
      const extra = records.at(-1)!;
      check(extra.origin === "CHECKING" || extra.origin === "IN_FLIGHT");
      origins.push(pending ?? { route: extra.route as ResearchRoute, attempt: extra.attempt as number, outcome: extra.origin });
    } else {
      check(!pending || pending === "none");
    }
    const maximum = new Map<ResearchRoute, { attempt: number; admission: number }>();
    for (const [i, record] of records.entries()) {
      const { route, attempt, outcome } = origins[i]!;
      valid(route, attempt);
      check(record.id === i + 1 && record.route === route && record.attempt === attempt && record.origin === outcome);
      check((maximum.get(route)?.attempt ?? 0) < attempt);
      maximum.set(route, { attempt, admission: i + 1 });
    }
    const saved = db.prepare("SELECT route,attempt,admission FROM main.research_highwater").all();
    check(saved.length === maximum.size);
    for (const row of saved) {
      const expected = maximum.get(row.route as ResearchRoute);
      check(expected && row.attempt === expected.attempt && row.admission === expected.admission);
      maximum.delete(row.route as ResearchRoute);
    }
  }

  #transaction<T>(write: boolean, run: () => T, confirm?: () => boolean, success?: Entry,
    recoverAdjustment?: () => T): T {
    const db = this.#db;
    assertDedicated(db);
    check(!db.isTransaction);
    let committing = false;
    try {
      db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
      check(db.isTransaction);
      const result = run();
      check(db.isTransaction);
      if (confirm) {
        check(confirm() && !committingProof.has(db));
        committingProof.set(db, confirm);
      }
      committing = true;
      try {
        db.exec("COMMIT");
        // 반환 직전 취소나 중첩 확정은 성공으로 반환하지 않고, 이미 기록된 경우 격리한다.
        check(!db.isTransaction && (!confirm || confirm()));
        if (success) {
          check(confirm);
          assertDedicated(db);
          owners.get(db)!.acknowledge(success, this.#generation, confirm);
        }
      } finally { committingProof.delete(db); }
      return result;
    } catch {
      const uncertain = write && committing && !db.isTransaction;
      // BEGIN 직후 예외도 정리 구간에 포함한다. 시작 전부터 있던 거래는 건드리지 않는다.
      for (let i = 0; i < 2 && db.isTransaction; i++) {
        try { db.exec("ROLLBACK"); } catch { this.#cleanupFailed = true; }
      }
      if (db.isTransaction) this.#frozen = this.#cleanupFailed = true;
      // 정정 COMMIT의 응답만 유실됐다면 같은 세대의 원장 전체와 다시 대조한다.
      // 실행 승인·최종 확정 거래에는 적용하지 않는다. 쓰기나 모델 요청의 재시도는 없다.
      if (uncertain && recoverAdjustment && !confirm && !success && !compromised.has(db)) {
        try { return recoverAdjustment(); } catch { /* 불일치·확인 불가는 기존 격리 절차로 보낸다. */ }
      }
      if (uncertain || compromised.has(db)) this.#quarantine();
      throw new Error(error);
    }
  }
}
