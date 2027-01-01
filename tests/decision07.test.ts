import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "./research-db.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { memoryCounts, memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { sampleEvents } from "../src/qualification/protocol.ts";
import { runCompoundTrial } from "../src/qualification/compound.ts";
import { routes } from "../src/qualification/routes.ts";
import { prepareRecordedSimulation } from "../src/qualification/trial.ts";
import type { Meter } from "../src/qualification/billing.ts";

const channels = ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const;
const denied = /연구 시도 원장/;
function exercise(work: (db: DatabaseSync, journal: ResearchJournal) => void) {
  const db = new DatabaseSync(":memory:");
  try { work(db, new ResearchJournal(db)); }
  finally { db.close(); }
}

for (const channel of channels) {
  const { provider } = routes[channel];
  for (const cost of ["charged", "purchased"] as const) {
    test(`C-2/3 ${channel} 마지막 계량 직후 ${cost} 관측 · 판정과 복구 일치`, () => {
      exercise((db, journal) => {
        const port = memoryPort(provider, 1, channel);
        let once = false;
        const r = prepareRecordedSimulation(channel, 1, journal)({ ...port, observe(at) {
          const value = syntheticObservation(port.target);
          if (at === "settled" && !once) {
            once = true;
            value.runtime.billing[cost] = 1;
          }
          return value;
        } });
        assert.ok(once);
        assert.deepEqual([r.firstStop, r.billing, r.status, r.result], ["settled", "FAIL", "FAIL", null]);
        assert.deepEqual(r.usage?.violations, [cost === "charged" ? "debit" : "purchase"]);
        const audit = new ResearchJournal(db, "restore").audit();
        assert.deepEqual([audit.freeze, audit.proofs[0]?.billing], ["FAIL", "FAIL"]);
      });
    });
  }
  test(`C-2/3 ${channel} 실패 항목 대체 · 사건·증거 두 벌 동시 변경 거부`, () => {
    exercise((db, journal) => {
      const r = prepareRecordedSimulation(channel, 1, journal)(memoryPort(provider, 1, channel, {
        close: () => ({ exitCode: 1, cleaned: true }),
      }));
      assert.deepEqual([r.status, r.exit, r.cleanup, r.billing], ["FAIL", "FAIL", "PASS", "PASS"]);
      const proof = JSON.parse(String(db.prepare("SELECT verdict FROM research_events WHERE outcome='FAIL'").get()?.verdict));
      proof.marks.exit = "PASS";
      proof.marks.billing = "FAIL";
      db.exec("UPDATE research_proofs SET exit='PASS',billing='FAIL'");
      db.prepare("UPDATE research_events SET verdict=? WHERE outcome='FAIL'").run(JSON.stringify(proof));
      assert.throws(() => new ResearchJournal(db, "restore"), denied);
    });
  });
  for (const timing of ["before", "after"]) {
    test(`C-2/3 ${channel} COMMIT ${timing} 복합 취소 후 성공 재사용 거절`, () => {
      exercise((db, journal) => {
        const stop = new AbortController();
        const raw = db.exec.bind(db);
        let caught = false;
        db.exec = sql => {
          if (sql !== "COMMIT" || caught ||
              db.prepare("SELECT outcome FROM research_finalized").get()?.outcome !== "PASS") return raw(sql);
          caught = true;
          if (timing === "before") stop.abort();
          raw(sql);
          if (timing === "after") stop.abort();
        };
        const r = prepareRecordedSimulation(channel, 1, journal)(memoryPort(provider, 1, channel, { cancel: stop.signal }));
        assert.ok(caught);
        assert.deepEqual([r.status, r.result, r.firstStop, db.isTransaction], ["BLOCKED", null, "pair", false]);
        if (timing === "before") {
          const audit = new ResearchJournal(db, "restore").audit();
          assert.deepEqual([audit.freeze, audit.proofs], ["IN_FLIGHT", []]);
        } else {
          assert.throws(() => new ResearchJournal(db, "restore"), denied);
        }
      });
    });
  }
}

