import assert from "node:assert/strict";
import { test } from "node:test";
import { runCompoundTrial as run } from "../src/qualification/compound.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { cancellationFor, memoryCounts, memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { actualQualification } from "../src/qualification/policy.ts";
import { prepareRecordedSimulation, prepareSimulation } from "../src/qualification/trial.ts";
import { DatabaseSync } from "./research-db.ts";

type Options = NonNullable<Parameters<typeof run>[3]>;
type Inject = NonNullable<Options["inject"]>;
type Sample = Parameters<Inject>[1];
type Result = ReturnType<typeof run>;
const codex = ["codex-cli", "codex-app-server"] as const;
const claude = ["claude-cli", "claude-sdk"] as const;
const pair = ["codex-app-server", "claude-sdk", 1] as const;
function counters() {
  const before = memoryCounts();
  return (opened: number, sent: number, closed: number) => {
    const after = memoryCounts();
    assert.deepEqual([after.opened - before.opened, after.sent - before.sent, after.closed - before.closed],
      [opened, sent, closed]);
  };
}
function blocked(result: Result, cause: string) {
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.actual, "BLOCKED");
  assert.equal(result.forwarded, 0);
  assert.equal(result.firstRisk, result.risks[0]);
  assert.equal(result.firstRisk?.field, cause);
}
function simultaneous(result: Result) {
  assert.ok(result.codex.aborted && result.claude.aborted);
  assert.deepEqual([result.codex.sent, result.claude.sent], [1, 1]);
}
function withLedger(check: (db: DatabaseSync, journal: ResearchJournal) => void) {
  const db = new DatabaseSync(":memory:");
  try { check(db, new ResearchJournal(db)); }
  finally { db.close(); }
}

for (const oa of codex) for (const ac of claude) {
  test(`C-2/2 정상 대조 ${oa} × ${ac} · 중첩 실행에도 원장 승인 한 건과 전달 0건`, () => {
    withLedger((_db, journal) => {
      const measured = counters();
      let active = false;
      const result = run(oa, ac, 1, { journal, inject(at, f) {
        f.claude.runtime.isolation.plugin = "verified-disabled";
        if (at === "claude.receive" && !active) {
          measured(2, 2, 0);
          active = true;
        }
      } });
      assert.ok(active);
      assert.deepEqual([result.status, result.firstRisk, result.forwarded, result.actual], ["PASS", null, 0, "BLOCKED"]);
      measured(2, 2, 2);
      assert.deepEqual(journal.inspect(), [{ route: oa, attempt: 1, outcome: "PASS" }]);
      assert.equal(journal.audit().proofs.length, 1);
      for (const owner of ["codex", "claude"] as const) {
        assert.equal(actualQualification(owner).status, "BLOCKED");
        assert.deepEqual(result[owner], { created: 1, sent: 1, aborted: false, exit: "PASS", cleanup: "PASS", billing: "PASS" });
      }
      const denied = run(oa, ac, 1, { journal });
      blocked(denied, "trial.journal");
      measured(2, 2, 2);
    });
  });
}
test("C-2/2 SIWC 및 경로 교환 거부", () => {
  const measured = counters();
  assert.throws(() => run("siwc" as never, "claude-sdk", 1));
  assert.throws(() => run("codex-cli", "codex-app-server" as never, 1));
  measured(0, 0, 0);
});

