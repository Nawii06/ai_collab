import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { memoryPort } from "../src/qualification/memory.ts";
import { prepareRecordedSimulation } from "../src/qualification/trial.ts";
import { routes } from "../src/qualification/routes.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";

const route = "codex-cli";
const denial = /연구 시도 원장/;

test("07-2 원장 | 경로별 승인 1회, 이전 번호 재사용·역전 및 SIWC 예약 차단", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const journal = new ResearchJournal(db);
    for (const attempt of [NaN, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(() => journal.reserve(route, attempt), denial);
    }
    for (const name of ["siwc", "live", "FAKE_SECRET"]) {
      assert.throws(() => journal.reserve(name as never, 1), denial);
    }
    assert.deepEqual(journal.inspect(), []);
    for (const name of [route, "codex-app-server", "claude-cli", "claude-sdk"] as const) {
      const run = prepareRecordedSimulation(name, 2, journal);
      const port = memoryPort(routes[name].provider, 2, name);
      let contested = false;
      const result = run({ ...port, observe(at) {
        if (at === "receive") {
          contested = true;
          assert.throws(() => journal.reserve(name, 3), denial);
          assert.throws(() => journal.assertReserved(name, 3), denial);
        }
        return port.observe(at);
      } });
      assert.deepEqual([contested, result.status], [true, "PASS"]);
      assert.throws(() => run(port), /폐기/);
      const restored = new ResearchJournal(db);
      for (const old of [1, 2]) assert.throws(() => restored.reserve(name, old), denial);
      assert.equal(prepareRecordedSimulation(name, 3, restored)(memoryPort(routes[name].provider, 3, name)).status, "PASS");
    }
    assert.equal(journal.inspect().length, 8);
  } finally { db.close(); }
});

test("07-2 원장 | 동일 SQLite DB 두 연결에서 예약 경쟁과 재기동 뒤 응답 확정·재전송 차단", () => {
  const uri = "file:research-journal-07?mode=memory&cache=shared";
  const keeper = new DatabaseSync(uri);
  try {
    assert.equal(keeper.location(), null);
    const other = new ResearchJournal(keeper);
    const first = new DatabaseSync(uri);
    try {
      const owner = new ResearchJournal(first);
      owner.reserve(route, 1);
      assert.throws(() => other.reserve(route, 1), denial);
      assert.throws(() => other.reserve(route, 2), denial);
      assert.throws(() => other.reserve("codex-app-server", 1), denial);
      assert.throws(() => other.reserve("claude-cli", 2), denial);
      assert.throws(() => other.assertReserved(route, 1), denial);
      assert.ok(!("finish" in other));
    } finally { first.close(); }
    const reopened = new DatabaseSync(uri);
    try {
      const restored = new ResearchJournal(reopened);
      assert.deepEqual(restored.inspect(), [{ route, attempt: 1, outcome: "IN_FLIGHT" }]);
      assert.throws(() => restored.assertReserved(route, 1), denial);
      assert.ok(!("finish" in restored));
      assert.throws(() => restored.reserve(route, 2), denial);
      assert.throws(() => restored.reserve("codex-app-server", 2), denial);
      assert.throws(() => restored.reserve("claude-sdk", 2), denial);
    } finally { reopened.close(); }
  } finally { keeper.close(); }
});

for (const outcome of ["BLOCKED", "FAIL"] as const) {
  test(`07-2 원장 | ${outcome} 종료 후 새 승인 번호로도 동결을 해제할 수 없음`, () => {
    const db = new DatabaseSync(":memory:");
    try {
      const journal = new ResearchJournal(db);
      const execute = prepareRecordedSimulation("claude-cli", 8, journal);
      const report = execute(memoryPort("claude", 8, undefined, {
        measure: (stage, sample) => stage === "final" ? { ...sample, debit: outcome === "FAIL" ? 1 : null } : sample,
      }));
      assert.deepEqual([report.sent, report.billing, report.status], [1, outcome, outcome]);
      const restored = new ResearchJournal(db);
      assert.deepEqual(restored.inspect(), [{ route: "claude-cli", attempt: 8, outcome }]);
      assert.throws(() => restored.reserve("claude-cli", 9), denial);
      assert.throws(() => restored.reserve("claude-sdk", 9), denial);
      assert.throws(() => restored.reserve("codex-cli", 9), denial);
      assert.throws(() => execute(memoryPort("claude", 8)), /폐기/);
      assert.throws(() => restored.assertReserved("claude-cli", 8), denial);
    } finally { db.close(); }
  });
}

test("07-2 원장 | 예약 사건 0행·저장 예외·커밋 직전 두 기록 동시 변조는 원자적으로 거부", () => {
  for (const trigger of [
    "BEFORE INSERT ON research_events BEGIN SELECT RAISE(IGNORE); END",
    "BEFORE INSERT ON research_events BEGIN SELECT RAISE(ABORT,'FAKE_SECRET'); END",
    `AFTER INSERT ON research_events BEGIN
       UPDATE research_attempts SET attempt=7;
       UPDATE research_events SET attempt=7;
     END`,
  ]) {
    const db = new DatabaseSync(":memory:");
    try {
      const journal = new ResearchJournal(db);
      db.exec("CREATE TRIGGER sabotage " + trigger);
      assert.throws(() => journal.reserve(route, 1), e =>
        e instanceof Error && denial.test(e.message) && !e.message.includes("FAKE_SECRET"));
      assert.equal(db.isTransaction, false);
      assert.deepEqual(new ResearchJournal(db).inspect(), []);
      assert.throws(() => journal.assertReserved(route, 1), denial);
      assert.ok(!("finish" in journal));
    } finally { db.close(); }
  }
});

