import assert from "node:assert/strict";
import { test } from "node:test";
import type { Provider } from "../src/core/contracts.ts";
import { CliFailure, type FailureCode } from "../src/providers/failure.ts";
import { checkedVersions, fixedModels, limits } from "../src/providers/stream-contract.ts";
import { CliStream } from "../src/providers/stream.ts";

const answer = "지급 대상 9명\n합계 18,000,000원";
const message = { type: "item.completed", item: { type: "agent_message", text: answer } };
const turn = { type: "turn.completed" };
const result = { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: answer };
const rows = {
  codex: [message, turn],
  claude: [result],
};

test("T02-A · D13 | 단발 합성 표본의 Codex CLI exec JSONL · Claude Code print stream-json 버전을 고정한다", () => {
  assert.deepEqual(checkedVersions, { codex: "0.180.0-alpha.5.1", claude: "2.1.356" });
  assert.equal(limits.bytes, 4 * 1024 * 1024);
  assert.equal(limits.timeoutMs, 120_000);
});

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

function assertToolBlock(provider: Provider, event: unknown, kind: NonNullable<CliFailure["signalKind"]>) {
  const stream = new CliStream(provider);
  assert.throws(() => stream.write(jsonl(event, ...rows[provider])), error => {
    assert.ok(error instanceof CliFailure);
    assert.equal(error.code, "tool");
    assert.equal(error.signalKind, kind);
    assert.doesNotMatch(error.message + JSON.stringify(error), /비공개|지급 대상/);
    return true;
  });
  assert.throws(() => stream.finish(0), fails("malformed"));
}

