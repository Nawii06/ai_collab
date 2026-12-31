import assert from "node:assert/strict";
import test from "node:test";
import { type PluginDetail, safePluginDetail } from "../src/providers/claude-plugins.ts";
import { CliFailure } from "../src/providers/failure.ts";
import { CliStream, verifyPluginCatalog } from "../src/providers/stream.ts";

const names = ["privacy", "flag-gate", "flag", "agents-md", "plugin-authoring", "verbs"];
const catalog = names.map((key, index) => ({
  id: "cc-plugin-" + key + "@builtin", enabled: index < 3, scope: "user",
}));
const serialized = JSON.stringify(catalog);

test("T02-B | BUG-016 빈 홈 기본·격리별 내장 목록과 보호 기능 3종을 정확히 대조한다", () => {
  const base = JSON.stringify(catalog.map(item => ({ ...item, enabled: true })));
  assert.equal(verifyPluginCatalog(base, "default"), true);
  assert.equal(verifyPluginCatalog(base, "isolated"), false);
  assert.equal(verifyPluginCatalog(serialized, "default"), false);
  assert.equal(verifyPluginCatalog(JSON.stringify([...catalog].reverse(), null, 2), "isolated"), true);
  for (const item of catalog) {
    const change = (patch: object) => JSON.stringify(catalog.map(e => e === item ? { ...item, ...patch } : e));
    for (const patch of [{ enabled: !item.enabled }, { enabled: "false" }, { enabled: undefined },
      { scope: "builtin" }, { id: item.id + ".other" }, { id: item.id.toUpperCase() }]) {
      assert.equal(verifyPluginCatalog(change(patch), "isolated"), false);
    }
  }
  for (const input of [
    "not JSON", "null", "[]", JSON.stringify(catalog.slice(1)), JSON.stringify([...catalog, catalog[0]]),
    JSON.stringify([catalog[1], ...catalog.slice(1)]),
    serialized.replace('"enabled":true', '"enabled"\n:false,"enabled":true'),
    serialized.replace('"enabled"', '"enab\\u006ced"'),
    serialized.replace('"id"', '"id":"synthetic-private","id"'),
  ]) assert.equal(verifyPluginCatalog(input, "isolated"), false);
});

const name = "cc-plugin-privacy";
const entry = { name, path: "C:\\synthetic-private\\확장" };
const init = { type: "system", subtype: "init", plugins: [entry] };
const privateFields = /cc-plugin|synthetic-private|확장|@builtin|tool_use|web_search|"(?:enabled|name|path)"\s*:|written_at|session_id/;

function blocked(row: object | string, kind: string, detail?: PluginDetail) {
  const stream = new CliStream("claude", true);
  let failure: unknown;
  const raw = typeof row === "string" ? row : JSON.stringify(row);
  try { stream.write(Buffer.from(raw + "\n")); } catch (error) { failure = error; }
  assert.equal(RegExp.input, "");
  assert.ok(failure instanceof CliFailure);
  assert.equal(failure.code, "tool");
  assert.equal(failure.origin, "stdout");
  assert.equal(failure.signalKind, kind);
  assert.deepEqual(failure.pluginDetail, detail);
  assert.equal(stream.claudeTrace.stage, "none");
  assert.equal(stream.claudeTrace.result, false);
  assert.doesNotMatch(failure.message + JSON.stringify(failure), privateFields);
  assert.throws(() => stream.finish(0), { code: "malformed" });
}

test("T02-B | BUG-016 내장 이름과 비활성 표시는 서로 독립적인 단서이며 모든 목록을 거부한다", () => {
  const other = { name: "synthetic-private", path: name + "@builtin" };
  for (const [entries, group, state] of [
    [[entry], "protected", "reported"],
    [[{ ...entry, name: "cc-plugin-flag-gate@builtin" }], "protected", "reported"],
    [[{ ...entry, name: "cc-plugin-verbs" }], "restricted", "reported"],
    [[{ ...entry, name: "cc-plugin-agents-md@builtin", enabled: false }], "restricted", "disabled"],
    [[{ name, enabled: false }], "protected", "disabled"],
    [[{ ...other, enabled: true }], "other", "enabled"],
    [[other], "other", "reported"],
    [[{ ...entry, name: name + "@other" }], "other", "reported"],
    [[entry, { ...other, enabled: false }], "mixed", "mixed"],
  ] as const) {
    blocked({ ...init, plugins: entries }, "plugins", { group, state, evidence: "unconfirmed" });
  }
});

