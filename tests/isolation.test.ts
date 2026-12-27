import assert from "node:assert/strict";
import { test } from "node:test";
import { accountQuery, bindAccounts, checkAccount } from "../src/providers/account.ts";
import { checkedVersions, subscriptionLogin } from "../src/providers/isolation.ts";
import { CliFailure } from "../src/providers/failure.ts";
import { MockProcess, type Script } from "../src/providers/mock-process.ts";
import { cliArgs } from "../src/providers/process.ts";
import { output } from "./fixtures/cli.ts";
import { ready } from "./fixtures/readiness.ts";

const claudeSafe = ["--safe-mode", "--strict-mcp-config", "--setting-sources", "", "--settings",
  JSON.stringify({
    enabledPlugins: {
      "cc-plugin-agents-md@builtin": false,
      "cc-plugin-plugin-authoring@builtin": false,
      "cc-plugin-verbs@builtin": false,
    },
    pluginConfigs: { "cc-plugin-agents-md@builtin": { options: { instructionFiles: "claude-md" } } },
  }),
];

const init = { id: 1, result: {} };
const result = {
  requiresOpenaiAuth: true, userId: "synthetic-private",
  account: { type: "chatgpt", planType: "pro" },
  workspaceRouting: { backendOrigin: "https://chatgpt.com", chatgptAccountId: "synthetic-space" },
};
const account = { id: 2, result };
const status = {
  loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", subscriptionType: "pro",
  email: "synthetic-private@example.invalid", orgId: "synthetic-org",
};
const lines = (...rows: unknown[]) => rows.map(row => JSON.stringify(row)).join("\r\n") + "\r\n";
const codex = output(lines(init, account));
const claude = output(JSON.stringify(status));

test("T02-B | 전용 로그인은 구독용 인수만 사용하며 모델·키·과금 경로를 열지 않는다", () => {
  assert.deepEqual(subscriptionLogin("codex"), ["login", ...cliArgs("codex", "auth").slice(2)]);
  assert.deepEqual(subscriptionLogin("claude"), [
    ...cliArgs("claude", "auth").slice(0, -3), "auth", "login", "--claudeai",
  ]);
  for (const provider of ["codex", "claude"] as const) {
    assert.doesNotMatch(subscriptionLogin(provider).join(" "), /api.key|--bare|--console|--print| -p |\bexec\b/i);
  }
});

test("T02-B | 전용 진단은 같은 계정을 두 번 대조하며 권한이나 비교값을 반환하지 않는다", async () => {
  for (const provider of ["codex", "claude"] as const) {
    const source = { provider, executable: ready(provider).executable!, version: checkedVersions[provider] };
    const signal = new AbortController().signal;
    const same = provider === "codex" ? codex : claude;
    const changed = provider === "codex"
      ? output(lines(init, { id: 2, result: { ...result, userId: "synthetic-change" } }))
      : output(JSON.stringify({ ...status, orgId: "synthetic-change" }));
    const driver = new MockProcess(() => same);
    await assert.rejects(checkAccount(driver, { ...source, version: "0.0.0" }, signal), { code: "denied" });
    assert.equal(driver.authChecks, 0);
    assert.equal(await checkAccount(driver, source, signal), undefined);
    assert.equal(driver.authChecks, 2);
    assert.equal(driver.modelCalls, 0);
    let first = true;
    const swapped = new MockProcess(() => {
      const script = first ? same : changed;
      first = false;
      return script;
    });
    await assert.rejects(checkAccount(swapped, source, signal), { code: "account_changed" });
    assert.equal(swapped.modelCalls, 0);
  }
});

async function rejectAccount(first: Script, second = claude, code = "account_unknown") {
  const driver = new MockProcess(command => command.provider === "codex" ? first : second);
  await assert.rejects(bindAccounts(driver, ready, new AbortController().signal), (error: unknown) => {
    assert.ok(error instanceof CliFailure);
    assert.equal(error.code, code);
    assert.doesNotMatch(String(error) + JSON.stringify(error), /synthetic-|example\.invalid|workspaceRouting/);
    return true;
  });
  assert.equal(driver.active, 0);
  assert.equal(driver.modelCalls, 0);
}

