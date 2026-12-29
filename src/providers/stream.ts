import type { Provider } from "../core/contracts.ts";
import type { StderrStage } from "./codex-stderr.ts";
import { rejectedClaudeDetail, type ClaudeDetail, type ClaudeStage } from "./claude-subtype.ts";
import {
  checkControlFields, checkRefreshSession, checkWriteTime, readRefresh, rejectedRefreshIssues, writeTimeWidth,
  type RefreshSession,
} from "./claude-startup.ts";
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

const toolEvent = /(?:^|[._-])(?:tool|hook|mcp|sub_?agent|agent_?spawn|spawn_?agent|function_call|fork|advisor|workflow|command_execution|file_change|web_search)(?:[._-]|$)/i;

// 이름 표기만 정규화한다. 상태 표시나 권한 요청도 차단하되 실행으로 단정하지 않는다.
function checkToolSignal(value: unknown, stopReason = false): void {
  if (typeof value !== "string") return;
  const tag = value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[.-]/g, "_").toLowerCase();
  if (!toolEvent.test(value) && !toolEvent.test(tag)) return;
  if (/(?:^|_)(?:denied|denial)$/.test(tag)) throw new CliFailure("tool", "denied");
  if (/(?:^|_)(?:status|list|enabled|disabled)(?:_updated|_changed)?$/.test(tag)) {
    throw new CliFailure("tool", "status");
  }
  if (stopReason || /(?:^|_)(?:tool_use|function_call|request|request_approval)$/.test(tag)) {
    throw new CliFailure("tool", "request");
  }
  throw new CliFailure("tool", "activity");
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
  if (provider === "claude" && row.permission_denials != null) {
    if (!Array.isArray(row.permission_denials)) throw new CliFailure("tool", "invalid");
    if (row.permission_denials.length) throw new CliFailure("tool", "denied");
  }
  checkToolSignal(row.type);
  checkToolSignal(row.subtype);
  checkToolSignal(row.stop_reason, true);
  if (row.error != null || row.is_error === true ||
      (typeof row.status === "string" && /^(failed|error|cancelled|interrupted|incomplete)$/.test(row.status)) ||
      (typeof row.type === "string" && /(^|[._])(error|failed|cancelled|interrupted)$/.test(row.type)) ||
      (typeof row.subtype === "string" && row.subtype.startsWith("error"))) {
    reject(row);
  }
  checkRunSettings(provider, row);
  if (isRow(row.usage)) checkRunSettings(provider, row.usage);
}

function checkToolCount(count: unknown): void {
  if (count === 0) return;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) throw new CliFailure("tool", "invalid");
  throw new CliFailure("tool", "usage");
}

function checkClaudeTools(row: Row): void {
  // 개별 도구 사건이 빠진 경우에도 사용 보고에 남은 호출을 확인한다.
  if (isRow(row.usage) && row.usage.server_tool_use != null) {
    if (!isRow(row.usage.server_tool_use)) throw new CliFailure("tool", "invalid");
    for (const count of Object.values(row.usage.server_tool_use)) checkToolCount(count);
  }
  if (isRow(row.content_block)) checkToolSignal(row.content_block.type);
  if (Array.isArray(row.content)) {
    for (const block of row.content) if (isRow(block)) checkToolSignal(block.type);
  }
  if (isRow(row.delta)) checkToolSignal(row.delta.stop_reason, true);
  if (row.deferred_tool_use != null) throw new CliFailure("tool", "request");
  if ((row.type === "system" && typeof row.subtype === "string" && /^task_(started|progress|notification)$/.test(row.subtype)) ||
      row.agent_id != null || row.tool_use_id != null || row.parent_tool_use_id != null || row.local_command != null) {
    throw new CliFailure("tool", "activity");
  }
}

