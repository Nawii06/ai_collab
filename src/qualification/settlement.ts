import { paid } from "./billing.ts";
import type { Target } from "./policy.ts";
import { record } from "./records.ts";
import { createUsageHistory } from "./usage-history.ts";

// 시험용 발행 대역의 입력이다. 실행자는 이 목록이나 임의의 정산 자료를 원장에 직접 제출할 수 없다.
type Charge = typeof paid[number];
type Delivery = {
  revision: number; replaces: number; state: "pending" | "settled"; charge: Charge | null;
  attempt?: number; channel?: string; version?: string; instance?: "other" | "unknown";
};
export type SettlementFixture = {
  pending: boolean; deliveries: readonly Delivery[];
  // 1번은 사전, 2번은 종료 직후, 그 뒤는 영수증과 같은 순서의 합성 관측이다.
  history?: readonly unknown[];
};
type Account = "unchanged" | "usage" | "drop" | "prior-window" | "unverified";
type Receipt = Pick<Delivery, "revision" | "replaces" | "state" | "charge"> & {
  attribution: "bound" | "foreign" | "unknown"; account: Account;
};
export type Schedule = Readonly<{
  source: "synthetic/settlement/1"; instance: string; version: string;
  pending: boolean; uncertain: boolean; immediate: Account; deliveries: readonly Readonly<Receipt>[];
}>;
export type Anchor = { route: Target["channel"]; attempt: number; generation: number; schedule: Schedule };
type Mark = "PASS" | "BLOCKED" | "FAIL";

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error("합성 정산 자료의 형식 또는 연결이 올바르지 않습니다.");
}
function integer(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}
function receipt(input: unknown) {
  const r = record(input);
  requireValid(r && integer(r.revision) && r.revision > 0 && integer(r.replaces) &&
    (r.state === "pending" || r.state === "settled") &&
    (r.charge === null || paid.some(k => k === r.charge)));
  return { revision: r.revision, replaces: r.replaces, state: r.state, charge: r.charge as Charge | null } as const;
}
function accountRisk(value: Account) {
  return value !== "unchanged" && value !== "usage";
}

// 주어진 합성 표본을 그대로 계정 이력 대조기에 보낸다. 빈 배열·중간 누락은 보충하지 않는다.
// 별도 이력 없이 영수증만 시험하는 대조군은 잔액 0의 고정 계정으로 둔다.
export function stageSettlement(target: Target, input: SettlementFixture): Schedule {
  const config = record(input);
  requireValid(config && target.channel !== "siwc" && typeof config.pending === "boolean" &&
    Object.keys(config).every(k => ["pending", "deliveries", "history"].includes(k)));
  const list = config.deliveries;
  requireValid(Array.isArray(list) && list.length <= 64);
  const history = config.history;
  if (Object.hasOwn(config, "history")) requireValid(Array.isArray(history) && history.length <= list.length + 2);
  const monitor = createUsageHistory(target.channel, target.attempt);
  function reading(sequence: number): Account {
    const sample = history === undefined ? { source: "synthetic/account-history/1", channel: target.channel,
      attempt: target.attempt, sequence, at: sequence, window: 1, postedWindow: null, basis: "remaining",
      percent: 80, unit: "credit", balance: "0", autoReload: false } :
      Object.getOwnPropertyDescriptor(history, sequence - 1)?.value;
    const before = monitor.snapshot();
    const result = monitor.receive(sample);
    if (result.priorWindowDrops > before.priorWindowDrops) return "prior-window";
    if (result.balanceDrops > before.balanceDrops) return "drop";
    if (result.state !== "observing") return "unverified";
    return result.quotaDrops > before.quotaDrops ? "usage" : "unchanged";
  }
  requireValid(!accountRisk(reading(1)));
  const immediate = reading(2);
  const deliveries: Receipt[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = record(Object.getOwnPropertyDescriptor(list, i)?.value);
    requireValid(item && Object.keys(item).every(k => ["revision", "replaces", "state", "charge",
      "attempt", "channel", "version", "instance"].includes(k)));
    const fields = receipt(item);
    const foreign = (Object.hasOwn(item, "attempt") && item.attempt !== target.attempt) ||
      (Object.hasOwn(item, "channel") && item.channel !== target.channel) ||
      (Object.hasOwn(item, "version") && item.version !== target.channelVersion);
    const attribution = Object.hasOwn(item, "instance") && item.instance !== "other" ? "unknown" :
      foreign || item.instance === "other" ? "foreign" : "bound";
    deliveries.push(Object.freeze({ ...fields, attribution, account: reading(i + 3) }));
  }
  return Object.freeze({ source: "synthetic/settlement/1", instance: crypto.randomUUID(),
    version: target.channelVersion, pending: config.pending || accountRisk(immediate), uncertain: false, immediate,
    deliveries: Object.freeze(deliveries) });
}

