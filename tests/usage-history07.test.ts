import assert from "node:assert/strict";
import { test } from "node:test";
import { runCompoundTrial as run } from "../src/qualification/compound.ts";
import { memoryCounts, memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { createUsageHistory } from "../src/qualification/usage-history.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { prepareRecordedSimulation, prepareSimulation } from "../src/qualification/trial.ts";
import { DatabaseSync } from "./research-db.ts";

const pair = ["codex-app-server", "claude-sdk", 1] as const;
const probe = () => createUsageHistory(pair[0], 1);
function frame(sequence: number, fields: Record<string, unknown> = {}) {
  return { source: "synthetic/account-history/1", channel: pair[0], attempt: 1,
    sequence, at: sequence, window: 1, postedWindow: null, basis: "remaining",
    percent: 80, unit: "credit", balance: "0", autoReload: false, ...fields };
}

for (const [name, fields, reason] of [
  ["충전 해제와 보유분 공존", { balance: "1.25" }, "held"],
  ["음수", { balance: "-0.01" }, "negative"],
  ["알 수 없는 단위", { unit: "token" }, "unit"],
  ["첫 관측 누락", { sequence: 2 }, "gap"],
] as const) {
  test("C-2 이력 · 생성 전 " + name, () => {
    const before = memoryCounts();
    const result = run(...pair, { history: (_at, next) => frame(next, fields) });
    assert.equal(result.firstRisk?.field, "history." + reason);
    assert.deepEqual([result.status, result.forwarded, result.codex.billing, result.claude.billing],
      ["BLOCKED", 0, "NOT_RUN", "NOT_RUN"]);
    assert.deepEqual(memoryCounts(), before);
  });
}

test("C-2 이력 · 관측 시작 전과 정상 소진 후에도 승인·정산 권한 없음", () => {
  const before = memoryCounts();
  const h = probe();
  assert.deepEqual(Object.keys(h).sort(), ["receive", "snapshot"]);
  assert.equal(h.snapshot().state, "empty");
  h.receive(frame(1, { basis: "used", percent: 20.01 }));
  h.receive(frame(2, { percent: 79.99, balance: "0.00000000" }));
  const summary = h.receive(frame(3, { basis: "used", percent: 20.02 }));
  assert.deepEqual([summary.state, summary.samples, summary.quotaDrops, summary.balanceDrops, summary.firstRisk],
    ["observing", 3, 1, 0, null]);
  assert.deepEqual([summary.attribution, summary.settlement], ["unknown", "unverified"]);
  assert.ok(Object.isFrozen(summary) && Object.isFrozen(summary.risks));
  assert.deepEqual(memoryCounts(), before);
});

test("C-2 이력 · 동시 감소, 창 경계 감소와 초기화 이후 이전 창 지연 반영을 분리", () => {
  const before = memoryCounts();
  const h = probe();
  h.receive(frame(1, { balance: "12" }));
  h.receive(frame(2, { basis: "used", percent: 25, balance: "11.5", postedWindow: 1 }));
  h.receive(frame(3, { percent: 100, window: 2, balance: "11" }));
  h.receive(frame(4, { percent: 100, window: 2, balance: "10", postedWindow: 1 }));
  const r = h.receive(frame(5, { percent: 100, window: 2, balance: "0" }));
  assert.deepEqual([r.firstRisk, r.state, r.resets, r.quotaDrops, r.balanceDrops, r.concurrentDrops,
    r.afterResetDrops, r.currentWindowDrops, r.priorWindowDrops, r.unplacedDrops],
    ["held", "blocked", 1, 1, 4, 1, 2, 1, 1, 2]);
  for (const risk of ["concurrent_drop", "reset", "after_reset", "fraction"] as const) {
    assert.ok(r.risks.includes(risk));
  }
  assert.deepEqual([r.attribution, r.settlement], ["unknown", "unverified"]);
  assert.deepEqual(memoryCounts(), before);
});

test("C-2 이력 · 큰 잔액에서도 0.00000001 감소를 구분하고 원문과 금액은 반환하지 않음", () => {
  const h = probe();
  const row = frame(1, { balance: "999999999999.99999999" });
  h.receive(row);
  row.balance = "0";
  const r = h.receive(frame(2, { balance: "999999999999.99999998" }));
  assert.equal(r.balanceDrops, 1);
  assert.ok(r.risks.includes("fraction"));
  assert.doesNotMatch(JSON.stringify(r), /99999|postedWindow|synthetic\/account/);
});

test("C-2 이력 · 동시 변화로 보이는 두 표시가 다른 창에 속하면 소진량을 연결하지 않음", () => {
  const h = probe();
  h.receive(frame(1, { balance: "1" }));
  const r = h.receive(frame(2, { percent: 70, window: 2, postedWindow: 1 }));
  assert.deepEqual([r.balanceDrops, r.quotaDrops, r.concurrentDrops, r.afterResetDrops, r.priorWindowDrops],
    [1, 0, 0, 0, 1]);
});

for (const [name, patch, first] of [
  ["다른 출처", { source: "synthetic/runtime/1" }, "origin"],
  ["다른 경로", { channel: "codex-cli" }, "origin"],
  ["다른 시도", { attempt: 2 }, "origin"],
  ["시도 부재", { attempt: undefined }, "origin"],
  ["임의 필드", { session: "not-retained" }, "schema"],
  ["자체 정산 주장", { settled: true, attributable: true }, "schema"],
  ["잘못된 순번", { sequence: 0 }, "schema"],
  ["부정확한 시각", { at: Number.MAX_SAFE_INTEGER + 1 }, "schema"],
  ["창 번호", { window: 0.5 }, "window"],
  ["미래 반영 창", { postedWindow: 2 }, "posting"],
  ["반영 창 표기 누락", { postedWindow: undefined }, "posting"],
  ["비율 표기 불명", { basis: "tokens" }, "quota"],
  ["사용률 누락", { percent: null }, "quota"],
  ["비율 초과", { percent: 100.01 }, "quota"],
  ["음수 비율", { percent: -1 }, "quota"],
  ["과도한 정밀도", { percent: 99.999 }, "quota"],
  ["잔여량 소진", { percent: 0 }, "exhausted"],
  ["사용률 소진", { basis: "used", percent: 100 }, "exhausted"],
  ["충전 활성", { autoReload: true }, "reload"],
  ["충전 상태 불명", { autoReload: null }, "reload"],
  ["단위 불명", { unit: null }, "unit"],
  ["다른 단위", { unit: "USD" }, "unit"],
  ["숫자 잔액", { balance: 0 }, "balance"],
  ["숫자 소수 잔액", { balance: 0.25 }, "balance"],
  ["음수 영", { balance: "-0.00" }, "negative"],
  ["소수 최소 보유", { balance: "0.00000001" }, "held"],
  ["지수 표기", { balance: "1e-8" }, "balance"],
  ["부호 변형", { balance: "+0" }, "balance"],
  ["소수 절삭 금지", { balance: "0.000000001" }, "balance"],
  ["크기 초과", { balance: "1000000000000" }, "balance"],
  ["공백", { balance: "0\n" }, "balance"],
  ["문자 잔액", { balance: "unknown" }, "balance"],
] as const) {
  test("C-2 이력 · " + name + " 거절을 이후 표본이 해제하지 않음", () => {
    const h = probe();
    assert.equal(h.receive(frame(1, patch)).firstRisk, first);
    const result = h.receive(frame(2));
    assert.equal(result.firstRisk, first);
    assert.deepEqual([result.state, result.attribution, result.settlement], ["blocked", "unknown", "unverified"]);
    assert.doesNotMatch(JSON.stringify(result), /not-retained/);
  });
}

for (const [name, invalid, first] of [
  ["표본 누락", null, "missing"],
  ["순번 건너뜀", frame(4), "gap"],
  ["같은 표본 중복", frame(2), "duplicate"],
  ["순서 역전", frame(1), "reverse"],
  ["동일 시각", frame(3, { at: 2 }), "clock"],
  ["시각 역전", frame(3, { at: 1 }), "clock"],
  ["동일 창 잔여량 증가", frame(3, { percent: 81 }), "quota_reversed"],
  ["창 역전", frame(3, { window: 1 }), "window"],
] as const) {
  test("C-2 이력 · " + name + "과 잔액 하락의 인과를 추정하지 않음", () => {
    const h = probe();
    const window = first === "window" ? 2 : 1;
    h.receive(frame(1, { window }));
    h.receive(frame(2, { window }));
    assert.equal(h.receive(invalid).firstRisk, first);
    const r = h.receive(frame(3, { window, balance: "-1", percent: 60 }));
    assert.deepEqual([r.firstRisk, r.concurrentDrops, r.balanceDrops], [first, 0, 0]);
  });
}

test("C-2 이력 · 비공개 필드·접근자·대리 객체 거절과 진단 비식별화", () => {
  let read = false;
  const extra = Object.defineProperty(frame(1), "hidden", { value: "never-copy" });
  const row = Object.defineProperty(frame(1), "balance", { get() { read = true; return "0"; } });
  for (const source of [extra, row, new Proxy(frame(1), {}), { ...frame(1), [Symbol()]: "never-copy" }]) {
    const r = probe().receive(source);
    assert.equal(r.firstRisk, "schema");
    assert.doesNotMatch(JSON.stringify(r), /never-copy/);
  }
  assert.equal(read, false);
});

test("C-2 이력 · 충전 설정과 보유 위험을 독립 관측하고 후발 감소도 유지", () => {
  const h = probe();
  const initial = h.receive(frame(1, { autoReload: true, balance: "2" }));
  assert.deepEqual(initial.risks, ["held", "reload"]);
  const r = h.receive(frame(2, { balance: "-0.25", percent: 79 }));
  assert.deepEqual(r.risks, ["held", "reload", "negative", "fraction", "drop", "concurrent_drop"]);
  assert.deepEqual(initial.risks, ["held", "reload"]);
});

for (const [fields, causes] of [
  [{ balance: "unknown", autoReload: true }, ["balance", "reload"]],
  [{ balance: "7", unit: "USD", autoReload: true }, ["unit", "reload"]],
  [{ percent: null, balance: "1", autoReload: true }, ["quota", "held", "reload"]],
] as const) {
  test("C-2 이력 · 복합 장애에서 독립 사유 유지 · " + causes.join("/"), () => {
    const h = probe();
    h.receive(frame(1));
    const r = h.receive(frame(2, fields));
    assert.deepEqual(r.risks, causes);
    assert.equal(r.samples, 1);
    const after = h.receive(frame(3, { balance: "-0.5", percent: 60 }));
    assert.deepEqual([after.balanceDrops, after.concurrentDrops], [0, 0]);
  });
}

function withLedger(check: (db: DatabaseSync, journal: ResearchJournal) => void) {
  const db = new DatabaseSync(":memory:");
  try { check(db, new ResearchJournal(db)); }
  finally { db.close(); }
}

for (const channel of ["codex-cli", "codex-app-server"] as const) {
  test("C-2 이력 · " + channel + " 정상 계정 변화는 별도 판정이며 기존 정산 경로를 보존", () => {
    withLedger((_db, journal) => {
      const result = run(channel, "claude-cli", 1, {
        journal, history: (_, sequence) => frame(sequence, { channel, percent: sequence === 1 ? 80 : 79 }),
      });
      assert.deepEqual([result.status, result.codex.billing, result.claude.billing, result.actual, result.forwarded],
        ["PASS", "PASS", "PASS", "BLOCKED", 0]);
      assert.deepEqual([result.history?.quotaDrops, result.history?.settlement, result.history?.attribution],
        [1, "unverified", "unknown"]);
      assert.deepEqual(journal.inspect(), [{ route: channel, attempt: 1, outcome: "PASS" }]);
    });
  });
}

test("C-2 이력 · 대역 실행과 무관한 양수 이력만으로 승인 발급·송신·SQLite 쓰기 없음", () => {
  withLedger((_db, journal) => {
    const before = memoryCounts();
    const h = probe();
    h.receive(frame(1, { balance: "2" }));
    h.receive(frame(2, { percent: 60, balance: "1" }));
    const result = h.receive(frame(3, { window: 2, percent: 100 }));
    assert.deepEqual([result.firstRisk, result.attribution, result.settlement], ["held", "unknown", "unverified"]);
    assert.deepEqual(journal.inspect(), []);
    assert.deepEqual(memoryCounts(), before);
  });
});

for (const stage of ["before", "immediate", "final"] as const) {
  test("C-2 이력 · 정상 관측 요약을 " + stage + " 실행 영수증으로 대체 거절", () => {
    withLedger((db, journal) => {
      const summary = probe().receive(frame(1));
      const port = memoryPort("codex", 1, pair[0], {
        measure(at, row) { return at === stage ? summary : row; },
      });
      const r = prepareRecordedSimulation(pair[0], 1, journal)(port);
      assert.deepEqual([r.status, r.billing, r.sent, r.result],
        ["BLOCKED", stage === "before" ? "NOT_RUN" : "BLOCKED", stage === "before" ? 0 : 1, null]);
      assert.equal(new ResearchJournal(db, "restore").audit().freeze, "BLOCKED");
    });
  });
}

test("C-2 이력 · 정상 변화도 실행 자격 근거를 대체하지 못함", () => {
  const port = memoryPort("codex", 1, pair[0]);
  const observed = probe().receive(frame(1));
  const r = prepareSimulation("codex", 1, pair[0])({ ...port, observe: () => observed });
  assert.deepEqual([r.status, r.created, r.sent, r.billing], ["BLOCKED", 0, 0, "NOT_RUN"]);
});

test("C-2 이력 · 정상 잔액 표본으로 기존 보유 크레딧 거절을 해제하지 못함", () => {
  const before = memoryCounts();
  const result = run(...pair, {
    history: (_, n) => frame(n),
    inject(at, f) { if (at === "codex.enter") f.codex.runtime.billing.balance = 1; },
  });
  assert.deepEqual([result.firstRisk?.field, result.status, result.history?.state],
    ["runtime.billing.balance", "BLOCKED", "observing"]);
  assert.deepEqual(memoryCounts(), before);
});

for (const [at, expected] of [
  ["codex.enter", [0, 0, 0, 0]], ["codex.submit", [1, 0, 0, 0]],
  ["codex.receive", [1, 0, 1, 0]], ["claude.enter", [1, 0, 1, 0]],
  ["claude.submit", [1, 1, 1, 0]], ["claude.receive", [1, 1, 1, 1]],
] as const) {
  test("C-2 이력 · " + at + "에서 보유분 발견 뒤 추가 실행·전달 0건", () => {
    let injected = false;
    const result = run(...pair, {
      history(stage, next) {
        if (!injected && stage === at) {
          injected = true;
          return frame(next, { balance: "3" });
        }
        return frame(next, injected ? { window: 2, percent: 100 } : {});
      },
    });
    const { codex, claude } = result;
    assert.deepEqual([result.status, result.firstRisk?.at, result.firstRisk?.field, result.forwarded],
      ["BLOCKED", at, "history.held", 0]);
    assert.deepEqual([codex.created, claude.created, codex.sent, claude.sent], expected);
    if (claude.created) assert.ok(codex.aborted && claude.aborted);
    if (codex.sent) assert.ok(result.history?.risks.includes("reset"));
  });
}

for (const origin of ["계정 변화만", "다른 세션", "현재 실행"] as const) {
  test("C-2 이력 · 같은 감소 표본에 대해 실행별 증거 구분 · " + origin, () => {
    withLedger((db, journal) => {
      // 경로·시도 번호까지 같아도 다른 대역의 결제 신호는 귀속 미확인이다.
      const other = syntheticObservation(memoryPort("codex", 1, pair[0]).target);
      other.runtime.billing.charged = 1;
      const r = run(...pair, {
        journal,
        history: (at, n) => frame(n, at === "claude.receive" ? { percent: 79, balance: "-0.5" } : {}),
        inject(at, f) {
          if (at !== "claude.receive") return;
          if (origin === "현재 실행") f.codex.runtime.billing.charged = 1;
          if (origin === "다른 세션") f.codex.runtime = other.runtime;
        },
      });
      assert.ok(r.codex.aborted && r.claude.aborted);
      assert.deepEqual([r.status, r.forwarded, r.history?.concurrentDrops, r.history?.attribution, r.history?.settlement],
        ["BLOCKED", 0, 1, "unknown", "unverified"]);
      // 계정 이력과 독립된 원본 대역 계량이 유효할 때만 그 계량의 판정을 유지한다.
      const billing = origin === "현재 실행" ? "FAIL" : origin === "다른 세션" ? "BLOCKED" : "PASS";
      assert.deepEqual([r.codex.billing, r.claude.billing], [billing, "PASS"]);
      assert.equal(r.risks.some(reason => reason.field === "runtime.billing.charged"), origin === "현재 실행");
      assert.equal(r.risks.some(reason => reason.field === "runtime.billing.origin"), origin === "다른 세션");
      const audit = new ResearchJournal(db, "restore").audit();
      assert.deepEqual([audit.freeze, audit.proofs[0]?.billing], [origin === "현재 실행" ? "FAIL" : "BLOCKED", billing]);
    });
  });
}

test("C-2 이력 · 관측 예외 후에도 양쪽 취소·후발 실행 차감·종료·정리 오류를 보존", () => {
  const r = run(...pair, {
    history(at, n) {
      if (at === "claude.receive") throw new Error("never-copy");
      return frame(n);
    },
    inject(at, f) { if (at === "codex.settled") f.codex.runtime.billing.charged = 1; },
    close: { codex: { exitCode: 1, cleaned: false } },
  });
  assert.ok(r.codex.aborted && r.claude.aborted);
  assert.deepEqual([r.status, r.firstRisk?.field, r.firstRisk?.state, r.codex.billing, r.codex.exit, r.codex.cleanup],
    ["BLOCKED", "history.missing", "unknown", "FAIL", "FAIL", "FAIL"]);
  assert.doesNotMatch(JSON.stringify(r), /never-copy/);
});

test("C-2 이력 · 공유 철회 뒤 정리 중 발견한 잔액 하락은 최초 중단을 덮지 않음", () => {
  const r = run(...pair, {
    inject(at, f) { if (at === "claude.receive") f.sharing.toCodex.user.state = "revoked"; },
    history: (at, n) => frame(n, at === "codex.immediate" ? { balance: "-1" } : {}),
  });
  assert.equal(r.firstRisk?.field, "sharing.toCodex.user");
  assert.ok(r.risks.some(x => x.at === "codex.immediate" && x.field === "history.drop"));
  assert.equal(r.history?.settlement, "unverified");
});