function checkClaudeEvent(row: Row): void {
  if (row.type === "system" && row.subtype === "init") {
    if (row.apiKeySource !== undefined && row.apiKeySource !== "none") throw new CliFailure("billing");
    // 파이프에서는 CLI가 누락된 서버의 설정 오류를 stderr 없이 init에만 실을 수 있다.
    for (const key of ["plugin_errors", "mcp_server_errors"] as const) {
      const errors = row[key];
      if (errors !== undefined && (!Array.isArray(errors) || errors.length)) throw new CliFailure("tool", key);
    }
    for (const key of ["tools", "mcp_servers", "plugins", "agents", "skills"] as const) {
      const list = row[key];
      if (list === undefined) continue;
      if (!Array.isArray(list)) throw new CliFailure("tool", "invalid");
      if (list.length) throw new CliFailure("tool", key);
    }
  }
  const limits = isRow(row.usage_report) && row.usage_report.rate_limits;
  if (isRow(limits) && limits.extra_usage != null &&
      (!isRow(limits.extra_usage) || limits.extra_usage.is_enabled !== false)) {
    throw new CliFailure("billing");
  }
  const event = isRow(row.event) ? row.event : {};
  // 본문과 도구 인자는 순회하지 않고 정해진 메시지 위치만 확인한다.
  for (const part of [row, row.message, event, event.message]) {
    if (!isRow(part)) continue;
    if (part !== row) checkEvent("claude", part);
    checkClaudeTools(part);
  }
  if (isRow(row.modelUsage)) {
    for (const [name, stats] of Object.entries(row.modelUsage)) {
      if (name !== fixedModels.claude.model) throw new CliFailure("model_unavailable");
      if (!isRow(stats)) throw new CliFailure("malformed");
      if (stats.webSearchRequests != null) checkToolCount(stats.webSearchRequests);
      if (stats.webFetchRequests != null) checkToolCount(stats.webFetchRequests);
      checkRunSettings("claude", stats);
    }
  }
}

// JSON.parse로 문법을 확인한 한 줄에서만 사용한다. 같은 객체의 중복 필드는
// 파싱 후 마지막 값만 남으므로 검사가 끝나기 전에 원래 키의 경계를 대조한다.
function checkClaudeKeys(line: string): void {
  const stack: (string | Set<string> | undefined)[] = [];
  let invalidTime = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "{") stack.push(undefined);
    else if (line[i] === "}") stack.pop();
    else if (line[i] === '"') {
      const start = i++;
      let escaped = false;
      for (; i < line.length && line[i] !== '"'; i++) {
        if (line[i] === "\\") {
          escaped = true;
          i++;
        }
      }
      let next = i + 1;
      while (line[next] === " " || line[next] === "\t" || line[next] === "\r") next++;
      if (line[next] !== ":") continue;
      // 전송된 이름은 이 호출에서만 비교한다. \u로 표기한 같은 이름도 중복이다.
      const name: string = escaped ? JSON.parse(line.slice(start, i + 1)) : line.slice(start + 1, i);
      const index = stack.length - 1;
      // 최상위 메타데이터만 허용한다. 본문 문자열 안에 나온 표지는 JSON 키가 아니다.
      if (name === "written_at") {
        let value = next + 1;
        while (line[value] === " " || line[value] === "\t" || line[value] === "\r") value++;
        const end = value + 1 + writeTimeWidth;
        if (index !== 0 || escaped || line[value] !== '"' || line[end] !== '"' ||
            line.slice(value + 1, end).includes("\\")) invalidTime = true;
      }
      const seen = stack[index];
      if (seen === undefined) stack[index] = name;
      else if (typeof seen === "string") {
        if (seen === name) throw CliFailure.unexpected("duplicate_field");
        stack[index] = new Set([seen, name]);
      } else {
        if (seen.has(name)) throw CliFailure.unexpected("duplicate_field");
        seen.add(name);
      }
    }
  }
  if (invalidTime) throw CliFailure.unexpected("write_time");
}

