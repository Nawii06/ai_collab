import assert from "node:assert/strict";
import { test } from "node:test";
import { AccountCleanupFailure, bindAccounts } from "../src/providers/account.ts";
import { CleanupFailure, CliFailure } from "../src/providers/failure.ts";
import type { Inspect } from "../src/providers/cli.ts";
import { checkedVersions } from "../src/providers/isolation.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { subscriptionInspector, type UsageCheck } from "../src/providers/readiness.ts";
import { runMockTrial } from "../src/providers/trial.ts";
import { output, simulate } from "./fixtures/cli.ts";
import { ready } from "./fixtures/readiness.ts";

function profiles() {
  return {
    codex: {
      userId: "fixture-user-a",
      workspaceRouting: { backendOrigin: "https://chatgpt.com", chatgptAccountId: "fixture-space-a" },
      account: { type: "chatgpt", planType: "pro" },
      requiresOpenaiAuth: true,
    },
    claude: {
      loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty",
      orgId: "fixture-org-a", email: "fixture-a@example.invalid", subscriptionType: "pro",
    },
  };
}
type Profiles = ReturnType<typeof profiles>;
type Change = (state: Profiles) => void;
const privateData = /fixture-|example\.invalid|userId|workspaceRouting|chatgptAccountId|planType|orgId|subscriptionType/;

// 계정 조회와 업무 실행은 별도 대역으로 분리한다. 로그인 방식은 교체 전후 동일하다.
function setup(inspect: Inspect = ready) {
  const signal = new AbortController().signal;
  let exposed = false;
  const model = new MockProcess(command => {
    if (privateData.test(JSON.stringify(command))) exposed = true;
    return { ...simulate(command), waitMs: 1 };
  });
  let change: Change | undefined;
  const identity = new MockProcess(command => {
    const state = profiles();
    change?.(state);
    return output(command.provider === "codex"
      ? JSON.stringify({ id: 1, result: {} }) + "\n" + JSON.stringify({ id: 2, result: state.codex })
      : JSON.stringify(state.claude));
  });
  return {
    model, identity,
    changeAfter(count: number, update: Change) {
      change = state => { if (model.modelCalls >= count) update(state); };
    },
    restore() { change = undefined; },
    bind: () => bindAccounts(identity, inspect, signal),
    run: (accounts: Awaited<ReturnType<typeof bindAccounts>>) => runMockTrial(model, inspect, signal, accounts),
    check(report: unknown, count: number) {
      assert.equal(privateData.test(JSON.stringify(report)), false);
      assert.equal(exposed, false);
      assert.equal(identity.modelCalls, 0);
      assert.equal(model.modelCalls, count);
      assert.equal(identity.active, 0);
      assert.equal(model.active, 0);
    },
  };
}

const usage: UsageCheck = provider => provider === "codex" ? { provider, autoReload: "off" } : {
  provider, model: "claude-opus-5-6", effort: "medium", autoReload: "off", usageCredits: "off",
  fiveHour: "available", weekly: "available",
};

test("T02-B | BUG-015 계정 재대조 중 위험과 정리 오류를 함께 보고하고 후속 전달을 차단한다", async () => {
  for (const provider of ["codex", "claude"]) {
    const app = setup();
    const accounts = await app.bind();
    const run = app.identity.run.bind(app.identity);
    app.identity.run = async (command, signal, output) => {
      if (command.provider === provider && app.model.modelCalls === 2) {
        throw new CleanupFailure(["workspace_remove"], new CliFailure("billing"));
      }
      return run(command, signal, output);
    };
    const report = await app.run(accounts);
    assert.equal(report.status, "failed");
    assert.equal(report.code, "cleanup");
    assert.deepEqual(report.firstSignal, { provider, code: "billing" });
    assert.deepEqual(report.cleanup, [{ provider, purpose: "auth", issues: ["workspace_remove"] }]);
    assert.equal(report.events.length, 2);
    assert.ok(!("result" in report));
    app.check(report, 2);
    await assert.rejects(accounts.verify(), { code: "denied" });
  }
});

test("T02-B | BUG-015 승인 전 사용자 취소는 계정 대조의 정리 실패를 숨기지 않는다", async () => {
  const controller = new AbortController();
  const identity = new MockProcess(() => {
    controller.abort();
    throw new CleanupFailure(["kill_exit"]);
  });
  await assert.rejects(bindAccounts(identity, ready, controller.signal), error => {
    assert.ok(error instanceof AccountCleanupFailure);
    assert.equal(error.provider, "codex");
    assert.equal(error.primary?.code, "cancelled");
    assert.deepEqual(error.issues, ["kill_exit"]);
    return true;
  });
  assert.equal(identity.modelCalls, 0);
});

