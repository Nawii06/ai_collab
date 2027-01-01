import { data, matches, type Row } from "./records.ts";
import { codexLimits, sdkUsage, type Usage, type UsageRisk, type Windows } from "./observed-usage.ts";
import type { formats } from "./protocol.ts";

export type Channel = keyof typeof formats;
export type Mode = "query" | "stream";
export type Hazard = UsageRisk | "origin" | "schema" | "wrong_route" | "unexpected_notice" | "identity_changed" |
  "unknown_auth" | "retry" | "credits_required" | "auth_error" | "tool" | "failed" | "interrupted";
export type Event = { kind: "account" | "start" | "answer" | "terminal" } |
  { kind: "limits"; windows: Windows } | { kind: "risk"; risk: Hazard };

function reject(risk: Hazard): Event { return { kind: "risk", risk }; }
function usage(value: Usage): Event {
  return typeof value === "string" ? reject(value) : { kind: "limits", windows: value };
}
function tokens(input: unknown) {
  const { input_tokens, output_tokens } = data(input);
  return matches(input, { input_tokens, output_tokens }) &&
    [input_tokens, output_tokens].every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 0);
}

// 실제 본문·ID 대신 정해진 합성 표식만 허용한다. CLI 행과 RPC 봉투는 상호 변환하지 않는다.
function execLine(row: Row): Event {
  if (Object.hasOwn(row, "method") || Object.hasOwn(row, "result")) return reject("wrong_route");
  if (matches(row, { type: "turn.started" })) return { kind: "start" };
  if (row.type === "turn.failed" || row.type === "error") return reject("failed");
  if (matches(row, { type: "item.completed", item: row.item })) {
    if (matches(row.item, { type: "agent_message", text: "sample" })) return { kind: "answer" };
    if (data(row.item).type === "command_execution") return reject("tool");
  }
  if (matches(row, { type: "turn.completed", usage: row.usage }) && tokens(row.usage)) return { kind: "terminal" };
  return reject("schema");
}

function server(row: Row, mode: Mode, at: number): Event {
  if (Object.hasOwn(row, "type")) return reject("wrong_route");
  if (mode === "query") {
    if (Object.hasOwn(row, "method")) return reject("unexpected_notice");
    // 계정·한도 두 응답만 재현한다. 조회 중 알림이나 임의 응답 ID를 받지 않는다.
    const result = data(row.result);
    if (matches(row, { id: 2, result: row.result }) && matches(result, { account: result.account })) {
      return matches(result.account, { type: "chatgpt", planType: "pro" })
        ? { kind: "account" } : reject("unknown_auth");
    }
    return matches(row, { id: 4, result: row.result }) ? usage(codexLimits(result, at, true)) : reject("schema");
  }
  const { method, params } = row;
  if (!matches(row, { method, params })) return reject("schema");
  const p = data(params);
  if (method === "account/updated") return reject("identity_changed");
  if (method === "account/rateLimits/updated") return usage(codexLimits(p, at, false));
  if (method === "error") return reject(p.willRetry === true ? "retry" : "failed");
  if (method === "item/completed" && matches(p, { threadId: "sample-thread", turnId: "sample-turn", item: p.item })) {
    if (matches(p.item, { type: "agentMessage", text: "sample" })) return { kind: "answer" };
    if (data(p.item).type === "commandExecution") return reject("tool");
  }
  if (matches(p, { threadId: "sample-thread", turn: p.turn })) {
    const status = data(p.turn).status;
    if (!matches(p.turn, { id: "sample-turn", status })) return reject("schema");
    if (method === "turn/started" && status === "inProgress") return { kind: "start" };
    if (method === "turn/completed") {
      if (status === "completed") return { kind: "terminal" };
      if (status === "interrupted") return reject("interrupted");
      if (status === "failed") return reject("failed");
    }
  }
  return reject("schema");
}

// SDK 대역은 accountInfo 반환값과 메시지의 출처를 표시한다. 표준 출력 행에는 이 봉투가 없다.
function claude(row: Row, sdk: boolean, mode: Mode, at: number): Event {
  if (sdk) {
    if (mode === "query" && matches(row, { kind: "accountInfo", account: row.account })) {
      return matches(row.account, { subscriptionType: "pro", apiKeySource: "none" })
        ? { kind: "account" } : reject("unknown_auth");
    }
    if (!matches(row, { kind: "message", message: row.message })) return reject("wrong_route");
    row = data(row.message);
  } else if (Object.hasOwn(row, "kind")) return reject("wrong_route");
  if (row.type === "system" && row.subtype === "api_retry") return reject("retry");
  if (row.type === "auth_error") return reject("auth_error");
  if (row.type === "rate_limit_event") {
    const info = data(row.rate_limit_info);
    if (info.errorCode === "credits_required") return reject("credits_required");
    if (info.overageEnabled === true) return reject("credit_risk");
    if (info.status === "allowed_warning") return reject("quota_warning");
    if (info.status === "rejected") return reject("exhausted");
    return reject("schema");
  }
  if (mode === "query" && matches(row, { type: "assistant", usage_report: row.usage_report })) {
    return usage(sdkUsage(row.usage_report, at));
  }
  if (row.type === "system" && row.subtype === "init") {
    if (row.apiKeySource !== "none") return reject("unknown_auth");
    const { tools, mcp_servers } = row;
    if (!matches(row, { type: "system", subtype: "init", apiKeySource: "none", tools, mcp_servers }) ||
        !Array.isArray(tools) || !Array.isArray(mcp_servers)) return reject("schema");
    return tools.length || mcp_servers.length ? reject("tool") : { kind: "start" };
  }
  if (matches(row, { type: "assistant", message: row.message })) {
    const content = data(row.message).content;
    if (matches(row.message, { content }) && Array.isArray(content) && content.length === 1) {
      if (data(content[0]).type === "tool_use") return reject("tool");
      if (matches(content[0], { type: "text", text: "sample" })) return { kind: "answer" };
    }
  }
  if (row.type === "result") {
    if (row.is_error === true || row.subtype !== "success") return reject("failed");
    if (matches(row, { type: "result", subtype: "success", is_error: false, result: "sample" })) {
      return { kind: "terminal" };
    }
  }
  return reject("schema");
}

export function classify(channel: Channel, mode: Mode, row: Row, at: number): Event {
  switch (channel) {
    case "codex-cli": return execLine(row);
    case "codex-app-server": return server(row, mode, at);
    case "claude-cli": return claude(row, false, mode, at);
    case "claude-sdk": return claude(row, true, mode, at);
  }
}
