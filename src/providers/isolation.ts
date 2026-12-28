import type { Provider } from "../core/contracts.ts";

// 사용자 인수와 병합하지 않는다. 검증한 CLI 버전과 고정 옵션은 함께 갱신한다.
export const checkedVersions = Object.freeze({ codex: "0.180.0-alpha.5.1", claude: "2.1.356" });

// 다른 제품·복수 버전·경고문에 포함된 번호를 승인하지 않는다. 마지막 개행만 선택 사항이다.
export function matchesCliVersion(provider: Provider, stdout: string): boolean {
  if (provider !== "codex" && provider !== "claude") return false;
  const line = provider === "codex" ? "codex-cli " + checkedVersions.codex : checkedVersions.claude + " (Claude Code)";
  return stdout === line || stdout === line + "\n" || stdout === line + "\r\n";
}

export const fixedModels = Object.freeze({
  codex: Object.freeze({ model: "gpt-6.3-astra", effort: "ultra" }),
  claude: Object.freeze({ model: "claude-opus-5-6", effort: "medium" }),
});

const disabledFeatures = [
  "hooks", "apps", "plugins", "remote_plugin", "shell_tool", "shell_snapshot",
  "unified_exec", "multi_agent", "multi_agent_v2", "browser_use", "computer_use",
  "in_app_browser", "memories", "skill_mcp_dependency_install",
  "fast_mode", "ultrafast_mode", "multi_agent_v2_dynamic_tools", "request_permissions_tool",
  // 0.180.0-alpha.5.1에서는 명령 도구 등록과 터미널·추가 실행 경로를 각각 차단한다.
  "unified_exec_tty", "incremental_exec_tools", "incremental_tools", "incremental_tools_legacy",
  "code_mode", "code_mode_host", "browser_use_external", "browser_use_full_cdp_access", "in_app_local_automation",
  "host_skills_read", "image_generation", "view_image", "sleep_tool", "tool_suggest", "standalone_web_search",
  "agent_message_board", "agent_message_board_mcp", "external_agent_memory_import",
  "step_model_switching", "chatgpt_account_switching", "unbounded_connection_retries",
  "api_key_model_discovery", "auth_elicitation", "plugin_sharing", "tool_call_mcp_elicitation",
  "mcp_connection_sharing", "mcp_shared_repl_cwd", "daemon_auto_start",
  "browser_annotation_api", "goals", "workspace_dependencies", "mentions_v2",
];

// 이 빌드의 빈 홈에서 관측한 나머지 활성 기능만 허용한다. 설정에 쓰거나 도구 사용을 승인하지 않는다.
const knownActive = new Set([
  "analytics_plan_history", "api_key_cyber_access_programs", "bedrock_setup_wizard", "cli_daybreak",
  "code_mode_host_output_truncation", "code_mode_interrupt", "collaboration_modes",
  "command_sessions_world_state", "compaction_image_budget", "concurrent_reasoning_summaries",
  "content_item_kinds", "daemon_updates", "defer_async_user_messaging", "defer_goal_tools",
  "deferred_tool_world_state", "enable_request_compression", "gateway_setup_wizard", "gcp_setup_wizard",
  "guardian_approval", "guardian_include_additional_context", "guardian_reuse_parent_compaction",
  "hide_model_catalog_in_context", "in_app_chat", "in_app_dictation", "in_app_updates", "in_app_voice",
  "instant_interrupt", "item_ids", "mcp_lazy_stdio_startup", "mcp_oauth_refresh_coordination",
  "model_catalog_in_context", "model_catalog_lookup", "omit_skill_descriptions", "pets", "pets_creation",
  "prediction_preserve_parent_tools", "realtime_conversation", "reasoning_effort_override",
  "resize_all_images", "retain_client_tool_outputs", "secret_auth_storage", "sqlite", "statsig_gates",
  "steer", "system_proxy_fallback", "terminal_resize_reflow", "tool_search_always_defer_mcp_tools",
  "tui_app_server", "tui_extensions_statusline", "tui_multi_backend", "tui_workspace",
  "unified_image_budget", "untrusted_as_tool_output", "worktrees", "write_stdin_approval",
]);

// exec 전용 옵션을 로그인·계정 조회에 넘기거나, 같은 키를 -c로 다시 지정하지 않는다.
export function codexIsolation(target: "control" | "exec" = "control"): string[] {
  const search = target === "exec" ? ["--web-search", "disabled"] : ["-c", 'web_search="disabled"'];
  const agents = target === "exec" ? ["--no-subagents"] : ["-c", "agents.enabled=false"];
  return [
    ...disabledFeatures.flatMap(feature => ["--disable", feature]),
    "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', "-c", "allow_login_shell=false",
    ...search, "-c", "project_doc_max_bytes=0",
    "-c", "skills.bundled.enabled=false", "-c", "skills.include_instructions=false",
    ...agents, "-c", "mcp_servers={}",
    "-c", "analytics.enabled=false", "-c", "check_for_update_on_startup=false",
  ];
}