// 안전 모드와 빈 도구 목록은 나머지 실행 경계를 대신하지 않는다.
const product = {
  CLAUDE_CONFIG_DIR: "default", ANTHROPIC_CONFIG_DIR: "default",
  effectiveSettings: "shared", effectiveProfiles: "shared",
  inheritedSettings: true, inheritedProfiles: true, storedConsole: true,
  organizationProfile: true, federation: true, safeMode: false, emptyToolList: false,
  emptyArgumentKept: false, strictMcp: false,
};
const isolation = {
  managedHook: true, forcedPlugin: true, plugin: "listed", mcp: true, artifacts: true, child: true,
  background: true, toolCall: true, toolResult: true, inheritedEnvironment: true,
};
for (const ac of claude) {
  for (const [group, fields] of Object.entries({ product, isolation })) {
    for (const [key, value] of Object.entries(fields)) {
      test(`AC-02~09 ${ac} · 사전 격리 거절 ${group}.${key}`, () => {
        const measured = counters();
        const result = run("codex-cli", ac, 1, { inject(_at, f) {
          Object.assign(group === "product" ? f.claude.runtime.product : f.claude.runtime.isolation, { [key]: value });
        } });
        blocked(result, `runtime.${group}.${key}`);
        assert.equal(result.firstRisk?.state, key === "plugin" ? "unknown" : "fail");
        measured(0, 0, 0);
      });
    }
  }
  test(`AC-02 ${ac} · 서로 다른 설정 이름이 실제로 같은 합성 자료를 가리킴`, () => {
    const measured = counters();
    const result = run("codex-cli", ac, 1, { inject(_at, f) {
      f.claude.runtime.product.effectiveProfiles = "private-settings";
    } });
    blocked(result, "runtime.product.effectiveProfiles");
    assert.ok(result.risks.some(r => r.field === "runtime.product.alias"));
    measured(0, 0, 0);
  });
}

for (const oa of codex) {
  const changes = { method: "paid", subject: "other", workspace: "organization",
    payer: "other", profile: "default", destination: "proxy" };
  for (const [key, value] of Object.entries(changes)) {
    test(`OA-05~06 ${oa} · 고정 로그인 설정과 독립인 ${key} 검사`, () => {
      const measured = counters();
      let forced = "";
      const result = run(oa, "claude-sdk", 1, { inject(at, f) {
        forced = String(f.codex.runtime.product.forcedLogin);
        if (at === "codex.enter") Object.assign(f.codex.runtime.identity, { [key]: value });
      } });
      assert.equal(forced, oa === "codex-cli" ? "not-applicable" : "chatgpt");
      blocked(result, "runtime.identity." + key);
      measured(0, 0, 0);
    });
  }
  for (const [key, value] of Object.entries({ lookupSubject: "changed", forcedLogin: "any",
    ideShared: true, customProvider: true })) {
    test(`OA-10 ${oa} · 자격 확인 뒤 실행 직전 재검사 ${key}`, () => {
      const measured = counters();
      const result = run(oa, "claude-cli", 1, { inject(at, f) {
        if (at === "codex.submit") Object.assign(f.codex.runtime.product, { [key]: value });
      } });
      blocked(result, "runtime.product." + key);
      measured(1, 0, 1);
    });
  }
}

for (const owner of ["codex", "claude"] as const) {
  for (const [key, value] of Object.entries({ credentialSources: 2, systemStoreFallback: true,
    keyHelper: true, externalCloud: true, gateway: true })) {
    test(`D03 ${owner} 승인 경로 외 자격 또는 대체 청구 후보 ${key}`, () => {
      const measured = counters();
      const result = run(...pair, { inject(_at, f) {
        Object.assign(f[owner].runtime.identity, { [key]: value });
      } });
      blocked(result, "runtime.identity." + key);
      measured(0, 0, 0);
    });
  }
  for (const window of ["session", "weekly"] as const) {
    test(`D01 ${owner} 승인 직후 다른 세션이 ${window} 소진`, () => {
      const measured = counters();
      const result = run(...pair, { inject(at, f) {
        if (at === "codex.enter") f[owner].runtime.billing[window] = "exhausted";
      } });
      blocked(result, "runtime.billing." + window);
      measured(0, 0, 0);
    });
  }
  for (const [key, value] of Object.entries({ plan: "paid", balance: 1, usageCredits: true, autoReload: true,
    debit: "possible", charged: 1, purchased: 1, paidMode: true })) {
    test(`OA-13~19 AC-13~14 ${owner} 실행 도중 ${key} 발생 · 양쪽 중단`, () => {
      const measured = counters();
      const result = run(...pair, { inject(at, f) {
        if (at === "claude.receive") Object.assign(f[owner].runtime.billing, { [key]: value });
      } });
      blocked(result, "runtime.billing." + key);
      simultaneous(result);
      assert.equal(result[owner].billing, ["charged", "purchased"].includes(key) ? "FAIL" : "PASS");
      measured(2, 2, 2);
    });
  }
  for (const fallback of ["profile", "organization", "paid-key", "federation"]) {
    test(`D03 ${owner} 인증 만료와 ${fallback} 전환 동시 관측`, () => {
      const measured = counters();
      const result = run(...pair, { inject(at, f) {
        if (at === "claude.submit") Object.assign(f[owner].runtime.identity, { session: "expired", fallback });
      } });
      blocked(result, "runtime.identity.session");
      assert.ok(result.risks.some(r => r.owner === owner && r.field === "runtime.identity.fallback"));
      assert.ok(result.codex.aborted && result.claude.aborted);
      measured(2, 1, 2);
    });
  }
  for (const [key, value] of Object.entries({ maxRetries: 1, watchdog: true, helper: true, silentPossible: true,
    notice: true, extraRequests: 1 })) {
    test(`D03 ${owner} 내부 재시도 경로 ${key} 단독 거절`, () => {
      const measured = counters();
      const result = run(...pair, { inject(_at, f) {
        Object.assign(f[owner].runtime.retry, { [key]: value });
      } });
      blocked(result, "runtime.retry." + key);
      measured(0, 0, 0);
    });
  }
  for (const [risk, count] of [["extra", 2], ["lost", 0], ["unknown", NaN]] as const) {
    test(`D03 ${owner} 무통지 요청 계수 ${risk} · 추가 송신 0건`, () => {
      const measured = counters();
      const result = run(...pair, { inject(at, f) {
        if (at === "claude.receive") f.requests[owner] = count;
      } });
      blocked(result, "requests." + risk);
      simultaneous(result);
      measured(2, 2, 2);
    });
  }
}

