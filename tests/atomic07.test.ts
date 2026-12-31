import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { memoryPort } from "../src/qualification/memory.ts";
import { prepareRecordedSimulation } from "../src/qualification/trial.ts";
import { ResearchJournal, type Marks } from "../src/qualification/journal.ts";

const route = "codex-cli";
const denial = /연구 시도 원장/;
const pass: Marks = Object.freeze({ response: "PASS", terminal: "PASS", exit: "PASS", cleanup: "PASS",
  verification: "PASS", billing: "PASS" });
function scenario(run: (db: DatabaseSync, journal: ResearchJournal) => void) {
  const db = new DatabaseSync(":memory:");
  try { run(db, new ResearchJournal(db)); } finally { db.close(); }
}

function successful(journal: ResearchJournal, attempt = 1) {
  const report = prepareRecordedSimulation(route, attempt, journal)(memoryPort("codex", attempt));
  assert.equal(report.status, "PASS");
}

function start(journal: ResearchJournal, attempt = 1) {
  const lease = journal.issue(route, attempt)();
  lease.reserve();
  return lease;
}

test("BUG-103 | 공개 원장과 직접 예약은 성공 확정 권한이 없다", () => {
  scenario((db, journal) => {
    const lease = journal.reserve(route, 1);
    assert.equal(Reflect.get(journal, "finish"), undefined);
    assert.throws(() => lease.finish("PASS", pass, () => true), denial);
    assert.equal(new ResearchJournal(db, "restore").audit().freeze, "IN_FLIGHT");
  });
});

for (const cause of ["omitted", "nested", "exception", "not-boolean"]) {
  test("BUG-103 | 미승인 확정 함수는 호출 전에 거절 · " + cause, () => {
    scenario((db, journal) => {
      const lease = start(journal);
      let invoked = false;
      assert.throws(() => lease.finish("PASS", pass, cause === "omitted" ? undefined : () => {
        invoked = true;
        if (cause === "exception") throw new Error("FAKE_SECRET");
        if (cause === "not-boolean") return "true" as never;
        assert.throws(() => lease.finish("PASS", pass, () => true), denial);
        return true;
      }), denial);
      assert.equal(invoked, false);
      assert.equal(db.isTransaction, false);
      assert.throws(() => lease.finish("PASS", pass, () => true), denial);
      const restored = new ResearchJournal(db, "restore");
      assert.deepEqual(restored.audit(), { generation: 2, freeze: "IN_FLIGHT", proofs: [] });
      assert.throws(() => restored.issue("claude-sdk", 2), denial);
    });
  });
}

for (const key of Object.keys(pass)) {
  test("BUG-103 | 성공에 필요한 개별 판정 누락·실패 차단 · " + key, () => {
    for (const value of [undefined, "FAIL", "NOT_RUN", "BLOCKED", "FAKE_SECRET"]) {
      scenario((db, journal) => {
        const lease = start(journal);
        const proof = { ...pass, [key]: value };
        assert.throws(() => lease.finish("PASS", proof, () => true), denial);
        assert.equal(new ResearchJournal(db, "restore").audit().proofs.length, 0);
      });
    }
  });
}

test("BUG-103 | 판정 원본의 숨은 속성·접근자·미등록 필드를 읽거나 저장하지 않는다", () => {
  let reads = 0;
  for (const extra of [false, true]) {
    scenario((db, journal) => {
      const lease = start(journal);
      const proof = { ...pass };
      Object.defineProperty(proof, extra ? "raw" : "exit", { enumerable: extra, get() { reads++; return "FAKE_SECRET"; } });
      assert.throws(() => lease.finish("PASS", proof, () => true), denial);
      assert.deepEqual(new ResearchJournal(db, "restore").audit().proofs, []);
    });
  }
  assert.equal(reads, 0);
});

for (const mutation of ["DELETE FROM research_quarantine", "DELETE FROM research_session",
  "UPDATE research_session SET quarantined=0"]) {
  test("BUG-104 | 발급 실패 후 동결 표식 한 곳 유실도 전 경로 차단 · " + mutation, () => {
    scenario((db, journal) => {
      db.exec("CREATE TEMP TRIGGER fault BEFORE INSERT ON research_admissions BEGIN SELECT RAISE(IGNORE); END");
      assert.throws(() => journal.issue(route, 1), denial);
      assert.equal(db.prepare("SELECT quarantined FROM research_session").get()?.quarantined, 1);
      assert.equal(db.prepare("SELECT id FROM research_quarantine").get()?.id, 1);
      db.exec("DROP TRIGGER fault");
      db.exec(mutation);
      for (const mode of ["open", "restore"] as const) assert.throws(() => new ResearchJournal(db, mode), denial);
    });
  });
}