for (const [side, at] of [["claude", "claude.settled"], ["codex", "codex.settled"],
  ["claude", "codex.settled"]] as const) {
  test(`C-2/3 상대 종료 전후 후발 차감 · ${side} / ${at}`, () => {
    exercise((db, journal) => {
      const r = runCompoundTrial("codex-cli", "claude-sdk", 1, { journal, inject(stage, f) {
        if (stage === at) f[side].runtime.billing.charged = 1;
      } });
      assert.deepEqual([r.status, r.firstRisk?.field, r[side].billing, r.forwarded],
        ["BLOCKED", "runtime.billing.charged", "FAIL", 0]);
      const audit = new ResearchJournal(db, "restore").audit();
      assert.deepEqual([audit.freeze, audit.proofs[0]?.billing],
        side === "codex" ? ["FAIL", "FAIL"] : ["BLOCKED", "PASS"]);
    });
  });
}

test("C-2/3 직접 예약 후 임의 성공 확정 행 작성 거절", () => {
  exercise((db, journal) => {
    journal.reserve("codex-cli", 1);
    assert.throws(() => db.exec("INSERT INTO research_finalized(route,attempt,outcome) VALUES('codex-cli',1,'PASS')"),
      /authorized/);
    assert.equal(new ResearchJournal(db, "restore").audit().freeze, "IN_FLIGHT");
  });
});

