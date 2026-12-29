import { win32 } from "node:path";
import type { Provider } from "../core/contracts.ts";
import { CliFailure } from "./failure.ts";
import { fixedModels } from "./isolation.ts";

export type AuthState = "subscription" | "signed_out" | "expired" | "api_key" | "alternative" | "unknown";

// 신뢰 경로·버전·격리 상태는 실행 환경을 확인한 쪽에서 제공한다. 요청 본문에서 받지 않는다.
export type Readiness = Readonly<{
  provider: Provider;
  executable: string | null;
  trustedPath: string | null;
  version: string | null;
  helpVerified: boolean;
  workspaceIsolated: boolean;
  gitVerified: boolean;
  environmentClean: boolean;
  instructionsDisabled: boolean;
  hooksDisabled: boolean;
  mcpDisabled: boolean;
  pluginsDisabled: boolean;
  toolsRestricted: boolean;
  auth: AuthState;
  subscription: "confirmed" | "unconfirmed";
  quota: "available" | "exhausted" | "unknown";
  billing: "blocked" | "possible" | "unknown"; // 추가 결제·자동 충전·보유 크레딧 사용 차단 여부
}>;

export const blockMessages = {
  not_installed: "공식 CLI를 찾지 못했습니다.",
  untrusted_path: "승인된 설치 경로의 실행 파일이 아닙니다.",
  unverified_version: "설치 버전과 지원 옵션을 먼저 확인하세요.",
  unsafe_workspace: "격리 작업 폴더와 필요한 Git 작업 공간을 확인하세요.",
  unsafe_environment: "키나 대체 서버 설정이 없는 격리 환경을 확인하세요.",
  unsafe_instructions: "자동 지침을 차단했는지 확인하세요.",
  unsafe_hooks: "자동 실행 훅을 차단했는지 확인하세요.",
  unsafe_mcp: "MCP 연결을 차단했는지 확인하세요.",
  unsafe_plugins: "플러그인을 차단했는지 확인하세요.",
  unsafe_tools: "실행 가능한 도구와 권한을 제한했는지 확인하세요.",
  signed_out: "공식 CLI에서 구독 계정으로 로그인하세요.",
  expired: "인증이 만료됐습니다. 공식 CLI에서 다시 로그인하세요.",
  api_key: "API 키 인증으로는 실행할 수 없습니다.",
  alternative: "대체 인증 또는 외부 서비스 경로로는 실행할 수 없습니다.",
  unknown_auth: "구독 로그인 방식을 확인하지 못했습니다.",
  unconfirmed_subscription: "본인의 구독 상태를 확인하세요.",
  limit: "사용 한도를 소진했습니다. 한도 회복 후 다시 확인하세요.",
  unknown_quota: "구독 잔여량을 확인하세요.",
  billing: "추가 결제 또는 크레딧 차감 가능성이 있습니다.",
  unknown_billing: "추가 과금과 크레딧 사용 차단 여부를 확인하세요.",
} as const;
export type BlockCode = keyof typeof blockMessages;

// 인증 조회도 동일한 실행 파일·격리 검사를 먼저 통과해야 한다.
export type Profile = Omit<Readiness, "auth">;

// 공식 상태 명령에 없는 항목은 현재 작업에 대한 별도 확인이 필요하다.
// 각 조회 때 양쪽의 최신 확인을 사용한다. 확인이 사라지면 재승인 전까지 보류한다.
type Quota = Readiness["quota"];
type Switch = "on" | "off" | "unknown";
export type UsageCheck = (provider: Provider) => Readonly<{
  autoReload: Switch;
} & (
  | { provider: "codex" }
  | { provider: "claude"; model: string; effort: string; fiveHour: Quota; weekly: Quota; usageCredits: Switch }
)> | undefined;

export function subscriptionInspector(inspect: (provider: Provider) => Profile, usage: UsageCheck) {
  return (provider: Provider) => {
    const profile = inspect(provider);
    const state = usage?.(provider);
    if (!state || state.provider !== provider) throw new CliFailure("subscription_unknown");
    if (state.autoReload === "on") throw new CliFailure("billing");
    if (state.autoReload !== "off") throw new CliFailure("subscription_unknown");
    if (state.provider === "claude") {
      const { model, effort } = fixedModels.claude;
      if (state.model !== model || state.effort !== effort) throw new CliFailure("model_unavailable");
      if (state.usageCredits === "on") throw new CliFailure("billing");
      if (state.fiveHour === "exhausted" || state.weekly === "exhausted") throw new CliFailure("limit");
      if (state.usageCredits !== "off" || state.fiveHour !== "available" || state.weekly !== "available") {
        throw new CliFailure("subscription_unknown");
      }
    }
    return profile;
  };
}