for (const event of ["INSERT ON research_quarantine", "UPDATE ON research_session"]) {
  test("BUG-104 | 동결 보조 기록 중 하나가 실패해도 독립 표식이 재개를 막는다 · " + event, () => {
    scenario((db, journal) => {
      db.exec("CREATE TEMP TRIGGER fault BEFORE INSERT ON research_highwater BEGIN SELECT RAISE(ABORT,'test'); END");
      db.exec("CREATE TEMP TRIGGER skip BEFORE " + event + " BEGIN SELECT RAISE(IGNORE); END");
      assert.throws(() => journal.issue(route, 1), denial);
      db.exec("DROP TRIGGER fault; DROP TRIGGER skip");
      assert.throws(() => new ResearchJournal(db, "restore"), denial);
    });
  });
}

for (const phase of ["ISSUED", "CHECKING", "IN_FLIGHT", "completed"]) {
  test("BUG-105 | 다른 연결의 명시적 복원 후 살아 있는 원소유자의 작업 차단 · " + phase, () => {
    const uri = "file:lease-07-" + phase + "?mode=memory&cache=shared";
    const db = new DatabaseSync(uri);
    const other = new DatabaseSync(uri);
    try {
      assert.equal(db.location(), null);
      const owner = new ResearchJournal(db);
      if (phase === "completed") successful(owner);
      const pending = phase === "completed" ? undefined : owner.issue(route, 1);
      const lease = phase === "ISSUED" ? undefined : pending?.();
      if (phase === "IN_FLIGHT") lease!.reserve();
      assert.equal(new ResearchJournal(other).audit().generation, 1);
      const restored = new ResearchJournal(other, "restore");
      const audit = restored.audit();
      assert.equal(audit.generation, 2);
      assert.equal(audit.freeze, phase === "completed" ? null : phase);
      assert.throws(() => owner.issue("claude-cli", 9), denial);
      let invoked = false;
      if (phase === "ISSUED") assert.throws(pending!, denial);
      if (phase === "CHECKING") assert.throws(() => lease!.reserve(), denial);
      if (phase === "IN_FLIGHT") {
        assert.throws(() => lease!.withReservation(() => { invoked = true; }), denial);
        assert.throws(() => lease!.finish("PASS", pass, () => true), denial);
      }
      assert.equal(invoked, false);
      assert.deepEqual(restored.audit(), audit);
      if (phase === "completed") successful(restored, 2);
      else assert.throws(() => restored.claim("claude-cli", 3), denial);
    } finally { other.close(); db.close(); }
  });
}

test("BUG-105 | 복구 세대 번호 역전·이력 한 행 유실 시 기존 연결 복귀 금지", () => {
  for (const change of ["UPDATE research_session SET generation=1", "DELETE FROM research_epochs WHERE generation=2"]) {
    scenario((db, journal) => {
      const lease = start(journal);
      new ResearchJournal(db, "restore");
      db.exec(change);
      assert.throws(() => lease.finish("PASS", pass, () => true), denial);
      assert.throws(() => new ResearchJournal(db, "restore"), denial);
    });
  }
});

test("BUG-108 | 원장 확정 뒤 응답·말단·종료·정리·검산·정산 근거 독립 복원", () => {
  scenario((db, journal) => {
    successful(journal);
    const risk: Marks = { ...pass, cleanup: "BLOCKED", billing: "FAIL" };
    const report = prepareRecordedSimulation(route, 2, journal)(memoryPort("codex", 2, route, {
      close: () => ({ exitCode: 0, cleaned: null }),
      measure: (stage, sample) => stage === "final" ? { ...sample, debit: 1 } : sample,
    }));
    assert.deepEqual([report.sent, report.cleanup, report.billing, report.status], [1, "BLOCKED", "FAIL", "FAIL"]);
    const next = new ResearchJournal(db, "restore");
    assert.deepEqual(next.audit(), { generation: 2, freeze: "FAIL", proofs: [
      { route, attempt: 1, outcome: "PASS", ...pass }, { route, attempt: 2, outcome: "FAIL", ...risk },
    ] });
  });
});

for (const mutation of ["DELETE FROM research_proofs", "UPDATE research_proofs SET billing='FAIL'",
  "UPDATE research_proofs SET route='claude-sdk'", "UPDATE research_events SET verdict='' WHERE outcome='PASS'",
  "UPDATE research_proofs SET verification='NOT_RUN'; UPDATE research_events SET verdict=replace(verdict, 'PASS','NOT_RUN')"]) {
  test("BUG-108 | 판정 유실·위조·결속 오류는 전체 복원 차단 · " + mutation, () => {
    scenario((db, journal) => {
      successful(journal);
      db.exec(mutation);
      assert.throws(() => journal.audit(), denial);
      assert.throws(() => new ResearchJournal(db, "restore"), denial);
    });
  });
}