test("07-2 원장 | 종료 저장 실패와 재시작이 겹쳐도 이전 예약을 확정하거나 재사용할 수 없음", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const journal = new ResearchJournal(db);
    const execute = prepareRecordedSimulation(route, 1, journal);
    db.exec(`CREATE TRIGGER skip BEFORE UPDATE ON research_attempts WHEN OLD.outcome='IN_FLIGHT'
      BEGIN SELECT RAISE(IGNORE); END`);
    const report = execute(memoryPort("codex", 1, route, { close: () => ({ exitCode: null, cleaned: true }) }));
    assert.deepEqual([report.sent, report.exit, report.status], [1, "BLOCKED", "BLOCKED"]);
    assert.ok(report.reasons.some(reason => reason.field === "journal"));
    db.exec("DROP TRIGGER skip");
    assert.throws(() => execute(memoryPort("codex")), /폐기/);
    const next = new ResearchJournal(db);
    assert.deepEqual(next.inspect(), [{ route, attempt: 1, outcome: "IN_FLIGHT" }]);
    assert.throws(() => next.reserve(route, 2), denial);
  } finally { db.close(); }
});

test("07-2 원장 | 응답 처리 후 COMMIT에서 지연 제약이 실패하면 모든 경로를 계속 동결", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const journal = new ResearchJournal(db);
    const run = prepareRecordedSimulation("claude-cli", 1, journal);
    db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE evidence(id INTEGER PRIMARY KEY);
      CREATE TABLE delayed(reference_id INTEGER REFERENCES evidence(id) DEFERRABLE INITIALLY DEFERRED);
      CREATE TRIGGER fail_commit AFTER UPDATE ON research_attempts
      WHEN NEW.outcome='PASS' BEGIN INSERT INTO delayed VALUES(1); END;
    `);
    const report = run(memoryPort("claude"));
    assert.deepEqual([report.status, report.firstStop, report.billing], ["BLOCKED", "journal", "PASS"]);
    assert.equal(db.isTransaction, false);
    assert.deepEqual(db.prepare("SELECT * FROM delayed").all(), []);
    const restored = new ResearchJournal(db);
    assert.deepEqual(restored.inspect(), [{ route: "claude-cli", attempt: 1, outcome: "IN_FLIGHT" }]);
    assert.throws(() => run(memoryPort("claude")), /폐기/);
    assert.throws(() => restored.reserve("claude-sdk", 2), denial);
    assert.throws(() => restored.reserve(route, 2), denial);
  } finally { db.close(); }
});

test("07-2 원장 | 사건·시도 유실과 상태 불일치, 이중 기록 삭제 시 새 원장으로 초기화 금지", () => {
  for (const mutation of [
    "DELETE FROM research_events WHERE seq=1",
    "DELETE FROM research_attempts",
    "DELETE FROM research_events; DELETE FROM research_attempts",
    "UPDATE research_attempts SET outcome='PASS'",
    "UPDATE research_events SET outcome='PASS' WHERE seq=2",
    "UPDATE research_events SET outcome='FAKE_SECRET'; UPDATE research_attempts SET outcome='FAKE_SECRET'",
    "DROP TABLE research_events; DROP TABLE research_attempts",
  ]) {
    const db = new DatabaseSync(":memory:");
    try {
      const journal = new ResearchJournal(db);
      const report = prepareRecordedSimulation(route, 1, journal)(memoryPort("codex", 1, route, {
        events([start, , end], wrap) {
          return [start, wrap({ provider: "codex", attempt: 1, seq: 2, type: "item.completed",
            answer: { people: 8, amount: 18_000_000, cancelled: 1 } }), end];
        },
      }));
      assert.deepEqual([report.verification, journal.audit().freeze], ["FAIL", "FAIL"]);
      db.exec(mutation);
      assert.throws(() => journal.inspect(), denial);
      assert.throws(() => new ResearchJournal(db), denial);
      assert.throws(() => journal.reserve(route, 2), denial);
    } finally { db.close(); }
  }
});

test("07-2 원장 | 앱 DB나 외부 트랜잭션은 연구 DB로 초기화하지 않는다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("BEGIN; CREATE TABLE tasks(id INTEGER)");
    assert.throws(() => new ResearchJournal(db), denial);
    assert.equal(db.isTransaction, true);
    db.exec("COMMIT");
    assert.throws(() => new ResearchJournal(db), denial);
    assert.equal(db.prepare("PRAGMA application_id").get()?.application_id, 0);
    assert.deepEqual(db.prepare("SELECT name FROM sqlite_schema").all().map(r => r.name), ["tasks"]);
  } finally { db.close(); }
});
