// 사용자 인수와 병합하지 않는다. 검증한 CLI 버전과 고정 옵션은 함께 갱신한다.
export const checkedVersions = Object.freeze({ codex: "0.178.0-alpha.5", claude: "2.1.356" });

const disabledFeatures = [
  "hooks", "apps", "plugins", "remote_plugin", "shell_tool", "shell_snapshot",
  "unified_exec", "multi_agent", "multi_agent_v2", "browser_use", "computer_use",
  "in_app_browser", "memories", "skill_mcp_dependency_install",
];

export function codexIsolation(): string[] {
  return [
    ...disabledFeatures.flatMap(feature => ["--disable", feature]),
    "-c", 'web_search="disabled"', "-c", "project_doc_max_bytes=0",
    "-c", "skills.bundled.enabled=false", "-c", "skills.include_instructions=false",
    "-c", "mcp_servers={}",
    "-c", "analytics.enabled=false", "-c", "check_for_update_on_startup=false",
  ];
}

export function claudeIsolation(): string[] {
  return ["--safe-mode", "--strict-mcp-config", "--setting-sources", ""];
}

export function subscriptionLogin(provider: "codex" | "claude"): string[] {
  if (provider === "codex") return ["login", ...codexIsolation()];
  if (provider === "claude") return [...claudeIsolation(), "auth", "login", "--claudeai"];
  throw new Error("지원하지 않는 제공자입니다.");
}
