import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { memoryPort } from "../src/qualification/memory.ts";
import { prepareRecordedSimulation } from "../src/qualification/trial.ts";
import { ResearchJournal, type Marks } from "../src/qualification/journal.ts";

const route = "codex-cli";
const denial = /연구 시도 원장/;

for (const condition of ["missing", "mismatched", "skipped", "ignored"]) {
  test("BUG-111 | 필수 최종 확정 행 대조 및 저장 실패 원자성 · " + condition, () => {
    exercise((db, journal) => {
      if (condition === "skipped" || condition === "ignored") {
        const fault = condition === "skipped" ? "RAISE(ABORT,'synthetic')" : "RAISE(IGNORE)";
        db.exec("CREATE TEMP TRIGGER skip_finish BEFORE INSERT ON research_finalized BEGIN SELECT " + fault + "; END");
        const report = prepareRecordedSimulation(route, 1, journal)(memoryPort("codex"));
        assert.deepEqual([report.status, report.sent, report.result], ["BLOCKED", 1, null]);
        const restored = new ResearchJournal(db, "restore").audit();
        assert.deepEqual([restored.freeze, restored.proofs], ["IN_FLIGHT", []]);
      } else {
        assert.equal(prepareRecordedSimulation(route, 1, journal)(memoryPort("codex")).status, "PASS");
        db.exec(condition === "missing" ? "DELETE FROM research_finalized" :
          "UPDATE research_finalized SET outcome='BLOCKED'");
        assert.throws(() => new ResearchJournal(db, "restore"), denial);
      }
    });
  });
}

test("BUG-111 | 최종 검사 도중 거래가 끝나도 정리 전 다른 연결에서 성공으로 복원하지 않는다", () => {
  const name = "file:premature-final-07?mode=memory&cache=shared";
  const first = new DatabaseSync(name);
  const peer = new DatabaseSync(name);
  try {
    assert.equal(first.location(), null);
    const journal = new ResearchJournal(first);
    const end = first.setAuthorizer.bind(first);
    const port = memoryPort("codex");
    let reached = false, accepted = false;
    const r = prepareRecordedSimulation(route, 1, journal)({ ...port, observe(stage) {
      if (!reached && stage === "settled" && first.isTransaction) {
        end(null);
        first.exec("COMMIT");
        reached = !first.isTransaction;
        try { accepted = new ResearchJournal(peer, "restore").audit().freeze === null; }
        catch { /* 다른 연결에서 미확정 기록을 거절한다. */ }
      }
      return port.observe(stage);
    } });
    assert.deepEqual([reached, accepted, r.status, r.result], [true, false, "BLOCKED", null]);
  } finally { peer.close(); first.close(); }
});
const all: Marks = { response: "PASS", terminal: "PASS", exit: "PASS", cleanup: "PASS",
  verification: "PASS", billing: "PASS" };
const none: Marks = { response: "NOT_RUN", terminal: "NOT_RUN", exit: "NOT_RUN", cleanup: "NOT_RUN",
  verification: "NOT_RUN", billing: "NOT_RUN" };
function exercise(work: (db: DatabaseSync, journal: ResearchJournal) => void) {
  const db = new DatabaseSync(":memory:");
  try { work(db, new ResearchJournal(db)); } finally { db.close(); }
}

for (const item of ["provider", "channel", "attempt", "journal", "previous", "wrapper"]) {
  test("BUG-110 | 발급된 권한 교체 시 생성 전 차단 · " + item, () => {
    exercise((_, journal) => exercise((__, other) => {
      const original = journal.issue.bind(journal);
      const previous = item === "previous" ? original(route, 1) : null;
      journal.issue = () => {
        if (previous) return previous;
        if (item === "journal") return other.issue(route, 1);
        if (item === "wrapper") {
          const claim = original(route, 1);
          return () => ({ ...claim(), finish() {} });
        }
        return original(item === "provider" ? "claude-sdk" : item === "channel" ? "codex-app-server" : route,
          item === "attempt" ? 2 : 1);
      };
      const report = prepareRecordedSimulation(route, 1, journal)(memoryPort("codex"));
      assert.deepEqual([report.status, report.created, report.sent, report.result], ["BLOCKED", 0, 0, null]);
      assert.equal(journal.audit().proofs.length + other.audit().proofs.length, 0);
    }));
  });
}

for (const injection of ["COMMIT", "END", "ROLLBACK; BEGIN", "prepared", "savepoint", "setting", "authorizer"]) {
  test("BUG-111 | 최종 검사 중 동일 연결의 거래 제어를 허용하지 않음 · " + injection, () => {
    exercise((db, journal) => {
      const port = memoryPort("codex");
      let handled = false, denied = false;
      const prepared = db.prepare("COMMIT");
      const report = prepareRecordedSimulation(route, 1, journal)({ ...port, observe(at) {
        if (at === "settled" && db.isTransaction && !handled) {
          handled = true;
          try {
            if (injection === "prepared") prepared.run();
            else if (injection === "setting") db.exec("PRAGMA query_only=OFF");
            else if (injection === "authorizer") db.setAuthorizer(null);
            else if (injection === "savepoint") db.exec("SAVEPOINT duplicate");
            else db.exec(injection);
          } catch { denied = true; }
        }
        return port.observe(at);
      } });
      assert.deepEqual([handled, denied, report.status, report.result, db.isTransaction], [true, true, "BLOCKED", null, false]);
      const recovered = new ResearchJournal(db, "restore");
      assert.deepEqual([recovered.audit().freeze, recovered.audit().proofs.length], ["IN_FLIGHT", 0]);
      assert.throws(() => recovered.issue("claude-sdk", 2), denial);
    });
  });
}