test("T02-B | 두 구독의 별도 확인이 빠지면 포괄적인 과금 차단 표시가 있어도 시작하지 않는다", async () => {
  for (const provider of ["codex", "claude"] as const) {
    for (const autoReload of ["on", "unknown", undefined] as const) {
      const app = setup(subscriptionInspector(ready, p => {
        const state = usage(p)!;
        if (p !== provider) return state;
        return autoReload ? { ...state, autoReload } : undefined;
      }));
      await assert.rejects(app.bind(), { code: autoReload === "on" ? "billing" : "subscription_unknown" });
      assert.equal(app.identity.authChecks, 0);
      app.check({}, 0);
    }
  }
});

test("T02-B | Claude 모델·강도·세션·주간 한도·사용 크레딧 각각을 확인하고 변경 시 양쪽을 중단한다", async () => {
  for (const [patch, code] of [
    [{ model: "other" }, "model_unavailable"], [{ effort: "high" }, "model_unavailable"],
    [{ weekly: "exhausted" }, "limit"], [{ fiveHour: "exhausted" }, "limit"],
    [{ weekly: "unknown" }, "subscription_unknown"], [{ fiveHour: "unknown" }, "subscription_unknown"],
    [{ usageCredits: "on" }, "billing"], [{ usageCredits: "unknown" }, "subscription_unknown"],
  ] as const) {
    let changed = false;
    const app = setup(subscriptionInspector(ready, provider => {
      const state = usage(provider)!;
      return changed && state.provider === "claude" ? { ...state, ...patch } : state;
    }));
    app.changeAfter(2, () => { changed = true; });
    const accounts = await app.bind();
    const report = await app.run(accounts);
    assert.equal(report.status, "blocked");
    assert.equal(report.code, code);
    app.check(report, 2);
    changed = false;
    await assert.rejects(accounts.verify(), { code: "denied" });
  }
});

test("T02-B | 구독 확인을 유지할 때만 모의 검산을 확정한다", async () => {
  for (const last of [false, true]) {
    let changed = false;
    const app = setup(subscriptionInspector(ready, provider =>
      changed && provider === "codex" ? { provider, autoReload: "on" } : usage(provider)));
    if (last) app.changeAfter(4, () => { changed = true; });
    const report = await app.run(await app.bind());
    assert.equal(report.status, last ? "blocked" : "completed");
    assert.equal("result" in report, !last);
    app.check(report, 4);
  }
});

test("T02-B | 두 CLI의 승인 버전이 모두 일치하기 전에는 계정 조회를 시작하지 않는다", async () => {
  const driver = { mode: "live" as const, run: async () => assert.fail("조회 금지") };
  for (const other of ["codex", "claude"]) {
    await assert.rejects(bindAccounts(driver, provider => ({
      ...ready(provider), version: provider === other ? "0.0.0" : checkedVersions[provider],
    }), new AbortController().signal), { code: "denied" });
  }
});

test("T02-B | 정확한 Codex 빌드로 모의 검산하고 승인 후 버전이 달라지면 양쪽 요청을 막는다", async () => {
  for (const next of ["0.180.0-alpha.5.1", "0.178.0-alpha.5", "0.180.0-alpha.5", "0.180.0-alpha.5.2"]) {
    let version: string = checkedVersions.codex;
    const app = setup(provider => ({
      ...ready(provider), version: provider === "codex" ? version : checkedVersions.claude,
    }));
    const accounts = await app.bind();
    version = next;
    const report = await app.run(accounts);
    if (next === checkedVersions.codex) {
      assert.equal(report.status, "completed");
      assert.deepEqual(report.result, { eligible: 9, amount: 18_000_000 });
      app.check(report, 4);
    } else {
      assert.equal(report.status, "blocked");
      assert.equal(report.code, "denied");
      assert.equal(app.identity.authChecks, 2);
      app.check(report, 0);
      version = checkedVersions.codex;
      await assert.rejects(accounts.verify(), { code: "denied" });
    }
  }
});

