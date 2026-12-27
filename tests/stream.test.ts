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
