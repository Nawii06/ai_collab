import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { actualRoute, reviewWindow, routeIds, routes, type ResearchRoute } from "../src/qualification/routes.ts";
import { prepareRecordedSimulation, prepareSimulation, type Checkpoint } from "../src/qualification/trial.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { targetFor } from "../src/qualification/policy.ts";

const channels = ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const;
type Observation = ReturnType<typeof syntheticObservation>;

function inject(channel: ResearchRoute, stage: Checkpoint, mutate: (obs: Observation) => void) {
  const { provider } = routes[channel];
  let opens = 0;
  let calls = 0;
  let aborted = false;
  const port = memoryPort(provider, 1, channel, {
    onOpen(signal) {
      opens++;
      signal.addEventListener("abort", () => { aborted = true; });
    },
    onSend() { calls++; },
  });
  const result = prepareSimulation(provider, 1, channel)({
    ...port,
    observe(at) {
      const obs = syntheticObservation(port.target);
      if (at === stage) mutate(obs);
      return obs;
    },
  });
  assert.deepEqual([result.status, result.firstStop, result.result], ["BLOCKED", stage, null]);
  const expected = ["prepare", "reserve", "enter"].includes(stage) ? 0 : 1;
  assert.deepEqual([result.created, opens, aborted, result.sent, calls],
    [expected, expected, !!expected, stage === "submit" ? 0 : expected, stage === "submit" ? 0 : expected]);
  assert.doesNotMatch(JSON.stringify(result), /FAKE_SECRET/);
  return result.reasons.map(r => r.field);
}

test("T07-A | 다섯 경로의 공개 문서·신원·실제 자격은 대역 통과로 변경할 수 없다", () => {
  assert.deepEqual([...routeIds].sort(), [...channels, "siwc"].sort());
  for (const channel of routeIds) {
    const report: ReturnType<typeof actualRoute> =
      Reflect.apply(actualRoute, null, [channel, { status: "PASS", expires: 100 }]);
    assert.equal(report.id, channel);
    assert.ok(report.references.length >= 3 && report.references.every(url => url.startsWith("https://")));
    assert.ok(Object.isFrozen(report.references) && Object.isFrozen(routes[channel]));
    assert.deepEqual([report.status, report.singleTrial, report.installedVersion, report.authorization,
      report.transferIn, report.transferOut, report.verifiedEnforcement],
      ["BLOCKED", "NOT_RUN", null, null, "unverified", "unverified", false]);
    assert.equal(report.validity, channel === "siwc" ? "excluded" : "unknown");
  }
  assert.throws(() => actualRoute("__proto__" as never));
  assert.throws(() => prepareSimulation("codex", 1, "claude-cli"));
  assert.throws(() => memoryPort("claude", 1, "codex-app-server"));
});

test("T07-A | 공식 허용 기록의 UTC 경계·출처·버전·목적 대조는 실행 허가를 부여하지 않는다", () => {
  const id = "codex-cli";
  const route = routes[id];
  const proof = { channel: id, provider: route.provider, version: route.version, revision: route.revision,
    scope: "personal-local-budget-A/one-attempt/no-reshare", reference: route.references[0], issued: 20, expires: 30 };
  assert.deepEqual([19, 20, 29, 30].map(tick => reviewWindow(id, proof, tick)),
    ["future", "in-window", "in-window", "expired"]);
  for (const key of ["reference", "version", "revision", "provider", "scope", "channel"]) {
    assert.equal(reviewWindow(id, { ...proof, [key]: "FAKE_SECRET" }, 21), "mismatch");
  }
  for (const expires of [undefined, 20, NaN, Infinity, 29.1]) {
    assert.equal(reviewWindow(id, { ...proof, expires }, 21), "invalid");
  }
  assert.equal(reviewWindow("codex-app-server", proof, 21), "mismatch");
  assert.equal(reviewWindow("siwc", proof, 21), "excluded");
  assert.equal(actualRoute(id).status, "BLOCKED");
});

test("T07-A · OA-18 | SIWC는 유리한 대역을 넣어도 상태 관측·실행기 생성·송신에 진입하지 않는다", () => {
  let reads = 0;
  assert.throws(() => memoryPort("codex", 1, "siwc"), RangeError);
  const report = prepareSimulation("codex", 1, "siwc")({
    ...memoryPort("codex"), target: targetFor("codex", 1, "siwc"),
    observe() { reads++; }, now() { reads++; return 10; }, meter() { reads++; },
    open() { reads++; throw new Error(); },
  });
  assert.deepEqual([report.status, report.reasons[0]?.field, reads, report.sent],
    ["BLOCKED", "research.excluded", 0, 0]);
});

