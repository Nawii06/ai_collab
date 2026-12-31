import type { Reason, Target } from "./policy.ts";
import { data, matches } from "./records.ts";
import { routeInfo, type ResearchRoute } from "./routes.ts";

// 대역에서만 쓰는 세부 집행 조건. 설정 화면·약관 요약·잔액이나 사후 경고로 대체할 수 없다.
const common = {
  permission: {
    personalAutomation: "개인 로컬 프로그램의 무인 조율 허용",
    nonCoding: "합성 예산 검산 업무 허용",
    structuredResult: "구조화 결과의 로컬 처리 허용",
  },
  enforcement: {
    serverOnly: "공급사 측 포함량 전용 집행",
    beforeFirst: "최초 요청 전 집행 상태 확인",
    noBalance: "보유·지급 크레딧 사용 금지",
    noPurchase: "신규 구매·자동 구매 금지",
    noNegative: "음수 잔액·후불 금지",
    concurrentStop: "동시 사용 중 한도 소진 시 강제 거절",
    noOtherPayer: "외부·조직 결제원 차단",
    noPaidRetry: "실행 중 유료 전환·내부 재시도 차단",
  },
  authentication: {
    identityLocked: "실행 대상 신원과 개인 공간 고정",
    expireStops: "만료·갱신 실패 시 종료",
    noStoredProfile: "저장된 다른 인증 전환 차단",
    noKeyOrHelper: "키·인증 도우미 사용 금지",
    noCloudOrGateway: "클라우드·게이트웨이 우회 금지",
    noTokenHandling: "앱의 토큰 취급 금지",
    noDirectApi: "앱의 모델 API 직접 호출 금지",
  },
};
const details = {
  "codex-cli": {
    isolatedIde: "IDE 공유 인증 변경 차단", execBinding: "조회 신원과 exec의 청구 주체 일치",
  },
  "codex-app-server": {
    existingLocal: "기존 로컬 앱 인증 적용", inferenceExtension: "상태 조회에서 추론으로 확장 허용",
    originalAuth: "기존 인증만 사용", localTransport: "로컬 전용 통신",
  },
  "claude-cli": {
    personalPrint: "본인 구독 인쇄 모드 사용", noThirdPartyDebit: "제3자 도구 예외 청구 없음",
    noFederation: "저장된 조직 프로필·연합 인증 차단", noBackground: "백그라운드 작업 금지",
  },
  "claude-sdk": {
    personalSdk: "본인 앱의 SDK 제어 허용", pinnedPair: "SDK와 원본 도구 결합 버전 검증",
    noThirdPartyDebit: "제3자 도구 예외 청구 없음", noFederation: "저장된 조직 프로필·연합 인증 차단",
    noProxy: "앱 로그인 제공·타인 요청 대행 금지", noBackground: "백그라운드 작업 금지",
  },
  siwc: {},
} satisfies Record<ResearchRoute, Record<string, string>>;

function groups(target: Target) {
  return { ...common, product: details[target.channel] };
}

type Proof = {
  source: string; bound: Target; issued: number; expires: number; state: string;
  checks: Record<string, boolean>;
};

function issuer(target: Target, kind: string) {
  return "synthetic/" + target.channel + "/" + kind + "/" + target.review;
}

// 1~100은 합성 시계의 시험 구간이다. 실제 자격 증거를 생성하거나 기록하지 않는다.
export function syntheticResearch(target: Target) {
  const proofs: Record<string, Proof> = {};
  if (target.channel === "siwc") return proofs;
  for (const [kind, fields] of Object.entries(groups(target))) {
    proofs[kind] = {
      source: issuer(target, kind), bound: target, issued: 1, expires: 100, state: "pass",
      checks: Object.fromEntries(Object.keys(fields).map(key => [key, true])),
    };
  }
  return proofs;
}

export function assessResearch(target: Target, value: unknown, now: number, pinned?: readonly number[]) {
  const reasons: Reason[] = [];
  const times: number[] = [];
  function reject(field: string, label: string, missing = false) {
    reasons.push({ field: "research." + field, state: missing ? "unknown" : "fail", label });
  }
  const route = routeInfo(target.channel);
  if (target.channel === "siwc") {
    reject("excluded", "SIWC는 정책 검토 전용 · 토큰 취급과 직접 모델 API 차단");
    return { reasons, times };
  }
  if (target.provider !== route.provider || target.review !== route.revision ||
      target.channelVersion !== route.simulationVersion) {
    reject("route", "공급사·제품·검토 버전 불일치");
  }
  const proofs = data(value);
  const expected = groups(target);
  if (Object.keys(proofs).some(key => !Object.hasOwn(expected, key))) reject("schema", "미등록 근거 묶음");
  for (const [kind, fields] of Object.entries(expected)) {
    const proof = data(proofs[kind]);
    const { issued, expires, checks } = proof;
    if (!matches(proof, { source: issuer(target, kind), bound: proof.bound, issued, expires, checks, state: "pass" }) ||
        !matches(proof.bound, target)) {
      reject(kind, "경로별 증거 출처·시험 대상·허용 범위 확인 필요",
        proof.source == null || proof.state == null || proof.state === "unknown");
    }
    if (!Number.isSafeInteger(now) || typeof issued !== "number" || !Number.isSafeInteger(issued) ||
        typeof expires !== "number" || !Number.isSafeInteger(expires) ||
        issued < 1 || issued > now || expires <= now || expires > 100) {
      reject(kind + ".time", "근거의 유효기간 누락·오류·만료", issued == null || expires == null);
      times.push(0, 0);
    } else {
      if (pinned && (issued !== pinned[times.length] || expires !== pinned[times.length + 1])) {
        reject(kind + ".changed", "진행 중 증거 기간 변경");
      }
      times.push(issued, expires);
    }
    const facts = data(checks);
    if (Object.keys(facts).some(key => !Object.hasOwn(fields, key))) reject(kind + ".schema", "미등록 집행 조건");
    for (const [key, label] of Object.entries(fields)) {
      if (facts[key] !== true) reject(kind + "." + key, label, facts[key] == null || facts[key] === "unknown");
    }
  }
  return { reasons, times };
}
