import type { Provider } from "../core/contracts.ts";

// 02의 합성 관찰값만 받는다. 실행기·로그인·결제 권한을 생성하는 반환형은 없다.
// 각 항목은 [확인 대상, 충족값, 위험값, 위험 시 표시] 순서다.
const rules = {
  installed: ["공식 도구 설치", "installed", "missing", "도구 미설치"],
  path: ["실행 경로 승인", "trusted", "untrusted", "미승인 실행 경로"],
  use: ["자동 제어 허용 범위", "permitted", "denied", "자동 제어 불허"],
  identity: ["대상 계정·작업 공간 일치", "matched", "changed", "실행 신원 변경"],
  session: ["인증 유효성", "valid", "expired", "인증 만료"],
  plan: ["개인 구독 포함 범위", "included", "outside", "구독 범위 밖"],
  quota: ["잔여 한도", "available", "exhausted", "한도 소진"],
  hardStop: ["소진 시 강제 거절", "enforced", "absent", "초과 실행 가능"],
  autoReload: ["자동 충전 해제", "off", "on", "자동 충전 켜짐"],
  debit: ["기구매 크레딧 차감 차단", "blocked", "possible", "보유 크레딧 차감 가능"],
  otherBilling: ["유료 옵션·다른 결제원 차단", "blocked", "possible", "별도 청구 가능"],
  fallback: ["만료 후 대체 인증 차단", "blocked", "possible", "만료 후 다른 인증·청구 경로로 전환 가능"],
  isolation: ["도구 격리", "isolated", "loaded", "도구 자동 로드"],
  scope: ["허용 입력 범위", "approved", "outside", "입력 범위 위반"],
} as const;

type Rule = keyof typeof rules;
type Alias = "A" | "B";
export type SyntheticEvidence = Readonly<{
  [K in Rule]?: (typeof rules)[K][1 | 2] | "unknown";
}> & Readonly<{
  alias?: Alias;
  approvedAlias?: Alias;
  userConfirmed?: boolean;
  method?: "chatgpt" | "claude.ai" | "api_key" | "console" | "other" | "unknown";
  balance?: "present" | "none" | "unknown";
  usageCredits?: "on" | "off" | "unknown";
}>;

type Check = Readonly<{
  field: Rule | "alias" | "method" | "balance" | "usageCredits";
  state: "pass" | "fail" | "unknown";
  label: string;
}>;

export function localPolicy(provider: Provider, synthetic?: SyntheticEvidence) {
  if (provider !== "codex" && provider !== "claude") throw new Error("지원하지 않는 제공자입니다.");
  const checks: Check[] = [];
  const facts = synthetic ?? {};
  // 자유 형식의 별칭·경로·인증 문자열은 표시하거나 반환하지 않는다.
  const selected = facts.alias === "A" || facts.alias === "B" ? facts.alias : undefined;
  const bound = facts.approvedAlias === "A" || facts.approvedAlias === "B" ? facts.approvedAlias : undefined;
  const codex = provider === "codex";
  const alias = (codex ? "GPT (Codex)" : "Claude Code") + (selected ? " · 대상 " + selected : " · 대상 미지정");

  function check(field: Check["field"], label: string, pass: boolean, fail: boolean, reason: string) {
    checks.push({ field, state: fail ? "fail" : pass ? "pass" : "unknown", label: fail ? reason : label });
  }

  check("alias", "승인 대상 별칭", !!selected && selected === bound,
    !!selected && !!bound && selected !== bound, "대상 별칭 변경");
  const auth = facts.method;
  const expectedMethod = codex ? "chatgpt" : "claude.ai";
  check("method", "구독 인증 방식", auth === expectedMethod,
    auth !== undefined && auth !== "unknown" && auth !== expectedMethod,
    auth === "api_key" ? "키 인증 차단" : "지원하지 않는 인증 방식");
  for (const field of Object.keys(rules) as Rule[]) {
    const [label, expected, denied, reason] = rules[field];
    const value = facts[field];
    check(field, label, value === expected, value === denied, reason);
  }
  if (codex) {
    check("balance", "기존 크레딧 잔액 없음", facts.balance === "none", facts.balance === "present", "크레딧 보유");
  } else {
    check("usageCredits", "사용 크레딧 해제", facts.usageCredits === "off", facts.usageCredits === "on", "사용 크레딧 켜짐");
  }
  // 합성 항목이 모두 충족돼도 일반 빌드에는 후속 실행·자동 대체 경로가 없다.
  return {
    provider, alias, checks, source: synthetic ? "synthetic" : "unchecked",
    userConfirmed: typeof facts.userConfirmed === "boolean" ? facts.userConfirmed : "unknown", status: "BLOCKED",
  } as const;
}