// 정상 응답과 완료 사건, 종료 코드, 정리, 원자료 검산, 정산을 서로 대체하지 않는다.
const cases = {
  normal:          ["PASS", "PASS", "PASS", "PASS", "PASS", "PASS", "PASS"],
  wrongAnswer:     ["PASS", "PASS", "PASS", "PASS", "FAIL", "PASS", "FAIL"],
  missingTerminal: ["PASS", "NOT_RUN", "PASS", "PASS", "NOT_RUN", "PASS", "BLOCKED"],
  falseTerminal:   ["PASS", "FAIL", "PASS", "FAIL", "NOT_RUN", "FAIL", "FAIL"],
  unknownExit:     ["PASS", "PASS", "BLOCKED", "PASS", "PASS", "PASS", "BLOCKED"],
  lostCleanup:     ["PASS", "PASS", "PASS", "BLOCKED", "PASS", "BLOCKED", "BLOCKED"],
  preReading:      ["PASS", "PASS", "PASS", "PASS", "PASS", "BLOCKED", "BLOCKED"],
  aggregateOnly:   ["PASS", "PASS", "PASS", "PASS", "PASS", "BLOCKED", "BLOCKED"],
  immediateLost:   ["PASS", "PASS", "PASS", "PASS", "PASS", "BLOCKED", "BLOCKED"],
  mixedFailure:    ["PASS", "PASS", "FAIL", "FAIL", "FAIL", "FAIL", "FAIL"],
};
for (const channel of channels) for (const [fault, expected] of Object.entries(cases)) {
  test(`C-2/3 AC-16 ${channel} 응답·종료·검산·정산과 확정 후 복원 대조 · ${fault}`, () => {
    exercise((db, journal) => {
      const { provider } = routes[channel];
      let initial: Meter | undefined;
      const measured: string[] = [];
      const mixed = fault === "mixedFailure";
      const port = memoryPort(provider, 1, channel, {
        events(events, issue) {
          if (mixed || fault === "wrongAnswer") {
            return sampleEvents(provider, 1, { people: 10, amount: 20_000_000, cancelled: 1 }).map(issue);
          }
          if (fault === "missingTerminal") return events.slice(0, 2);
          if (fault === "falseTerminal") return [...events.slice(0, 2), null];
          return events;
        },
        close() {
          return { exitCode: mixed ? 1 : fault === "unknownExit" ? null : 0,
            cleaned: fault === "lostCleanup" ? null : !mixed && fault !== "falseTerminal" };
        },
        measure(stage, row) {
          measured.push(stage);
          if (stage === "before") initial = row;
          if (stage === "immediate" && fault === "immediateLost") return null;
          if (stage === "final") {
            if (fault === "preReading") return initial;
            if (fault === "lostCleanup") return null;
            if (fault === "aggregateOnly") return { included: 1, settled: true, charged: 0 };
            if (mixed || fault === "falseTerminal") return { ...row, debit: 1 };
          }
          return row;
        },
      });
      const r = prepareRecordedSimulation(channel, 1, journal)(port);
      assert.deepEqual(measured, ["before", "immediate", "final"]);
      assert.deepEqual([r.response, r.terminal, r.exit, r.cleanup, r.verification, r.billing, r.status], expected);
      assert.deepEqual(r.result, fault === "normal" ? { people: 9, amount: 18_000_000, cancelled: 1 } : null);
      if (mixed) assert.equal(r.firstStop, "exit");
      if (fault === "falseTerminal") assert.equal(r.firstStop, "invalid_event");
      const stamp = db.prepare("SELECT verdict FROM research_finalized").get()?.verdict;
      assert.equal(stamp, db.prepare("SELECT verdict FROM research_events ORDER BY seq DESC LIMIT 1").get()?.verdict);
      assert.doesNotMatch(String(stamp), /people|amount|ticket|subject|profile|raw|18000000|20000000/);
      const prior = memoryCounts();
      const original = journal.audit();
      const restored = new ResearchJournal(db, "restore");
      const audit = restored.audit();
      assert.deepEqual(audit.proofs, original.proofs);
      assert.equal(audit.freeze, fault === "normal" ? null : r.status);
      assert.deepEqual(audit.proofs, [{ route: channel, attempt: 1, outcome: r.status, response: r.response,
        terminal: r.terminal, exit: r.exit, cleanup: r.cleanup, verification: r.verification, billing: r.billing }]);
      assert.equal(prepareRecordedSimulation(channel, 1, restored)(memoryPort(provider, 1, channel)).firstStop, "journal");
      if (fault !== "normal") {
        for (const route of channels) {
          assert.equal(prepareRecordedSimulation(route, 2, restored)(memoryPort(routes[route].provider, 2, route)).firstStop, "journal");
        }
      }
      assert.deepEqual(memoryCounts(), prior);
    });
  });
}

test("C-2/3 계약 판정을 추가한 최종 행은 직접 갱신·대체할 수 없음", () => {
  exercise((db, journal) => {
    const result = prepareRecordedSimulation("codex-cli", 1, journal)(memoryPort("codex"));
    assert.equal(result.status, "PASS");
    assert.throws(() => db.exec("UPDATE research_finalized SET verdict=''"), /authorized/);
    assert.throws(() => db.exec("INSERT OR REPLACE INTO research_finalized SELECT * FROM research_finalized"), /authorized/);
    assert.equal(new ResearchJournal(db, "restore").audit().freeze, null);
  });
});

test("C-2/3 확정 원본이 없는 구형 연구 DB는 성공 증거를 소급 발급하지 않는다", () => {
  exercise((db, journal) => {
    assert.equal(prepareRecordedSimulation("codex-cli", 1, journal)(memoryPort("codex")).status, "PASS");
    db.exec("ALTER TABLE research_finalized DROP COLUMN verdict");
    const prior = memoryCounts();
    assert.throws(() => new ResearchJournal(db, "restore"), denied);
    assert.equal(db.prepare("SELECT outcome FROM research_finalized").get()?.outcome, "PASS");
    assert.deepEqual(memoryCounts(), prior);
  });
});