test("T02-B | 계정 조회는 초기화·조회만 허용하고 모델 전용 인수를 쓰지 않는다", () => {
  const query = accountQuery("codex");
  assert.deepEqual(query.args.slice(0, 2), ["app-server", "--stdio"]);
  assert.deepEqual(query.input.trim().split("\n").map(line => JSON.parse(line)), [
    { method: "initialize", id: 1, params: {
      clientInfo: { name: "ai_collab", version: "0.1.0" }, capabilities: { experimentalApi: true },
    } },
    { method: "initialized", params: {} },
    { method: "account/read", id: 2, params: { refreshToken: false } },
  ]);
  const auth = cliArgs("codex", "auth");
  const model = cliArgs("codex", "model");
  assert.deepEqual(auth.slice(0, 2), ["login", "status"]);
  assert.deepEqual(auth.slice(2), query.args.slice(2));
  for (const args of [query.args, auth, model, subscriptionLogin("codex")]) {
    for (const feature of [
      "hooks", "apps", "plugins", "remote_plugin", "shell_tool", "shell_snapshot", "unified_exec",
      "multi_agent", "multi_agent_v2", "browser_use", "computer_use", "in_app_browser", "memories",
      "skill_mcp_dependency_install", "fast_mode", "ultrafast_mode", "multi_agent_v2_dynamic_tools",
      "request_permissions_tool",
    ]) {
      assert.equal(args.filter((arg, i) => arg === "--disable" && args[i + 1] === feature).length, 1, feature);
    }
    for (const setting of ['web_search="disabled"', "project_doc_max_bytes=0", "mcp_servers={}",
      "skills.bundled.enabled=false", "skills.include_instructions=false", "agents.enabled=false",
      "analytics.enabled=false", "check_for_update_on_startup=false"]) {
      const key = setting.slice(0, setting.indexOf("=") + 1);
      assert.deepEqual(args.filter(arg => arg.startsWith(key)), [setting]);
      assert.equal(args[args.indexOf(setting) - 1], "-c");
    }
    assert.ok(!args.includes("--enable") && !args.includes("--ignore-rules"));
  }
  assert.ok(!query.args.includes("exec") && model.includes("--ignore-user-config") && model.includes("--ephemeral"));
  assert.deepEqual(accountQuery("claude"), { args: [...claudeSafe, "auth", "status", "--json"], input: "" });
  assert.deepEqual(subscriptionLogin("claude"), [...claudeSafe, "auth", "login", "--claudeai"]);
  assert.deepEqual(cliArgs("claude", "auth"), accountQuery("claude").args);
  for (const provider of ["codex", "claude"] as const) {
    for (const args of [accountQuery(provider).args, cliArgs(provider, "auth"), subscriptionLogin(provider)]) {
      assert.ok(!args.some(arg => ["--model", "--effort", "-p", "--print", "--max-turns"].includes(arg)
        || arg.startsWith("model_reasoning_effort=")));
    }
  }
});

test("T02-B | Codex 모델·추론 강도와 하위 에이전트 차단을 각각 한 번만 지정한다", () => {
  const args = cliArgs("codex", "model");
  assert.deepEqual(args, [
    "exec", "--json", "--sandbox", "read-only", "--ignore-user-config", "--ephemeral",
    ...cliArgs("codex", "auth").slice(2), "--model", "gpt-6.3-astra", "-c", 'model_reasoning_effort="ultra"', "-",
  ]);
  assert.equal(args.filter(arg => arg === "--model").length, 1);
  assert.deepEqual(args.filter(arg => arg.startsWith("agents.enabled=")), ["agents.enabled=false"]);
  assert.deepEqual(args.filter(arg => arg.startsWith("model_reasoning_effort=")), ['model_reasoning_effort="ultra"']);
});

test("T02-B | Claude는 Opus 5.6과 중간 추론으로 한 턴만 허용하고 내장 도구·MCP·하위 에이전트를 거부한다", () => {
  assert.deepEqual(cliArgs("claude", "model"), ["-p", "--output-format", "stream-json", "--verbose", ...claudeSafe,
    "--disable-slash-commands", "--no-session-persistence", "--model", "claude-opus-5-6", "--effort", "medium",
    "--max-turns", "1", "--permission-mode", "dontAsk", "--permission-prompts", "none",
    "--disallowedTools", "*", "--tools", ""]);
});

