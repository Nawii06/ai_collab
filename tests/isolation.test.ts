import assert from "node:assert/strict";
import { test } from "node:test";
import { accountQuery, bindAccounts, checkAccount } from "../src/providers/account.ts";
import {
  checkedVersions, claudeStreamHelpProblem, codexExecHelpProblem, codexIsolationProblem, codexSubscriptionOptions,
  matchesCliVersion, subscriptionLogin,
} from "../src/providers/isolation.ts";
import { CliFailure } from "../src/providers/failure.ts";
import { MockProcess, type Script } from "../src/providers/mock-process.ts";
import { cliArgs } from "../src/providers/process.ts";
import { output } from "./fixtures/cli.ts";
import { ready } from "./fixtures/readiness.ts";

const claudeSafe = ["--safe-mode", "--strict-mcp-config", "--setting-sources", "", "--settings",
  JSON.stringify({
    syncClaudeAiPlugins: false,
    syncClaudeAiSkills: false,
    disableAllHooks: true,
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

test("T02-B | 서명 검사 뒤 제품명과 빌드 전체가 단일 행으로 일치해야 한다", () => {
  const current = "codex-cli 0.180.0-alpha.5.1";
  const other = "2.1.356 (Claude Code)";
  for (const end of ["", "\n", "\r\n"]) {
    assert.ok(matchesCliVersion("codex", current + end));
    assert.ok(matchesCliVersion("claude", other + end));
  }
  for (const invalid of [
    "", other, "codex-cli 0.178.0-alpha.5", "codex-cli 0.180.0-alpha.5", current + "0", current + "+other",
    "0.180.0-alpha.5.1", "other 0.180.0-alpha.5.1", current + "\n\n", current + "\r", " " + current,
    "warning\n" + current, current + " 0.178.0-alpha.5", current + "\0", current + "\n" + current,
  ]) assert.equal(matchesCliVersion("codex", invalid), false);
  for (const invalid of [current, "2.1.356", "2.1.356 (other)", "other " + other, other + "\nwarning"]) {
    assert.equal(matchesCliVersion("claude", invalid), false);
  }
});

const blockedFeatures = [
  "hooks", "apps", "plugins", "remote_plugin", "shell_tool", "shell_snapshot", "unified_exec",
  "multi_agent", "multi_agent_v2", "browser_use", "computer_use", "in_app_browser", "memories",
  "skill_mcp_dependency_install", "fast_mode", "ultrafast_mode", "multi_agent_v2_dynamic_tools",
  "request_permissions_tool",
  "unified_exec_tty", "incremental_exec_tools", "incremental_tools", "incremental_tools_legacy",
  "code_mode", "code_mode_host", "browser_use_external", "browser_use_full_cdp_access", "in_app_local_automation",
  "host_skills_read", "image_generation", "view_image", "sleep_tool", "tool_suggest", "standalone_web_search",
  "agent_message_board", "agent_message_board_mcp", "external_agent_memory_import",
  "step_model_switching", "chatgpt_account_switching", "unbounded_connection_retries",
  "api_key_model_discovery", "auth_elicitation", "plugin_sharing", "tool_call_mcp_elicitation",
  "mcp_connection_sharing", "mcp_shared_repl_cwd", "daemon_auto_start",
  "browser_annotation_api", "goals", "workspace_dependencies", "mentions_v2",
];
const featureLines = blockedFeatures.map(key => key + "  stable  " + (key === "unified_exec"));
const listing = featureLines.join("\n");
const isolated = {
  model: "gpt-6.3-astra", model_reasoning_effort: "ultra", service_tier: null,
  sandbox_mode: "read-only", approval_policy: "never", allow_login_shell: false,
  agents: { enabled: false }, mcp_servers: {}, web_search: "disabled", project_doc_max_bytes: 0,
  skills: { bundled: { enabled: false }, include_instructions: false },
  analytics: { enabled: false }, check_for_update_on_startup: false,
  features: Object.fromEntries(blockedFeatures.map(key => [key, false])),
};

test("T02-B | 빈 홈 설정과 기능 목록을 모두 확인하고 실행 백엔드와 명령 도구를 구분한다", () => {
  assert.equal(codexIsolationProblem(isolated, listing), null);
  assert.equal(codexIsolationProblem(isolated, listing.replaceAll("\n", "\r\n") + "\r\n"), null);
  assert.equal(codexIsolationProblem(isolated, listing + "\nsynthetic-private"), "기능 목록 형식");
  assert.equal(codexIsolationProblem(isolated, listing + "\nsynthetic_tool stable true"), "미확인 기능 활성");
  const flags = { ...isolated.features, synthetic_tool: true };
  assert.equal(codexIsolationProblem({ ...isolated, features: flags }, listing), "미확인 기능 설정");
  for (const [i, key] of blockedFeatures.entries()) {
    for (const value of [true, undefined, "false"]) {
      const features = { ...isolated.features, [key]: value };
      assert.ok(codexIsolationProblem({ ...isolated, features }, listing), key);
    }
    const row = featureLines[i]!;
    for (const replacement of ["", row + "\n" + row, key + " stable " + (key !== "unified_exec"),
      key + " removed false", row + " unexpected"]) {
      assert.ok(codexIsolationProblem(isolated, listing.replace(row, replacement)), key);
    }
  }
});

test("T02-B | 설정 누락과 도구·과금·권한 경계 변경을 거부하고 원문을 노출하지 않는다", () => {
  for (const key of Object.keys(isolated).filter(k => k !== "service_tier")) {
    assert.ok(codexIsolationProblem({ ...isolated, [key]: undefined }, listing), key);
  }
  for (const patch of [
    { model: "synthetic-other" }, { model_reasoning_effort: "high" }, { service_tier: "fast" },
    { agents: { enabled: true } }, { sandbox_mode: "workspace-write" }, { approval_policy: "on-request" },
    { allow_login_shell: true }, { mcp_servers: { "synthetic-other": {} } }, { mcp_servers: [] },
    { web_search: "cached" }, { project_doc_max_bytes: 1 }, { skills: { bundled: { enabled: true } } },
    { skills: { ...isolated.skills, include_instructions: true } }, { analytics: { enabled: true } },
    { check_for_update_on_startup: true },
  ]) {
    const reason = codexIsolationProblem({ ...isolated, ...patch }, listing);
    assert.ok(reason);
    assert.doesNotMatch(reason, /synthetic-other/);
  }
});

test("T02-B | 전용 로그인은 구독용 인수만 사용하며 모델·키·과금 경로를 열지 않는다", () => {
  assert.deepEqual(subscriptionLogin("codex"), ["login", ...cliArgs("codex", "auth").slice(2)]);
  assert.deepEqual(subscriptionLogin("claude"), [
    ...cliArgs("claude", "auth").slice(0, -3), "auth", "login", "--claudeai",
  ]);
  for (const provider of ["codex", "claude"] as const) {
    const args = subscriptionLogin(provider);
    // API 키 모델 탐색을 끄는 정확한 두 인수만 허용한다. 키 인증이나 키 전달은 계속 거부한다.
    const discovery = args.indexOf("api_key_model_discovery");
    if (provider === "codex") {
      assert.equal(args[discovery - 1], "--disable");
      args.splice(discovery - 1, 2);
    }
    assert.doesNotMatch(args.join(" "), /api.key|--bare|--console|--print|(^| )-p( |$)|\bexec\b/i);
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
    for (const feature of blockedFeatures) {
      assert.equal(args.filter((arg, i) => arg === "--disable" && args[i + 1] === feature).length, 1, feature);
    }
    for (const setting of ["project_doc_max_bytes=0", "mcp_servers={}",
      'sandbox_mode="read-only"', 'approval_policy="never"', "allow_login_shell=false",
      "skills.bundled.enabled=false", "skills.include_instructions=false",
      ...(args === model ? [] : ['web_search="disabled"', "agents.enabled=false"]),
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
      assert.ok(!args.some(arg => ["--model", "--effort", "--web-search", "--no-subagents", "-p", "--print", "--max-turns"].includes(arg)
        || arg.startsWith("model_reasoning_effort=")));
    }
  }
});

test("T02-B | BUG-013 Codex 모델에만 전용 옵션을 한 번씩 지정하고 조회 경로의 차단값을 유지한다", () => {
  const args = cliArgs("codex", "model");
  assert.deepEqual(args, [
    "exec", "--json", "--sandbox", "read-only", "--ignore-user-config", "--ephemeral",
    ...blockedFeatures.flatMap(feature => ["--disable", feature]),
    "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', "-c", "allow_login_shell=false",
    "--web-search", "disabled", "-c", "project_doc_max_bytes=0",
    "-c", "skills.bundled.enabled=false", "-c", "skills.include_instructions=false",
    "--no-subagents", "-c", "mcp_servers={}",
    "-c", "analytics.enabled=false", "-c", "check_for_update_on_startup=false",
    "--model", "gpt-6.3-astra", "--effort", "ultra", "-",
  ]);
  assert.deepEqual(codexSubscriptionOptions(), [
    "-c", 'model="gpt-6.3-astra"', "-c", 'model_reasoning_effort="ultra"',
  ]);
});

test("T02-B | BUG-013 전용 옵션의 선언·검색 차단값 누락과 잘못된 도움말을 거부한다", () => {
  const help = [
    "Options:", "      --web-search <MODE>", "          [possible values: disabled, cached, indexed, live]",
    "      --no-subagents", "          Disable subagents", "      --effort <LEVEL>", "          Reasoning effort",
  ].join("\n");
  assert.equal(codexExecHelpProblem(help), null);
  assert.equal(codexExecHelpProblem(help.replaceAll("\n", "\r\n")), null);
  for (const [bad, label] of [
    [help.replace("--web-search", "--web-search-extra"), "웹 검색"],
    [help.replace("disabled", "not-disabled"), "웹 검색"],
    [help.replace("[possible", "--other\n          [possible"), "웹 검색"],
    [help.replace("--no-subagents", "See --no-subagents"), "하위 에이전트"],
    [help.replace("--no-subagents", "--no-subagents <BOOL>"), "하위 에이전트"],
    [help.replace("--effort <LEVEL>", "--effort"), "추론 강도"],
    [help + "\n      --effort <LEVEL>", "추론 강도"],
  ] as const) assert.equal(codexExecHelpProblem(bad), label);
});

test("T02-B | BUG-014 Claude 입력 옵션과 설명의 stream-json은 출력 형식 지원 근거가 될 수 없다", () => {
  const format = '  --output-format <format>  Output (choices: "text", "json", "stream-json")';
  const flags = ['  --input-format <format> text, stream-json', '  --verbose  Detailed output'];
  const help = (...lines: string[]) => [...lines, ...flags].join("\r\n");
  assert.equal(claudeStreamHelpProblem(help(format)), null);
  assert.equal(claudeStreamHelpProblem(help(format.replace("Output", "\n    Output"))), null);
  for (const line of ["", "See " + format, format.replace("stream-json", "stream-json-other"),
    format.replace("stream-json", "json"), format.replace("--output-format", "--output-format-other"),
    format + "\n" + format]) {
    assert.equal(claudeStreamHelpProblem(help(line)), "stream-json 출력");
  }
  assert.equal(claudeStreamHelpProblem(format + "\n  --debug  See --verbose"), "상세 출력");
  assert.equal(claudeStreamHelpProblem(help(format, "  --verbose")), "상세 출력");
  assert.equal(claudeStreamHelpProblem(help(format).replace("--verbose", "--verbose <arg>")), "상세 출력");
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
