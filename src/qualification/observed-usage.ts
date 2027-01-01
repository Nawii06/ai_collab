import { data, matches, type Row } from "./records.ts";

// 공개 필드의 합성 부분집합이다. 계정 관측은 Meter나 실행 영수증을 만들지 않는다.
export type UsageRisk = "missing_limits" | "no_rows" | "empty_limits" | "invalid_limits" |
  "inconsistent" | "expired" | "exhausted" | "missing_credits" | "invalid_credits" |
  "credit_risk" | "period_spend" | "unknown_cap" | "invalid_report" | "quota_warning";
export type Windows = { session: number; week: number; sessionEnd: number; weekEnd: number };
export type Usage = Windows | UsageRisk;
const fiveHours = 300;
const week = 7 * 24 * 60;

function percent(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}
function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function codexWindow(input: unknown, minutes: number, at: number) {
  const { usedPercent, resetsAt } = data(input);
  if (!matches(input, { usedPercent, windowDurationMins: minutes, resetsAt }) ||
      !percent(usedPercent) || !count(resetsAt) || !count(resetsAt * 1000)) return "invalid_limits";
  if (usedPercent === 100) return "exhausted";
  const end = resetsAt * 1000;
  if (end <= at) return "expired";
  if (end > at + minutes * 60_000) return "invalid_limits";
  return { used: usedPercent, end };
}

// 합성 조회는 두 시간창과 두 보기를 모두 요구한다. 통지는 해당 한도 한 벌만 싣는다.
function codexView(input: unknown, at: number): Usage {
  const row = data(input);
  const { primary, secondary, credits, rateLimitReachedType } = row;
  if (!primary || !secondary) return "missing_limits";
  if (!credits) return "missing_credits";
  const balance = data(credits);
  if (balance.hasCredits === true || balance.unlimited === true) return "credit_risk";
  if (!matches(balance, { hasCredits: false, unlimited: false, balance: balance.balance })) return "invalid_credits";
  const amount = balance.balance;
  if (typeof amount !== "string" || !/^\d{1,12}(?:\.\d{1,8})?$/.test(amount)) return "invalid_credits";
  if (/[1-9]/.test(amount)) return "credit_risk";
  if (!matches(row, { limitId: "codex", primary, secondary, credits, rateLimitReachedType })) return "invalid_limits";
  if (rateLimitReachedType !== null) return typeof rateLimitReachedType === "string" ? "exhausted" : "invalid_limits";
  const a = codexWindow(primary, fiveHours, at);
  const b = codexWindow(secondary, week, at);
  if (typeof a === "string") return a;
  if (typeof b === "string") return b;
  return { session: a.used, week: b.used, sessionEnd: a.end, weekEnd: b.end };
}

export function codexLimits(result: Row, at: number, query: boolean): Usage {
  const { rateLimits, rateLimitsByLimitId } = result;
  if (!rateLimits || (query && !rateLimitsByLimitId)) return "missing_limits";
  if (!matches(result, query ? { rateLimits, rateLimitsByLimitId } : { rateLimits })) return "invalid_limits";
  const first = codexView(rateLimits, at);
  if (typeof first === "string") return first;
  if (query) {
    const byId = data(rateLimitsByLimitId);
    if (!matches(byId, { codex: byId.codex })) return "missing_limits";
    const second = codexView(byId.codex, at);
    if (typeof second === "string") return second;
    if (!matches(first, second)) return "inconsistent";
  }
  return first;
}

// 세션 추정 비용과 청구 기간 사용액은 별도 값이다. 양수 기간 사용액을 해당 시도에 귀속하지 않는다.
function extraUsage(input: unknown): UsageRisk | null {
  if (input == null) return "missing_credits";
  const row = data(input);
  const { monthly_limit, used_credits } = row;
  if (row.is_enabled === true) return "credit_risk";
  if (!matches(row, { is_enabled: false, monthly_limit, used_credits, currency: "USD" }) ||
      !count(used_credits)) return "invalid_credits";
  if (monthly_limit === null) return "unknown_cap";
  if (!count(monthly_limit)) return "invalid_credits";
  if (used_credits > monthly_limit) return "inconsistent";
  return used_credits > 0 ? "period_spend" : null;
}

export function sdkUsage(input: unknown, at: number): Usage {
  const report = data(input);
  const { session, rate_limits } = report;
  const cost = data(session).total_cost_usd;
  if (!matches(session, { total_cost_usd: cost }) || typeof cost !== "number" ||
      !Number.isFinite(cost) || cost < 0) return "invalid_report";
  if (rate_limits == null) return "missing_limits";
  if (!matches(report, { session, rate_limits })) return "invalid_report";
  const rates = data(rate_limits);
  const { limits, extra_usage } = rates;
  if (limits === null) return "no_rows";
  if (limits === undefined) return "missing_limits";
  if (!Array.isArray(limits)) return "invalid_limits";
  if (!limits.length) return "empty_limits";
  const risk = extraUsage(extra_usage);
  if (risk) return risk;
  if (!matches(rates, { limits, extra_usage })) return "invalid_report";
  let sessionWindow, weeklyWindow;
  let active = 0;
  for (const entry of limits) {
    const row = data(entry);
    const { kind, group, severity, is_active, resets_at } = row;
    const used = row.percent;
    if (!matches(row, { kind, group, severity, is_active, resets_at, percent: used, scope: null }) ||
        !percent(used) || typeof is_active !== "boolean" || typeof resets_at !== "string" ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(resets_at)) return "invalid_limits";
    const end = Date.parse(resets_at);
    if (!Number.isFinite(end) || new Date(end).toISOString() !== resets_at) return "invalid_limits";
    if (end <= at) return "expired";
    if (used === 100) return "exhausted";
    if (severity !== "normal") return "quota_warning";
    if (is_active) active++;
    if (kind === "session" && group === "session" && !sessionWindow) sessionWindow = { used, end };
    else if (kind === "weekly_all" && group === "weekly" && !weeklyWindow) weeklyWindow = { used, end };
    else return "invalid_limits";
    if (end > at + (kind === "session" ? fiveHours : week) * 60_000) return "invalid_limits";
  }
  if (!sessionWindow || !weeklyWindow) return "missing_limits";
  // 이 합성 판본은 단일 표시 행이 명확한 보고서만 관측 완료로 인정한다.
  if (active !== 1) return "inconsistent";
  return { session: sessionWindow.used, week: weeklyWindow.used, sessionEnd: sessionWindow.end, weekEnd: weeklyWindow.end };
}