for (const provider of ["codex", "claude"] as const) {
  const valid = jsonl(...rows[provider]);

  test(`T02-A | ${provider} 한글·CRLF를 바이트마다 분할하고 마지막 개행 없이 완료`, () => {
    const stream = new CliStream(provider);
    stream.write(Buffer.from("\n\r\n"));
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
    assert.throws(() => parse(provider, jsonl({ type: "unknown" }, ...rows[provider])), fails("unexpected"));
    assert.throws(() => parse(provider, Buffer.alloc(0)), fails("incomplete"));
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

test("T02-A · D13 | Codex의 항목 갱신과 최종 결과를 분리하고 중복 최종·추가 턴·미완료를 거부한다", () => {
  const item = { ...message.item, phase: "final_answer", id: "sample" };
  const start = { type: "item.started", item: { ...item, text: "" } };
  const update = { type: "item.updated", item: { ...item, text: "비공개" } };
  const final = { ...message, item };
  assert.equal(parse("codex", jsonl({ type: "thread.started" }, { type: "turn.started" },
    start, update, update, final, { ...turn, status: "completed" })), answer);
  for (const duplicate of [final, message, { ...final, item: { ...item, text: "비공개" } }, update]) {
    assert.throws(() => parse("codex", jsonl(final, duplicate, turn)), fails("malformed"));
  }
  for (const late of ["thread.started", "turn.started"]) {
    assert.throws(() => parse("codex", jsonl(start, { type: late }, final, turn)), fails("denied"));
  }
  for (const status of ["running", "pending", "unknown", null]) {
    assert.throws(() => parse("codex", jsonl(final, { ...turn, status })), fails("unexpected"));
    assert.throws(() => parse("codex", jsonl({ ...final, status }, turn)), fails("unexpected"));
    assert.throws(() => parse("codex", jsonl({ ...final, item: { ...item, status } }, turn)), fails("unexpected"));
  }
  assert.throws(() => parse("codex", jsonl({ ...final, item: { ...item, error: "비공개" } }, turn)), fails("provider_error"));
});

test("T02-A · D13 | App Server RPC·재시도·다른 프로토콜과 중복 JSON 필드를 단발 성공으로 처리하지 않는다", () => {
  const rpc = { method: "turn/completed", params: { turn: { status: "completed" } } };
  assert.throws(() => parse("codex", jsonl(message, rpc, turn)), fails("malformed"));
  for (const control of [rpc, { turn: { status: "failed" } }, { willRetry: true }, { jsonrpc: "2.0" }]) {
    assert.throws(() => parse("codex", jsonl(message, { ...turn, ...control })), fails("unexpected"));
  }
  assert.throws(() => parse("codex", jsonl(result, message, turn)), fails("unexpected"));
  assert.throws(() => parse("claude", jsonl(message, turn, result)), fails("unexpected"));
  for (const [provider, raw] of [
    ["codex", '{"type":"turn.failed","\\u0074ype":"turn.completed"}'],
    ["codex", '{"type":"item.completed","item":{"type":"error","type":"agent_message","text":"비공개"}}'],
    ["claude", '{"type":"result","subtype":"success","is_error":true,"is_error":false,"result":"비공개"}'],
  ] as const) {
    assert.throws(() => parse(provider, Buffer.from(raw)), { code: "unexpected", origin: "duplicate_field" });
  }
});

test("T02-A · D13 | Claude 단발 종료 사유와 추가 결과·버전·상태를 검사하고 실패 뒤 성공을 무시한다", () => {
  for (const stop_reason of [null, undefined, "refusal", "max_tokens", "unknown"]) {
    assert.throws(() => parse("claude", jsonl({ ...result, stop_reason }, result)), {
      code: "unexpected", origin: "stop_reason",
    });
  }
  for (const change of [{ status: "pending" }, { earlier_results: [result] }, { will_retry: true },
    { structured_output: { answer: "비공개" } }]) {
    assert.throws(() => parse("claude", jsonl({ ...result, ...change })), fails("unexpected"));
  }
  const init = { type: "system", subtype: "init", claude_code_version: "미지원" };
  assert.throws(() => parse("claude", jsonl(init, result)), fails("unexpected"));
  assert.throws(() => parse("claude", jsonl(result, { type: "assistant", message: { content: [] } })), fails("malformed"));
});

test("T02-A · D13 | Claude 증분·동일 메시지의 완성 블록과 최종 결과를 중복 합산하지 않는다", () => {
  const partial = (event: object) => ({ type: "stream_event", event });
  const id = "synthetic";
  const start = partial({ type: "message_start", message: { id, content: [] } });
  const begin = partial({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  const delta = partial({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "지급" } });
  const end = partial({ type: "content_block_stop", index: 0 });
  const stop = partial({ type: "message_stop" });
  const block = (id: string, text: string) => ({ type: "assistant", message: { id, content: [{ type: "text", text }] } });
  const complete = [block(id, "지급 대상 9명"), block(id, "합계 18,000,000원")];
  const frames = [start, begin, delta, end, partial({ type: "message_delta", delta: { stop_reason: "end_turn" } }), stop];
  assert.equal(parse("claude", jsonl(...frames, ...complete, result)), answer);
  assert.throws(() => parse("claude", jsonl(...frames, ...complete)), fails("incomplete"));
  assert.throws(() => parse("claude", jsonl(start, begin, delta, result)), fails("incomplete"));
  assert.throws(() => parse("claude", jsonl(start, begin, stop, result)), fails("unexpected"));
  assert.throws(() => parse("claude", jsonl(start, begin, end, begin, end, stop, result)), fails("unexpected"));
  const ending = partial({ type: "message_delta", delta: { stop_reason: "end_turn" } });
  assert.throws(() => parse("claude", jsonl(start, ending, ending, stop, result)), fails("malformed"));
  assert.throws(() => parse("claude", jsonl(start, ending, begin, end, stop, result)), fails("malformed"));
  assert.throws(() => parse("claude", jsonl(start, ending, result)), fails("incomplete"));
  assert.throws(() => parse("claude", jsonl(...frames, start, result)), fails("denied"));
  assert.throws(() => parse("claude", jsonl(...complete, block("다른 메시지", answer), result)), fails("denied"));
  assert.throws(() => parse("claude", jsonl({ type: "assistant", message: { content: [] } },
    block(id, answer), result)), fails("denied"));
  const strict = new CliStream("claude", true);
  assert.throws(() => strict.write(jsonl(start, result)), { code: "unexpected", origin: "event_type" });
});

test("T02-A | Claude는 명시적인 is_error=false와 유효한 최종 본문을 확인한다", () => {
  assert.throws(() => parse("claude", jsonl({ ...result, subtype: undefined })), fails("unexpected"));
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
  const cost = { ...result, total_cost_usd: 0.123, modelUsage: { [fixedModels.claude.model]: { costUSD: 0.123 } },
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

test("T02-B | 두 제공자의 하위 에이전트 생성과 백그라운드 작업은 결과 확정을 막는다", () => {
  for (const event of [
    { type: "subagent.started" },
    { type: "collab_agent_spawn_end" },
    { type: "item.started", item: { type: "spawn_agent" } },
    { type: "item.updated", item: { type: "function_call" } },
  ]) assert.throws(() => parse("codex", jsonl(message, event, turn)), fails("tool"));
  for (const event of [
    { type: "system", subtype: "init", agents: ["비공개"] },
    { type: "system", subtype: "fork_started" }, { type: "system", subtype: "advisor.started" },
    { type: "workflow-started" },
    ...["task_started", "task_progress", "task_notification"].map(subtype => ({ type: "system", subtype })),
    { type: "assistant", agent_id: "비공개" },
    { type: "system", subtype: "status", tool_use_id: "비공개" },
    { ...result, permission_denials: [{ tool_name: "비공개" }] },
  ]) assert.throws(() => parse("claude", jsonl(event, result)), fails("tool"));
});

test("T02-B | Claude 도구 사건이 빠져도 사용 보고에서 서버 도구 호출이 확인되면 차단한다", () => {
  for (const event of [
    { type: "assistant", message: { usage: { server_tool_use: { web_fetch_requests: 1 } } } },
    { type: "stream_event", event: { usage: { server_tool_use: { web_search_requests: 1 } } } },
    { ...result, modelUsage: { [fixedModels.claude.model]: { webSearchRequests: 1 } } },
    { ...result, usage: { server_tool_use: { web_search_requests: "0" } } },
  ]) assert.throws(() => parse("claude", jsonl(event, result)), fails("tool"));
});

test("T02-B | Claude 초기 목록 노출과 플러그인 로드 오류를 원문 없이 구분한다", () => {
  const init = { type: "system", subtype: "init" };
  for (const key of ["tools", "mcp_servers", "plugins", "agents", "skills"] as const) {
    assertToolBlock("claude", { ...init, [key]: ["비공개"] }, key);
    assertToolBlock("claude", { ...init, [key]: { name: "비공개" } }, "invalid");
  }
  for (const plugin_errors of [["비공개"], { detail: "비공개" }, "비공개", false, null]) {
    assertToolBlock("claude", { ...init, plugin_errors, plugins: ["비공개"] }, "plugin_errors");
  }
  const clean = { ...init, tools: [], mcp_servers: [], agents: [], plugins: [], skills: [], plugin_errors: [] };
  assert.equal(parse("claude", jsonl(clean, result)), answer);
  assert.equal(parse("claude", jsonl(init, result)), answer);
});

test("T02-B | BUG-014 CLI 초기화의 MCP 설정 오류는 빈 서버 목록과 정상 결과로 가릴 수 없다", () => {
  // SDK의 선언된 초기화 필드를 채우고 CLI의 선택 필드만 바꾼다. 값은 모두 합성 자료다.
  const init = {
    type: "system", subtype: "init", apiKeySource: "none", claude_code_version: "2.1.356",
    cwd: "합성비공개", tools: [], mcp_servers: [], model: fixedModels.claude.model, permissionMode: "dontAsk",
    slash_commands: [], output_style: "default", skills: [], plugins: [], uuid: "합성비공개", session_id: "합성비공개",
  };
  for (const normal of [init, { ...init, mcp_server_errors: [], plugin_errors: [] }]) {
    const stream = new CliStream("claude", true);
    stream.write(jsonl(normal, result));
    assert.equal(stream.finish(0), answer);
  }
  const errors = [{ name: "합성비공개", type: "unknown_type", message: "합성비공개" }];
  for (const mcp_server_errors of [errors, null, false, 0, "합성비공개", {}]) {
    const stream = new CliStream("claude", true);
    assert.throws(() => stream.write(jsonl({ ...init, mcp_server_errors }, result)), error => {
      assert.ok(error instanceof CliFailure);
      assert.equal(error.code, "tool");
      assert.equal(error.signalKind, "mcp_server_errors");
      assert.equal(error.origin, "stdout");
      assert.equal(error.claudeDetail, undefined);
      assert.doesNotMatch(error.message + JSON.stringify(error), /합성비공개|unknown_type|session_id/);
      return true;
    });
    assert.throws(() => stream.finish(0), fails("malformed"));
  }
  assertToolBlock("claude", { ...init, plugin_errors: errors, mcp_server_errors: errors }, "plugin_errors");
});

test("T02-B | BUG-014 중복 필드로 하위 유형과 중첩 도구 신호를 덮어쓰면 그 줄에서 중단한다", () => {
  for (const raw of [
    '{"type":"system","subtype":"hook_started","subtype":"init"}',
    '{"subtype":"hook_started","subtype":"init","type":"system"}',
    '{"type":"system","subtype":"init","subtype":"합성비공개"}',
    '{"type":"system","subtype":"합성비공개","sub\\u0074ype" \t: "init"}',
    '{"type":"system","subtype":"init","mcp_server_errors":[{}],"mcp_server_errors":[]}',
    '{"type":"assistant","message":{"content":[{"type":"tool_use","type":"text","text":"합성비공개"}]}}',
    '{"type":"system","subtype":"init","x":{"\\u0061":"합성비공개","a":0}}',
  ]) {
    for (const suffix of ["\r\n", ""]) {
      const stream = new CliStream("claude", true);
      const data = Buffer.from(raw + suffix);
      for (const byte of data.subarray(0, -1)) stream.write(Buffer.of(byte));
      assert.throws(() => {
        stream.write(data.subarray(-1));
        if (!suffix) stream.finish(0);
      }, error => {
        assert.ok(error instanceof CliFailure);
        assert.equal(error.code, "unexpected");
        assert.equal(error.origin, "duplicate_field");
        assert.equal(error.claudeDetail, undefined);
        assert.doesNotMatch(error.message + JSON.stringify(error), /합성비공개|hook_started|tool_use/);
        return true;
      });
      assert.throws(() => stream.finish(0), fails("malformed"));
    }
  }
  // 마지막 값 자체에 위험 신호가 있으면 기존의 구체적인 진단이 우선한다.
  const unsafe = Buffer.from('{"type":"system","subtype":"init","subtype":"hook_started"}\n');
  assert.throws(() => new CliStream("claude", true).write(unsafe), { code: "tool", origin: "stdout" });
});

test("T02-B | BUG-014 서로 다른 객체의 동일 필드와 본문의 JSON 예시는 중복이 아니다", () => {
  const text = '한글 \\"{}": "type":"tool_use", "type":"text"\\\\';
  const item = { type: "text", text, metadata: { type: "예시", nested: [[], {}, { type: text }] } };
  const stream = new CliStream("claude", true);
  stream.write(jsonl({ type: "system", subtype: "init" },
    { type: "assistant", message: { content: [item, item] } }, { ...result, result: text }));
  assert.equal(stream.finish(0), text);
});

test("T02-B | 도구 상태·요청·권한 거부도 즉시 차단하되 활동과 구분한다", () => {
  for (const subtype of ["mcp_status", "tool_list_updated", "workflow.disabled"]) {
    assertToolBlock("claude", { type: "system", subtype, details: "비공개" }, "status");
  }
  assertToolBlock("claude", { type: "assistant", message: { stop_reason: "tool_use" } }, "request");
  assertToolBlock("claude", { type: "stream_event", event: { delta: { stop_reason: "tool_use" } } }, "request");
  assertToolBlock("claude", { ...result, permission_denials: [{ tool_name: "비공개" }] }, "denied");
  assertToolBlock("claude", { ...result, permission_denials: "비공개" }, "invalid");
  assertToolBlock("claude", { type: "system", subtype: "hook_started" }, "activity");
  assertToolBlock("codex", { type: "functionCall" }, "request");
  assertToolBlock("codex", { type: "tool.permission_denied" }, "denied");
});

test("T02-B | Claude 중첩 메시지의 도구 요청·결과와 서버 사용량을 빠짐없이 검사한다", () => {
  const nested = (data: unknown) => ({ type: "stream_event", event: { type: "message_start", message: data } });
  assertToolBlock("claude", nested({ content: [{ type: "text" }, { type: "tool_use", id: "비공개" }] }), "request");
  assertToolBlock("claude", nested({ content: [{ type: "tool_result" }] }), "result");
  assertToolBlock("claude", nested({ usage: { server_tool_use: { web_search_requests: 1 } } }), "usage");
  assertToolBlock("claude", nested({ usage: { server_tool_use: { web_search_requests: "0" } } }), "invalid");
  assertToolBlock("claude", { ...result, modelUsage: { [fixedModels.claude.model]: { webFetchRequests: 1 } } }, "usage");
});

test("T02-B | Codex 최상위 사건과 항목 안의 도구 활동 표기를 모두 차단한다", () => {
  for (const type of ["web_search", "commandExecution", "fileChange", "webSearch", "mcpToolCall", "collabToolCall"]) {
    assertToolBlock("codex", { type, args: "비공개" }, "activity");
    assertToolBlock("codex", { type: "item.started", item: { type, args: "비공개" } }, "activity");
  }
});

test("T02-B | 일반 본문의 제어 신호 예시와 초기화 외부의 동명 속성은 실행 신호로 보지 않는다", () => {
  const text = '{"type":"mcpToolCall","skills":["tool_use"],"plugin_errors":["web_search"]}';
  const nested = { type: "stream_event", event: { type: "message_start", message: {
    content: [{ type: "text", text }], usage: { server_tool_use: { web_search_requests: 0 } },
  } } };
  const data = { ...result, result: text, skills: ["예시"], plugin_errors: ["예시"] };
  assert.equal(parse("claude", jsonl(nested, { type: "stream_event", event: { type: "message_stop" } }, data)), text);
  assert.equal(parse("codex", jsonl({ ...message, item: { ...message.item, text } }, turn)), text);
});

test("T02-B | 사용 보고의 크레딧과 추가 차감 가능 신호를 정상 응답으로 덮지 않는다", () => {
  for (const credits of [
    { has_credits: true }, { hasCredits: true }, { unlimited: true },
    { has_credits: false, unlimited: false, balance: "0.01" },
    { has_credits: false, unlimited: false, balance: null },
    { has_credits: false, unlimited: false, balance: [0] },
    { has_credits: false, hasCredits: true, unlimited: false, balance: "0" },
  ]) {
    const event = { type: "token_count", rate_limits: { credits } };
    assert.throws(() => parse("codex", jsonl(message, event, turn)), fails("billing"));
  }
  for (const risk of [{ overage_enabled: true }, { is_using_overage: true }, { overage_status: "allowed" }]) {
    const event = { type: "rate_limit_event", rate_limit_info: { status: "allowed", ...risk } };
    assert.throws(() => parse("claude", jsonl(event, result)), fails("billing"));
  }
});

test("T02-B | 실행 도중 한도가 소진되면 정상 종료 사건이 와도 중단한다", () => {
  for (const rateLimits of [
    { primary: { usedPercent: 100 } }, { secondary: { used_percent: 100 } }, { rate_limit_reached_type: "weekly" },
  ]) assert.throws(() => parse("codex", jsonl(message, { type: "token_count", rateLimits }, turn)), fails("limit"));
  const alert = { type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", utilization: 1 } };
  assert.throws(() => parse("claude", jsonl(alert, result)), fails("limit"));
  assert.throws(() => parse("claude", jsonl({ ...result, usage_report: { rate_limits: { extra_usage: true } } })),
    fails("billing"));
});

test("T02-B | 본문의 도구·과금 관련 표현이나 0건 보고는 실행 신호가 아니다", () => {
  const text = "subagent.started, task_started, credits_used, spawn_agent, tool_use_id";
  const usage = { type: "token_count", rate_limits: { credits: { has_credits: false, unlimited: false, balance: "0.00" } } };
  assert.equal(parse("codex", jsonl(usage, { ...message, item: { ...message.item, text } }, turn)), text);
  const normal = { type: "system", subtype: "init", agents: [], tools: [] };
  const final = { ...result, result: text, permission_denials: [], parent_tool_use_id: null,
    usage: { server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 } },
    modelUsage: { [fixedModels.claude.model]: { webSearchRequests: 0, costUSD: 0.10 } } };
  assert.equal(parse("claude", jsonl(normal, final)), text);
  assert.throws(() => parse("claude", jsonl({ ...final, is_error: true })), fails("provider_error"));
});

test("T02-B | 명시한 모델·추론 강도가 다르면 초기화·중간·최종 어느 단계에서도 채택하지 않는다", () => {
  const other = "비공개";
  for (const event of [
    { type: "turn.started", model: other },
    { type: "item.updated", item: { type: "agent_message", reasoning_effort: "medium" } },
    { type: "turn.started", reasoning: { effort: "max" } },
  ]) assert.throws(() => parse("codex", jsonl(event, message, turn)), fails("model_unavailable"));
  for (const event of [
    { type: "system", subtype: "init", model: other },
    { type: "assistant", message: { model: other } },
    { type: "stream_event", event: { type: "message_start", message: { model: other } } },
    { type: "system", subtype: "init", effort: "high" },
    { ...result, modelUsage: { [fixedModels.claude.model]: {}, [other]: {} } },
    { ...result, output_config: { effort: "high" } },
  ]) assert.throws(() => parse("claude", jsonl(event, result)), fails("model_unavailable"));
});

test("T02-B | 명시적 모델 대체·빠른 처리·추가 턴은 정상 응답이 있어도 차단한다", () => {
  for (const provider of ["codex", "claude"] as const) {
    for (const event of [
      { type: "model.fallback" }, { type: "system", subtype: "model_fallback" },
      { type: "system", fallback_model: "비공개" }, { type: "model_rerouted" },
    ]) assert.throws(() => parse(provider, jsonl(event, ...rows[provider])), fails("model_unavailable"));
    for (const event of [
      { type: "system", fast_mode_state: "on" }, { type: "system", fast_mode: true },
      { type: "system", service_tier: "priority" }, { type: "usage", usage: { speed: "fast" } },
      { type: "ultrafast_mode_enabled" },
    ]) assert.throws(() => parse(provider, jsonl(event, ...rows[provider])), fails("billing"));
  }
  const start = { type: "turn.started" };
  assert.throws(() => parse("codex", jsonl(start, start, message, turn)), fails("denied"));
  assert.throws(() => parse("claude", jsonl({ ...result, num_turns: 2 })), fails("denied"));
  assert.throws(() => parse("claude", jsonl({ ...result, num_turns: null })), fails("denied"));
});

test("T02-B | 지정 모델과 강도·일반 속도만 명시되거나 메타데이터가 없으면 본문을 그대로 보존한다", () => {
  const text = 'model.fallback, "model":"other", fast_mode_state, num_turns: 3';
  const codex = { type: "turn.started", model: fixedModels.codex.model,
    reasoning_effort: fixedModels.codex.effort, fallback_used: false, service_tier: "default" };
  const final = { ...message, item: { ...message.item, text } };
  assert.equal(parse("codex", jsonl(codex, final, turn)), text);
  assert.equal(parse("codex", jsonl(final, turn)), text);
  const claude = { type: "system", subtype: "init", ...fixedModels.claude, fast_mode_state: "off" };
  assert.equal(parse("claude", jsonl(claude, { ...result, result: text, num_turns: 1, usage: { speed: "standard" } })), text);
  assert.equal(parse("claude", jsonl({ ...result, result: text })), text);
});