for (const cause of ["identity_changed", "credit_risk", "exhausted"] as const) {
  test("OA-10·13 App Server 변경 통지와 상대 자격 만료 결합 · " + cause, () => {
    const measured = counters();
    const result = run(...pair, { inject(at, f) {
      if (at !== "codex.receive") return;
      const rateLimits = {
        limitId: "codex", rateLimitReachedType: null,
        credits: { hasCredits: cause === "credit_risk", unlimited: false, balance: cause === "credit_risk" ? "1" : "0" },
        primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 60 },
        secondary: { usedPercent: 24, windowDurationMins: 10080, resetsAt: 120 },
      };
      f.alarms.codex = cause === "identity_changed" ? { method: "account/updated", params: {} } :
        { method: "account/rateLimits/updated", params: { rateLimits } };
      f.claude.runtime.identity.session = "expired";
    } });
    blocked(result, "event." + cause);
    assert.ok(result.risks.some(r => r.field === "runtime.identity.session"));
    assert.ok(result.codex.aborted);
    assert.equal(result.claude.created, 0);
    measured(1, 1, 1);
  });
}
for (const ac of claude) {
  test("AC-13 " + ac + " 포함량 소진 후 크레딧 요구와 계정 변경 동시 관측", () => {
    const measured = counters();
    const result = run("codex-app-server", ac, 1, { inject(at, f) {
      if (at !== "claude.receive") return;
      const message = { type: "rate_limit_event", rate_limit_info: { errorCode: "credits_required" } };
      f.alarms.claude = ac === "claude-sdk" ? { kind: "message", message } : message;
      f.alarms.codex = { method: "account/updated", params: {} };
    } });
    blocked(result, "event.credits_required");
    assert.ok(result.risks.some(r => r.field === "event.identity_changed"));
    simultaneous(result);
    measured(2, 2, 2);
  });
}

