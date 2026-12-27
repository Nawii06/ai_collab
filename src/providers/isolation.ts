// 사용자 인수와 병합하지 않는다. 검증한 CLI 버전과 고정 옵션은 함께 갱신한다.
export const checkedVersions = Object.freeze({ codex: "0.178.0-alpha.5", claude: "2.1.356" });

export const fixedModels = Object.freeze({
  codex: Object.freeze({ model: "gpt-6.3-astra", effort: "ultra" }),
  claude: Object.freeze({ model: "claude-opus-5-6", effort: "medium" }),
});

const disabledFeatures = [
  "hooks", "apps", "plugins", "remote_plugin", "shell_tool", "shell_snapshot",
  "unified_exec", "multi_agent", "multi_agent_v2", "browser_use", "computer_use",
  "in_app_browser", "memories", "skill_mcp_dependency_install",
  "fast_mode", "ultrafast_mode", "multi_agent_v2_dynamic_tools", "request_permissions_tool",
];

export function codexIsolation(): string[] {
  return [
    ...disabledFeatures.flatMap(feature => ["--disable", feature]),
    "-c", 'web_search="disabled"', "-c", "project_doc_max_bytes=0",
    "-c", "skills.bundled.enabled=false", "-c", "skills.include_instructions=false",
    "-c", "agents.enabled=false", "-c", "mcp_servers={}",
    "-c", "analytics.enabled=false", "-c", "check_for_update_on_startup=false",
  ];
}

// 2.1.356의 안전 모드에서도 내장 플러그인은 기본 활성 상태다.
// 보호용 privacy, flag-gate, flag는 유지하고 입력·스킬·표시 확장만 세션에서 끈다.
const claudeSession = JSON.stringify({
  enabledPlugins: {
    "cc-plugin-agents-md@builtin": false,
    "cc-plugin-plugin-authoring@builtin": false,
    "cc-plugin-verbs@builtin": false,
  },
  pluginConfigs: { "cc-plugin-agents-md@builtin": { options: { instructionFiles: "claude-md" } } },
});

export function claudeIsolation(): string[] {
  return ["--safe-mode", "--strict-mcp-config", "--setting-sources", "", "--settings", claudeSession];
}

export function codexModelOptions(): string[] {
  const { model, effort } = fixedModels.codex;
  return ["--model", model, "-c", "model_reasoning_effort=" + JSON.stringify(effort)];
}

export function codexSubscriptionOptions(): string[] {
  const { model, effort } = fixedModels.codex;
  return ["-c", "model=" + JSON.stringify(model), "-c", "model_reasoning_effort=" + JSON.stringify(effort)];
}

export function claudeModelOptions(): string[] {
  const { model, effort } = fixedModels.claude;
  return ["--model", model, "--effort", effort, "--max-turns", "1", "--permission-mode", "dontAsk",
    "--permission-prompts", "none", "--disallowedTools", "*", "--tools", ""];
}

export function subscriptionLogin(provider: "codex" | "claude"): string[] {
  if (provider === "codex") return ["login", ...codexIsolation()];
  if (provider === "claude") return [...claudeIsolation(), "auth", "login", "--claudeai"];
  throw new Error("지원하지 않는 제공자입니다.");
}