for (const channel of channels) {
  const { provider } = routes[channel];
  const target = targetFor(provider, 1, channel);
  test(`T07-A | ${channel} 합성 단일 실행과 다른 경로의 허가·과금·인증·제품 근거 재사용 차단`, () => {
    const normal = prepareSimulation(provider, 1, channel)(memoryPort(provider, 1, channel));
    assert.deepEqual([normal.status, normal.created, normal.sent, normal.result],
      ["PASS", 1, 1, { people: 9, amount: 18_000_000, cancelled: 1 }]);
    assert.equal(target.reshare, false);
    for (const other of channels.filter(x => x !== channel)) {
      const foreign = syntheticObservation(targetFor(routes[other].provider, 1, other));
      for (const [name, proof] of Object.entries(foreign.research)) {
        const reasons = inject(channel, "prepare", obs => { obs.research[name] = proof; });
        assert.ok(reasons.includes("research." + name));
      }
    }
  });

  test(`T07-A | ${channel} 필수 조건별 미확인·거부, 실제 잔액 없음 및 자동 충전 꺼짐으로 대체 불가`, () => {
    for (const [kind, proof] of Object.entries(syntheticObservation(target).research)) {
      for (const key of Object.keys(proof.checks)) {
        for (const value of [false, null]) {
          const reasons = inject(channel, "reserve", obs => {
            if (value === null) delete obs.research[kind]!.checks[key];
            else obs.research[kind]!.checks[key] = false;
          });
          assert.ok(reasons.includes("research." + kind + "." + key));
        }
      }
      for (const patch of [{ state: "unknown" }, { source: "FAKE_SECRET" }, { bound: targetFor(provider, 2, channel) },
        { issued: 11 }, { expires: 10 }, { expires: NaN }, { expires: 101 }, { unexpected: true }]) {
        inject(channel, "enter", obs => { Object.assign(obs.research[kind]!, patch); });
      }
      inject(channel, "submit", obs => { obs.research[kind]!.expires = 90; });
    }
  });

  test(`T07-A | ${channel} 동시 소진·잔액 소비·만료 후 전환 복합 위험을 생성 직전부터 정산까지 중단`, () => {
    for (const phase of ["enter", "submit", "receive", "finish", "close", "immediate", "settled"] as const) {
      const reasons = inject(channel, phase, obs => {
        obs.evidence.facts = { ...obs.evidence.facts, quota: "exhausted", session: "expired", fallback: "possible" };
        Object.assign(obs.research.enforcement!.checks,
          { concurrentStop: false, noPurchase: false, noBalance: false, noOtherPayer: false });
        Object.assign(obs.research.authentication!.checks, { expireStops: false, noStoredProfile: false });
      });
      assert.equal(new Set(reasons).size, 9);
      assert.ok(reasons.includes("research.authentication.noStoredProfile"));
    }
  });
}

test("T07-A | 알 수 없는 제어 필드·숨은 속성은 읽거나 진단에 노출하지 않는다", () => {
  let reads = 0;
  for (const kind of ["permission", "product"]) {
    inject("claude-sdk", "prepare", obs => {
      Object.defineProperty(obs.research[kind]!.checks, "raw", { get() { reads++; return "FAKE_SECRET"; } });
    });
  }
  inject("codex-app-server", "prepare", obs => Object.assign(obs.research, { siwc: "FAKE_SECRET" }));
  assert.equal(reads, 0);
});

test("T07-A | 원장 기록 중 자격 철회는 실행 전 재확인하고 모든 경로의 재개를 차단한다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const journal = new ResearchJournal(db);
    const port = memoryPort("claude", 1, "claude-sdk");
    const report = prepareRecordedSimulation("claude-sdk", 1, journal)({ ...port, observe() {
      const obs = syntheticObservation(port.target);
      if (journal.inspect().at(-1)?.outcome === "IN_FLIGHT") obs.research.authentication!.checks.expireStops = false;
      return obs;
    } });
    assert.deepEqual([report.firstStop, report.created, report.sent], ["enter", 0, 0]);
    assert.equal(journal.inspect()[0]?.outcome, "BLOCKED");
    for (const other of channels) {
      const blocked = prepareRecordedSimulation(other, 2, new ResearchJournal(db))(memoryPort(routes[other].provider, 2, other));
      assert.deepEqual([blocked.firstStop, blocked.created, blocked.sent], ["journal", 0, 0]);
    }
  } finally { db.close(); }
});