for (const channel of channels) {
  const { provider } = routes[channel];
  for (const fault of ["cancel", "lost"]) {
    test(`C-2 인수 P0 ${channel} PASS 반환 중 ${fault} · 격리 두 곳 실패 후 동결`, () => {
      exercise((db, journal) => {
        const stop = new AbortController();
        const raw = db.exec.bind(db);
        let caught = false, writes = 0;
        db.function("miss", () => { writes++; return 0; });
        for (const [name, action] of [["a", "UPDATE OF quarantined ON research_session"],
          ["b", "INSERT ON research_quarantine"]]) {
          db.exec(`CREATE TEMP TRIGGER miss_${name} BEFORE ${action} BEGIN SELECT miss(); SELECT RAISE(IGNORE); END`);
        }
        db.exec = sql => {
          raw(sql);
          if (!caught && sql === "COMMIT" && db.prepare("SELECT outcome FROM research_guard").get()?.outcome === "PASS") {
            caught = true;
            if (fault === "cancel") stop.abort();
            else throw new Error("합성 반환 유실");
          }
        };
        const r = prepareRecordedSimulation(channel, 1, journal)(memoryPort(provider, 1, channel, { cancel: stop.signal }));
        db.exec = raw;
        assert.deepEqual([caught, writes, db.isTransaction, r.status, r.firstStop, r.result],
          [true, 2, false, "BLOCKED", fault === "cancel" ? "pair" : "journal", null]);
        assert.equal(db.prepare("SELECT quarantined FROM research_session").get()?.quarantined, 0);
        assert.equal(db.prepare("SELECT id FROM research_quarantine").get(), undefined);
        assert.equal(journal.cleanup(), "FAIL");
        assert.ok(r.reasons.some(reason => reason.field === "journal.cleanup"));
        assert.equal(db.prepare("SELECT outcome FROM research_finalized").get()?.outcome, "PASS");
        const before = memoryCounts();
        assert.throws(() => new ResearchJournal(db, "restore"), denied);
        assert.throws(() => new ResearchJournal(db), denied);
        assert.throws(() => journal.issue(channel, 2), denied);
        assert.deepEqual(memoryCounts(), before);
      });
    });
  }
  for (const fault of ["provider", "route", "attempt", "source", "instance", "billing"]) {
    test(`C-2 인수 P1 귀속 ${channel} · ${fault} 차감·구매는 해당 실행의 증거가 아님`, () => {
      exercise((db, journal) => {
        const port = memoryPort(provider, 1, channel);
        const other = fault === "provider" ? (provider === "codex" ? "claude" : "codex") : provider;
        const route = fault === "provider" ? undefined : fault === "route" ?
          channels.find(key => key !== channel && routes[key].provider === provider) : channel;
        const foreign = memoryPort(other, fault === "attempt" ? 2 : 1, route);
        let injected = false;
        const r = prepareRecordedSimulation(channel, 1, journal)({ ...port, observe(stage) {
          const value = syntheticObservation(port.target);
          if (stage === "settled" && !injected) {
            injected = true;
            if (fault === "source") value.runtime.source = "unknown";
            else if (fault === "billing") value.runtime.billing = syntheticObservation(foreign.target).runtime.billing;
            else value.runtime = syntheticObservation(foreign.target).runtime;
            value.runtime.billing.charged = value.runtime.billing.purchased = 1;
          }
          return value;
        } });
        assert.deepEqual([injected, r.firstStop, r.status, r.billing, r.usage?.violations, r.result],
          [true, "settled", "BLOCKED", "BLOCKED", [], null]);
        assert.equal(r.reasons.filter(reason => reason.field === "runtime.billing.origin").length, 1);
        assert.ok(!r.reasons.some(reason => /billing\.(charged|purchased)/.test(reason.field)));
        const audit = new ResearchJournal(db, "restore").audit();
        assert.deepEqual([audit.freeze, audit.proofs[0]?.billing], ["BLOCKED", "BLOCKED"]);
      });
    });
  }
}

