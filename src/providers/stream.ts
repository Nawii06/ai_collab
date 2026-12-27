import type { Provider } from "../core/contracts.ts";
import { CliFailure } from "./failure.ts";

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
  const reason = [row.type, row.subtype, row.code, row.error, row.message, row.result,
    inner.type, inner.code, inner.message].filter(v => typeof v === "string").join(" ");
  if (/billing|payment|credits?|결제|크레딧/i.test(reason)) throw new CliFailure("billing");
  if (/rate[ _-]?limit|usage[ _-]?limit|quota|한도|429/i.test(reason)) throw new CliFailure("limit");
  if (/expired|unauthorized|authentication|not logged in|만료|401/i.test(reason)) {
    throw new CliFailure("expired");
  }
  throw new CliFailure("provider_error");
}

function checkFailure(row: Row): void {
  if (row.error != null || row.is_error === true ||
      (typeof row.status === "string" && /^(failed|error|cancelled|interrupted|incomplete)$/.test(row.status)) ||
      (typeof row.type === "string" && /(^|[._])(error|failed|cancelled|interrupted)$/.test(row.type)) ||
      (typeof row.subtype === "string" && row.subtype.startsWith("error"))) {
    reject(row);
  }
}

function checkClaudeEvent(row: Row): void {
  const message = isRow(row.message) ? row.message : {};
  const event = isRow(row.event) ? row.event : {};
  checkFailure(message);
  checkFailure(event);
  const block = event.content_block;
  const content = Array.isArray(message.content) ? message.content : [];
  const kinds = [row.type, row.subtype, message.stop_reason, isRow(block) && block.type];
  if (kinds.some(k => typeof k === "string" && /^(tool_|hook_|server_tool_|mcp_tool_)/.test(k)) ||
      content.some(part => isRow(part) && typeof part.type === "string" && part.type.includes("tool_"))) {
    throw new CliFailure("tool");
  }
}

/** 한 번의 실행 전용. 마지막 줄과 종료 코드까지 확인한 뒤에만 답을 공개한다. */
export class CliStream {
  readonly #provider: Provider;
  readonly #decoder = new TextDecoder("utf-8", { fatal: true });
  #pending = "";
  #answer = "";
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
    checkFailure(row);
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
    if (row.type === "turn.started" && this.#answer) throw new CliFailure("malformed");
    if (row.type !== "item.completed" && row.type !== "item.started" && row.type !== "item.updated") return;
    const item = row.item;
    if (!isRow(item) || typeof item.type !== "string") throw new CliFailure("malformed");
    checkFailure(item);
    if (item.type.includes("tool_") || ["command_execution", "file_change", "web_search"].includes(item.type)) {
      throw new CliFailure("tool");
    }
    if (row.type === "item.completed" && item.type === "agent_message" &&
        (item.phase == null || item.phase === "final_answer")) {
      this.#answer = answerText(item.text);
    }
  }

  #claude(row: Row): void {
    checkClaudeEvent(row);
    if (row.type === "rate_limit_event" && isRow(row.rate_limit_info) &&
        row.rate_limit_info.status === "rejected") throw new CliFailure("limit");
    if (row.type !== "result") return;
    if (row.is_error !== false) throw new CliFailure("malformed");
    if (row.subtype !== undefined && row.subtype !== "success") reject(row);
    this.#answer = answerText(row.result);
    this.#complete = true;
  }
}
