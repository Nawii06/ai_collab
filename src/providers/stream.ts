import type { Provider } from "../core/contracts.ts";
import { CliFailure } from "./failure.ts";
import { fixedModels } from "./isolation.ts";

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function answerText(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new CliFailure("malformed");
  return value;
}

// 오류 원문은 분류에만 쓰고 반환하거나 예외에 붙이지 않는다.
function reject(row: Row): never {
  const inner = isRow(row.error) ? row.error : {};
  const reason = [row.type, row.subtype, row.code, row.error, row.message,
    inner.type, inner.code, inner.message].filter(v => typeof v === "string").join(" ");
  if (/billing|payment|credits?|overage|결제|크레딧/i.test(reason)) throw new CliFailure("billing");
  if (/rate[ _-]?limit|usage[ _-]?limit|quota|한도|429/i.test(reason)) throw new CliFailure("limit");
  if (/expired|unauthorized|authentication|not logged in|만료|401/i.test(reason)) {
    throw new CliFailure("expired");
  }
  throw new CliFailure("provider_error");
}

// 사용량 수치나 total_cost_usd 추정액은 결제 내역이 아니다. 추가 사용이 허용돼도 보류한다.
function checkRateLimit(info: unknown) {
  if (!isRow(info)) throw new CliFailure("malformed");
  const flags = [info.overageEnabled, info.overage_enabled, info.isUsingOverage, info.is_using_overage];
  const overage = [info.overageStatus, info.overage_status];
  const codes = [info.errorCode, info.error_code];
  if (codes.includes("credits_required") || info.rateLimitType === "overage" || info.rate_limit_type === "overage" ||
      flags.includes(true) || overage.includes("allowed") || overage.includes("allowed_warning")) {
    throw new CliFailure("billing");
  }
  if (info.status === "rejected") throw new CliFailure("limit");
  if (info.utilization != null) {
    if (typeof info.utilization !== "number" || info.utilization < 0) throw new CliFailure("malformed");
    if (info.utilization >= 1) throw new CliFailure("limit");
  }
  if ((info.status !== "allowed" && info.status !== "allowed_warning") ||
      flags.some(v => v != null && v !== false) || overage.some(v => v != null && v !== "rejected") ||
      codes.some(v => v != null)) {
    throw new CliFailure("malformed");
  }
}

function toolKind(value: unknown): boolean {
  return typeof value === "string" &&
    /(?:^|[._-])(?:tool|hook|mcp|sub_?agent|agent_?spawn|spawn_?agent|function_call|fork|advisor|workflow)(?:[._-]|$)/i.test(value);
}

// 공급자별 메타데이터가 없을 수 있다. 명시된 값은 승인된 모델과 강도를 모두 만족해야 한다.
function checkRunSettings(provider: Provider, row: Row) {
  const { model, effort } = fixedModels[provider];
  const models = [row.model, row.model_id, row.modelId, row.actual_model, row.actualModel];
  const levels = [row.effort, row.reasoning_effort, row.reasoningEffort, row.model_reasoning_effort,
    row.modelReasoningEffort, isRow(row.reasoning) ? row.reasoning.effort : undefined,
    isRow(row.output_config) ? row.output_config.effort : undefined];
  const fallback = [row.fallback_model, row.fallbackModel, row.fallback_used, row.usedFallback, row.fallback];
  const signals = [row.type, row.subtype, row.code];
  if (models.some(v => v != null && v !== model) || levels.some(v => v != null && v !== effort) ||
      fallback.some(v => v != null && v !== false) ||
      signals.some(v => typeof v === "string" && /(?:^|[._])(?:fallback|model_switch|model_rerouted)(?:[._]|$)/i.test(v))) {
    throw new CliFailure("model_unavailable");
  }
  const speeds = [row.speed, row.service_tier, row.serviceTier];
  const fastFlags = [row.fast_mode, row.fastMode, row.fast_mode_state, row.fastModeState, row.ultrafast_mode];
  if (speeds.some(v => typeof v === "string" && /^(?:fast|ultrafast|priority)$/i.test(v)) ||
      fastFlags.some(v => v != null && v !== false && v !== "off") ||
      signals.some(v => typeof v === "string" && /^(?:ultra)?fast[._]mode[._](enabled|on)$/i.test(v))) {
    throw new CliFailure("billing");
  }
  if ([row.num_turns, row.numTurns].some(v => v != null && v !== 1)) throw new CliFailure("denied");
}