for (const body of ["SELECT RAISE(IGNORE)", "SELECT RAISE(ABORT,'FAKE_SECRET')",
  "UPDATE research_attempts SET outcome='BLOCKED'"]) {
  test("BUG-108 | 증거 저장 장애에서 시도·사건·판정·표식 동시 롤백 · " + body, () => {
    scenario((db, journal) => {
      db.exec("CREATE TEMP TRIGGER fail BEFORE INSERT ON research_proofs BEGIN " + body + "; END");
      const report = prepareRecordedSimulation(route, 1, journal)(memoryPort("codex"));
      assert.deepEqual([report.status, report.firstStop, report.billing], ["BLOCKED", "journal", "PASS"]);
      db.exec("DROP TRIGGER fail");
      const next = new ResearchJournal(db, "restore");
      assert.deepEqual(next.inspect(), [{ route, attempt: 1, outcome: "IN_FLIGHT" }]);
      assert.deepEqual(next.audit().proofs, []);
    });
  });
}

test("P2 | 미사용 발급으로 인한 동결을 빈 이력이나 이전 정상 확정과 구별", () => {
  for (const prior of [true, false]) scenario((db, journal) => {
    if (prior) successful(journal);
    journal.issue(route, 2);
    const audit = new ResearchJournal(db, "restore").audit();
    assert.equal(audit.freeze, "ISSUED");
    assert.equal(audit.proofs.length, prior ? 1 : 0);
  });
});

test("BUG-103 | 형식이 완전해도 실제 대역 실행 없이 승인권자가 임의 성공을 확정하지 못한다", () => {
  scenario((db, journal) => {
    const active = start(journal);
    assert.throws(() => active.finish("PASS", pass, () => true), denial);
    assert.equal(new ResearchJournal(db, "restore").audit().freeze, "IN_FLIGHT");
  });
});

for (const stage of ["submit", "nested", "exception"]) {
  test("BUG-103 | 제출 전 선확정과 확정 도중 재진입·예외의 성공 방지 · " + stage, () => {
    scenario((db, journal) => {
      const issue = journal.issue.bind(journal);
      let active: ReturnType<typeof start> | undefined;
      journal.issue = (route, attempt) => {
        const grant = issue(route, attempt);
        return () => active = grant();
      };
      const port = memoryPort("codex");
      let touched = false;
      const report = prepareRecordedSimulation(route, 1, journal)({ ...port, observe(at) {
        if (stage === "submit" && at === "submit" && !db.isTransaction) {
          touched = true;
          Reflect.apply(Reflect.get(journal, "finish"), journal, [route, 1, "PASS"]);
        }
        if (stage !== "submit" && at === "settled" && db.isTransaction) {
          touched = true;
          if (stage === "exception") throw new Error("FAKE_SECRET");
          assert.throws(() => active!.finish("PASS", pass, () => true), denial);
        }
        return port.observe(at);
      } });
      assert.deepEqual([touched, report.status, report.result, report.sent], [true, "BLOCKED", null, stage === "submit" ? 0 : 1]);
      const recovered = new ResearchJournal(db, "restore");
      assert.equal(recovered.audit().freeze, stage === "submit" ? "BLOCKED" : "IN_FLIGHT");
      assert.throws(() => recovered.issue("claude-sdk", 2), denial);
    });
  });
}

for (const phase of ["enter", "submit", "receive", "settled"]) {
  test("BUG-105 | 원 프로세스 종료 미확정 중 다른 연결 복원 · " + phase, () => {
    const uri = "file:active-trial-07-" + phase + "?mode=memory&cache=shared";
    const db = new DatabaseSync(uri);
    const other = new DatabaseSync(uri);
    try {
      assert.equal(db.location(), null);
      const owner = new ResearchJournal(db);
      const port = memoryPort("codex");
      let restored: ResearchJournal | undefined;
      const result = prepareRecordedSimulation(route, 1, owner)({ ...port, observe(at) {
        if (!restored && at === phase && !db.isTransaction) restored = new ResearchJournal(other, "restore");
        return port.observe(at);
      } });
      assert.equal(restored?.audit().freeze, "IN_FLIGHT");
      assert.deepEqual([result.created, result.sent, result.status, result.result],
        [phase === "enter" ? 0 : 1, phase === "submit" || phase === "enter" ? 0 : 1, "BLOCKED", null]);
      assert.throws(() => owner.assertReserved(route, 1), denial);
    } finally { other.close(); db.close(); }
  });
}

test("BUG-108 | 실패한 표식·사건·시도를 함께 정상으로 위장해도 원래 판정과 대조한다", () => {
  scenario((db, journal) => {
    const report = prepareRecordedSimulation(route, 1, journal)(memoryPort("codex", 1, route, {
      measure: (stage, sample) => stage === "final" ? { ...sample, debit: 1 } : sample,
    }));
    assert.equal(report.billing, "FAIL");
    assert.equal(journal.audit().freeze, "FAIL");
    db.exec("UPDATE research_guard SET outcome='PASS'; UPDATE research_events SET outcome='PASS' WHERE outcome='FAIL'; " +
      "UPDATE research_attempts SET outcome='PASS'");
    assert.throws(() => new ResearchJournal(db, "restore"), denial);
  });
});
