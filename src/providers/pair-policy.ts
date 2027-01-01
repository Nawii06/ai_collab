import type { Provider } from "../core/contracts.ts";
import type { SyntheticEvidence } from "./local-policy.ts";
import { assessEvidence, memoryEvidence, mockIdentity } from "./mock-policy.ts";
import {
  comparisonSubject, createComparisonProtocol, createNoticeProtocol, createProtocol,
  type ComparisonReceipt, type NoticeAnswer,
} from "./mock-protocol.ts";
import { matches, record, type Row } from "./mock-records.ts";
export { sampleNoticeEvents } from "./mock-protocol.ts";

export type PairScope = Readonly<{
  projectId: string; taskId: string; revision: number; subject: string;
  writer: Provider; reviewer: Provider; workflow: string; maxAttempts: number; assignment: string; fields: string;
  document?: string;
}>;
export type PairRisk = "expired" | "quota" | "cost" | "identity" | "isolation" | "approval";

const risks = {
  expired: { session: "expired" }, quota: { quota: "exhausted" }, cost: { debit: "unknown" },
  identity: { identity: "changed" }, isolation: { isolation: "loaded" }, approval: { scope: "outside" },
} as const satisfies Record<PairRisk, SyntheticEvidence>;
export const durationMs = 5 * 60 * 1000;

function validScope(scope: PairScope) {
  const budget = scope.subject === "budget" || scope.subject === "budgetB";
  const parallel = scope.workflow === "parallel";
  const document = Object.hasOwn(scope, "document");
  return Object.keys(scope).length === (document ? 11 : 10) && (scope.projectId === "project-a" || scope.projectId === "project-b") &&
    typeof scope.taskId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(scope.taskId) &&
    Number.isSafeInteger(scope.revision) && scope.revision > 0 &&
    (document
      ? typeof scope.subject === "string" && comparisonSubject(scope.document) === scope.subject &&
        scope.fields === "binding,clause,from,to,before,after,basis"
      : (budget || scope.subject === "notice" || scope.subject === "uncertain") &&
        scope.fields === (budget ? "eligible,amount,basis" : "priority,deadline,basis")) &&
    (scope.writer === "codex" && scope.reviewer === "claude" || scope.writer === "claude" && scope.reviewer === "codex") &&
    (scope.assignment === "auto" || scope.assignment === "manual") &&
    (parallel || scope.workflow === "cross" || scope.workflow === "consensus") &&
    (parallel ? scope.maxAttempts === 2 : scope.maxAttempts === 4 || scope.maxAttempts === 6);
}

// 모의 작업에 한해 최초 허용 범위와 단조 시계 기준 5분을 고정한다. 복구 시 재사용하지 않는다.
export function pairPolicy(provider: Provider, scope: PairScope) {
  const original = record(scope) as PairScope | null;
  let revoked = !original || !validScope(original) || (provider !== "codex" && provider !== "claude");
  const target = Object.freeze({
    ...original, inputVersion: original?.subject, ...mockIdentity(provider), policy: "v1.2/08",
    role: original?.writer === provider ? "writer" : "reviewer", reshare: original?.workflow !== "parallel",
  });
  let issued: number | undefined;
  let last = 0;
  let pinned: readonly number[] | undefined;
  return {
    check(current: PairScope, now: number, risk?: PairRisk): boolean {
      if (revoked || !original || !matches(current, original) || !Number.isFinite(now) || now < last ||
          now > Number.MAX_SAFE_INTEGER ||
          (risk !== undefined && (typeof risk !== "string" || !Object.hasOwn(risks, risk)))) {
        revoked = true;
        return false;
      }
      last = now;
      issued ??= now;
      const tick = Math.floor(now - issued);
      const evidence = memoryEvidence(target, 0, durationMs);
      if (risk) evidence.facts = { ...evidence.facts, ...risks[risk] };
      const result = assessEvidence(target, evidence, tick, pinned);
      pinned ??= result.times;
      revoked = result.reasons.length !== 0;
      return !revoked;
    },
  };
}

// 04 스트림을 거친 수치와 07 정규화 사건의 독립된 성공 말단을 대조한다. 업무 검산은 조율기가 담당한다.
export function confirmedPairAnswer(provider: Provider, attempt: number,
  answer: { people: number; amount: number; cancelled: number }, events: unknown,
  inspect?: (event: unknown) => void): boolean {
  const expected = record(answer, 3);
  if (!expected || Object.keys(expected).length !== 3 || typeof expected.people !== "number" ||
      typeof expected.amount !== "number" || typeof expected.cancelled !== "number") return false;
  return confirmed(createProtocol(provider, attempt), expected, events, inspect);
}

export function confirmedNoticeAnswer(provider: Provider, attempt: number, answer: NoticeAnswer,
  events: unknown, inspect?: (event: unknown) => void): boolean {
  const expected = record(answer, 3);
  return !!expected && confirmed(createNoticeProtocol(provider, attempt, answer), expected, events, inspect);
}

export function confirmedComparisonAnswer(provider: Provider, attempt: number, issued: ComparisonReceipt,
  events: unknown): boolean {
  const expected = record(issued, 3);
  return !!expected && confirmed(createComparisonProtocol(provider, attempt, issued), expected, events);
}

function confirmed(protocol: ReturnType<typeof createProtocol | typeof createNoticeProtocol | typeof createComparisonProtocol>, expected: Row,
  stream: unknown, inspect?: (event: unknown) => void): boolean {
  // 짧게 끊긴 응답도 도착한 신호를 먼저 확인한다. 성공은 말단 사건까지 검증해야 한다.
  if (!Array.isArray(stream) || !stream.length || stream.length > 128 ||
      Reflect.ownKeys(stream).length !== stream.length + 1) return false;
  // 임의 반복자·희소 배열·접근자가 정상 사건을 대신하지 못한다.
  for (let i = 0; i < stream.length; i++) {
    const item = Object.getOwnPropertyDescriptor(stream, i);
    if (!item?.enumerable || !Object.hasOwn(item, "value")) return false;
    // 한 사건의 위험 분류와 필드·시도·순서 검사를 마친 뒤에만 다음 사건을 읽는다.
    inspect?.(item.value);
    protocol.push(item.value);
    if (protocol.snapshot().stop !== null) return false;
  }
  const result = protocol.snapshot();
  return stream.length >= 3 && result.stop === null && result.response === "PASS" && result.terminal === "PASS" &&
    matches(result.answer, expected);
}
