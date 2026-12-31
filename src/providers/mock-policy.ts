import type { Provider } from "../core/contracts.ts";
import { localPolicy, type SyntheticEvidence } from "./local-policy.ts";
import { data, matches, type Row } from "./mock-records.ts";

// 07 단독 시험과 08 모의 조율이 공유하는 폐쇄형 대역이다. 외부 실행 권한을 반환하지 않는다.
export function mockIdentity(provider: Provider) {
  const codex = provider === "codex";
  return {
    provider, build: "memory/1",
    route: codex ? "codex-exec" : "claude-print", protocol: codex ? "oa-synthetic/1" : "ac-synthetic/1",
    version: codex ? "codex-test/1" : "claude-test/1", model: codex ? "model-A" : "model-B",
    alias: codex ? "A" : "B", subject: codex ? "subject-A" : "subject-B",
    workspace: "personal", profile: codex ? "profile-A" : "profile-B",
  } as const;
}

type Identity = ReturnType<typeof mockIdentity>;
type Binding = Omit<Identity, "route" | "protocol"> & {
  readonly route: Identity["route"] | "codex-app-server" | "claude-sdk" | "siwc";
  readonly protocol: Identity["protocol"] | "memory/exec-json/1" | "memory/server-notice/1" |
    "memory/print-stream/1" | "memory/sdk-message/1" | "policy-only";
  readonly policy: string;
};
export type Reason = Readonly<{ field: string; state: "fail" | "unknown"; label: string }>;

const common = {
  destination: "공식 단일 공급자와 전송처 고정",
  noOtherAuth: "키·인증 도우미·클라우드·대체 토큰 배제",
  noOrganization: "조직·후불 청구 배제",
  noPaidMode: "유료 기능·추가 구매 차단",
  noModelSwitch: "모델 대체 금지",
  canReconcile: "사용량·비용 반영 대조 가능",
  nativeBinary: "원본 실행 파일·출처 검증",
  exactArgs: "고정 인수와 빈 인수 보존",
  privateRoot: "작업 영역 밖 읽기·쓰기 차단",
  approvedNetwork: "추가 통신 차단",
  noHooks: "관리·사용자 훅 차단",
  noServers: "MCP·커넥터·아티팩트 서버 차단",
  noInstructions: "외부 지침 차단",
  noPlugins: "플러그인 격리",
  noAgents: "하위 에이전트 차단",
  treeStop: "자식 작업까지 정리 가능",
  explicitGrant: "단일 작업·수신자·필드별 사용 승인",
};
const specific = {
  codex: { readOnly: "읽기 전용 정책 고정", noAutoReview: "자동 승인·심사 전환 차단" },
  claude: { noFastMode: "빠른 모드 차단", noConsole: "만료 시 Console 인증 배제" },
};
export const sources = Object.freeze({
  use: "test-policy", identity: "test-identity", cost: "test-billing",
  isolation: "test-runtime", approval: "test-grant",
} as const);

export function controlsFor(provider: Provider) {
  return { ...common, ...specific[provider] };
}

export function memoryEvidence<T extends Binding>(target: T, issued: number, expires: number) {
  const facts: SyntheticEvidence = {
    alias: target.alias, approvedAlias: target.alias, identity: "matched", session: "valid",
    installed: "installed", path: "trusted", use: "permitted", plan: "included", quota: "available",
    hardStop: "enforced", autoReload: "off", debit: "blocked", otherBilling: "blocked",
    fallback: "blocked", isolation: "isolated", scope: "approved",
    ...target.provider === "codex" ? { method: "chatgpt", balance: "none" } : { method: "claude.ai", usageCredits: "off" },
  };
  const proofs = Object.fromEntries(Object.entries(sources).map(([kind, source]) => [
    kind, { source, bound: target, version: target.policy, issued, expires, state: "pass" },
  ]));
  const controls = Object.fromEntries(Object.keys(controlsFor(target.provider)).map(k => [k, true]));
  return { source: "synthetic", bound: target, facts, proofs, controls };
}

// 출처, 버전과 대상이 같아도 진행 중 갱신한 증거로 처음 승인을 연장하지 않는다.
export function assessEvidence(target: Binding, value: unknown, now: number, pinned?: readonly number[]) {
  const reasons: Reason[] = [];
  const times: number[] = [];
  function reject(field: string, label: string, missing = false) {
    reasons.push({ field, state: missing ? "unknown" : "fail", label });
  }
  function known(row: Row, keys: string[]) {
    if (Object.keys(row).some(k => !keys.includes(k))) reject("schema", "미등록 근거 필드");
  }
  const evidence = data(value);
  known(evidence, ["source", "bound", "facts", "proofs", "controls"]);
  if (evidence.source !== "synthetic") reject("source", "합성 근거 출처 불일치", evidence.source == null);
  // 승인 후 요청과 근거를 함께 바꿔도 독립적으로 고정한 원래 대상과 대조한다.
  if (!matches(evidence.bound, target)) reject("binding", "증거의 신원·빌드·작업 결속 불일치", !evidence.bound);
  const proofs = data(evidence.proofs);
  known(proofs, Object.keys(sources));
  for (const [kind, source] of Object.entries(sources)) {
    const proof = data(proofs[kind]);
    const { issued, expires } = proof;
    const key = "proof." + kind;
    known(proof, ["source", "bound", "issued", "expires", "version", "state"]);
    if (proof.source !== source || proof.version !== target.policy || proof.state !== "pass" ||
        !matches(proof.bound, target)) {
      reject(key, "출처·정책 버전·입증 상태 확인 필요", !proof.source || !proof.version || !proof.state || proof.state === "unknown");
    }
    if (!Number.isSafeInteger(now) || typeof issued !== "number" || typeof expires !== "number" ||
        !Number.isSafeInteger(issued) || !Number.isSafeInteger(expires) || issued < 0 || issued > now || expires <= now) {
      reject(key + ".time", "확인 시각·유효기간 오류 또는 만료", issued == null || expires == null);
      times.push(0, 0);
    } else {
      if (pinned && (issued !== pinned[times.length] || expires !== pinned[times.length + 1])) {
        reject(key + ".changed", "근거 갱신으로 기존 승인 무효");
      }
      times.push(issued, expires);
    }
  }

  const facts = data(evidence.facts);
  const { checks } = localPolicy(target.provider, facts as SyntheticEvidence);
  known(facts, [...checks.map(c => c.field), "approvedAlias"]);
  for (const { field, state, label } of checks) {
    if (state !== "pass") reasons.push({ field, state, label });
  }
  if (facts.alias !== target.alias && facts.alias != null && facts.alias === facts.approvedAlias) {
    reject("subject", "고정한 계정과 승인 대상 불일치");
  }
  const controls = data(evidence.controls);
  const expected = controlsFor(target.provider);
  known(controls, Object.keys(expected));
  for (const [field, label] of Object.entries(expected)) {
    const value = controls[field];
    if (value !== true) reject(field, label, value !== false);
  }
  return { reasons, times };
}