test("T02-B | BUG-016 중복·위장·추가 필드·과대 목록은 출처와 활성 상태를 확정하지 않는다", () => {
  for (const entries of [
    [name], [null], [entry, entry], [entry, { ...entry, name: name + "@builtin" }],
    [{ ...entry, enabled: "false" }], [{ ...entry, builtin: true }], [{ ...entry, path: null }],
    [{ name }], [{ ...entry, name: " " }], [{ ...entry, name: "x".repeat(129) }],
    Array.from({ length: 33 }, (_, i) => ({ ...entry, name: String(i) })),
  ]) {
    blocked({ ...init, plugins: entries }, "plugins", { group: "unknown", state: "unknown", evidence: "unconfirmed" });
  }
  const json = JSON.stringify(init);
  for (const raw of [
    json.replace('"name"', '"name":"synthetic-private","name"'),
    json.replace('"name"', '"na\\u006de"'),
    json.replace('"plugins"', '"plugins":[],"plugins"'),
    json.replace('"plugins"', '"plu\\u0067ins"'),
  ]) blocked(raw, "plugins", { group: "unknown", state: "unknown", evidence: "invalid" });
  blocked({ ...init, plugins: {} }, "invalid");
  blocked({ ...init, plugin_errors: [{ message: "synthetic-private" }] }, "plugin_errors");
});

test("T02-B | BUG-016 목록과 함께 온 요청·결과·사용량 보고를 구분하고 후속 사건은 읽지 않는다", () => {
  for (const [part, evidence] of [
    [{ content: [{ type: "tool_use" }] }, "request"],
    [{ message: { content: [{ type: "tool_result", is_error: true }] } }, "result"],
    [{ tool_use_result: { detachedToolCall: true } }, "result"],
    [{ event: { type: "hook_started" } }, "activity"],
    [{ event: { type: "mcp_status" } }, "status"],
    [{ usage: { server_tool_use: { web_search_requests: 1 } } }, "usage"],
    [{ modelUsage: { "claude-opus-5-6": { webFetchRequests: 1 } } }, "usage"],
    [{ usage: { server_tool_use: { web_search_requests: "0" } } }, "invalid"],
    [{ usage: { server_tool_use: { web_search_requests: 0 } } }, "unconfirmed"],
    [{ message: { content: [{ type: "text", text: "tool_use tool_result synthetic-private" }] } }, "unconfirmed"],
  ] as const) {
    blocked({ ...init, ...part }, "plugins", { group: "protected", state: "reported", evidence });
    if (evidence !== "unconfirmed") blocked({ type: "assistant", ...part }, evidence);
  }
  blocked({ ...init, permission_denials: [{}] }, "denied");
});

test("T02-B | BUG-016 요청과 서버 사용량이 함께 오면 목록 차단을 유지하고 사용량 근거를 남긴다", () => {
  const request = { content: [{ type: "tool_use" }] };
  for (const part of [
    { message: { usage: { server_tool_use: { web_fetch_requests: 2 } } } },
    { modelUsage: { "claude-opus-5-6": { webSearchRequests: 1 } } },
  ]) {
    blocked({ ...init, ...request, ...part }, "plugins",
      { group: "protected", state: "reported", evidence: "usage" });
  }
  for (const count of [0, 1]) {
    const usage = { server_tool_use: { "synthetic-private": count } };
    const evidence = count ? "usage" : "invalid";
    blocked({ ...init, usage }, "plugins", { group: "protected", state: "reported", evidence });
    blocked({ type: "assistant", usage }, evidence);
  }
});

test("T02-B | BUG-016 진단 복제는 고정 분류만 유지하고 접근자와 상속값은 무시한다", () => {
  const detail = { group: "protected", state: "reported", evidence: "unconfirmed" } as const;
  const data = { ...detail, extra: "synthetic-private" };
  const failure = new CliFailure("tool", "plugins", "stdout", undefined, data);
  const copy = CliFailure.copy(failure);
  assert.deepEqual(copy.pluginDetail, detail);
  assert.notEqual(copy.pluginDetail, failure.pluginDetail);
  assert.ok(Object.isFrozen(copy.pluginDetail));
  assert.equal(safePluginDetail(Object.create(data)), undefined);
  assert.equal(new CliFailure("tool", "request", "stdout", undefined, data).pluginDetail, undefined);
  assert.equal(new CliFailure("tool", "plugins", "stderr", undefined, data).pluginDetail, undefined);
  for (const key of Object.keys(detail)) {
    assert.equal(safePluginDetail({ ...detail, [key]: "__proto__" }), undefined);
    const getter = Object.defineProperty({ ...detail }, key, { get() { throw Error("synthetic-private"); } });
    assert.equal(safePluginDetail(getter), undefined);
  }
});