// T02-L은 고정된 비대화형 출력만 받는다. 위험 신호를 먼저 분류한 뒤
// 알려지지 않은 사건도 보류한다. 내용 문자열이나 원문은 진단에 넣지 않는다.
function checkTrialEvent(provider: Provider, row: Row, stage: ClaudeStage,
  line: ClaudeDetail["line"]): Exclude<ClaudeStage, "none"> | undefined {
  if (provider === "codex") {
    if (row.subtype != null) throw CliFailure.unexpected("event_subtype");
    if (row.type === "thread.started" || row.type === "turn.started" || row.type === "turn.completed") return;
    if (row.type !== "item.started" && row.type !== "item.updated" && row.type !== "item.completed") {
      throw CliFailure.unexpected("event_type");
    }
    const item = row.item;
    if (!isRow(item) || (item.type !== "agent_message" && item.type !== "reasoning")) {
      throw CliFailure.unexpected("item_type");
    }
    if (item.subtype != null) throw CliFailure.unexpected("item_subtype");
    if (item.phase != null && item.phase !== "commentary" && item.phase !== "final_answer") {
      throw CliFailure.unexpected("item_phase");
    }
    return;
  }
  function unexpectedSubtype(event: ClaudeDetail["event"]) {
    return CliFailure.unexpected("event_subtype", rejectedClaudeDetail(event, row, stage, line));
  }
  if (row.type === "system" || row.type === "rate_limit_event" || row.type === "result") {
    if (row.type === "system" && row.subtype === "init") {
      if (stage !== "none") throw CliFailure.unexpected("repeated_init");
      return "init";
    }
    if (row.type === "rate_limit_event" && row.subtype == null) return "rate_limit";
    if (row.type === "result" && row.subtype === "success") {
      if (row.stop_reason != null && row.stop_reason !== "end_turn") throw CliFailure.unexpected("stop_reason");
      return;
    }
    throw unexpectedSubtype(row.type === "rate_limit_event" ? "rate_limit" : row.type);
  }
  if (row.type !== "assistant") throw CliFailure.unexpected("event_type");
  if (row.subtype != null) throw unexpectedSubtype("assistant");
  const message = row.message;
  if (!isRow(message) || !Array.isArray(message.content)) throw CliFailure.unexpected("message");
  if (message.stop_reason != null && message.stop_reason !== "end_turn") throw CliFailure.unexpected("stop_reason");
  for (const block of message.content) {
    if (!isRow(block) || (block.type !== "text" && block.type !== "thinking" && block.type !== "redacted_thinking")) {
      throw CliFailure.unexpected("content_block");
    }
    checkControlFields(block);
  }
  return "assistant";
}

/** 한 번의 실행 전용. 마지막 줄과 종료 코드까지 확인한 뒤에만 답을 공개한다. */
export class CliStream {
  readonly #provider: Provider;
  readonly #strict: boolean;
  readonly #decoder = new TextDecoder("utf-8", { fatal: true });
  #pending = "";
  #answer = "";
  #turnStarted = false;
  #codexStage: StderrStage = "none";
  #claudeStage: ClaudeStage = "none";
  readonly #utc: () => number;
  #writeStart: number;
  #writeFloor = 0;
  #lastCheck = 0;
  #refresh: RefreshSession | undefined;
  #checkedRefresh: "base" | "timed" | undefined;
  #checkedResult = false;
  #complete = false;
  #closed = false;

  constructor(provider: Provider, strict = false, utc: () => number = Date.now) {
    this.#provider = provider;
    this.#strict = strict;
    this.#utc = utc;
    this.#writeStart = this.#writeFloor = provider === "claude" && strict ? this.#sampleUtc() : 0;
  }

