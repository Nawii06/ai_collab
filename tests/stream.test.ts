import assert from "node:assert/strict";
import { test } from "node:test";
import type { Provider } from "../src/core/contracts.ts";
import { CliFailure, type FailureCode } from "../src/providers/failure.ts";
import { CliStream } from "../src/providers/stream.ts";

const answer = "지급 대상 9명\n합계 18,000,000원";
const message = { type: "item.completed", item: { type: "agent_message", text: answer } };
const turn = { type: "turn.completed" };
const result = { type: "result", subtype: "success", is_error: false, result: answer };
const rows = {
  codex: [message, turn],
  claude: [result],
};

function jsonl(...values: unknown[]): Buffer {
  return Buffer.from(values.map(v => JSON.stringify(v)).join("\r\n"));
}

function fails(code: FailureCode) {
  return (error: unknown) => {
    assert.ok(error instanceof CliFailure);
    assert.equal(error.code, code);
    assert.doesNotMatch(error.message, /비공개|지급 대상/);
    return true;
  };
}

function parse(provider: Provider, data: Uint8Array, exit: number | null = 0): string {
  const stream = new CliStream(provider);
  stream.write(data);
  return stream.finish(exit);
}

for (const provider of ["codex", "claude"] as const) {
  const valid = jsonl(...rows[provider]);

  test(`T02-A | ${provider} 한글·CRLF를 바이트마다 분할하고 마지막 개행 없이 완료`, () => {
    const stream = new CliStream(provider);
    stream.write(Buffer.from('\n{"type":"unknown","text":"비공개"}\r\n'));
    for (let i = 0; i < valid.length; i++) stream.write(valid.subarray(i, i + 1));
    assert.equal(stream.finish(0), answer);
    assert.equal(parse(provider, Buffer.concat([valid, Buffer.from("\n")])), answer);
  });

  test(`T02-A | ${provider} 잘못된 JSON이나 UTF-8, 잘린 끝 바이트 및 잘못된 사건 거부`, () => {
    for (const suffix of [Buffer.from("\n비공개{"), Buffer.from([10, 255]), Buffer.from([10, 0xea, 0xb0])]) {
      assert.throws(() => parse(provider, Buffer.concat([valid, suffix])), fails("malformed"));
    }
    for (const bad of [null, [], {}, { type: 1 }, { type: "" }]) {
      assert.throws(() => parse(provider, jsonl(bad, ...rows[provider])), fails("malformed"));
    }
  });

  test(`T02-A | ${provider} 신호·비정상 종료, 늦은 오류, 결과 중복을 성공 처리하지 않는다`, () => {
    for (const code of [1, null]) assert.throws(() => parse(provider, valid, code), fails("exit"));
    const late = { type: "error", message: "비공개" };
    assert.throws(() => parse(provider, jsonl(...rows[provider], late)), fails("provider_error"));
    assert.throws(() => parse(provider, jsonl(...rows[provider], ...rows[provider])), fails("malformed"));
    assert.throws(() => parse(provider, jsonl({ type: "unknown" })), fails("incomplete"));
  });

  test(`T02-A | ${provider} 오류 종류만 알려주고 이후 답변은 무시한다`, () => {
    for (const [detail, code] of [
      ["rate_limit_exceeded", "limit"], ["authentication_error", "expired"],
      ["billing_error", "billing"], ["other", "provider_error"],
    ] as const) {
      const stream = new CliStream(provider);
      const error = { type: "error", error: { code: detail, message: "비공개" } };
      assert.throws(() => stream.write(jsonl(error, ...rows[provider])), fails(code));
      assert.throws(() => stream.write(valid), CliFailure);
      assert.throws(() => stream.finish(0), CliFailure);
    }
  });
}

test("T02-A | Codex는 최종 메시지와 정상 턴 종료를 순서대로 확인한다", () => {
  const progress = { ...message, item: { ...message.item, phase: "commentary" } };
  for (const invalid of [[message], [turn, message], [progress, turn]]) {
    assert.throws(() => parse("codex", jsonl(...invalid)), fails("incomplete"));
  }
  assert.throws(() => parse("codex", jsonl(message, { type: "turn.failed" })), fails("provider_error"));
  assert.throws(() => parse("codex", jsonl(message, { ...turn, status: "interrupted" })), fails("provider_error"));
  assert.throws(() => parse("codex", jsonl({ ...message, item: { ...message.item, text: " " } }, turn)),
    fails("malformed"));
});

