import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { memoryPort } from "../src/qualification/memory.ts";
import { prepareRecordedSimulation } from "../src/qualification/trial.ts";
import { routes } from "../src/qualification/routes.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";

const denial = /연구 시도 원장/;
function successful(journal: ResearchJournal, channel: Parameters<ResearchJournal["issue"]>[0], attempt: number) {
  const port = memoryPort(routes[channel].provider, attempt, channel);
  assert.equal(prepareRecordedSimulation(channel, attempt, journal)(port).status, "PASS");
}

function exercise(run: (db: DatabaseSync, journal: ResearchJournal) => void) {
  const db = new DatabaseSync(":memory:");
  try { run(db, new ResearchJournal(db)); } finally { db.close(); }
}

for (const [name, mutation] of [
  ["승인 번호 하향", "attempt=1"],
  ["경로 바꿔치기", "route='codex-app-server'"],
] as const) {
  test(`BUG-095 | 마지막 경로를 보존한 채 과거 완료 사건과 시도에서 ${name} 차단`, () => {
    exercise((db, journal) => {
      successful(journal, "codex-cli", 2);
      successful(journal, "claude-cli", 1);
      db.exec(`UPDATE research_attempts SET ${mutation} WHERE route='codex-cli';
               UPDATE research_events SET ${mutation} WHERE route='codex-cli'`);
      assert.throws(() => new ResearchJournal(db), denial);
      assert.throws(() => journal.reserve("codex-cli", 2), denial);
    });
  });
}

for (const table of ["research_events", "research_attempts", "research_guard"]) {
  test(`BUG-096 | 최초 CHECKING 저장 실패 후 같은 승인과 다른 경로의 재사용 동결 · ${table}`, () => {
    exercise((db, journal) => {
      db.exec(`CREATE TRIGGER sabotage BEFORE INSERT ON ${table} WHEN NEW.outcome='CHECKING'
        BEGIN SELECT RAISE(ABORT,'FAKE_SECRET'); END`);
      assert.throws(() => journal.claim("codex-cli", 1), e =>
        e instanceof Error && denial.test(e.message) && !e.message.includes("FAKE_SECRET"));
      db.exec("DROP TRIGGER sabotage");
      const restored = new ResearchJournal(db);
      assert.deepEqual(restored.inspect(), []);
      assert.throws(() => restored.claim("codex-cli", 1), denial);
      assert.throws(() => restored.reserve("claude-sdk", 2), denial);
      assert.throws(() => journal.reserve("claude-cli", 3), denial);
      assert.equal(db.prepare("SELECT count(*) AS n FROM research_admissions").get()?.n, 1);
      assert.equal(db.prepare("SELECT attempt FROM research_highwater WHERE route='codex-cli'").get()?.attempt, 1);
    });
  });
}

test("BUG-095 | 같은 경로의 더 높은 번호가 남아 있어도 중간 완료 이력의 변형 차단", () => {
  exercise((db, journal) => {
    for (const attempt of [1, 3, 5]) {
      successful(journal, "claude-sdk", attempt);
    }
    const restored = new ResearchJournal(db, "restore");
    assert.deepEqual(restored.inspect().map(row => row.attempt), [1, 3, 5]);
    db.exec("UPDATE research_attempts SET attempt=2 WHERE attempt=3; UPDATE research_events SET attempt=2 WHERE attempt=3");
    assert.throws(() => restored.inspect(), denial);
    assert.throws(() => new ResearchJournal(db, "restore"), denial);
  });
});