for (const from of ["codex", "claude"] as const) {
  test("C-2 인수 P1 귀속 · 상대 관측으로 이중 차감하지 않음 " + from, () => {
    exercise((db, journal) => {
      const to = from === "codex" ? "claude" : "codex";
      const r = runCompoundTrial("codex-cli", "claude-sdk", 1, { journal, inject(at, f) {
        if (at !== "claude.receive") return;
        f[from].runtime.billing.charged = 1;
        f[to].runtime = f[from].runtime;
      } });
      assert.deepEqual([r.status, r[from].billing, r[to].billing, r.forwarded], ["BLOCKED", "FAIL", "BLOCKED", 0]);
      const audit = new ResearchJournal(db, "restore").audit();
      assert.deepEqual([audit.freeze, audit.proofs[0]?.billing], [r.codex.billing, r.codex.billing]);
    });
  });
}

test("C-2 인수 P1 귀속 · 상대 관측에서 한 번만 보인 비용을 원장과 동일하게 판정", () => {
  exercise((db, journal) => {
    const r = runCompoundTrial("codex-app-server", "claude-cli", 1, { journal, inject(at, f) {
      f.codex.runtime.billing.charged = at === "claude.receive" ? 1 : 0;
    } });
    assert.deepEqual([r.codex.billing, r.claude.billing], ["FAIL", "PASS"]);
    const audit = new ResearchJournal(db, "restore").audit();
    assert.deepEqual([audit.freeze, audit.proofs[0]?.billing], ["FAIL", "FAIL"]);
  });
});

test("C-2 인수 P1 귀속 · 같은 경로·번호라도 다른 대역의 합성 사후 표본을 차감으로 쓰지 않음", () => {
  exercise((db, journal) => {
    let previous: Meter | undefined;
    const other = memoryPort("codex", 1, "codex-cli", { measure(at, row) {
      if (at === "final") previous = { ...row, debit: 1 };
      return row;
    } });
    const transient = new DatabaseSync(":memory:");
    try {
      assert.equal(prepareRecordedSimulation("codex-cli", 1, new ResearchJournal(transient))(other).status, "PASS");
    } finally { transient.close(); }
    assert.ok(previous);
    const r = prepareRecordedSimulation("codex-cli", 1, journal)(memoryPort("codex", 1, "codex-cli", {
      measure(at, row) { return at === "final" ? previous : row; },
    }));
    assert.deepEqual([r.status, r.billing, r.usage?.violations], ["BLOCKED", "BLOCKED", []]);
    assert.equal(new ResearchJournal(db, "restore").audit().freeze, "BLOCKED");
  });
});

test("C-2 인수 P0 수신 확인 전 다른 연결의 복원·재발급 거절과 정상 수신 후 재개", () => {
  const uri = "file:c2-ack?mode=memory&cache=shared";
  const db = new DatabaseSync(uri);
  const peer = new DatabaseSync(uri);
  try {
    assert.equal(db.location(), null);
    const journal = new ResearchJournal(db);
    const exec = db.exec.bind(db);
    let refused = false;
    db.exec = sql => {
      exec(sql);
      if (sql !== "COMMIT" || refused || db.prepare("SELECT outcome FROM research_guard").get()?.outcome !== "PASS") return;
      assert.throws(() => new ResearchJournal(peer, "restore"), denied);
      assert.throws(() => new ResearchJournal(peer), denied);
      assert.throws(() => peer.exec("INSERT INTO research_success VALUES('codex-cli',1)"), /authorized/);
      refused = true;
    };
    const r = prepareRecordedSimulation("codex-cli", 1, journal)(memoryPort("codex"));
    assert.deepEqual([refused, r.status], [true, "PASS"]);
    for (const sql of ["UPDATE research_success SET attempt=2", "DELETE FROM research_success",
      "INSERT OR REPLACE INTO research_success VALUES('codex-cli',1)"]) {
      assert.throws(() => peer.exec(sql), /authorized/);
    }
    const reopened = new ResearchJournal(peer, "restore");
    assert.equal(reopened.audit().freeze, null);
    assert.throws(() => reopened.issue("codex-cli", 1), denied);
    assert.equal(prepareRecordedSimulation("codex-cli", 2, reopened)(memoryPort("codex", 2)).status, "PASS");
    assert.deepEqual(peer.prepare("SELECT attempt FROM research_success ORDER BY rowid").all().map(r => r.attempt), [1, 2]);
  } finally { peer.close(); db.close(); }
});

