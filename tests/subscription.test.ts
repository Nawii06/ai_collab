import assert from "node:assert/strict";
import { test } from "node:test";
import { CliFailure } from "../src/providers/failure.ts";
import { inspectCodexSubscription } from "../src/providers/subscription.ts";

const init = { id: 1, result: {} };
const identity = {
  account: { type: "chatgpt", planType: "prolite" },
  userId: "synthetic-private",
  workspaceRouting: { backendOrigin: "https://chatgpt.com", chatgptAccountId: "synthetic-private" },
  requiresOpenaiAuth: true,
};
const account = { id: 2, result: identity };
const model = {
  id: "gpt-6.3-astra", model: "gpt-6.3-astra", hidden: false,
  supportedReasoningEfforts: [{ reasoningEffort: "medium" }, { reasoningEffort: "ultra" }],
};
const catalog = { id: 3, result: { data: [model], nextCursor: null } };
const view = {
  limitId: "codex", primary: { usedPercent: 7, windowDurationMins: 10080 }, secondary: null,
  rateLimitReachedType: null, credits: { hasCredits: false, unlimited: false, balance: "0" },
};
const usage = (specific: unknown = view, general: unknown = view) => ({
  id: 4, result: { rateLimits: general, rateLimitsByLimitId: { codex: specific, other: {
    ...view, limitId: "other", primary: { usedPercent: 100 }, credits: { hasCredits: true },
  } } },
});
const lines = (...items: unknown[]) => items.map(item => JSON.stringify(item)).join("\r\n");
const inspect = (...items: unknown[]) => inspectCodexSubscription(lines(...items));
const safe = { modelAvailable: true, effortAvailable: true, quota: "available", credits: "none" };

function blocked(text: string, code = "account_unknown") {
  assert.throws(() => inspectCodexSubscription(text), (error: unknown) => {
    assert.ok(error instanceof CliFailure);
    assert.equal(error.code, code);
    assert.doesNotMatch(String(error) + JSON.stringify(error), /synthetic-private|userId|workspaceRouting/);
    return true;
  });
}

test("T02-B | Codex Pro 구독에서 대상 모델·추론과 두 한도 응답만 판정한다", () => {
  for (const planType of ["pro", "prolite", "pro_lite"]) {
    const profile = { ...account, result: { ...identity, account: { type: "chatgpt", planType } } };
    const notice = { method: "account/updated", params: { authMode: "chatgpt", reason: "workspaceRoutingReady" } };
    const remote = { method: "remoteControl/status/changed", params: { status: "disabled" } };
    assert.deepEqual(inspect(init, remote, profile, catalog, notice, usage()), safe);
  }
});

test("T02-B | 계정과 작업 공간 누락·도중 변경·원격 제어 활성은 진단 실패로 처리한다", () => {
  for (const changes of [
    { account: null }, { account: { type: "apiKey", planType: "pro" } }, { userId: null },
    { workspaceRouting: { ...identity.workspaceRouting, chatgptAccountId: "" } },
  ]) blocked(lines(init, { ...account, result: { ...identity, ...changes } }, catalog, usage()));
  for (const notice of [
    { method: "remoteControl/status/changed", params: { status: "connected" } },
    { method: "turn/started", params: {} },
    { method: "account/rateLimits/updated", params: { rateLimits: view } },
  ]) blocked(lines(init, account, catalog, notice, usage()));
  blocked(lines(init, account, catalog, usage(), { method: "account/updated", params: { reason: "login" } }),
    "account_changed");
});