test("T02-B | 최초·최종 Claude 조회 중 Codex 과금 조건 변경 시 승인·결과를 확정하지 않는다", async () => {
  for (const last of [false, true]) {
    let risk = false;
    const app = setup(provider => ({
      ...ready(provider), billing: risk && provider === "codex" ? "possible" : "blocked",
    }));
    app.changeAfter(last ? 4 : 0, () => {
      if (app.identity.authChecks % 2 === 0) risk = true;
    });
    if (last) {
      const report = await app.run(await app.bind());
      assert.equal(report.status, "blocked");
      assert.equal(report.code, "billing");
      assert.equal("result" in report, false);
      app.check(report, 4);
    } else {
      await assert.rejects(app.bind(), { code: "billing" });
      app.check({}, 0);
    }
    assert.ok(risk);
  }
});

test("T02-B | 두 구독이 유지되면 첫 요청을 병렬 실행하고 완료한 승인을 재사용하지 않는다", async () => {
  const app = setup();
  const accounts = await app.bind();
  assert.equal(app.identity.authChecks, 2);
  const report = await app.run(accounts);
  assert.equal(report.status, "completed");
  assert.deepEqual(report.result, { eligible: 9, amount: 18_000_000 });
  assert.equal(report.modelCalls, 4);
  assert.equal(app.model.peak, 2);
  assert.equal(app.identity.authChecks, 10); // 최초, 병렬 전, 검토 전, 수정 전, 최종에 양쪽을 확인한다.
  app.check(report, 4);
  const reuse = await app.run(accounts);
  assert.equal(reuse.status, "blocked");
  assert.equal(reuse.code, "denied");
  assert.equal(reuse.modelCalls, 0);
  app.check(reuse, 4);
});

const unknown: Change[] = [
  state => { state.codex.userId = ""; },
  state => { state.codex.workspaceRouting.chatgptAccountId = ""; },
  state => { state.codex.account.planType = "unknown"; },
  state => { state.claude.email = ""; },
  state => { state.claude.orgId = ""; },
  state => { state.claude.subscriptionType = "unknown"; },
];
const changed: Change[] = [
  state => { state.codex.userId = "fixture-user-b"; },
  state => { state.codex.workspaceRouting.chatgptAccountId = "fixture-space-b"; },
  state => { state.codex.account.planType = "plus"; },
  state => { state.claude.email = "fixture-b@example.invalid"; },
  state => { state.claude.orgId = "fixture-org-b"; },
  state => { state.claude.subscriptionType = "max"; },
];

test("T02-B | 최초 계정·작업 공간·구독 정보가 불명이면 승인을 생성하지 않는다", async () => {
  for (const update of unknown) {
    const app = setup();
    app.changeAfter(0, update);
    await assert.rejects(app.bind(), { code: "account_unknown" });
    assert.equal(app.model.authChecks, 0);
    app.check({}, 0);
  }
});

test("T02-B | 계정 불일치나 확인 실패 후 원래 계정으로 돌아와도 승인 복원 불가", async () => {
  for (const [code, cases] of [["account_unknown", unknown], ["account_changed", changed]] as const) {
    for (const update of cases) {
      const app = setup();
      const accounts = await app.bind();
      app.changeAfter(0, update);
      await assert.rejects(accounts.verify(), { code });
      app.restore();
      const checks = app.identity.authChecks;
      await assert.rejects(accounts.verify(), { code: "denied" });
      assert.equal(app.identity.authChecks, checks);
      app.check(accounts, 0);
    }
  }
});

for (const [stage, count] of [["병렬 실행 전", 0], ["검토 전", 2], ["수정 전", 3], ["최종 검증 시", 4]] as const) {
  test(`T02-B | ${stage} 계정·작업 공간·플랜 변경 또는 불명 시 완료한 ${count}건만 보존한다`, async () => {
    for (const [code, cases] of [["account_unknown", unknown], ["account_changed", changed]] as const) {
      for (const update of cases) {
        const app = setup();
        const accounts = await app.bind();
        app.changeAfter(count, update);
        const report = await app.run(accounts);
        assert.equal(report.status, "blocked");
        assert.equal(report.code, code);
        assert.equal(report.modelCalls, count);
        assert.equal("result" in report, false);
        assert.deepEqual(report.events.map(e => e.seq), [1, 2, 3, 4].slice(0, count));
        assert.deepEqual(report.events.map(e => e.source), ["codex", "claude", "claude", "codex"].slice(0, count));
        app.restore();
        await assert.rejects(accounts.verify(), { code: "denied" });
        app.check(report, count);
      }
    }
  });
}