// 본문은 검색하지 않고 공급자가 제공한 제어 필드만 검사한다.
function checkEvent(provider: Provider, row: Row): void {
  if (row.type === "rate_limit_event") checkRateLimit(row.rate_limit_info);
  // 크레딧 잔고가 있으면 한도 소진 뒤 추가 차감 가능성이 있다.
  for (const limits of [row.rate_limits, row.rateLimits]) {
    if (limits == null) continue;
    if (!isRow(limits)) throw new CliFailure("malformed");
    if (limits.rate_limit_reached_type != null || limits.rateLimitReachedType != null) throw new CliFailure("limit");
    for (const window of [limits.primary, limits.secondary]) {
      if (window == null) continue;
      if (!isRow(window)) throw new CliFailure("malformed");
      const values = [window.used_percent, window.usedPercent].filter(value => value !== undefined);
      if (!values.length || values.some(value => typeof value !== "number" || value < 0)) {
        throw new CliFailure("malformed");
      }
      if (values.some(value => typeof value === "number" && value >= 100)) throw new CliFailure("limit");
    }
    if (limits.credits == null) continue;
    const credits = limits.credits;
    if (!isRow(credits)) throw new CliFailure("billing");
    const flags = [credits.has_credits, credits.hasCredits].filter(flag => flag !== undefined);
    const { balance } = credits;
    if (!flags.length || flags.some(flag => flag !== false) || credits.unlimited !== false ||
        (balance !== 0 && !(typeof balance === "string" && /^0(?:\.0+)?$/.test(balance)))) {
      throw new CliFailure("billing");
    }
  }
  if ([row.type, row.subtype, row.code].some(value => typeof value === "string" &&
      /^(?:billing|payment_required|credits_required|credits_used|overage)(?:[._]|$)/i.test(value))) {
    throw new CliFailure("billing");
  }
  if (toolKind(row.type) || toolKind(row.subtype) || toolKind(row.stop_reason)) throw new CliFailure("tool");
  if (row.error != null || row.is_error === true ||
      (typeof row.status === "string" && /^(failed|error|cancelled|interrupted|incomplete)$/.test(row.status)) ||
      (typeof row.type === "string" && /(^|[._])(error|failed|cancelled|interrupted)$/.test(row.type)) ||
      (typeof row.subtype === "string" && row.subtype.startsWith("error"))) {
    reject(row);
  }
  checkRunSettings(provider, row);
  if (isRow(row.usage)) checkRunSettings(provider, row.usage);
}

function checkClaudeEvent(row: Row): void {
  if (row.type === "system" && row.subtype === "init") {
    if (row.apiKeySource !== undefined && row.apiKeySource !== "none") throw new CliFailure("billing");
    for (const list of [row.tools, row.mcp_servers, row.plugins, row.agents]) {
      if (list !== undefined && (!Array.isArray(list) || list.length)) throw new CliFailure("tool");
    }
  }
  const limits = isRow(row.usage_report) && row.usage_report.rate_limits;
  if (isRow(limits) && limits.extra_usage != null &&
      (!isRow(limits.extra_usage) || limits.extra_usage.is_enabled !== false)) {
    throw new CliFailure("billing");
  }
  const message = isRow(row.message) ? row.message : {};
  const event = isRow(row.event) ? row.event : {};
  checkEvent("claude", message);
  checkEvent("claude", event);
  if (isRow(event.message)) checkEvent("claude", event.message);
  // 개별 도구 사건이 빠진 경우에도 사용 보고에 남은 호출을 확인한다.
  for (const usage of [row.usage, message.usage, event.usage]) {
    if (!isRow(usage) || usage.server_tool_use == null) continue;
    if (!isRow(usage.server_tool_use) || Object.values(usage.server_tool_use).some(count => count !== 0)) {
      throw new CliFailure("tool");
    }
  }
  if (isRow(row.modelUsage)) {
    for (const [name, stats] of Object.entries(row.modelUsage)) {
      if (name !== fixedModels.claude.model) throw new CliFailure("model_unavailable");
      if (!isRow(stats)) throw new CliFailure("malformed");
      if (stats.webSearchRequests != null && stats.webSearchRequests !== 0) throw new CliFailure("tool");
      checkRunSettings("claude", stats);
    }
  }
  const block = event.content_block;
  const content = Array.isArray(message.content) ? message.content : [];
  if ((row.type === "system" && typeof row.subtype === "string" && /^task_(started|progress|notification)$/.test(row.subtype)) ||
      (row.permission_denials != null && (!Array.isArray(row.permission_denials) || row.permission_denials.length)) ||
      row.agent_id != null || row.tool_use_id != null || row.parent_tool_use_id != null ||
      row.local_command != null || row.deferred_tool_use != null ||
      (isRow(event.delta) && toolKind(event.delta.stop_reason)) ||
      (isRow(block) && toolKind(block.type)) || content.some(part => isRow(part) && toolKind(part.type))) {
    throw new CliFailure("tool");
  }
}