test("T02-B | 누락·중복·순서 오류·잘못된 JSON과 원문 오류를 거부한다", () => {
  const all = [init, account, catalog, usage()];
  for (const input of [
    "", "synthetic-private", lines(...all) + "\n{synthetic-private", lines(...all, { id: 5, result: {} }),
    lines(init, account, usage(), catalog), lines(init, account, { ...catalog, id: "3" }, usage()),
    lines(init, account, { ...catalog, method: "account/updated" }, usage()),
  ]) blocked(input);
  for (const [index, row] of all.entries()) {
    blocked(lines(...all.filter((_, i) => i !== index)));
    blocked(lines(...all.slice(0, index), row, ...all.slice(index)));
    blocked(lines(...all.map((r, i) => i === index ? { ...row, error: { message: "synthetic-private" } } : r)));
  }
});

test("T02-B | 숨겨진 모델·유사 이름·중복·미완료 목록·기본 추론 강도를 지원으로 오인하지 않는다", () => {
  for (const changes of [
    { data: [] }, { data: [model, model] }, { nextCursor: "synthetic-private" },
    { data: [{ ...model, id: "other" }] }, { data: [{ ...model, model: "other" }] },
    { data: [{ ...model, hidden: true }] }, { data: [{ ...model, hidden: undefined }] },
  ]) {
    const list = { ...catalog, result: { ...catalog.result, ...changes } };
    assert.deepEqual(inspect(init, account, list, usage()), { ...safe, modelAvailable: false, effortAvailable: false });
  }
  for (const options of [undefined, ["ultra"], [{ reasoningEffort: "ultrafast" }], [{ description: "ultra" }]]) {
    const entry = { ...model, defaultReasoningEffort: "ultra", supportedReasoningEfforts: options };
    const list = { ...catalog, result: { data: [entry], nextCursor: null } };
    assert.deepEqual(inspect(init, account, list, usage()), { ...safe, effortAvailable: false });
  }
});

test("T02-B | Codex 시간 구간 소진·한도 도달은 우선 차단하고 누락·충돌은 불명으로 둔다", () => {
  for (const changes of [
    { primary: { usedPercent: 100 } }, { secondary: { usedPercent: 100 } }, { rateLimitReachedType: "weekly" },
  ]) {
    const used = { ...view, ...changes };
    assert.equal(inspect(init, account, catalog, usage(used)).quota, "exhausted");
    assert.equal(inspect(init, account, catalog, usage(view, used)).quota, "exhausted");
  }
  for (const change of [
    null, { ...view, limitId: "other" }, { ...view, primary: { ...view.primary, usedPercent: 8 } },
    { ...view, primary: { ...view.primary, windowDurationMins: 300 } },
  ]) {
    assert.equal(inspect(init, account, catalog, usage(change)).quota, "unknown");
    assert.equal(inspect(init, account, catalog, usage(view, change)).quota, "unknown");
  }
  for (const primary of [null, {}, { usedPercent: 0 }, { usedPercent: 1, windowDurationMins: 0 },
    { ...view.primary, usedPercent: -1 }, { ...view.primary, usedPercent: "0" }, { ...view.primary, usedPercent: 101 }]) {
    const invalid = { ...view, primary };
    assert.equal(inspect(init, account, catalog, usage(invalid, invalid)).quota, "unknown");
  }
});

test("T02-B | 양쪽 크레딧 잔액·사용 가능 여부가 명확히 비활성이어야만 통과한다", () => {
  for (const changes of [{ hasCredits: true }, { unlimited: true }, { balance: "0.01" }, { balance: 1 }]) {
    const present = { ...view, credits: { ...view.credits, ...changes } };
    assert.equal(inspect(init, account, catalog, usage(present)).credits, "present");
    assert.equal(inspect(init, account, catalog, usage(view, present)).credits, "present");
  }
  for (const credits of [
    undefined, null, {}, { ...view.credits, balance: " 0" }, { ...view.credits, balance: null },
    { ...view.credits, hasCredits: "false" }, { ...view.credits, unlimited: undefined },
  ]) assert.equal(inspect(init, account, catalog, usage({ ...view, credits })).credits, "unknown");
  assert.equal(inspect(init, account, catalog, usage(null, null)).credits, "unknown");
});
