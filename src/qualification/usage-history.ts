import { record } from "./records.ts";

// 계정 단위의 합성 표본이다. 경로와 시도는 관측 범위만 정하며 차감 주체를 뜻하지 않는다.
type Channel = "codex-cli" | "codex-app-server" | "claude-cli" | "claude-sdk";
const fields = ["source", "channel", "attempt", "sequence", "at", "window", "postedWindow",
  "basis", "percent", "unit", "balance", "autoReload"];
type Reading = { sequence: number; at: number; window: number; remaining: number; balance: bigint };
type Risk = "missing" | "schema" | "origin" | "gap" | "duplicate" | "reverse" | "clock" |
  "window" | "posting" | "quota" | "unit" | "balance" | "reload" | "held" | "negative" |
  "fraction" | "reset" | "quota_reversed" | "exhausted" | "drop" | "concurrent_drop" | "after_reset";

function index(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

// 잔액은 최대 정수 12자리·소수 8자리다. Number 반올림으로 미세 차감이 사라지지 않게 한다.
const scale = 100_000_000n;
function credits(value: unknown) {
  if (typeof value !== "string" || value.length > 22) return null;
  const parts = /^(-?)(0|[1-9]\d{0,11})(?:\.(\d{1,8}))?$/.exec(value);
  if (!parts) return null;
  const amount = BigInt(parts[2]!) * scale + BigInt((parts[3] ?? "").padEnd(8, "0"));
  return parts[1] ? -amount : amount;
}

// 시각은 합성 순차 시계, 비율은 0.01%p 단위다. 창의 변경과 잔액 반영 대상 창은 별개다.
function remaining(basis: unknown, percent: unknown) {
  if (basis !== "used" && basis !== "remaining") return null;
  if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  const points = Math.round(percent * 100);
  if (points / 100 !== percent) return null;
  return basis === "used" ? 10_000 - points : points;
}

export function createUsageHistory(channel: Channel, attempt: number) {
  if (!["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"].includes(channel) || !index(attempt)) {
    throw new Error("합성 한도 이력 범위 오류");
  }
  const risks = new Set<Risk>();
  const counts = { samples: 0, quotaDrops: 0, balanceDrops: 0, concurrentDrops: 0, resets: 0,
    afterResetDrops: 0, priorWindowDrops: 0, currentWindowDrops: 0, unplacedDrops: 0 };
  let previous: Reading | undefined;
  let contiguous = false;
  let receiving = false;

  function snapshot() {
    return Object.freeze({
      ...counts, state: risks.size ? "blocked" : counts.samples ? "observing" : "empty",
      firstRisk: risks.values().next().value ?? null, risks: Object.freeze([...risks]),
      attribution: "unknown", settlement: "unverified",
    } as const);
  }

  function observe(input: unknown) {
    const prior = previous;
    const connected = contiguous;
    contiguous = false;
    if (input == null) return risks.add("missing");
    const row = record(input, fields.length);
    if (!row || fields.some(key => !Object.hasOwn(row, key)) ||
        Object.values(row).some(v => v !== null && typeof v === "object")) return risks.add("schema");
    // 허용한 원시 필드만 검사한 뒤 Proxy도 제외한다. 원문·입력 참조는 보관하지 않는다.
    structuredClone(input);
    if (row.source !== "synthetic/account-history/1" || row.channel !== channel ||
        row.attempt !== attempt) return risks.add("origin");
    const { sequence, at, window, postedWindow } = row;
    if (!index(sequence) || !index(at)) return risks.add("schema");
    if (prior && sequence <= prior.sequence) return risks.add(sequence === prior.sequence ? "duplicate" : "reverse");
    if (prior && at <= prior.at) return risks.add("clock");
    const adjacent = sequence === (prior?.sequence ?? 0) + 1;
    if (!adjacent) risks.add("gap");
    if (!index(window) || (prior && window < prior.window)) return risks.add("window");
    if (postedWindow !== null && (!index(postedWindow) || postedWindow > window)) return risks.add("posting");
    // 출처와 시점이 맞는 표본에서는 한도·보유분·충전 설정을 각각 판정한다.
    // 단위가 다르면 수치의 의미를 추정하지 않고, 불완전한 표본은 비교 기준에서 제외한다.
    const left = remaining(row.basis, row.percent);
    if (left === null) risks.add("quota");
    else if (left === 0) risks.add("exhausted");
    const amount = row.unit === "credit" ? credits(row.balance) : null;
    if (row.unit !== "credit") risks.add("unit");
    else if (amount === null) risks.add("balance");
    else {
      if (amount < 0n || (amount === 0n && String(row.balance).startsWith("-"))) risks.add("negative");
      if (amount > 0n) risks.add("held");
      if (amount % scale !== 0n) risks.add("fraction");
    }
    if (row.autoReload !== false) risks.add("reload");
    if (left === null || amount === null || typeof row.autoReload !== "boolean") return;

    const reset = prior && window > prior.window;
    if (reset) {
      risks.add("reset");
      counts.resets++;
    }
    // 무효·유실 표본을 건너뛴 두 점이나 서로 다른 창의 비율을 동시 감소로 해석하지 않는다.
    if (prior && connected && adjacent) {
      const consumed = !reset && left < prior.remaining;
      if (consumed) counts.quotaDrops++;
      if (!reset && left > prior.remaining) risks.add("quota_reversed");
      if (amount < prior.balance) {
        counts.balanceDrops++;
        risks.add("drop");
        if (postedWindow === null) counts.unplacedDrops++;
        else if (postedWindow < window) counts.priorWindowDrops++;
        else counts.currentWindowDrops++;
        if (consumed) {
          counts.concurrentDrops++;
          risks.add("concurrent_drop");
        }
        if (counts.resets && !reset) {
          counts.afterResetDrops++;
          risks.add("after_reset");
        }
      }
    }
    previous = { sequence, at, window, remaining: left, balance: amount };
    counts.samples++;
    contiguous = true;
  }

  function receive(input: unknown) {
    if (receiving) {
      risks.add("schema");
      return snapshot();
    }
    receiving = true;
    try { observe(input); }
    catch { risks.add("schema"); }
    finally { receiving = false; }
    return snapshot();
  }
  return Object.freeze({ receive, snapshot });
}