// help exec의 옵션 선언만 인정한다. 설명문이나 다른 옵션의 값 목록은 근거가 아니다.
export function codexExecHelpProblem(help: string): string | null {
  const blocks = help.split(/\r?\n(?=[ \t]*(?:-\w,\s+)?--[a-z])/);
  for (const [flag, declaration, label] of [
    ["--web-search", "--web-search <MODE>", "웹 검색"],
    ["--no-subagents", "--no-subagents", "하위 에이전트"],
    ["--effort", "--effort <LEVEL>", "추론 강도"],
  ] as const) {
    const [block, duplicate] = blocks.filter(part => part.trimStart().split(/\s+/, 1)[0] === flag);
    if (!block || duplicate || block.split(/\r?\n/, 1)[0]?.trim() !== declaration) return label;
    if (flag === "--web-search") {
      const values = /\[possible values: ([^\]]+)\]/.exec(block)?.[1];
      if (!values?.split(/,\s*/).includes("disabled")) return label;
    }
  }
  return null;
}

// Claude의 모델 명령을 실행하지 않고, 출력 형식 옵션의 선언과 해당 블록에 속한 값만 검사한다.
export function claudeStreamHelpProblem(help: string): string | null {
  const blocks = help.split(/\r?\n(?=[ \t]*(?:-\w,[ \t]+)?--[a-zA-Z])/).map(block => block.trimStart());
  const formats = blocks.filter(block => /^--output-format(?:\s|$)/.test(block));
  const format = formats[0];
  if (formats.length !== 1 || !format || !/^--output-format[ \t]+<format>(?:\s|$)/.test(format) ||
      !/(?:^|[\s"',(])stream-json(?=$|[\s"',.)])/.test(format)) return "stream-json 출력";
  const verbose = blocks.filter(block => /^--verbose(?:\s|$)/.test(block));
  if (verbose.length !== 1 || !verbose[0] || /^--verbose\s+(?:<|\[)/.test(verbose[0])) return "상세 출력";
  return null;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// 빈 홈의 config/read와 같은 차단 옵션을 적용한 features list만 대조한다.
// 원문, 필드값이나 CLI에서 받은 이름을 오류에 포함하지 않는다.
export function codexIsolationProblem(config: unknown, listing: string): string | null {
  if (!record(config) || config.model !== fixedModels.codex.model ||
      config.model_reasoning_effort !== fixedModels.codex.effort || config.service_tier != null) {
    return "모델·추론 강도·처리 등급";
  }
  if (config.sandbox_mode !== "read-only" || config.approval_policy !== "never" ||
      config.allow_login_shell !== false) return "읽기 전용·권한·로그인 셸";
  if (!record(config.agents) || config.agents.enabled !== false) return "하위 에이전트";
  if (config.web_search !== "disabled" || !record(config.mcp_servers) ||
      Object.keys(config.mcp_servers).length !== 0) return "검색·MCP";
  if (config.project_doc_max_bytes !== 0 || !record(config.skills) || !record(config.skills.bundled) ||
      config.skills.bundled.enabled !== false || config.skills.include_instructions !== false) return "자동 지침·스킬";
  if (!record(config.analytics) || config.analytics.enabled !== false ||
      config.check_for_update_on_startup !== false) return "분석·업데이트";

  const flags = config.features;
  if (!record(flags) || disabledFeatures.some(key => flags[key] !== false)) return "기능 차단 설정";
  for (const [key, value] of Object.entries(flags)) {
    if (value === false || (key === "network_proxy" && value === null)) continue;
    if (value !== true || (key !== "api_key_cyber_access_programs" && key !== "mcp_lazy_stdio_startup")) {
      return "미확인 기능 설정";
    }
  }
  const states = new Map<string, { stage: string; enabled: boolean }>();
  for (const row of listing.replace(/\r?\n$/, "").split(/\r?\n/)) {
    const match = /^([a-z0-9_.-]+)[ \t]+(stable|experimental|under development|deprecated|removed)[ \t]+(true|false)$/.exec(row);
    if (!match) return "기능 목록 형식";
    const key = match[1]!;
    if (states.has(key)) return "기능 목록 중복";
    states.set(key, { stage: match[2]!, enabled: match[3] === "true" });
  }
  for (const key of disabledFeatures) {
    const state = states.get(key);
    if (!state || state.stage === "removed") return "기능 목록 누락·제거";
    // 이 빌드는 관리 정책이 없으면 백엔드를 고정한다. 설정의 false 검사는 그대로 유지한다.
    // 명령 도구 등록(shell_tool)과 터미널(unified_exec_tty)은 목록에서도 반드시 꺼져야 한다.
    if (key === "unified_exec") {
      if (checkedVersions.codex !== "0.180.0-alpha.5.1" || state.stage !== "stable" || !state.enabled) {
        return "명령 실행 백엔드 상태";
      }
    } else if (state.enabled) return "차단 기능 활성";
  }
  for (const [key, state] of states) {
    if (state.enabled && key !== "unified_exec" && !knownActive.has(key)) return "미확인 기능 활성";
  }
  return null;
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
  return ["--model", model, "--effort", effort];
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
