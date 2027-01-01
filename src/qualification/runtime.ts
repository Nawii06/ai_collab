import type { Reason, Target } from "./policy.ts";
import { data, matches, record } from "./records.ts";

// 같은 번호를 쓴 다른 대역이라도 실행 조건과 청구 객체의 발행 원본은 공유하지 않는다.
const issued = new WeakMap<object, { target: Target; billing: object }>();
export function ownsBilling(target: Target, runtime: object, billing: object) {
  const entry = issued.get(runtime);
  return entry?.target === target && entry.billing === billing;
}

// 실제 위치나 설정값을 읽지 않는다. 요청한 위치와 최종 해석된 위치는 서로 다른 합성 관측이다.
export function syntheticRuntime(target: Target) {
  const claude = target.provider === "claude";
  const method = claude ? "claude.ai" : "chatgpt";
  const runtime = {
    source: "synthetic/runtime/1", bound: target,
    identity: {
      method, subject: String(target.subject), workspace: String(target.workspace),
      payer: String(target.subject), profile: String(target.profile), destination: String(target.provider),
      session: "valid", fallback: "none", credentialSources: 1,
      systemStoreFallback: false, keyHelper: false, externalCloud: false, gateway: false,
    },
    product: claude ? {
      CLAUDE_CONFIG_DIR: "private-settings", effectiveSettings: "private-settings",
      ANTHROPIC_CONFIG_DIR: "private-profiles", effectiveProfiles: "private-profiles",
      inheritedSettings: false, inheritedProfiles: false, safeMode: true, emptyToolList: true,
      emptyArgumentKept: true, strictMcp: true,
      storedConsole: false, organizationProfile: false, federation: false,
    } : {
      // exec에는 직접 시작한 App Server의 로그인 제한 옵션을 적용했다고 가정하지 않는다.
      forcedLogin: target.channel === "codex-app-server" ? "chatgpt" : "not-applicable",
      lookupSubject: String(target.subject), ideShared: false, customProvider: false,
    },
    isolation: {
      managedHook: false, forcedPlugin: false, plugin: "absent", mcp: false, artifacts: false,
      child: false, background: false, toolCall: false, toolResult: false, inheritedEnvironment: false,
    },
    billing: {
      plan: "included", session: "available", weekly: "available", balance: 0, usageCredits: false,
      autoReload: false, debit: "blocked", charged: 0, purchased: 0, paidMode: false,
    },
    retry: { maxRetries: 0, watchdog: false, helper: false, silentPossible: false, notice: false, extraRequests: 0 },
  };
  issued.set(runtime, { target, billing: runtime.billing });
  return runtime;
}

const groups = ["identity", "product", "isolation", "billing", "retry"] as const;
const labels = {
  identity: "로그인 방식·주체·개인 공간·청구 경로",
  product: "제품별 설정·인증 위치와 실행 제한",
  isolation: "관리 훅·플러그인·서버·부가 실행 격리",
  billing: "구독량·보유분·사용 크레딧·구매 및 차감",
  retry: "내부 재시도·무통지 재송신",
};

// 기존 공식 근거·자격 판단에 거부 사유만 더한다. 통과한 관측도 권한이나 정산 증거가 되지 않는다.
export function runtimeIssues(target: Target, input: unknown): Reason[] {
  const expected = syntheticRuntime(target);
  const row = record(input);
  const reasons: Reason[] = [];
  function reject(key: string, label: string, unknown = false) {
    reasons.push({ field: "runtime." + key, label, state: unknown ? "unknown" : "fail" });
  }
  if (!row || row.source !== expected.source || !matches(row.bound, target) ||
      Object.keys(row).some(key => !Object.hasOwn(expected, key))) {
    reject("origin", "합성 실행 조건의 출처·대상·판본 불일치", !row);
  }
  if (!row) return reasons;
  for (const group of groups) {
    const fields = data(row[group]);
    const required = expected[group];
    if (Object.keys(fields).some(key => !Object.hasOwn(required, key))) {
      reject(group + ".schema", "등록하지 않은 실행 조건");
    }
    for (const [key, value] of Object.entries(required)) {
      const actual = fields[key];
      // 목록에 남은 항목은 비활성 증거가 있을 때만 허용한다. 호출 여부는 별도 필드다.
      if (group === "isolation" && key === "plugin" && actual === "verified-disabled") continue;
      if (actual !== value) {
        reject(group + "." + key, labels[group], actual == null || actual === "unknown" || actual === "listed");
      }
    }
    if (group === "product" && target.provider === "claude" &&
        typeof fields.effectiveSettings === "string" && fields.effectiveSettings === fields.effectiveProfiles) {
      reject("product.alias", "두 전용 위치가 같은 설정 자료를 가리킴");
    }
  }
  return reasons;
}