// 복구 시 정규 형식과 발급 당시의 경로·시도·세대·판본을 다시 확인한다.
export function readAnchor(value: unknown, target: Target, generation: number): Anchor {
  const row = record(value);
  const plan = record(row?.schedule);
  requireValid(row && plan && row.route === target.channel && row.attempt === target.attempt &&
    integer(row.generation) && row.generation > 0 && row.generation <= generation &&
    plan.source === "synthetic/settlement/1" && plan.version === target.channelVersion &&
    typeof plan.instance === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(plan.instance) &&
    typeof plan.pending === "boolean" && typeof plan.uncertain === "boolean" &&
    Array.isArray(plan.deliveries) && plan.deliveries.length <= 64);
  function account(input: unknown): Account {
    requireValid(input === "unchanged" || input === "usage" || input === "drop" ||
      input === "prior-window" || input === "unverified");
    return input;
  }
  const immediate = account(plan.immediate);
  requireValid(plan.pending || !accountRisk(immediate));
  const deliveries = plan.deliveries.map((item: unknown): Receipt => {
    const r = record(item);
    requireValid(r && (r.attribution === "bound" || r.attribution === "foreign" || r.attribution === "unknown"));
    return { ...receipt(r), attribution: r.attribution, account: account(r.account) };
  });
  return { route: target.channel, attempt: target.attempt, generation: row.generation,
    schedule: { source: plan.source, instance: plan.instance, version: plan.version,
      pending: plan.pending, uncertain: plan.uncertain, immediate, deliveries } };
}

// 매번 발급 원본에서 도착한 부분만 재현한다. 같은 영수증의 재전달은 회계 효과가 없다.
// 원본 시도나 기존 성공 확정권은 이 함수에서 변경할 수 없다.
export function settlementAt(anchor: Anchor, original: Mark, count: number) {
  const { route, attempt, generation, schedule } = anchor;
  requireValid(integer(count) && count <= schedule.deliveries.length);
  const applied = new Map<number, Receipt>();
  let billing = original, conflict = false, uncertain = schedule.uncertain || accountRisk(schedule.immediate);
  const events = schedule.deliveries.slice(0, count).map(row => {
    const prior = applied.get(row.revision);
    const bound = row.attribution === "bound";
    const duplicate = bound && !!prior && prior.replaces === row.replaces &&
      prior.state === row.state && prior.charge === row.charge;
    const invalid = bound && !duplicate &&
      (row.revision !== applied.size + 1 || row.replaces !== applied.size);
    conflict ||= invalid;
    uncertain ||= !bound || accountRisk(row.account);
    if (bound && !conflict && !duplicate) applied.set(row.revision, row);
    if (bound && row.charge !== null) billing = "FAIL";
    if (billing !== "FAIL") {
      if (conflict || uncertain) billing = "BLOCKED";
      else if (!duplicate) billing = row.state === "settled" ? "PASS" : "BLOCKED";
    }
    return { ...row, duplicate, conflict, billing };
  });
  const remaining = schedule.deliveries.length - count;
  const freeze = billing === "FAIL" ? "FAIL" : remaining || conflict || billing !== "PASS" ? "BLOCKED" : null;
  return { route, attempt, generation, original, immediate: schedule.immediate, billing,
    uncertain, conflict, remaining, events, freeze } as const;
}