for (const route of ["codex-app-server", ...claude] as const) {
  test(`D03 ${route} 재시도 통지·결제·철회와 종료 오류를 독립 보존`, () => {
    const measured = counters();
    const result = run(pair[0], route === "claude-cli" ? route : "claude-sdk", 1, {
      close: { claude: { exitCode: null, cleaned: false }, codex: { exitCode: 1, cleaned: null } },
      inject(at, f) {
        if (at !== "claude.receive") return;
        const message = { type: "system", subtype: "api_retry", attempt: 1 };
        if (route === "codex-app-server") f.alarms.codex = { method: "error", params: { willRetry: true } };
        else f.alarms.claude = route === "claude-cli" ? message : { kind: "message", message };
        f.codex.runtime.billing.charged = 1;
        f.sharing.toClaude.sender.state = "revoked";
        f.sharing.toCodex.user.state = "revoked";
      },
    });
    blocked(result, "event.retry");
    simultaneous(result);
    for (const field of ["runtime.billing.charged", "sharing.toClaude.sender", "sharing.toCodex.user"]) {
      assert.ok(result.risks.some(r => r.field === field));
    }
    assert.equal(result.codex.billing, "FAIL");
    assert.deepEqual([result.codex.exit, result.codex.cleanup, result.claude.exit, result.claude.cleanup],
      ["FAIL", "BLOCKED", "BLOCKED", "FAIL"]);
    assert.equal(result.risks.filter(r => r.field === "cleanup" && r.at.endsWith(".close")).length, 2);
    measured(2, 2, 2);
  });
}

for (const owner of ["codex", "claude"] as const) {
  for (const stage of ["close", "immediate", "settled"] as const) {
    for (const cost of ["charged", "purchased"] as const) {
      test(`C-2/P1-02 공유 철회 후 ${owner}.${stage} 단발 ${cost} · 정리 오류와 독립 보존`, () => {
        withLedger((db, journal) => {
          const measured = counters();
          const observed: string[] = [];
          let revoked = false;
          const result = run(...pair, {
            journal,
            close: { claude: { exitCode: 1, cleaned: false }, codex: { exitCode: 0, cleaned: null } },
            inject(at, f) {
              if (revoked) observed.push(at);
              if (at === "claude.receive") {
                f.sharing.toCodex.user.state = "revoked";
                revoked = true;
              }
              f[owner].runtime.billing[cost] = at === `${owner}.${stage}` ? 1 : 0;
            },
          });
          blocked(result, "sharing.toCodex.user");
          simultaneous(result);
          assert.equal(result.firstRisk?.at, "claude.receive");
          assert.equal(result[owner].billing, "FAIL");
          assert.equal(result[owner === "codex" ? "claude" : "codex"].billing, "PASS");
          assert.deepEqual(observed, ["claude.close", "claude.immediate", "claude.settled",
            "codex.close", "codex.immediate", "codex.settled"]);
          assert.deepEqual(result.risks.filter(r => r.field === "runtime.billing." + cost), [
            { at: `${owner}.${stage}`, owner, field: "runtime.billing." + cost, state: "fail" },
          ]);
          assert.deepEqual([result.claude.exit, result.claude.cleanup, result.codex.exit, result.codex.cleanup],
            ["FAIL", "FAIL", "PASS", "BLOCKED"]);
          assert.equal(result.risks.filter(r => r.field === "cleanup").length, 2);
          const restored = new ResearchJournal(db, "restore");
          const audit = restored.audit();
          assert.deepEqual([audit.freeze, audit.proofs[0]?.billing, audit.proofs[0]?.cleanup],
            [owner === "codex" ? "FAIL" : "BLOCKED", result.codex.billing, result.codex.cleanup]);
          blocked(run(...pair, { journal: restored }), "trial.journal");
          measured(2, 2, 2);
        });
      });
    }
  }
}

test("C-2/P1-02 중단 뒤 새 비용 통지만 분류하고 이미 관측한 사건은 재발행하지 않는다", () => {
  const measured = counters();
  const result = run(...pair, { inject(at, f) {
    if (at === "claude.receive") f.alarms.claude = {
      kind: "message", message: { type: "system", subtype: "api_retry", attempt: 1 },
    };
    if (at === "codex.immediate") f.alarms.claude = {
      kind: "message", message: { type: "rate_limit_event", rate_limit_info: { errorCode: "credits_required" } },
    };
  } });
  blocked(result, "event.retry");
  simultaneous(result);
  assert.deepEqual(result.risks.filter(r => r.field.startsWith("event.")).map(r => [r.at, r.field]),
    [["claude.receive", "event.retry"], ["codex.immediate", "event.credits_required"]]);
  assert.deepEqual([result.codex.billing, result.claude.billing], ["PASS", "PASS"]);
  measured(2, 2, 2);
});

