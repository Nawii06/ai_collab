import { sampleA } from "../core/budget.ts";
import type { Provider } from "../core/contracts.ts";
import { assessEvidence, mockIdentity, type Reason } from "../providers/mock-policy.ts";
import { data, matches } from "./records.ts";
import { routeFor, routeInfo, type ResearchRoute } from "./routes.ts";
import { assessResearch } from "./research.ts";
import { formats } from "./protocol.ts";
import { runtimeIssues, type ObservationOrigin } from "./runtime.ts";

export { controlsFor, sources, type Reason } from "../providers/mock-policy.ts";

// T07-A 단독 시험용 고정 합성 범위. 버전·신원은 실제 설치본이나 계정을 뜻하지 않는다.
export function targetFor(provider: Provider, attempt: number, channel: ResearchRoute = routeFor(provider)) {
  if ((provider !== "codex" && provider !== "claude") || !Number.isSafeInteger(attempt) || attempt < 1) {
    throw new RangeError("잘못된 합성 시험 대상입니다.");
  }
  const candidate = routeInfo(channel);
  if (candidate.provider !== provider) throw new RangeError("공급사와 연구 경로가 다릅니다.");
  const identity = mockIdentity(provider);
  const route = channel === "codex-cli" || channel === "claude-cli" ? identity.route : channel;
  return Object.freeze({
    ...identity, route, channel, protocol: channel === "siwc" ? "policy-only" : formats[channel],
    channelVersion: candidate.simulationVersion, review: candidate.revision,
    attempt, projectId: "P07", taskId: "T07-A", revision: 1, inputVersion: "budget-A/1",
    role: "calculator", recipient: provider, fields: "applicants,cancelled,unitPrice",
    maxAttempts: 1, reshare: false, policy: "v1.2/07",
  } as const);
}

export type Target = ReturnType<typeof targetFor>;

// 단독 시험의 입력은 합성 예산 A로 계속 한정한다.
export function assess(target: Target, observation: unknown, now: number, pinned?: readonly number[],
  origin?: ObservationOrigin) {
  const observed = data(observation);
  const request = data(observed.request);
  const { reasons, times } = assessEvidence(target, observed.evidence, now, pinned);
  const scope: Reason[] = [];
  if (Object.keys(observed).some(k => k !== "request" && k !== "evidence" && k !== "research" && k !== "runtime")) {
    scope.push({ field: "schema", state: "fail", label: "미등록 근거 필드" });
  }
  if (!matches(request.target, target)) {
    scope.push({ field: "target", state: request.target ? "fail" : "unknown", label: "요청 대상·범위·버전 변경" });
  }
  if (!matches(request.input, sampleA) || Object.keys(request).length !== 2) {
    scope.push({ field: "input", state: request.input ? "fail" : "unknown", label: "합성 예산 A의 승인된 세 필드만 허용" });
  }
  const study = assessResearch(target, observed.research, now, pinned?.slice(times.length));
  return { reasons: [...scope, ...reasons, ...study.reasons, ...runtimeIssues(target, observed.runtime, request.target, origin)],
    times: [...times, ...study.times] };
}

// 대역 PASS로 갱신할 수 없는 별개 행. 실계정이나 실행기를 받는 매개변수가 없다.
export function actualQualification(provider: Provider) {
  return {
    provider, source: "unverified", status: "BLOCKED", singleTrial: "NOT_RUN",
    missing: ["공식 사용 허용", "구독 신원", "포함량 전용·대체 결제 차단", "실행 격리", "시험 승인", "비용 대조"],
  } as const;
}