/** 한 번의 실행 전용. 마지막 줄과 종료 코드까지 확인한 뒤에만 답을 공개한다. */
export class CliStream {
  readonly #provider: Provider;
  readonly #decoder = new TextDecoder("utf-8", { fatal: true });
  #pending = "";
  #answer = "";
  #turnStarted = false;
  #complete = false;
  #closed = false;

  constructor(provider: Provider) {
    this.#provider = provider;
  }

  write(chunk: Uint8Array): void {
    this.#decode(chunk);
  }

  finish(exitCode: number | null): string {
    this.#decode();
    if (exitCode !== 0) throw new CliFailure("exit");
    if (!this.#complete) throw new CliFailure("incomplete");
    return this.#answer;
  }

  #decode(chunk?: Uint8Array): void {
    if (this.#closed) throw new CliFailure("malformed");
    try {
      const text = this.#decoder.decode(chunk, { stream: chunk !== undefined });
      // 이미 읽은 긴 줄은 다음 조각이 올 때마다 다시 검색하지 않는다.
      let start = 0;
      for (let end = text.indexOf("\n"); end !== -1; end = text.indexOf("\n", start)) {
        this.#line(this.#pending + text.slice(start, end));
        this.#pending = "";
        start = end + 1;
      }
      this.#pending += text.slice(start);
      if (chunk === undefined) {
        this.#closed = true;
        this.#line(this.#pending);
        this.#pending = "";
      }
    } catch (error) {
      this.#closed = true;
      this.#pending = this.#answer = "";
      throw error instanceof CliFailure ? error : new CliFailure("malformed");
    }
  }

  #line(line: string): void {
    if (!line.trim()) return;
    const row: unknown = JSON.parse(line);
    if (!isRow(row) || typeof row.type !== "string" || !row.type.trim()) {
      throw new CliFailure("malformed");
    }
    checkEvent(this.#provider, row);
    if (this.#provider === "claude") checkClaudeEvent(row);
    if (this.#complete) throw new CliFailure("malformed");
    // 알 수 없는 부가 사건은 결과에 반영하지 않는다.
    if (this.#provider === "codex") this.#codex(row);
    else this.#claude(row);
  }

  #codex(row: Row): void {
    if (row.type === "turn.completed") {
      if (!this.#answer) throw new CliFailure("incomplete");
      this.#complete = true;
      return;
    }
    if (row.type === "turn.started") {
      if (this.#turnStarted || this.#answer) throw new CliFailure("denied");
      this.#turnStarted = true;
    }
    if (row.type !== "item.completed" && row.type !== "item.started" && row.type !== "item.updated") return;
    const item = row.item;
    if (!isRow(item) || typeof item.type !== "string") throw new CliFailure("malformed");
    checkEvent("codex", item);
    if (["command_execution", "file_change", "web_search"].includes(item.type)) {
      throw new CliFailure("tool");
    }
    if (row.type === "item.completed" && item.type === "agent_message" &&
        (item.phase == null || item.phase === "final_answer")) {
      this.#answer = answerText(item.text);
    }
  }

  #claude(row: Row): void {
    if (row.type !== "result") return;
    if (row.is_error !== false) throw new CliFailure("malformed");
    if (row.subtype !== undefined && row.subtype !== "success") reject(row);
    this.#answer = answerText(row.result);
    this.#complete = true;
  }
}