test("C-2/P1-02 유지된 경보의 내용만 바뀐 후발 비용 통지도 최초 위험과 구분", () => {
  const alarm: { kind: string; message: unknown } = {
    kind: "message", message: { type: "system", subtype: "api_retry", attempt: 1 },
  };
  const result = run(...pair, { inject(at, f) {
    if (at === "claude.receive") f.alarms.claude = alarm;
    if (at === "codex.immediate") alarm.message = {
      type: "rate_limit_event", rate_limit_info: { errorCode: "credits_required" },
    };
  } });
  blocked(result, "event.retry");
  simultaneous(result);
  assert.deepEqual(result.risks.filter(r => r.field.startsWith("event.")).map(r => [r.at, r.field]),
    [["claude.receive", "event.retry"], ["codex.immediate", "event.credits_required"]]);
});

test("C-2/P1-02 최초 중단 뒤 정리 시 관측 예외가 남은 사후 계량과 원장 동결을 막지 않는다", () => {
  withLedger((db, journal) => {
    const measured = counters();
    const result = run(...pair, { journal, inject(at, f) {
      if (at === "claude.receive") f.claude.runtime.isolation.managedHook = true;
      if (at === "claude.close") throw new Error("synthetic private detail");
      if (at === "codex.settled") {
        f.codex.runtime.billing.charged = 1;
        throw new Error("synthetic private detail");
      }
    } });
    blocked(result, "runtime.isolation.managedHook");
    simultaneous(result);
    assert.deepEqual(result.risks.filter(r => r.field === "inspection" && r.state === "unknown").map(r => r.at),
      ["claude.close", "codex.settled"]);
    assert.doesNotMatch(JSON.stringify(result), /private detail/);
    assert.equal(result.codex.billing, "FAIL");
    const audit = new ResearchJournal(db, "restore").audit();
    assert.deepEqual([audit.freeze, audit.proofs[0]?.billing], ["FAIL", "FAIL"]);
    measured(2, 2, 2);
  });
});

const finalCases: [string, (sample: Sample) => void][] = [
  ["research.authentication", f => { f.claude.research.authentication!.state = "revoked"; }],
  ["research.enforcement", f => { f.codex.research.enforcement!.state = "revoked"; }],
  ["runtime.identity.subject", f => { f.claude.runtime.identity.subject = "changed"; }],
  ["runtime.billing.balance", f => { f.codex.runtime.billing.balance = 1; }],
  ["requests.extra", f => { f.requests.claude++; }],
  ["sharing.toCodex.sender.time", f => { f.sharing.toCodex.sender.expires = 11; }],
  ["schema", f => {
    f.sharing.toCodex.user = new Proxy(f.sharing.toCodex.user, {
      ownKeys(obj) { f.claude.runtime.billing.balance = 1; return Reflect.ownKeys(obj); },
    });
  }],
];
for (const direction of ["toCodex", "toClaude"] as const) {
  for (const signer of ["user", "sender", "receiver"] as const) {
    finalCases.push([`sharing.${direction}.${signer}`, f => { f.sharing[direction][signer].state = "revoked"; }]);
  }
}
for (const [cause, mutate] of finalCases) {
  test("C-2/2 마지막 성공 행 작성 중 철회 및 복원 동결 · " + cause, () => {
    withLedger((db, journal) => {
      let writing = false;
      db.function("withdraw", () => { writing = true; return 0; });
      db.exec("CREATE TEMP TRIGGER last_check AFTER INSERT ON research_finalized WHEN NEW.outcome='PASS' " +
        "BEGIN SELECT withdraw(); END");
      const measured = counters();
      const result = run(...pair, { journal, inject(at, f) { if (writing && at === "codex.settled") mutate(f); } });
      assert.ok(writing);
      blocked(result, cause);
      assert.equal(db.isTransaction, false);
      const restored = new ResearchJournal(db, "restore");
      assert.equal(restored.audit().freeze, "IN_FLIGHT");
      assert.deepEqual(restored.audit().proofs, []);
      assert.deepEqual(restored.inspect(), [{ route: pair[0], attempt: 1, outcome: "IN_FLIGHT" }]);
      blocked(run(...pair, { journal: restored }), "trial.journal");
      const single = prepareRecordedSimulation("claude-cli", 2, restored)(memoryPort("claude", 2));
      assert.equal(single.firstStop, "journal");
      measured(2, 2, 2);
    });
  });
}

