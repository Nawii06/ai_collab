import type { Target } from "./policy.ts";
import type { Execution } from "./protocol.ts";
import { data, matches, type Row } from "./records.ts";
import { issuedReading } from "./memory.ts";

// 동일 관찰 구간의 누적 사용·소비·구매 건수. 잔액 순변동으로 비용을 추론하지 않는다.
export const paid = Object.freeze(["debit", "purchase", "reload", "overage", "paidFeature", "organization", "other"] as const);
const counters = ["included", ...paid] as const;
const fields = new Set(["target", "at", "attributable", "settled", "ticket", "reading", "receipt", ...counters]);
export type Stage = "before" | "immediate" | "final";
export type Ticket = Readonly<{ target: Target; stage: Stage; binding: Execution; request: symbol }>;
export type Meter = { [K in typeof counters[number]]: number } & {
  target: Target; at: number; attributable: boolean; settled: boolean; ticket: Ticket; reading: number;
  receipt: symbol | null;
};

function complete(sample: Row) {
  return Object.keys(sample).every(k => fields.has(k)) && typeof sample.settled === "boolean" &&
    valid(sample.reading) && sample.reading > 0 && counters.every(k => valid(sample[k]));
}

// 발행 직후 원본과 모든 필드를 교차 검사한다. 변형된 측정도 차감 징후는 보존하되
// 승인된 표본으로 다시 사용할 수 없게 한다. 정산 도중에는 외부 객체를 다시 읽지 않는다.
const observations = new WeakMap<Ticket, Readonly<Meter>>();
export function captureMeter(value: unknown, ticket: Ticket) {
  const original = issuedReading(ticket, value);
  const sample = data(value);
  if (!original || !matches(sample, original) || observations.has(ticket)) return { ...sample, ticket: null };
  observations.set(ticket, original);
  return original;
}

// 매 조회 직전에 발급하는 메모리 전용 대조표다. 이전 단계나 다른 실행의 복사본은 인정하지 않는다.
export function baseline(target: Target, value: unknown, now: number, ticket: Ticket): Meter | null {
  const sample = data(captureMeter(value, ticket));
  if (ticket.target !== target || ticket.stage !== "before" || sample.ticket !== ticket || sample.receipt !== null ||
      !matches(sample.target, target) || sample.at !== now || !Number.isSafeInteger(now) ||
      sample.attributable !== true || sample.settled !== true || !complete(sample)) return null;
  const before = Object.freeze({ ...sample, target }) as Meter;
  observations.set(ticket, before);
  return before;
}

function valid(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export type FollowUp = { ticket: Ticket; after: number; observed: number; sample: unknown };

export function reconcile(before: Meter, immediate: FollowUp, final: FollowUp, receipt: symbol | undefined) {
  const end = data(final.sample);
  let previous = before;
  let unknown = observations.get(before.ticket) !== before;
  const violations = new Set<typeof paid[number]>();
  for (const [stage, observation] of [["immediate", immediate], ["final", final]] as const) {
    const { ticket, after, observed } = observation;
    const item = data(observation.sample);
    if (!matches(item.target, before.target) || item.attributable !== true) {
      unknown = true;
      continue;
    }
    for (const key of paid) {
      const count = item[key];
      if (valid(count) && count > before[key]) violations.add(key);
    }
    // 차감 신호를 먼저 보존한다. 포함량 수치가 같더라도 별개의 관측과 최종 확정이 필요하다.
    if (observations.get(ticket) !== observation.sample || typeof receipt !== "symbol" || item.receipt !== receipt ||
        ticket.binding !== before.ticket.binding || ticket.request !== before.ticket.request ||
        ticket.stage !== stage || ticket.target !== before.target || item.ticket !== ticket ||
        !valid(after) || !valid(observed) || !valid(item.at) || item.at <= after || item.at > observed ||
        item.at <= previous.at || !valid(item.reading) || item.reading <= previous.reading ||
        !complete(item) || counters.some(key => (item[key] as number) < previous[key])) unknown = true;
    else previous = item as Meter;
  }
  const pending = unknown || end.settled !== true;
  return {
    status: violations.size ? "FAIL" : pending ? "BLOCKED" : "PASS",
    violations: [...violations],
    included: pending ? null : previous.included - before.included,
  } as const;
}
