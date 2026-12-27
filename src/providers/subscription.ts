import { codexFields } from "./account.ts";
import { CliFailure } from "./failure.ts";
import { fixedModels } from "./isolation.ts";

type Row = Record<string, unknown>;
type Subscription = {
  modelAvailable: boolean;
  effortAvailable: boolean;
  quota: "available" | "exhausted" | "unknown";
  credits: "none" | "present" | "unknown";
};

function isRow(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// 선택기에서 같은 ID가 한 번만 확인돼야 한다. 표시 이름이나 기본 강도로 추정하지 않는다.
function catalog(list: Row) {
  const { model, effort } = fixedModels.codex;
  const unavailable = { modelAvailable: false, effortAvailable: false };
  if (list.nextCursor !== null || !Array.isArray(list.data) || !list.data.every(isRow)) return unavailable;
  const matches = list.data.filter(entry => entry.id === model || entry.model === model);
  const entry = matches[0];
  if (matches.length !== 1 || !entry || entry.id !== model || entry.model !== model || entry.hidden !== false) {
    return unavailable;
  }
  const options = entry.supportedReasoningEfforts;
  return {
    modelAvailable: true,
    effortAvailable: Array.isArray(options) && options.every(isRow) &&
      options.some(option => option.reasoningEffort === effort),
  };
}

function creditState(value: unknown): Subscription["credits"] {
  if (!isRow(value)) return "unknown";
  const { hasCredits, unlimited, balance } = value;
  if (hasCredits === true || unlimited === true) return "present";
  if (typeof balance === "string" && /^\d+(?:\.\d+)?$/.test(balance)) {
    if (/[1-9]/.test(balance)) return "present";
  } else if (typeof balance === "number" && Number.isFinite(balance) && balance >= 0) {
    if (balance > 0) return "present";
  } else return "unknown";
  return hasCredits === false && unlimited === false ? "none" : "unknown";
}

// 두 응답의 시간 구간과 사용률을 비교한다. 다른 서비스의 한도는 대신 사용할 수 없다.
function limits(result: Row): Pick<Subscription, "quota" | "credits"> {
  const specific = isRow(result.rateLimitsByLimitId) ? result.rateLimitsByLimitId.codex : undefined;
  const views = [specific, result.rateLimits].filter(isRow).filter(view => view.limitId === "codex");
  const states = views.map(view => creditState(view.credits));
  const credits = states.includes("present") ? "present"
    : states.length === 2 && states.every(state => state === "none") ? "none" : "unknown";
  let known = views.length === 2 && views.every(view =>
    view.rateLimitReachedType === null && isRow(view.primary) && "secondary" in view);
  let measured = false;
  let exhausted = views.some(view => typeof view.rateLimitReachedType === "string" && view.rateLimitReachedType);
  for (const period of ["primary", "secondary"]) {
    const windows = views.map(view => view[period]).filter(value => value != null);
    if (windows.length === 0) continue;
    measured = true;
    const [left, right] = windows;
    if (!isRow(left) || !isRow(right) || left.usedPercent !== right.usedPercent ||
        left.windowDurationMins !== right.windowDurationMins || left.resetsAt !== right.resetsAt) known = false;
    for (const window of windows) {
      const used = isRow(window) ? window.usedPercent : undefined;
      const duration = isRow(window) ? window.windowDurationMins : undefined;
      if (typeof duration !== "number" || !Number.isSafeInteger(duration) || duration < 1) known = false;
      if (typeof used !== "number" || !Number.isFinite(used) || used < 0 || used > 100) known = false;
      if (used === 100) exhausted = true;
    }
  }
  return { quota: exhausted ? "exhausted" : known && measured ? "available" : "unknown", credits };
}

// 계정 원문, 잔액, 시각, 오류 세부 내용은 내보내지 않는다. 이 판정은 실행 승인이 아니다.
export function inspectCodexSubscription(stdout: string): Subscription {
  try {
    const identity: string[] = [];
    const replies: Row[] = [];
    for (const line of stdout.trim().split(/\r?\n/)) {
      const row: unknown = JSON.parse(line);
      if (!isRow(row) || "error" in row) throw new CliFailure("account_unknown");
      if ("method" in row) {
        if ("id" in row || "result" in row) throw new CliFailure("account_unknown");
        identity.push(line);
        continue;
      }
      if (row.id !== replies.length + 1 || !isRow(row.result)) throw new CliFailure("account_unknown");
      replies.push(row.result);
      if (replies.length <= 2) identity.push(line);
    }
    if (replies.length !== 4) throw new CliFailure("account_unknown");
    codexFields(identity.join("\n"));
    return { ...catalog(replies[2]!), ...limits(replies[3]!) };
  } catch (error) {
    if (error instanceof CliFailure) throw error;
    throw new CliFailure("account_unknown");
  }
}