test("BUG-095 | 승인 선기록은 수정·삭제·대체 삽입하지 못하며 보호 규칙 유실 시 복구를 거부한다", () => {
  exercise((db, journal) => {
    successful(journal, "claude-cli", 2);
    for (const sql of [
      "UPDATE research_admissions SET attempt=1",
      "DELETE FROM research_admissions",
      "INSERT OR REPLACE INTO research_admissions VALUES(1,'claude-cli',1,'IN_FLIGHT')",
      "INSERT OR REPLACE INTO research_admissions VALUES(2,'claude-cli',2,'IN_FLIGHT')",
    ]) assert.throws(() => db.exec(sql));
    assert.deepEqual(journal.inspect(), [{ route: "claude-cli", attempt: 2, outcome: "PASS" }]);
    db.exec("DROP TRIGGER keep_admission_update");
    assert.throws(() => journal.reserve("codex-cli", 1), denial);
    assert.throws(() => new ResearchJournal(db, "restore"), denial);
  });
});

for (const mutation of [
  "DELETE FROM research_highwater WHERE route='claude-cli'",
  "UPDATE research_highwater SET attempt=1 WHERE route='codex-app-server'",
  "UPDATE research_highwater SET admission=8 WHERE route='codex-cli'",
  "UPDATE sqlite_sequence SET seq=3 WHERE name='research_admissions'",
  "DROP TABLE research_admissions",
]) {
  test(`BUG-095 | 경로별 최고 승인·순번·원장 누락 시 네 경로 동결 · ${mutation}`, () => {
    exercise((db, journal) => {
      const routes = ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const;
      for (const route of routes) {
        successful(journal, route, 2);
      }
      db.exec(mutation);
      assert.throws(() => new ResearchJournal(db, "restore"), denial);
      for (const route of routes) assert.throws(() => journal.claim(route, 3), denial);
    });
  });
}

test("BUG-095 | 복구 시 원본 DB가 사라지면 빈 DB를 새 연구 원장으로 초기화하지 않는다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    assert.throws(() => new ResearchJournal(db, "restore"), denial);
    assert.equal(db.prepare("PRAGMA application_id").get()?.application_id, 0);
    assert.deepEqual(db.prepare("SELECT name FROM sqlite_schema").all(), []);
    db.exec("CREATE TABLE obsolete(id INTEGER PRIMARY KEY); DROP TABLE obsolete");
    assert.throws(() => new ResearchJournal(db), denial);
  } finally { db.close(); }
});

for (const table of ["research_admissions", "research_highwater"]) {
  test(`BUG-096 | 선기록 자체가 0행이면 별도 동결 기록을 보존한다 · ${table}`, () => {
    exercise((db, journal) => {
      db.exec(`CREATE TRIGGER sabotage BEFORE INSERT ON ${table} BEGIN SELECT RAISE(IGNORE); END`);
      assert.throws(() => journal.claim("claude-cli", 1), denial);
      db.exec("DROP TRIGGER sabotage");
      assert.deepEqual(db.prepare("SELECT * FROM research_events").all(), []);
      assert.deepEqual(db.prepare("SELECT * FROM research_admissions").all(), []);
      assert.equal(db.prepare("SELECT id FROM research_quarantine").get()?.id, 1);
      assert.throws(() => new ResearchJournal(db, "restore"), denial);
      assert.throws(() => journal.reserve("codex-cli", 2), denial);
    });
  });
}

test("BUG-096 | 최초 사건 COMMIT에서 지연 제약이 실패해도 승인 선기록과 이전 성공 보존", () => {
  exercise((db, journal) => {
    successful(journal, "claude-sdk", 1);
    db.exec(`
      PRAGMA foreign_keys=ON;
      CREATE TABLE evidence(id INTEGER PRIMARY KEY);
      CREATE TABLE delayed(id INTEGER REFERENCES evidence(id) DEFERRABLE INITIALLY DEFERRED);
      CREATE TRIGGER fail_commit AFTER INSERT ON research_events WHEN NEW.outcome='CHECKING'
      BEGIN INSERT INTO delayed VALUES(1); END;
    `);
    assert.throws(() => journal.claim("codex-app-server", 8), denial);
    db.exec("DROP TRIGGER fail_commit");
    const restored = new ResearchJournal(db, "restore");
    assert.deepEqual(restored.inspect(), [{ route: "claude-sdk", attempt: 1, outcome: "PASS" }]);
    assert.throws(() => restored.claim("codex-app-server", 8), denial);
    assert.throws(() => restored.claim("claude-sdk", 2), denial);
    assert.equal(db.prepare("SELECT count(*) AS n FROM research_admissions").get()?.n, 2);
  });
});

