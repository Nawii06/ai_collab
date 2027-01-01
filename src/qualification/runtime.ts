import type { Reason, Target } from "./policy.ts";
import { data, matches, record } from "./records.ts";

// 같은 번호를 쓴 다른 대역이라도 실행 조건과 청구 객체의 발행 원본은 공유하지 않는다.
const issued = new WeakMap<object, { target: Target; billing: object; identity: object; selection: object | undefined }>();
export function ownsBilling(target: Target, runtime: object, billing: object) {
  const entry = issued.get(runtime);
  return entry?.target === target && entry.billing === billing;
}

// 실제 도구의 출력 필드가 아니다. 로그인 표시와 별도로 실행 계층에서 선택한
// 인증원·청구 대상을 주입한다. SDK에서는 부모의 계정 요약으로 하위 실행을 대신하지 않는다.
function subscriptionSelection(target: Target) {
  const sdk = target.channel === "claude-sdk";
  return {
    source: "synthetic/claude-selection/1", channel: String(target.channel), version: String(target.channelVersion),
    credential: "claude.ai", credentialCount: 1, authSource: sdk ? "sdk-child/profile" : "cli-print/profile",
    apiKeySource: "none", subject: String(target.subject), profile: String(target.profile),
    workspace: String(target.workspace), payer: "subscription", payerSubject: String(target.subject),
    payerWorkspace: String(target.workspace), payerCount: 1,
    billingSource: sdk ? "sdk-child/included" : "cli-print/included",
  };
}

// 실제 위치나 설정값을 읽지 않는다. 요청한 위치와 최종 해석된 위치는 서로 다른 합성 관측이다.
export function syntheticRuntime(target: Target) {
  const claude = target.provider === "claude";
  const method = claude ? "claude.ai" : "chatgpt";
  const runtime = {
    source: "synthetic/runtime/1", bound: target,
    ...(claude ? { selection: subscriptionSelection(target) } : {}),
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
  issued.set(runtime, { target, billing: runtime.billing, identity: runtime.identity, selection: runtime.selection });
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

// 단독 시도의 검사 사본은 발행 당시 객체와의 동일성만 원본에서 대조한다.
// 모든 판정값은 해당 시점에 복제한 표본에서만 읽는다.
export type ObservationOrigin = { target: Target; originals: WeakMap<object, object> };

// 기존 공식 근거·자격 판단에 거부 사유만 더한다. 통과한 관측도 권한이나 정산 증거가 되지 않는다.
export function runtimeIssues(target: Target, input: unknown, requestTarget: unknown, origin?: ObservationOrigin): Reason[] {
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
  if (expected.selection) {
    const selected = record(row.selection);
    if (!selected) {
      reject("selection", "실행 시 선택된 인증원·결제원 자료 미확인", true);
      return reasons;
    }
    const required = expected.selection;
    if (Object.keys(selected).some(k => !Object.hasOwn(required, k))) {
      reject("selection.schema", "등록하지 않은 인증·결제 선택 필드");
    }
    for (const [key, value] of Object.entries(required)) {
      const actual = selected[key];
      if (actual === value) continue;
      const label = key === "billingSource" || key.startsWith("payer") ? "실제 선택된 개인 구독 결제원" :
        key === "profile" || key === "subject" || key === "workspace" ? "실행 신원·프로필·개인 공간" :
        "실행 인증원·출처·경로";
      reject("selection." + key, label, actual == null || actual === "" || actual === "unknown");
    }
    const original = (item: unknown) => origin?.originals.get(item as object) ?? item as object;
    const owner = origin?.target ?? target;
    const issuedHere = issued.get(original(input));
    if (issuedHere?.target !== owner || original(requestTarget) !== owner || original(row.bound) !== owner ||
        issuedHere.selection !== original(row.selection) || issuedHere.identity !== original(row.identity) ||
        issuedHere.billing !== original(row.billing)) {
      reject("selection.origin", "다른 실행 또는 다른 표본의 인증·결제 선택 근거");
    }
  }
  return reasons;
}