test("T07-A | 종료 미확정·인증 변경·차감과 저장 실패를 분리하고 정상 검산도 저장 실패 시 보류한다", () => {
  for (const compound of [true, false]) {
    const db = new DatabaseSync(":memory:");
    try {
      const journal = new ResearchJournal(db);
      db.exec(`CREATE TRIGGER fault BEFORE UPDATE ON research_attempts WHEN OLD.outcome='IN_FLIGHT'
        BEGIN SELECT RAISE(ABORT,'FAKE_SECRET'); END`);
      const port = memoryPort("codex", 1, undefined, compound ? {
        close: () => ({ exitCode: null, cleaned: null }),
        measure: (stage, sample) => stage === "final" ? { ...sample, debit: 1 } : sample,
      } : {});
      const run = prepareRecordedSimulation("codex-cli", 1, journal);
      const result = run({ ...port, observe(stage) {
        const sample = syntheticObservation(port.target);
        if (compound && stage === "finish") sample.research.authentication!.checks.identityLocked = false;
        return sample;
      } });
      assert.deepEqual([result.status, result.firstStop, result.verification, result.cleanup, result.billing, result.result],
        compound ? ["FAIL", "finish", "PASS", "BLOCKED", "FAIL", null] :
          ["BLOCKED", "journal", "PASS", "PASS", "PASS", null]);
      assert.ok(result.reasons.some(reason => reason.field === "journal"));
      assert.doesNotMatch(JSON.stringify(result), /FAKE_SECRET/);
      assert.throws(() => run(port));
      assert.equal(new ResearchJournal(db).inspect()[0]?.outcome, "IN_FLIGHT");
    } finally { db.close(); }
  }
});

test("T07-A | 사전 거절 뒤 같은 승인이나 다른 경로를 새 실행으로 복원하지 않는다", () => {
  for (const stage of ["prepare", "baseline", "reserve"]) {
    const db = new DatabaseSync(":memory:");
    try {
      const port = memoryPort("codex", 1, undefined, {
        measure: (_, row) => stage === "baseline" ? null : row,
      });
      const run = prepareRecordedSimulation("codex-cli", 1, new ResearchJournal(db));
      const denied = run({ ...port, observe(at) {
        const obs = syntheticObservation(port.target);
        if (at === stage) obs.research.permission!.state = "unknown";
        return obs;
      } });
      assert.deepEqual([denied.firstStop, denied.created, denied.sent], [stage, 0, 0]);
      let reads = 0;
      const again = prepareRecordedSimulation("codex-cli", 1, new ResearchJournal(db))({
        ...port, observe(at) { reads++; return port.observe(at); },
      });
      assert.deepEqual([again.firstStop, again.created, again.sent, reads], ["journal", 0, 0, 0]);
    } finally { db.close(); }
  }
});

for (const stage of ["enter", "submit"]) {
  test(`T07-A | ${stage} 직전 예약 행 유실 시 생성·송신 경계에서 차단`, () => {
    const db = new DatabaseSync(":memory:");
    try {
      const port = memoryPort("codex");
      const report = prepareRecordedSimulation("codex-cli", 1, new ResearchJournal(db))({ ...port,
        observe(at) {
          if (at === stage) db.exec("DELETE FROM research_attempts");
          return port.observe(at);
        },
      });
      assert.deepEqual([report.firstStop, report.created, report.sent, report.result],
        ["journal", stage === "enter" ? 0 : 1, 0, null]);
      assert.throws(() => new ResearchJournal(db));
    } finally { db.close(); }
  });
}

test("T07-A | 유효한 PASS로 중단 사건·시도 양쪽을 덮어써도 복원 차단", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const journal = new ResearchJournal(db);
    const port = memoryPort("claude");
    const report = prepareRecordedSimulation("claude-cli", 1, journal)({ ...port,
      observe: stage => stage === "enter" ? null : port.observe(stage),
    });
    assert.deepEqual([report.created, report.sent, journal.audit().freeze], [0, 0, "BLOCKED"]);
    db.exec("UPDATE research_events SET outcome='PASS' WHERE outcome='BLOCKED'; UPDATE research_attempts SET outcome='PASS'");
    assert.throws(() => new ResearchJournal(db));
  } finally { db.close(); }
});

test("T07-A | 정상 정산된 합성 시도만 종료 확정하고 재시작 후 별도 승인 번호를 요구한다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const attempt of [1, 2]) {
      const journal = new ResearchJournal(db);
      const port = memoryPort("codex", attempt, "codex-app-server");
      const result = prepareRecordedSimulation("codex-app-server", attempt, journal)(port);
      assert.deepEqual([result.status, result.sent, result.billing, result.result?.amount], ["PASS", 1, "PASS", 18_000_000]);
      const restored = new ResearchJournal(db);
      assert.deepEqual(restored.inspect().at(-1), { route: "codex-app-server", attempt, outcome: "PASS" });
      const duplicate = prepareRecordedSimulation("codex-app-server", attempt, restored)(port);
      assert.deepEqual([duplicate.firstStop, duplicate.created, duplicate.sent], ["journal", 0, 0]);
    }
    assert.deepEqual(db.prepare("SELECT outcome FROM research_events ORDER BY seq").all().map(row => row.outcome),
      ["CHECKING", "IN_FLIGHT", "PASS", "CHECKING", "IN_FLIGHT", "PASS"]);
  } finally { db.close(); }
});