test("C-2/2 복합 중단과 SQLite 정리 장애 · 최초 위험 및 재시작 동결", () => {
  withLedger((db, journal) => {
    db.exec("CREATE TEMP TRIGGER reject_stop BEFORE INSERT ON research_proofs " +
      "BEGIN SELECT RAISE(ABORT,'synthetic'); END");
    const measured = counters();
    const result = run(...pair, { journal, inject(at, f) {
      if (at !== "claude.receive") return;
      f.claude.runtime.isolation.forcedPlugin = true;
      f.claude.runtime.retry.helper = true;
      f.codex.runtime.billing.balance = 1;
      f.sharing.toCodex.sender.state = "revoked";
    } });
    blocked(result, "runtime.isolation.forcedPlugin");
    simultaneous(result);
    assert.ok(result.risks.some(r => r.field === "runtime.retry.helper"));
    assert.ok(result.risks.some(r => r.field === "sharing.toCodex.sender"));
    assert.ok(result.risks.some(r => r.field === "trial.journal"));
    assert.equal(journal.audit().freeze, "IN_FLIGHT");
    blocked(run(...pair, { journal: new ResearchJournal(db, "restore") }), "trial.journal");
    measured(2, 2, 2);
  });
});

for (const at of ["enter", "submit", "settled"] as const) {
  test("C-2/2 개별 실행 공통 취소 전파 및 리스너 격리 · " + at, () => {
    const stop = new AbortController();
    const port = memoryPort("codex", 1, "codex-cli", { cancel: stop.signal });
    cancellationFor(port.binding)!.addEventListener("abort", event => event.stopImmediatePropagation());
    const result = prepareSimulation("codex", 1)({ ...port, observe(stage) {
      if (at === stage) stop.abort();
      return syntheticObservation(port.target);
    } });
    assert.deepEqual([result.firstStop, result.status, result.result], ["pair", "BLOCKED", null]);
    assert.equal(result.sent, at === "settled" ? 1 : 0);
  });
}

test("C-2/2 런타임 자료만 정상이어도 기존 공식 근거가 없으면 생성 0건", () => {
  const measured = counters();
  const result = run(...pair, { inject(_at, f) {
    f.claude.research = {};
    f.codex.research.enforcement!.checks.concurrentStop = false;
  } });
  blocked(result, "research.enforcement.concurrentStop");
  assert.ok(result.risks.some(r => r.owner === "claude" && r.field === "research.permission"));
  measured(0, 0, 0);
});

test("C-2/2 신규 필수 자료 미제공·교차 재사용·미등록 필드 · 원문 비노출", () => {
  const measured = counters();
  const result = run(...pair, { inject(_at, f) {
    f.claude.runtime.bound = f.codex.runtime.bound;
    Object.assign(f.claude.runtime.billing, { synthetic_detail: "do-not-print" });
    Reflect.deleteProperty(f.codex.runtime, "identity");
  } });
  blocked(result, "runtime.identity.method");
  assert.ok(result.risks.some(r => r.field === "runtime.origin"));
  assert.ok(result.risks.some(r => r.field === "runtime.billing.schema"));
  assert.doesNotMatch(JSON.stringify(result), /synthetic_detail|do-not-print|subject-A|profile-B/);
  measured(0, 0, 0);
});

test("C-2/2 설정 접근자와 미확인 확인 함수는 읽지 않고 중단", () => {
  let reads = 0;
  const measured = counters();
  const result = run(...pair, { inject(_at, f) {
    Object.defineProperty(f.claude.runtime.product, "effectiveProfiles", { get() { reads++; return "private-profiles"; } });
  } });
  assert.equal(result.status, "BLOCKED");
  assert.equal(reads, 0);
  blocked(run(...pair, { inject() { throw new Error("sample"); } }), "inspection");
  blocked(run(...pair, { inject: async () => {} }), "injection");
  measured(0, 0, 0);
});
