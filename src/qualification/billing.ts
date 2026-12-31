import type { Target } from "./policy.ts";
import { data, matches, type Row } from "./records.ts";

// 동일 관찰 구간의 누적 사용·소비·구매 건수. 잔액 순변동으로 비용을 추론하지 않는다.
export const paid = Object.freeze(["debit", "purchase", "reload", "overage", "paidFeature", "organization", "other"] as const);
const counters = ["included", ...paid] as const;
const fields = new Set(["target", "at", "attributable", "settled", ...counters]);
export type Meter = { [K in typeof counters[number]]: number } & {
  target: Target; at: number; attributable: boolean; settled: boolean;
};

function complete(sample: Row) {
  return Object.keys(sample).every(k => fields.has(k)) && typeof sample.settled === "boolean" &&
    counters.every(k => valid(sample[k]));
}

export function baseline(target: Target, value: unknown, now: number): Meter | null {
  const sample = data(value);
  if (!matches(sample.target, target) || sample.at !== now || !Number.isSafeInteger(now) ||
      sample.attributable !== true || sample.settled !== true || !complete(sample)) return null;
  // 대역이 나중에 같은 객체를 수정하더라도 시작 시 수치는 보존한다.
  return { ...sample, target } as Meter;
}

function valid(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function reconcile(before: Meter, immediate: unknown, final: unknown) {
  const end = data(final);
  let previous = before;
  let unknown = false;
  const violations = new Set<typeof paid[number]>();
  for (const item of [data(immediate), end]) {
    if (!matches(item.target, before.target) || item.attributable !== true ||
        !valid(item.at) || item.at < previous.at) {
      unknown = true;
      continue;
    }
    for (const key of paid) {
      const count = item[key];
      if (valid(count) && count > before[key]) violations.add(key);
    }
    if (!complete(item) || counters.some(key => (item[key] as number) < previous[key])) unknown = true;
    else previous = item as Meter;
  }
  const pending = unknown || end.settled !== true;
  return {
    status: violations.size ? "FAIL" : pending ? "BLOCKED" : "PASS",
    violations: [...violations],
    included: pending ? null : previous.included - before.included,
  } as const;
}