test("BUG-094 | 예약 소유자만 쓰기 잠금 안에서 동기 작업을 시작할 수 있다", () => {
  const uri = "file:research-locked-07?mode=memory&cache=shared";
  const db = new DatabaseSync(uri);
  const other = new DatabaseSync(uri);
  try {
    const observer = new ResearchJournal(other);
    const owner = new ResearchJournal(db, "restore");
    let entered = 0, checked = false;
    const port = memoryPort("codex");
    const report = prepareRecordedSimulation("codex-cli", 1, owner)({ ...port, observe(at) {
      if (db.isTransaction && at === "enter") {
        entered++;
        assert.equal(owner.inspect()[0]?.outcome, "IN_FLIGHT");
        assert.throws(() => observer.assertReserved("codex-cli", 1), denial);
        assert.throws(() => owner.assertReserved("codex-cli", 2), denial);
        assert.ok(!("withReservation" in observer));
        assert.throws(() => other.exec("DELETE FROM research_events"), /locked|busy/);
      }
      if (db.isTransaction && at === "settled") {
        checked = true;
        assert.throws(() => other.exec("DELETE FROM research_highwater"), /locked|busy/);
      }
      return port.observe(at);
    } });
    // 잠금 중 최초 관측·시각 후 재관측·최종 시각 후 확인까지 모두 같은 예약을 검사한다.
    assert.deepEqual([entered, checked, report.status, db.isTransaction, report.created, report.sent],
      [3, true, "PASS", false, 1, 1]);
    assert.throws(() => observer.inspect(), denial);
    assert.equal(new ResearchJournal(other).inspect()[0]?.outcome, "PASS");
  } finally { other.close(); db.close(); }
});

test("BUG-094 | 성공 커밋 직전 최종 검사 거부 시 예약 동결과 재시작 후 재사용 차단", () => {
  exercise((db, journal) => {
    const port = memoryPort("claude", 1, "claude-sdk");
    let observed: unknown;
    const run = prepareRecordedSimulation("claude-sdk", 1, journal);
    const report = run({ ...port, observe(at) {
      if (at === "settled" && db.isTransaction) {
        observed = journal.inspect()[0]?.outcome;
        return null;
      }
      return port.observe(at);
    } });
    assert.deepEqual([observed, report.status, report.firstStop], ["PASS", "BLOCKED", "settled"]);
    assert.equal(db.isTransaction, false);
    const next = new ResearchJournal(db, "restore");
    assert.equal(next.inspect()[0]?.outcome, "IN_FLIGHT");
    assert.throws(() => next.reserve("codex-cli", 1), denial);
    assert.throws(() => run(port), /폐기/);
  });
});

for (const stage of ["enter", "settled"]) {
  test(`BUG-094 | 동일 연결을 사용한 원장 변경 차단과 읽기 전용 설정 복원 · ${stage}`, () => {
    exercise((db, journal) => {
      const port = memoryPort("codex");
      let attempted = false, wrote = false;
      const result = prepareRecordedSimulation("codex-cli", 1, journal)({ ...port, observe(at) {
        if (at === stage && db.isTransaction) {
          attempted = true;
          db.exec("DELETE FROM research_attempts");
          wrote = true;
        }
        return port.observe(at);
      } });
      assert.deepEqual([attempted, wrote, result.status], [true, false, "BLOCKED"]);
      assert.equal(db.isTransaction, false);
      assert.equal(db.prepare("PRAGMA query_only").get()?.query_only, 0);
      const state = new ResearchJournal(db, "restore").inspect()[0]?.outcome;
      assert.equal(state, stage === "enter" ? "BLOCKED" : "IN_FLIGHT");
    });
  });
}