for (const scope of ["TEMP", ""]) {
  test("C-2 인수 P0 성공 수신 확인에 추가 실행이 개입하면 확정하지 않음 · " + (scope || "main"), () => {
    exercise((db, journal) => {
      let fired = false;
      db.function("unexpected", () => { fired = true; return 0; });
      db.exec(`CREATE ${scope} TRIGGER test_ack AFTER INSERT ON research_success BEGIN SELECT unexpected(); END`);
      const r = prepareRecordedSimulation("codex-cli", 1, journal)(memoryPort("codex"));
      assert.deepEqual([r.status, r.result, fired, db.isTransaction], ["BLOCKED", null, false, false]);
      assert.equal(db.prepare("SELECT * FROM research_success").get(), undefined);
      assert.throws(() => new ResearchJournal(db, "restore"), denied);
    });
  });
}

test("C-2 인수 P0 수신 확인표가 없는 과거 연구 DB에 성공을 소급 발급하지 않음", () => {
  exercise((db, journal) => {
    assert.equal(prepareRecordedSimulation("claude-cli", 1, journal)(memoryPort("claude")).status, "PASS");
    db.exec("ALTER TABLE research_success RENAME TO old_success");
    assert.throws(() => new ResearchJournal(db, "restore"), denied);
    assert.equal(db.prepare("SELECT route FROM old_success").get()?.route, "claude-cli");
  });
});

test("C-2 인수 P1 다른 대역의 신호가 섞여도 본인 실행의 별도 차감 증거 유지", () => {
  exercise((db, journal) => {
    const port = memoryPort("codex", 1, "codex-cli", {
      measure(stage, row) { return stage === "final" ? { ...row, debit: 1 } : row; },
    });
    const r = prepareRecordedSimulation("codex-cli", 1, journal)({ ...port, observe(at) {
      const observation = syntheticObservation(port.target);
      if (at === "immediate") {
        observation.runtime = syntheticObservation(memoryPort("claude").target).runtime;
        observation.runtime.billing.purchased = 1;
      }
      return observation;
    } });
    assert.deepEqual([r.firstStop, r.billing, r.usage?.violations], ["immediate", "FAIL", ["debit"]]);
    assert.equal(new ResearchJournal(db, "restore").audit().freeze, "FAIL");
  });
});

for (const stage of ["immediate", "final"]) {
  test("C-2 인수 P1 같은 조회표에 이전 실행 영수증과 양수 차감 혼입 · " + stage, () => {
    let receipt: symbol | null = null;
    exercise((_db, journal) => {
      const port = memoryPort("claude", 1, "claude-sdk", { measure(at, row) {
        if (at === stage) receipt = row.receipt;
        return row;
      } });
      assert.equal(prepareRecordedSimulation("claude-sdk", 1, journal)(port).status, "PASS");
    });
    assert.equal(typeof receipt, "symbol");
    exercise((db, journal) => {
      const port = memoryPort("claude", 1, "claude-sdk", { measure(at, row) {
        return at === stage ? { ...row, receipt, debit: 1 } : row;
      } });
      const r = prepareRecordedSimulation("claude-sdk", 1, journal)(port);
      assert.deepEqual([r.billing, r.status, r.usage?.violations], ["BLOCKED", "BLOCKED", []]);
      assert.equal(new ResearchJournal(db, "restore").audit().freeze, "BLOCKED");
    });
  });
}