export function installationBlock(state: Profile): BlockCode | null {
  const file = state.executable;
  if (!file) return "not_installed";
  if ((state.provider !== "codex" && state.provider !== "claude") ||
      file !== state.trustedPath || !/^[A-Za-z]:\\/.test(file) ||
      win32.normalize(file) !== file || /[<>:"|?*\x00-\x1f]|[. ]\\/.test(file.slice(3)) ||
      win32.basename(file).toLowerCase() !== state.provider + ".exe") return "untrusted_path";
  if (!state.version || !/^\d+\.\d+\.\d+([+-][\w.-]+)?$/.test(state.version) ||
      state.helpVerified !== true) return "unverified_version";
  if (state.workspaceIsolated !== true ||
      (state.provider === "codex" && state.gitVerified !== true)) return "unsafe_workspace";
  if (state.environmentClean !== true) return "unsafe_environment";
  if (state.instructionsDisabled !== true) return "unsafe_instructions";
  if (state.hooksDisabled !== true) return "unsafe_hooks";
  if (state.mcpDisabled !== true) return "unsafe_mcp";
  if (state.pluginsDisabled !== true) return "unsafe_plugins";
  if (state.toolsRestricted !== true) return "unsafe_tools";
  return null;
}

export function preflightBlock(state: Profile): BlockCode | null {
  const unsafe = installationBlock(state);
  if (unsafe) return unsafe;
  if (state.subscription !== "confirmed") return "unconfirmed_subscription";
  if (state.quota !== "available") return state.quota === "exhausted" ? "limit" : "unknown_quota";
  if (state.billing !== "blocked") return state.billing === "possible" ? "billing" : "unknown_billing";
  return null;
}

export function blockedReason(state: Readiness): BlockCode | null {
  const block = preflightBlock(state);
  if (block) return block;
  switch (state.auth) {
    case "subscription": return null;
    case "signed_out": case "expired": case "api_key": case "alternative": return state.auth;
    default: return "unknown_auth";
  }
}

function authProblem(text: string): AuthState {
  if (/expired|만료/i.test(text)) return "expired";
  if (/not (?:logged|signed) in|signed out|logged out/i.test(text)) return "signed_out";
  if (/api[ _-]?key/i.test(text)) return "api_key";
  if (/bedrock|vertex|foundry|token|third[ -]?party/i.test(text)) return "alternative";
  return "unknown";
}

// 미로그인으로 판독한 근거만 구분한다. 실제 로그아웃의 원인이나 계정 변경을 의미하지 않는다.
export const signedOutLabels = Object.freeze({
  status: "로그인 상태 필드에서 미로그인 확인",
  error: "오류 필드의 미로그인 문구",
  method: "인증 방식 필드의 미로그인 문구",
  stderr: "표준 오류의 미로그인 문구",
  invalid_json: "JSON 판독에 실패한 표준 출력의 미로그인 문구",
});
type SignedOutSource = keyof typeof signedOutLabels;
export type AuthReading = Readonly<{ auth: AuthState; signedOutSource?: SignedOutSource }>;

export function signedOutDetail(source: AuthReading["signedOutSource"]): string {
  return typeof source === "string" && Object.hasOwn(signedOutLabels, source) ? " · " + signedOutLabels[source] : "";
}

function claudeProblem(text: string, source: Exclude<SignedOutSource, "status">): AuthReading {
  const auth = authProblem(text);
  return auth === "signed_out" ? { auth, signedOutSource: source } : { auth };
}

export function parseAuth(
  provider: Provider, exitCode: number | null, stdout: string, stderr: string,
): AuthState {
  return readAuth(provider, exitCode, stdout, stderr).auth;
}

// 원문이나 계정 식별자를 보관하지 않는다. 구독 로그인과 구독 자격 확인은 별개다.
export function readAuth(
  provider: Provider, exitCode: number | null, stdout: string, stderr: string,
): AuthReading {
  try {
    return classifyAuth(provider, exitCode, stdout, stderr);
  } finally {
    // Node의 정규식 마지막 입력에도 인증 문구가 남지 않게 한다.
    /^$/.test("");
  }
}

function classifyAuth(
  provider: Provider, exitCode: number | null, stdout: string, stderr: string,
): AuthReading {
  if (provider === "codex") {
    const text = (stdout + "\n" + stderr).trim();
    if (exitCode === 0 && /^logged in (?:using|with) ChatGPT\.?$/i.test(text)) return { auth: "subscription" };
    return { auth: authProblem(text) };
  }
  if (provider !== "claude") return { auth: "unknown" };
  if (stderr.trim()) return claudeProblem(stderr, "stderr");
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return claudeProblem(stdout, "invalid_json");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { auth: "unknown" };
  const status = parsed as Record<string, unknown>;
  if (status.expired === true) return { auth: "expired" };
  if (status.expired != null && status.expired !== false) return { auth: "unknown" };
  if (status.error != null) return typeof status.error === "string" ? claudeProblem(status.error, "error") : { auth: "unknown" };
  if (status.loggedIn === false) return { auth: "signed_out", signedOutSource: "status" };
  if ((status.apiKeySource != null && status.apiKeySource !== "none") ||
      (typeof status.authMethod === "string" && /api[ _-]?key/i.test(status.authMethod))) return { auth: "api_key" };
  if (status.apiProvider !== undefined && status.apiProvider !== "firstParty") return { auth: "alternative" };
  if (typeof status.authMethod === "string" && status.authMethod !== "claude.ai") {
    return claudeProblem(status.authMethod, "method");
  }
  const ok = exitCode === 0 && status.loggedIn === true && status.authMethod === "claude.ai";
  return { auth: ok ? "subscription" : "unknown" };
}