test("BUG-114 | 승인 기록 실패와 격리 표식 기록 사이 재시작에도 기존 승인 재사용 금지", () => {
  exercise((db, journal) => {
    db.exec("CREATE TEMP TRIGGER stop BEFORE INSERT ON research_admissions BEGIN SELECT RAISE(ABORT,'fault'); END");
    const exec = db.exec.bind(db);
    let lost = false;
    db.exec = sql => {
      if (lost) throw new Error("중단");
      exec(sql);
      if (sql === "ROLLBACK") {
        lost = true;
        exec("PRAGMA query_only=ON");
      }
    };
    assert.throws(() => journal.issue(route, 1), denial);
    db.exec = exec;
    db.exec("PRAGMA query_only=OFF; DROP TRIGGER stop");
    assert.ok(lost);
    assert.equal(db.prepare("SELECT count(*) AS n FROM research_admissions").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM research_quarantine").get()?.n, 0);
    for (const mode of ["restore", "open"] as const) assert.throws(() => new ResearchJournal(db, mode), denial);
  });
});

for (const stage of ["checking", "reserved", "direct"]) {
  for (const outcome of ["BLOCKED", "FAIL"] as const) {
    test("BUG-115 | 미실행 판정 증거를 임의 확정할 수 없음 · " + stage + "/" + outcome, () => {
      exercise((db, journal) => {
        const lease = stage === "direct" ? journal.reserve(route, 1) : journal.claim(route, 1);
        if (stage === "reserved") lease.reserve();
        assert.throws(() => lease.finish(outcome, outcome === "FAIL" ? none : all, () => true), denial);
        const restored = new ResearchJournal(db, "restore");
        assert.deepEqual(restored.audit().proofs, []);
        assert.equal(restored.audit().freeze, stage === "checking" ? "CHECKING" : "IN_FLIGHT");
      });
    });
  }
}

for (const begin of ["BEGIN", "BEGIN IMMEDIATE"]) {
  test("BUG-116 | 거래 시작 직후 예외로 남은 거래만 정리 · " + begin, () => {
    exercise((db, journal) => {
      const exec = db.exec.bind(db);
      db.exec = sql => {
        exec(sql);
        if (sql === begin) throw new Error("중단");
      };
      assert.throws(() => begin === "BEGIN" ? journal.inspect() : journal.issue(route, 1), denial);
      db.exec = exec;
      assert.equal(db.isTransaction, false);
      db.exec("BEGIN");
      assert.throws(() => journal.inspect(), denial);
      assert.ok(db.isTransaction);
      db.exec("ROLLBACK");
    });
  });
}

for (const at of ["enter", "submit"]) {
  test("BUG-111 | 거래 종료 거절을 관측자가 숨겨도 작업 시작 전 차단 · " + at, () => {
    exercise((db, journal) => {
      const port = memoryPort("codex");
      let refused = 0;
      const report = prepareRecordedSimulation(route, 1, journal)({ ...port, observe(stage) {
        if (stage === at && db.isTransaction) {
          try { db.exec("ROLLBACK"); } catch { refused++; }
        }
        return port.observe(stage);
      } });
      assert.ok(refused > 0);
      assert.deepEqual([report.created, report.sent, report.status], [at === "submit" ? 1 : 0, 0, "BLOCKED"]);
      const recovered = new ResearchJournal(db, "restore");
      assert.equal(recovered.audit().freeze, "BLOCKED");
      assert.throws(() => recovered.issue("claude-cli", 1), denial);
    });
  });
}

test("BUG-111 | 성공 COMMIT 직후 반환 중 예외가 발생하면 보고서와 재시작 모두 실행 거부", () => {
  exercise((db, journal) => {
    const exec = db.exec.bind(db);
    let completed = false;
    db.exec = sql => {
      const finishing = sql === "COMMIT" && db.prepare("SELECT outcome FROM research_guard").get()?.outcome === "PASS";
      exec(sql);
      if (finishing) {
        completed = true;
        throw new Error("FAKE_SECRET");
      }
    };
    const report = prepareRecordedSimulation(route, 1, journal)(memoryPort("codex"));
    db.exec = exec;
    assert.deepEqual([completed, report.sent, report.status, report.firstStop], [true, 1, "BLOCKED", "journal"]);
    assert.doesNotMatch(JSON.stringify(report), /FAKE_SECRET/);
    assert.equal(db.isTransaction, false);
    assert.equal(db.prepare("SELECT quarantined FROM research_session").get()?.quarantined, 1);
    assert.equal(db.prepare("SELECT id FROM research_quarantine").get()?.id, 1);
    assert.throws(() => journal.issue(route, 2), denial);
    assert.throws(() => new ResearchJournal(db, "restore"), denial);
  });
});

for (const change of [
  "DELETE FROM research_intents", "UPDATE research_intents SET attempt=2",
  "UPDATE research_intents SET route='claude-sdk'", "UPDATE sqlite_sequence SET seq=2 WHERE name='research_intents'",
]) {
  test("BUG-114 | 발급 의도 원장 유실·혼입·연번 변경을 복원할 수 없음 · " + change, () => {
    exercise((db, journal) => {
      const report = prepareRecordedSimulation(route, 1, journal)(memoryPort("codex"));
      assert.equal(report.status, "PASS");
      db.exec(change);
      assert.throws(() => new ResearchJournal(db, "restore"), denial);
      assert.throws(() => journal.issue(route, 2), denial);
    });
  });
}

for (const [field, value] of Object.entries({ created: 0, sent: 0, received: 1, stopped: true })) {
  test("BUG-115 | 사건·판정에 같은 실행 단계 모순을 기록해도 복원 거절 · " + field, () => {
    exercise((db, journal) => {
      const report = prepareRecordedSimulation(route, 1, journal)(memoryPort("codex"));
      assert.equal(report.status, "PASS");
      const phase = { created: 1, sent: 1, received: 3, stopped: false, [field]: value };
      assert.equal(db.prepare("UPDATE research_proofs SET phase=?").run(JSON.stringify(phase)).changes, 1);
      assert.equal(db.prepare("UPDATE research_events SET verdict=? WHERE outcome='PASS'")
        .run(JSON.stringify({ marks: all, phase })).changes, 1);
      assert.throws(() => new ResearchJournal(db, "restore"), denial);
    });
  });
}

test("BUG-115 | 검산·정산 성공과 실제 자격 철회가 겹친 보류는 중단 증거를 유지", () => {
  exercise((db, journal) => {
    const port = memoryPort("codex");
    const report = prepareRecordedSimulation(route, 1, journal)({ ...port, observe(stage) {
      return stage === "close" ? null : port.observe(stage);
    } });
    assert.deepEqual([report.firstStop, report.status, report.verification, report.billing], ["close", "BLOCKED", "PASS", "PASS"]);
    const proof = db.prepare("SELECT phase FROM research_proofs").get()?.phase;
    assert.equal(proof, JSON.stringify({ created: 1, sent: 1, received: 3, stopped: true }));
    assert.equal(new ResearchJournal(db, "restore").audit().freeze, "BLOCKED");
  });
});

for (const phase of ["enter", "submit", "settled"]) {
  test("BUG-111 | 미리 보관한 권한 해제 함수로 제어권을 잃으면 동결 · " + phase, () => {
    exercise((db, journal) => {
      const reset = db.setAuthorizer.bind(db);
      const port = memoryPort("codex");
      let touched = false;
      const result = prepareRecordedSimulation(route, 1, journal)({ ...port, observe(stage) {
        if (stage === phase && db.isTransaction && !touched) {
          touched = true;
          reset(null);
          if (phase === "settled") db.exec("COMMIT");
        }
        return port.observe(stage);
      } });
      assert.deepEqual([touched, result.created, result.sent, result.status, result.result],
        [true, phase === "enter" ? 0 : 1, phase === "settled" ? 1 : 0, "BLOCKED", null]);
      assert.equal(db.isTransaction, false);
      assert.throws(() => new ResearchJournal(db, "restore"), denial);
    });
  });
}

for (const fault of ["BEGIN IMMEDIATE", "PRAGMA query_only=ON", "PRAGMA query_only=OFF"]) {
  test("BUG-116 | 원장 연결 정리 예외를 독립 보존 · " + fault, () => {
    exercise((db, journal) => {
      const execute = prepareRecordedSimulation(route, 1, journal);
      const exec = db.exec.bind(db);
      let hit = false, rollback = false;
      db.exec = sql => {
        if (sql === "ROLLBACK" && !rollback) {
          rollback = true;
          throw new Error("정리 실패");
        }
        exec(sql);
        if (sql === fault && !hit) {
          hit = true;
          throw new Error("시작 또는 설정 직후 중단");
        }
      };
      const result = execute(memoryPort("codex"));
      db.exec = exec;
      assert.deepEqual([hit, rollback, result.status, result.sent, journal.cleanup()], [true, true, "BLOCKED", 0, "FAIL"]);
      assert.ok(result.reasons.some(reason => reason.field === "journal.cleanup" && reason.state === "fail"));
      assert.equal(db.isTransaction, false);
      assert.equal(db.prepare("PRAGMA query_only").get()?.query_only, 0);
      assert.notEqual(new ResearchJournal(db, "restore").audit().freeze, null);
    });
  });
}