test("T02-A | Claude는 명시적인 is_error=false와 유효한 최종 본문을 확인한다", () => {
  assert.equal(parse("claude", jsonl({ ...result, subtype: undefined })), answer);
  for (const change of [{ is_error: undefined }, { is_error: "false" }, { result: null }, { result: "" }]) {
    assert.throws(() => parse("claude", jsonl({ ...result, ...change })), fails("malformed"));
  }
  for (const change of [{ is_error: true }, { subtype: "error_during_execution" }]) {
    assert.throws(() => parse("claude", jsonl({ ...result, ...change })), fails("provider_error"));
  }
  const nested = { type: "stream_event", event: { type: "error", error: { type: "rate_limit_error" } } };
  const rejected = { type: "rate_limit_event", rate_limit_info: { status: "rejected" } };
  for (const row of [nested, rejected]) {
    assert.throws(() => parse("claude", jsonl(row, result)), fails("limit"));
  }
});

test("T02-A | 도구와 훅이 개입하면 이후 정상 출력도 거부한다", () => {
  const command = { type: "item.started", item: { type: "command_execution" } };
  assert.throws(() => parse("codex", jsonl(command, message, turn)), fails("tool"));
  for (const event of [
    { type: "assistant", message: { content: [{ type: "tool_use" }] } },
    { type: "system", subtype: "hook_started" },
    { type: "stream_event", event: { content_block: { type: "server_tool_use" } } },
  ]) {
    assert.throws(() => parse("claude", jsonl(event, result)), fails("tool"));
  }
});

test("T02-B | 토큰 수·추정 비용과 구독 한도 근접 알림은 추가 차감으로 판정하지 않는다", () => {
  assert.equal(parse("codex", jsonl(message, { ...turn, usage: { input_tokens: 15, output_tokens: 7 } })), answer);
  const normal = { type: "system", subtype: "init", apiKeySource: "none", tools: [], mcp_servers: [], plugins: [] };
  const warning = { type: "rate_limit_event", rate_limit_info: {
    status: "allowed_warning", utilization: 0.8, overageEnabled: false, isUsingOverage: false,
    overageStatus: "rejected", overageDisabledReason: "disabled",
  } };
  const cost = { ...result, total_cost_usd: 0.123, modelUsage: { sample: { costUSD: 0.123 } },
    usage: { input_tokens: 15, output_tokens: 7 }, result: "overageEnabled, hook_prompt, credits_required" };
  assert.equal(parse("claude", jsonl(normal, warning, cost)), cost.result);
});

test("T02-B | Claude의 추가 사용 가능·사용 중·크레딧 필요 신호가 오면 정상 결과도 폐기한다", () => {
  for (const info of [
    { status: "allowed_warning", overageEnabled: true },
    { status: "allowed", isUsingOverage: true },
    { status: "allowed", rateLimitType: "overage" },
    { status: "allowed", overageStatus: "allowed_warning" },
    { status: "rejected", errorCode: "credits_required" },
  ]) {
    const event = { type: "rate_limit_event", rate_limit_info: info, note: "비공개" };
    assert.throws(() => parse("claude", jsonl(event, result)), fails("billing"));
    assert.throws(() => parse("claude", jsonl(result, event)), fails("billing"));
  }
  for (const info of [undefined, {}, { status: "unknown" }, { status: "allowed", overageEnabled: "false" }]) {
    const event = { type: "rate_limit_event", rate_limit_info: info };
    assert.throws(() => parse("claude", jsonl(event, result)), fails("malformed"));
  }
});

test("T02-B | 비구독 키와 추가 사용 설정·결제 사건은 본문을 반환하지 않고 차단한다", () => {
  for (const event of [
    { type: "system", subtype: "init", apiKeySource: "/login managed key" },
    { type: "assistant", usage_report: { rate_limits: { extra_usage: { is_enabled: true } } } },
  ]) assert.throws(() => parse("claude", jsonl(event, result)), fails("billing"));
  assert.throws(() => parse("codex", jsonl({ type: "billing.warning" }, message, turn)), fails("billing"));
});

test("T02-B | Codex의 훅과 하위 에이전트, Claude의 중첩 도구 사건과 허용되지 않은 초기 설정을 차단한다", () => {
  for (const type of ["hook_prompt", "sub_agent_activity", "function_call_output", "collab_tool_call"]) {
    assert.throws(() => parse("codex", jsonl({ type: "item.started", item: { type } }, message, turn)), fails("tool"));
  }
  for (const event of [
    { type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "tool_use" } } },
    { type: "stream_event", event: { type: "hook_response" } },
    { type: "assistant", parent_tool_use_id: "비공개" },
    { type: "system", subtype: "init", tools: ["합성 도구"] },
    { type: "system", subtype: "init", mcp_servers: [{ status: "connected" }] },
    { type: "system", subtype: "init", plugins: [{ name: "합성 플러그인" }] },
    { ...result, local_command: "mcp" },
  ]) assert.throws(() => parse("claude", jsonl(event, result)), fails("tool"));
});
