import assert from "node:assert/strict";
import { test } from "node:test";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { issuedReading, issuedSettlement, memoryCounts, memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { prepareRecordedSimulation } from "../src/qualification/trial.ts";
import { DatabaseSync } from "./research-db.ts";
import type { SettlementFixture } from "../src/qualification/settlement.ts";
import { paid } from "../src/qualification/billing.ts";
import { routes } from "../src/qualification/routes.ts";

function exercise(run: (db: DatabaseSync, journal: ResearchJournal) => void) {
  const db = new DatabaseSync(":memory:");
  try { run(db, new ResearchJournal(db)); }
  finally { db.close(); }
}

const route = "codex-cli";
const debit = { revision: 1, replaces: 0, state: "settled", charge: "debit" } as const;
const clear = { ...debit, charge: null };
const pending = { ...clear, state: "pending" } as const;
const channels = ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const;
type Channel = typeof channels[number];

function start(journal: ResearchJournal, settlement: SettlementFixture, channel: Channel = route, attempt = 1) {
  return prepareRecordedSimulation(channel, attempt, journal)(
    memoryPort(routes[channel].provider, attempt, channel, { settlement }));
}

function locked(journal: ResearchJournal) {
  const counts = memoryCounts();
  for (const channel of channels) {
    const result = prepareRecordedSimulation(channel, 99, journal)(memoryPort(routes[channel].provider, 99, channel));
    assert.deepEqual([result.firstStop, result.sent, result.created], ["journal", 0, 0]);
  }
  assert.deepEqual(memoryCounts(), counts);
}

function frame(sequence: number, overrides: Record<string, unknown> = {}) {
  return { source: "synthetic/account-history/1", channel: route, attempt: 1, sequence, at: sequence,
    window: 1, postedWindow: null, basis: "remaining", percent: 80, unit: "credit",
    balance: "0", autoReload: false, ...overrides };
}

test("T08-D · 실행 직후 사용량 미반영과 영수증 대기, 재시작 뒤 구독 포함량만 증가", () => {
  exercise((db, journal) => {
    const meters: unknown[] = [];
    const port = memoryPort("codex", 1, route, {
      settlement: { pending: true, deliveries: [pending, { ...clear, revision: 2, replaces: 1 }],
        history: [frame(1), frame(2), frame(3), frame(4, { basis: "used", percent: 21 })] },
      measure(stage, row) {
        meters.push([stage, row.included, row.settled]);
        return row;
      },
    });
    const result = prepareRecordedSimulation(route, 1, journal)(port);
    assert.deepEqual(meters, [["before", 1, true], ["immediate", 1, false], ["final", 1, false]]);
    assert.equal(result.usage?.included, null);
    const first = journal.advanceSettlement(route, 1);
    assert.equal(first.events[0]?.billing, "BLOCKED");
    const restored = new ResearchJournal(db, "restore");
    const second = restored.advanceSettlement(route, 1);
    assert.deepEqual(second.events.map(e => [e.account, e.billing]), [["unchanged", "BLOCKED"], ["usage", "PASS"]]);
    assert.equal(restored.audit().freeze, "BLOCKED");
  });
});

for (const charge of [null, "debit"] as const) {
  test("T08-D · 한도 초기화 뒤 이전 창 잔액 감소 · 독립 차감 " + charge, () => {
    exercise((db, journal) => {
      const history = [frame(1), frame(2), frame(3, { window: 2, percent: 100 }),
        frame(4, { window: 2, postedWindow: 1, percent: 100, balance: "-0.12345678" })];
      start(journal, { pending: true, history, deliveries: [pending, { ...clear, revision: 2, replaces: 1, charge }] });
      journal.advanceSettlement(route, 1);
      const restored = new ResearchJournal(db, "restore");
      const last = restored.advanceSettlement(route, 1);
      assert.deepEqual([last.events[1]?.account, last.billing, last.uncertain],
        ["prior-window", charge ? "FAIL" : "BLOCKED", true]);
      assert.doesNotMatch(JSON.stringify(original(db)) + JSON.stringify(last), /0\.12345678|postedWindow|autoReload/);
      locked(restored);
    });
  });
}

for (const [name, last] of [
  ["누락", undefined], ["순번 누락", frame(5)], ["중복", frame(2)],
  ["다른 경로", frame(3, { channel: "claude-sdk" })], ["다른 시도", frame(3, { attempt: 2 })],
  ["동시 감소", frame(3, { balance: "-1", percent: 79 })], ["단위 불명", frame(3, { unit: null })],
] as const) {
  test("D08 · 계정 이력 " + name + " 단독으로 차감 또는 성공 확정 불가", () => {
    exercise((db, journal) => {
      const history = [frame(1), frame(2), last];
      start(journal, { pending: false, history, deliveries: [clear] });
      const s = journal.advanceSettlement(route, 1);
      assert.deepEqual([s.billing, s.uncertain, s.events[0]?.charge], ["BLOCKED", true, null]);
      locked(new ResearchJournal(db, "restore"));
    });
  });
}

test("T08-D · 사전 보유분과 잘못된 표본은 대역을 열지 않고 거절", () => {
  const counts = memoryCounts();
  for (const input of [
    { pending: false, deliveries: [], history: [frame(1, { balance: "1" })] },
    { pending: false, deliveries: [], history: [] },
    { pending: false, deliveries: [null] },
    { pending: true, deliveries: [clear], raw: "never-store" },
    { pending: true, deliveries: [{ ...clear, raw: "never-store" }] },
    { pending: true, deliveries: [{ ...clear, revision: -1 }] },
    { pending: false, deliveries: [{ ...clear, state: "pass" }] },
    { pending: true, deliveries: [{ ...clear, charge: "never-store" }] },
    { pending: true, deliveries: Array(65).fill(debit) },
  ]) {
    assert.throws(() => memoryPort("codex", 1, route, { settlement: input as SettlementFixture }),
      /합성 정산 자료/);
  }
  assert.deepEqual(memoryCounts(), counts);
});

test("D03 · 실제 종료·계량 원본 없이는 후속 정산을 추가하지 못함", () => {
  exercise((_db, journal) => {
    const port = memoryPort("codex", 1, route, { settlement: { pending: true, deliveries: [clear] },
      measure(at, row) { return at === "final" ? { ...row } : row; },
    });
    assert.equal(prepareRecordedSimulation(route, 1, journal)(port).status, "BLOCKED");
    assert.deepEqual(journal.settlements(), []);
    assert.throws(() => journal.advanceSettlement(route, 1));
    locked(journal);
  });
});

test("D08 · 발행 후 입력·조회 사본 변경과 이전 세대·다른 시도의 반영 요청 거절", () => {
  exercise((db, journal) => {
    const input = { ...debit };
    const list: SettlementFixture["deliveries"][number][] = [input];
    start(journal, { pending: false, deliveries: list });
    Object.assign(input, { charge: null });
    list.length = 0;
    const restored = new ResearchJournal(db, "restore");
    assert.throws(() => journal.advanceSettlement(route, 1));
    assert.throws(() => restored.advanceSettlement(route, 2));
    assert.throws(() => restored.advanceSettlement("claude-cli", 1));
    assert.throws(() => restored.advanceSettlement("siwc", 1));
    const report = restored.advanceSettlement(route, 1);
    report.events.length = 0;
    assert.equal(restored.settlements()[0]?.events[0]?.charge, "debit");
    assert.throws(() => restored.advanceSettlement(route, 1));
    assert.equal(restored.audit().freeze, "FAIL");
  });
});

test("D09 · 첫 명시적 수신 전후에 복원을 반복해도 시간 경과·재시작만으로 변경 없음", () => {
  exercise((db, journal) => {
    start(journal, { pending: true, deliveries: [pending] });
    const counts = memoryCounts();
    let current = journal;
    const prior = current.settlements();
    for (let i = 0; i < 3; i++) {
      current = new ResearchJournal(db, "restore");
      assert.deepEqual(current.settlements(), prior);
      locked(current);
    }
    const later = current.advanceSettlement(route, 1);
    assert.equal(later.billing, "BLOCKED");
    assert.deepEqual(new ResearchJournal(db, "restore").settlements(), [later]);
    assert.deepEqual(memoryCounts(), counts);
  });
});

for (const fault of ["IGNORE", "ABORT"] as const) {
  test("D09 · 정정 저장 실패 " + fault + " 뒤 원판정·대기 보존, 명시적 반영은 한 번", () => {
    exercise((db, journal) => {
      start(journal, { pending: false, deliveries: [debit] });
      const before = original(db);
      db.exec("CREATE TEMP TRIGGER fault BEFORE INSERT ON research_adjustments BEGIN SELECT RAISE(" +
        (fault === "IGNORE" ? "IGNORE" : "ABORT,'synthetic'") + "); END");
      assert.throws(() => journal.advanceSettlement(route, 1));
      assert.equal(db.isTransaction, false);
      db.exec("DROP TRIGGER fault");
      const restored = new ResearchJournal(db, "restore");
      assert.equal(restored.settlements()[0]?.remaining, 1);
      locked(restored);
      assert.equal(restored.advanceSettlement(route, 1).billing, "FAIL");
      assert.deepEqual(original(db), before);
    });
  });
}

test("D08 · 임의 정정 삽입·교체·변경·삭제 거부", () => {
  exercise((db, journal) => {
    start(journal, { pending: false, deliveries: [debit] });
    const s = journal.advanceSettlement(route, 1);
    for (const sql of [
      "INSERT INTO research_adjustments(instance,position,event) VALUES('fake', 2, '{}')",
      "INSERT OR REPLACE INTO research_adjustments SELECT * FROM research_adjustments",
      "UPDATE research_adjustments SET event='{}'", "DELETE FROM research_adjustments",
    ]) assert.throws(() => db.exec(sql));
    assert.deepEqual(new ResearchJournal(db, "restore").settlements(), [s]);
  });
});

test("D08 · 정정 순번 상한을 잃은 DB 복원 차단", () => {
  exercise((db, journal) => {
    start(journal, { pending: false, deliveries: [debit] });
    journal.advanceSettlement(route, 1);
    db.exec("UPDATE sqlite_sequence SET seq=2 WHERE name='research_adjustments'");
    assert.throws(() => new ResearchJournal(db, "restore"));
    assert.throws(() => journal.issue(route, 2));
  });
});

for (const row of [pending, clear, debit]) {
  test("D09 · 정정 COMMIT 반환 유실 시 재작성 없이 원장과 대조 · " + row.state + "/" + row.charge, () => {
    exercise((db, journal) => {
      start(journal, { pending: false, deliveries: [row] });
      const exec = db.exec.bind(db);
      let lost = false;
      db.exec = sql => {
        exec(sql);
        if (sql === "COMMIT" && !lost) {
          lost = true;
          throw new Error("synthetic acknowledgement lost");
        }
      };
      const counts = memoryCounts();
      const report = journal.advanceSettlement(route, 1);
      assert.ok(lost);
      const restored = new ResearchJournal(db, "restore");
      assert.deepEqual(restored.settlements(), [report]);
      assert.equal(restored.audit().freeze, row === pending ? "BLOCKED" : row === debit ? "FAIL" : null);
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM research_adjustments").get()?.n, 1);
      assert.deepEqual(memoryCounts(), counts);
    });
  });
}

test("D09 · 정정 COMMIT 반환 유실과 원장 불일치가 겹치면 복원 거절", () => {
  exercise((db, journal) => {
    start(journal, { pending: false, deliveries: [clear] });
    const exec = db.exec.bind(db);
    let lost = false;
    db.exec = sql => {
      exec(sql);
      if (sql === "COMMIT" && !lost) {
        lost = true;
        exec("UPDATE sqlite_sequence SET seq=3 WHERE name='research_adjustments'");
        throw new Error("synthetic acknowledgement lost");
      }
    };
    assert.throws(() => journal.advanceSettlement(route, 1));
    assert.ok(lost);
    assert.throws(() => new ResearchJournal(db, "restore"));
  });
});

function original(db: DatabaseSync) {
  return ["attempts", "events", "proofs", "finalized", "success", "admissions", "intents", "highwater"]
    .map(name => db.prepare("SELECT * FROM research_" + name + " ORDER BY rowid").all());
}

test("D03 · 같은 최종 계량을 여러 단계로 제시해도 후속 대조 권한이나 일정을 가져갈 수 없음", () => {
  exercise((_db, journal) => {
    let reused = false;
    const port = memoryPort("codex", 1, route, { settlement: { pending: false, deliveries: [debit] },
      measure(stage, row) {
        if (stage === "final") {
          const point = { ticket: row.ticket, sample: issuedReading(row.ticket, row), after: row.at - 1, observed: row.at };
          reused = !!issuedSettlement(row, point, point, row.receipt!);
        }
        return row;
      },
    });
    const r = prepareRecordedSimulation(route, 1, journal)(port);
    assert.deepEqual([r.status, reused, journal.audit().freeze], ["PASS", false, "BLOCKED"]);
    assert.equal(journal.advanceSettlement(route, 1).billing, "FAIL");
  });
});

for (const delayed of [true, false]) {
  test("D03 · 타 실행의 차감 혼입은 단순 미반영과 구분 · 미반영 " + delayed, () => {
    exercise((db, journal) => {
      const port = memoryPort("codex", 1, route, { settlement: { pending: delayed, deliveries: [clear] } });
      const foreign = syntheticObservation(memoryPort("codex", 1, route).target);
      foreign.runtime.billing.charged = 1;
      const r = prepareRecordedSimulation(route, 1, journal)({ ...port, observe(stage) {
        const sample = syntheticObservation(port.target);
        if (stage === "settled") sample.runtime.billing = foreign.runtime.billing;
        return sample;
      } });
      assert.equal(r.billing, "BLOCKED");
      const restored = new ResearchJournal(db, "restore");
      const report = restored.advanceSettlement(route, 1);
      assert.deepEqual([report.billing, report.freeze], ["BLOCKED", "BLOCKED"]);
      locked(restored);
    });
  });
}

test("T08-D 합성 · 미반영을 성공 처리하지 않고 재시작 뒤 귀속된 차감만 실패로 기록", () => {
  exercise((db, journal) => {
    const r = prepareRecordedSimulation(route, 1, journal)(memoryPort("codex", 1, route, {
      settlement: { pending: true, deliveries: [debit] },
    }));
    assert.deepEqual([r.billing, r.status, r.result], ["BLOCKED", "BLOCKED", null]);
    const counts = memoryCounts();
    const restored = new ResearchJournal(db, "restore");
    assert.equal(restored.advanceSettlement(route, 1).billing, "FAIL");
    assert.equal(restored.audit().freeze, "FAIL");
    assert.deepEqual(restored.inspect(), [{ route, attempt: 1, outcome: "BLOCKED" }]);
    assert.deepEqual(memoryCounts(), counts);
  });
});

test("T08-D 합성 · 원래 성공 뒤 미처리 정정이 있으면 새 승인 거부", () => {
  exercise((_db, journal) => {
    const r = prepareRecordedSimulation(route, 1, journal)(memoryPort("codex", 1, route, {
      settlement: { pending: false, deliveries: [debit] },
    }));
    assert.equal(r.status, "PASS");
    assert.equal(journal.audit().freeze, "BLOCKED");
    assert.throws(() => journal.issue("claude-cli", 2));
  });
});

for (const channel of channels) {
  test("T08-D " + channel + " · 정상 정산은 독립 실행 원본과 성공 확인표 보존", () => {
    exercise((db, journal) => {
      const r = start(journal, { pending: false, deliveries: [] }, channel);
      assert.deepEqual([r.status, r.billing, r.usage?.included], ["PASS", "PASS", 1]);
      const before = original(db);
      const restored = new ResearchJournal(db, "restore");
      const [s] = restored.settlements();
      assert.deepEqual([s?.original, s?.billing, s?.remaining, restored.audit().freeze], ["PASS", "PASS", 0, null]);
      assert.throws(() => restored.advanceSettlement(channel, 1));
      assert.deepEqual(original(db), before);
      assert.throws(() => restored.issue(channel, 1));
      assert.equal(start(restored, { pending: false, deliveries: [] }, channel, 2).status, "PASS");
      assert.equal(restored.settlements().length, 2);
    });
  });

  for (const charge of paid) {
    test("T08-D " + channel + " · 미반영 뒤 지연 " + charge + "는 계정 합계가 같아도 실패", () => {
      exercise((db, journal) => {
        const first = start(journal, { pending: true, deliveries: [pending,
          { revision: 2, replaces: 1, state: "settled", charge }] }, channel);
        assert.deepEqual([first.response, first.terminal, first.exit, first.cleanup, first.verification, first.billing],
          ["PASS", "PASS", "PASS", "PASS", "PASS", "BLOCKED"]);
        const before = original(db);
        const counts = memoryCounts();
        const waiting = journal.advanceSettlement(channel, 1);
        assert.deepEqual([waiting.immediate, waiting.billing, waiting.remaining], ["unchanged", "BLOCKED", 1]);
        const restored = new ResearchJournal(db, "restore");
        assert.deepEqual(restored.settlements(), [waiting]);
        const failed = restored.advanceSettlement(channel, 1);
        assert.deepEqual([failed.billing, failed.conflict, failed.events[1]?.charge, failed.events[1]?.account],
          ["FAIL", false, charge, "unchanged"]);
        assert.deepEqual(failed.events.slice(0, 1), waiting.events);
        const again = new ResearchJournal(db, "restore");
        assert.deepEqual(again.settlements(), [failed]);
        assert.equal(again.audit().freeze, "FAIL");
        assert.deepEqual(original(db), before);
        locked(again);
        assert.deepEqual(memoryCounts(), counts);
      });
    });
  }

  test("T08-D " + channel + " · 늦은 정상 정산으로 중단된 시도의 성공 권한을 소급 발급하지 않음", () => {
    exercise((db, journal) => {
      const first = start(journal, { pending: true, deliveries: [clear] }, channel);
      assert.equal(first.status, "BLOCKED");
      const before = original(db);
      assert.equal(journal.advanceSettlement(channel, 1).billing, "PASS");
      const restored = new ResearchJournal(db, "restore");
      assert.equal(restored.audit().freeze, "BLOCKED");
      assert.equal(restored.audit().proofs[0]?.billing, "BLOCKED");
      assert.deepEqual(original(db), before);
      locked(restored);
    });
  });

  test("T08-D " + channel + " · 성공 후 정정과 동일 정정 재수신, 후속 무차감도 최초 실패 유지", () => {
    exercise((db, journal) => {
      const r = start(journal, { pending: false, deliveries: [
        debit, debit, { ...clear, revision: 2, replaces: 1 }, debit,
      ] }, channel);
      assert.equal(r.status, "PASS");
      const before = original(db);
      const first = journal.advanceSettlement(channel, 1);
      const restored = new ResearchJournal(db, "restore");
      assert.deepEqual(first.events, restored.settlements()[0]?.events);
      restored.advanceSettlement(channel, 1);
      restored.advanceSettlement(channel, 1);
      const last = restored.advanceSettlement(channel, 1);
      assert.deepEqual(last.events.map(e => e.duplicate), [false, true, false, true]);
      assert.deepEqual(last.events.map(e => e.billing), ["FAIL", "FAIL", "FAIL", "FAIL"]);
      assert.equal(last.events.filter(e => e.charge === "debit" && !e.duplicate).length, 1);
      assert.deepEqual([last.conflict, last.remaining, last.billing, last.original], [false, 0, "FAIL", "PASS"]);
      assert.deepEqual(original(db), before);
      locked(restored);
    });
  });
}

for (const [name, origin] of [
  ["다른 시도", { attempt: 2 }], ["다른 경로", { channel: "codex-app-server" }],
  ["다른 공급자", { channel: "claude-sdk" }], ["다른 판본", { version: "old" }],
  ["다른 실행", { instance: "other" }], ["귀속 미상", { instance: "unknown" }],
] as const) {
  test("T08-D 귀속 · " + name + " 차감은 현재 실행의 실패·성공으로 단정하지 않음", () => {
    exercise((db, journal) => {
      start(journal, { pending: false, deliveries: [{ ...debit, ...origin }] });
      const s = journal.advanceSettlement(route, 1);
      assert.deepEqual([s.original, s.billing, s.events[0]?.attribution, s.conflict],
        ["PASS", "BLOCKED", name === "귀속 미상" ? "unknown" : "foreign", false]);
      const again = new ResearchJournal(db, "restore");
      assert.deepEqual(again.settlements(), [s]);
      locked(again);
    });
  });
}

for (const [name, second, billing] of [
  ["같은 판본 금지 차감", debit, "FAIL"], ["같은 판본 반영 상태 변경", pending, "BLOCKED"],
  ["과거 연결 오류", { ...clear, revision: 2 }, "BLOCKED"],
  ["건너뛴 판본", { ...clear, revision: 3, replaces: 1 }, "BLOCKED"],
  ["순서 역전", { ...clear, revision: 1, replaces: 2 }, "BLOCKED"],
] as const) {
  test("D08 정정 충돌 · " + name + " 영구 동결", () => {
    exercise((db, journal) => {
      start(journal, { pending: false, deliveries: [clear, second, { ...clear, revision: 2, replaces: 1 }] });
      const before = original(db);
      const first = journal.advanceSettlement(route, 1);
      assert.deepEqual([first.billing, first.conflict], ["PASS", false]);
      const secondReport = journal.advanceSettlement(route, 1);
      assert.deepEqual([secondReport.billing, secondReport.conflict], [billing, true]);
      const restored = new ResearchJournal(db, "restore");
      const result = restored.advanceSettlement(route, 1);
      assert.deepEqual([result.billing, result.conflict, restored.audit().freeze], [billing, true, billing]);
      assert.deepEqual(result.events.slice(0, 2), secondReport.events);
      assert.deepEqual(original(db), before);
      locked(restored);
    });
  });
}
