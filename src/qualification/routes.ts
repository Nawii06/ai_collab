import type { Provider } from "../core/contracts.ts";
import { data, matches } from "./records.ts";

// 2026-12-31에 검토한 공개 문서의 적용 범위. URL은 인용 식별자로만 사용한다.
// 문서의 검토일은 실행 허가일이 아니다. 공급사가 정하지 않은 허가 기한을 만들지 않는다.
const oa = "https://learn.chatgpt.com/docs/";
const ac = "https://code.claude.com/docs/en/";
const terms = "https://openai.com/policies/terms-of-use/";
const credits = "https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business";
const personal = "https://www.anthropic.com/legal/consumer-terms";
const thirdParty = "https://support.claude.com/en/articles/13189465-log-in-to-your-claude-account";
const usage = "https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans";
const sdk = "https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan";

function review<P extends Provider>(provider: P, name: string, version: string, scope: string, gap: string,
  references: readonly string[]) {
  return Object.freeze({
    provider, name, version, scope, gap, references: Object.freeze(references),
    simulationVersion: version === "unverified" ? "memory-sdk/1" : version,
    reviewed: "2026-12-31", revision: "07-2/2026-12-31.1",
    // 공개 문서만으로 특정 제품 버전의 사용 허가나 만료일을 추정하지 않는다.
    authorization: null, installedVersion: null,
  });
}

export const routes = Object.freeze({
  "codex-cli": review("codex", "Codex CLI", "0.180.0-alpha.5.1",
    "원본 비대화형 실행·구조화 결과 처리 지원",
    "개인 일반 업무 자동 제어와 기존 잔액 차단, IDE 공유 인증 고정 미입증",
    [oa + "non-interactive-mode", oa + "auth", terms, credits]),
  "codex-app-server": review("codex", "기존 Codex App Server", "0.180.0-alpha.5.1",
    "기존 로컬·오픈소스 인증 계속 사용 조건",
    "기존 조회 앱의 추론 추가 적용 여부와 실행 중 비용 강제 차단 미입증",
    [oa + "app-server#auth-endpoints", oa + "auth", terms, credits]),
  siwc: review("codex", "Sign in with ChatGPT", "policy-only",
    "승인된 참여 앱의 본인 자동화·앱 한도 100% 미만 크레딧 차단",
    "직접 모델 API 또는 앱 토큰 취급 경로 제외 · 다른 경로에 한도 규칙 승계 불가",
    ["https://openai.com/policies/sign-in-with-chatgpt-terms/",
      "https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites",
      "https://developers.openai.com/siwc/quickstart",
      "https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server"]),
  "claude-cli": review("claude", "Claude Code CLI", "2.1.356",
    "본인 구독 비대화형 사용량 안내",
    "개인 앱의 제3자 분류, 사용 크레딧 예외와 만료 후 조직 인증 전환 차단 미입증",
    [ac + "headless", ac + "authentication#after-the-login-expires", ac + "legal-and-compliance",
      personal, sdk, thirdParty, usage]),
  "claude-sdk": review("claude", "Claude Agent SDK", "unverified",
    "구독 사용량 안내와 앱의 인증 제공·요청 대행 제한",
    "SDK 버전·원본 도구 결합, 앱별 허용과 별도 청구·대체 인증 차단 미입증",
    [ac + "agent-sdk/overview", ac + "authentication#after-the-login-expires", ac + "legal-and-compliance",
      personal, sdk, thirdParty, usage]),
});

export type ResearchRoute = keyof typeof routes;
export const routeIds = Object.freeze(Object.keys(routes) as ResearchRoute[]);

export function routeFor(provider: Provider): ResearchRoute {
  return provider === "codex" ? "codex-cli" : "claude-cli";
}

export function routeInfo(id: ResearchRoute) {
  if (typeof id !== "string" || !Object.hasOwn(routes, id)) throw new RangeError("미등록 연구 경로입니다.");
  return routes[id];
}

// 근거의 범위와 기간만 대조한다. 문서의 진위와 현재 사용자에 대한 집행 여부를 증명하지 않는다.
export function reviewWindow(id: ResearchRoute, metadata: unknown, utcMs: number) {
  const route = routeInfo(id);
  if (id === "siwc") return "excluded";
  if (metadata == null) return "unknown";
  const row = data(metadata);
  const { issued, expires, reference } = row;
  if (typeof issued !== "number" || typeof expires !== "number" ||
      ![utcMs, issued, expires].every(Number.isSafeInteger) || issued < 0 ||
      issued >= expires || utcMs < 0 || expires > 8_640_000_000_000_000) return "invalid";
  if (typeof reference !== "string" || !route.references.includes(reference) ||
      route.version === "unverified" || !matches(row, {
        provider: route.provider, channel: id, version: route.version, revision: route.revision,
        scope: "personal-local-budget-A/one-attempt/no-reshare", reference, issued, expires,
      })) return "mismatch";
  return utcMs < issued ? "future" : utcMs >= expires ? "expired" : "in-window";
}

// 실제 자격 행은 대역으로부터 입력을 받지 않는다. 공식 문서·현장 집행·시험 결과는 독립이다.
export function actualRoute(id: ResearchRoute) {
  const route = routeInfo(id);
  return {
    ...route, id, documentation: "conditional", project: id === "siwc" ? "excluded" : "unverified",
    validity: reviewWindow(id, route.authorization, Date.now()),
    status: "BLOCKED", singleTrial: "NOT_RUN", verifiedEnforcement: false,
    transferIn: "unverified", transferOut: "unverified",
    missing: ["경로별 공식 허용·유효기간", "버전·신원 고정", "동시 소진·보유분·구매 차단",
      "만료 후 인증·청구 전환 차단", "격리·승인·정산 대조"],
  } as const;
}