  #sampleUtc(): number {
    let now: number;
    try { now = this.#utc(); } catch { throw CliFailure.unexpected("utc_clock"); }
    if (!Number.isSafeInteger(now) || now < 0 || now > 253_402_300_799_999) throw CliFailure.unexpected("utc_clock");
    // 하한까지 역전된 경우 기존 inverted_window 세부 분류를 유지한다.
    if (now < this.#lastCheck && now >= this.#writeFloor) throw CliFailure.unexpected("utc_clock");
    this.#lastCheck = now;
    return now;
  }

  write(chunk: Uint8Array): void {
    // 바이트를 받았어도 UTF-8 문자나 JSON 한 줄이 아직 완성되지 않았을 수 있다.
    if (this.#strict && this.#provider === "codex" && chunk.byteLength && this.#codexStage === "none") {
      this.#codexStage = "bytes";
    }
    this.#decode(chunk);
  }

  get codexStage() { return this.#codexStage; }

  // 폐기 후에도 요청별 검사 지점만 남긴다. 초기화·최종 결과 검증 전후를 구분한다.
  get claudeTrace() {
    return Object.freeze({ refresh: this.#checkedRefresh !== undefined,
      ...(this.#checkedRefresh === "timed" ? { timedRefresh: true } : {}),
      stage: this.#claudeStage, result: this.#checkedResult });
  }

  finish(exitCode: number | null): string {
    try {
      this.#decode();
      if (exitCode !== 0) throw new CliFailure("exit");
      if (this.#refresh && this.#claudeStage === "none") throw CliFailure.unexpected("missing_init");
      if (!this.#complete) throw new CliFailure("incomplete");
      return this.#answer;
    } finally {
      this.discard();
    }
  }

  discard(): void {
    this.#closed = true;
    this.#refresh = undefined;
    this.#writeStart = 0;
    this.#writeFloor = 0;
    this.#lastCheck = 0;
    this.#pending = this.#answer = "";
  }

  #decode(chunk?: Uint8Array): void {
    if (this.#closed) throw new CliFailure("malformed");
    try {
      const text = this.#decoder.decode(chunk, { stream: chunk !== undefined });
      // 이미 읽은 긴 줄은 다음 조각이 올 때마다 다시 검색하지 않는다.
      let start = 0;
      for (let end = text.indexOf("\n"); end !== -1; end = text.indexOf("\n", start)) {
        this.#line(this.#pending + text.slice(start, end), "lf");
        this.#pending = "";
        start = end + 1;
      }
      this.#pending += text.slice(start);
      if (chunk === undefined) {
        this.#closed = true;
        this.#line(this.#pending, "eof");
        this.#pending = "";
      }
    } catch (error) {
      this.discard();
      if (error instanceof CliFailure) {
        throw CliFailure.copy(error, "stdout");
      }
      throw new CliFailure("malformed", undefined, "stdout");
    } finally {
      // 제어 필드 검사에 쓰인 문자열이 중단 알림에서 RegExp.input 등으로 보이지 않게 한다.
      if (this.#strict && this.#provider === "claude") /^$/.test("");
    }
  }

  #line(line: string, boundary: ClaudeDetail["line"]): void {
    if (!line.trim()) return;
    const row: unknown = JSON.parse(line);
    if (!isRow(row) || typeof row.type !== "string" || !row.type.trim()) {
      throw new CliFailure("malformed");
    }
    checkEvent(this.#provider, row);
    if (this.#provider === "claude") {
      checkClaudeEvent(row);
      if (this.#strict) checkClaudeKeys(line);
    }
    if (this.#complete) throw new CliFailure("malformed");
    // 구체적인 도구·과금·오류 분류를 우선한다. 검사 중 실패하면 답을 폐기한다.
    if (this.#provider === "codex") this.#codex(row);
    else this.#claude(row);
    if (this.#strict) {
      // 화면을 그리거나 응답을 보내지 않는다. 한 번만 다음 사건의 초기화를 기다리고 단계는 그대로 둔다.
      if (this.#provider === "claude" && row.type === "system" && row.subtype === "ui_invalidate") {
        const notice = readRefresh(row, line);
        if (notice) {
          const floor = checkWriteTime(row, "refresh", this.#writeStart, this.#writeFloor, () => this.#sampleUtc());
          if (this.#refresh || this.#claudeStage !== "none") throw CliFailure.unexpected("refresh_order");
          this.#refresh = notice;
          this.#writeFloor = floor;
          this.#checkedRefresh = Object.hasOwn(row, "written_at") ? "timed" : "base";
          return;
        }
        if (row.event === "ui.render" && !this.#refresh && this.#claudeStage === "none") {
          const detail = rejectedClaudeDetail("system", row, this.#claudeStage, boundary);
          throw CliFailure.unexpected("event_subtype", { ...detail, refreshIssues: rejectedRefreshIssues(row, line) });
        }
      }
      const checked = checkTrialEvent(this.#provider, row, this.#claudeStage, boundary);
      if (this.#provider === "claude") {
        checkControlFields(row, checked === "init");
        if (isRow(row.message)) checkControlFields(row.message);
        if (isRow(row.rate_limit_info)) checkControlFields(row.rate_limit_info);
        if (this.#claudeStage === "none" && checked !== "init") throw CliFailure.unexpected("missing_init");
        if (this.#refresh) checkRefreshSession(this.#refresh, row, checked === "init");
        // Claude에서 검증된 최종 결과만 새 중간 단계를 반환하지 않는다.
        this.#writeFloor = checkWriteTime(row, checked ?? "result", this.#writeStart, this.#writeFloor,
          () => this.#sampleUtc());
        if (row.type === "result") this.#checkedResult = true;
      }
      if (checked) this.#claudeStage = checked;
    }
    // 검사를 마친 마지막 사건만 표시한다. 미완성 줄·본문·식별자는 진단에 넣지 않는다.
    if (this.#strict && this.#provider === "codex") {
      this.#codexStage = row.type === "thread.started" ? "thread" : row.type === "turn.started" ? "turn"
        : row.type === "turn.completed" ? "complete" : "item";
    }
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