test("T02-B | Codex 계정 응답의 누락·중복·순서 위반·오류를 차단한다", async () => {
  for (const rows of [
    [init], [account], [account, init], [init, init, account], [init, account, account],
    [init, { ...account, id: "2" }], [init, { ...account, error: "synthetic-private" }],
  ]) await rejectAccount(output(lines(...rows)));
});

test("T02-B | 원격 제어 비활성과 구독 작업 공간 준비 알림만 허용한다", async () => {
  const remote = { method: "remoteControl/status/changed", params: { status: "disabled" } };
  const routing = { method: "account/updated", params: { authMode: "chatgpt", reason: "workspaceRoutingReady" } };
  const driver = new MockProcess(command => command.provider === "codex"
    ? output(lines(init, remote, routing, account)) : claude);
  const bound = await bindAccounts(driver, ready, new AbortController().signal);
  bound.close();
  assert.equal(driver.modelCalls, 0);
  for (const row of [
    { ...remote, params: { status: "connecting" } }, { ...routing, id: 3 }, { method: "turn/started", params: {} },
  ]) await rejectAccount(output(lines(init, row, account)));
  for (const params of [{ ...routing.params, authMode: "apiKey" }, { ...routing.params, reason: "login" }]) {
    await rejectAccount(output(lines(init, account, { ...routing, params })), claude, "account_changed");
  }
});

test("T02-B | Codex 대체 서버·키 인증·서로 모순되는 인증 정보를 차단한다", async () => {
  for (const patch of [
    { account: { ...result.account, type: "apiKey" } }, { requiresOpenaiAuth: false },
    { workspaceRouting: { ...result.workspaceRouting, backendOrigin: "https://chatgpt.com.example.invalid" } },
    { userId: "synthetic-private\u0000" }, { userId: ["synthetic-private"] },
  ]) await rejectAccount(output(lines(init, { id: 2, result: { ...result, ...patch } })));
});

test("T02-B | Claude 구독 표시와 충돌하는 인증·만료·키 출처를 차단한다", async () => {
  for (const patch of [
    { loggedIn: false }, { authMethod: "api_key" }, { apiProvider: "bedrock" }, { apiProvider: null },
    { apiKeySource: "environment" }, { expired: true }, { email: "synthetic-private" },
    { expired: "true" }, { apiKeySource: false }, { apiKeySource: "" },
  ]) await rejectAccount(codex, output(JSON.stringify({ ...status, ...patch })));
});

test("T02-B | 계정 조회는 64 KiB까지 허용하고 초과·손상·표준 오류·비정상 종료를 거부한다", async () => {
  const exact = lines(init, account).padEnd(65536, " ");
  const driver = new MockProcess(command => command.provider === "codex" ? output(exact) : claude);
  const bound = await bindAccounts(driver, ready, new AbortController().signal);
  bound.close();
  assert.equal(driver.modelCalls, 0);
  await rejectAccount(output(exact + " "));
  await rejectAccount({ ...codex, chunks: [...codex.chunks, { channel: "stdout", data: Uint8Array.of(255) }] });
  await rejectAccount(codex, { ...claude, chunks: [...claude.chunks, { channel: "stderr", data: "synthetic-private" }] });
  await rejectAccount(codex, { ...claude, exitCode: 1 });
});

test("T02-B | 계정 대조 도중 취소하면 대기 중인 조회를 정리하고 승인을 폐기한다", async () => {
  const controller = new AbortController();
  let wait = false;
  const driver = new MockProcess(command => command.provider === "claude" ? claude :
    { ...codex, waitMs: wait ? 1000 : 0 });
  const bound = await bindAccounts(driver, ready, controller.signal);
  wait = true;
  const pending = bound.verify();
  assert.equal(driver.active, 1);
  controller.abort();
  await assert.rejects(pending, { code: "cancelled" });
  await assert.rejects(bound.verify(), { code: "denied" });
  assert.equal(driver.authChecks, 3);
  assert.equal(driver.active, 0);
  assert.equal(driver.modelCalls, 0);
});

test("T02-B | 같은 승인을 동시에 대조해도 조회는 한 쌍만 실행한다", async () => {
  const driver = new MockProcess(command => command.provider === "codex" ? codex : claude);
  const bound = await bindAccounts(driver, ready, new AbortController().signal);
  const pending = bound.verify();
  await assert.rejects(bound.verify(), { code: "denied" });
  await pending;
  bound.close();
  assert.equal(driver.authChecks, 4);
  assert.equal(driver.modelCalls, 0);
});
