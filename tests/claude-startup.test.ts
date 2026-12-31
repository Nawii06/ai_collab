import assert from "node:assert/strict";
import test from "node:test";
import { checkWriteTime } from "../src/providers/claude-startup.ts";
import type { WriteOrderDetail } from "../src/providers/claude-subtype.ts";
import { CliFailure } from "../src/providers/failure.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { execute, type ProcessDriver } from "../src/providers/process.ts";
import { CliStream } from "../src/providers/stream.ts";
import { runMockTrial } from "../src/providers/trial.ts";
import { output, simulate } from "./fixtures/cli.ts";
import { ready } from "./fixtures/readiness.ts";

const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const meta = (n: number) => ({ uuid: id(n), session_id: id(9) });
const notice = { type: "system", subtype: "ui_invalidate", event: "ui.render", ...meta(1) };
const init = {
  type: "system", subtype: "init", apiKeySource: "none", permissionMode: "dontAsk",
  claude_code_version: "2.1.356", model: "claude-opus-5-6", effort: "medium",
  tools: [], plugins: [], agents: [], mcp_servers: [], skills: [], slash_commands: [],
  capabilities: ["interrupt_receipt_v1"], output_style: "default", cwd: "합성비공개", ...meta(2),
};
const rate = { type: "rate_limit_event", rate_limit_info: { status: "allowed" }, ...meta(3) };
const totals = { eligible: 9, amount: 18_000_000 };
const answer = JSON.stringify(totals);
const block = { type: "text", text: "합성비공개 ui.render tool_use" };
const assistant = { type: "assistant", message: { content: [block], stop_reason: "end_turn" }, ...meta(4) };
const result = { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: answer, ...meta(5) };
const valid = [notice, init, rate, assistant, result];
const privateFields = /합성비공개|00000000-0000-|ui_invalidate|ui\.render|session_id|uuid|prompts_screened|unhooked|instances|written_at|2032-02/;
const lines = (rows: unknown[], newline = "\n") =>
  rows.map(row => typeof row === "string" ? row : JSON.stringify(row)).join(newline);

function rejected(rows: unknown[], expected: { code?: string; origin?: string; signalKind?: string } = {}) {
  const stream = new CliStream("claude", true);
  assert.throws(() => {
    stream.write(Buffer.from(lines(rows) + "\n"));
    stream.finish(0);
  }, error => {
    assert.ok(error instanceof CliFailure);
    for (const [key, value] of Object.entries(expected)) assert.equal(Reflect.get(error, key), value);
    assert.doesNotMatch(error.message + JSON.stringify(error), privateFields);
    return true;
  });
  // 실패한 스트림을 되살려 이전 식별자나 이미 수신된 답을 사용할 수 없다.
  assert.throws(() => stream.write(Buffer.from(lines([init, result]))), { code: "malformed" });
  assert.throws(() => stream.finish(0), { code: "malformed" });
}

const baseTime = Date.parse("2032-02-29T01:02:03.456Z");
const iso = (offset = 0) => new Date(baseTime + offset).toISOString();
const timed = valid.map((row, i) => ({ ...row, written_at: iso(i) }));

test("T02-B | BUG-014 기록 시각이 있는 갱신과 정상 응답을 분할 수신해도 숫자만 확정한다", t => {
  let now = baseTime;
  t.mock.method(Date, "now", () => now);
  for (const [separator, tail] of [["\n", ""], ["\r\n", "\r\n"]] as const) {
    const data = Buffer.from(lines(timed, separator) + tail);
    for (let pos = 0; pos <= data.length; pos++) {
      now = baseTime;
      const stream = new CliStream("claude", true);
      now += 4;
      stream.write(data.subarray(0, pos));
      stream.write(data.subarray(pos));
      assert.equal(stream.finish(0), answer);
      assert.deepEqual(stream.claudeTrace, { refresh: true, timedRefresh: true, stage: "assistant", result: true });
    }
  }
  now = baseTime;
  for (const rows of [[timed[0], init, result], [notice, { ...init, written_at: iso() }, result],
    valid.map(row => ({ ...row, written_at: iso() })), [timed[0], init,
      { ...assistant, message: { content: [{ type: "text", text: '{"written_at":"합성비공개"}' }] } }, result]]) {
    const stream = new CliStream("claude", true);
    stream.write(Buffer.from(lines(rows)));
    assert.equal(stream.finish(0), answer);
  }
  rejected([timed[0]], { origin: "missing_init" });
  rejected([timed[0], timed[0]], { origin: "refresh_order" });
  rejected([init, timed[0]], { origin: "refresh_order" });
});

test("T02-B | BUG-014 윤일·표기·중첩·혼합·중복 시각 위장을 차단하고 값은 진단에서 폐기한다", t => {
  t.mock.method(Date, "now", () => baseTime);
  for (const value of [null, true, baseTime, {}, [], "", "합성비공개", "2032-02-30T01:02:03.456Z",
    "2032-02-29T24:00:00.000Z", "2032-02-29T01:02:60.456Z", iso().toLowerCase(),
    iso().replace("Z", "+00:00"), iso().replace(".456", ""), iso() + "\n", iso().replace("2", "２")]) {
    for (let i = 0; i < valid.length; i++) {
      rejected(valid.map((row, j) => i === j ? { ...row, written_at: value } : row), { origin: "write_time" });
    }
  }
  const encoded = JSON.stringify(timed[0]);
  rejected([encoded.replace("written_at", "\\u0077ritten_at")], { origin: "write_time" });
  rejected([encoded.replace("2032", "\\u0032032")], { origin: "write_time" });
  rejected([encoded.replace("{", '{"\\u0077ritten_at":null,')], { origin: "duplicate_field" });
  rejected([timed[0], init, { ...result, metadata: { written_at: iso() } }], { origin: "write_time" });
  rejected([timed[0], init, { ...result, timestamp: iso(), written_at: iso() }], { origin: "write_time" });
  for (const change of [{ writtenAt: iso() }, { timestamp: iso() }, { unhooked: [] }, { prompts_screened: false },
    { instances: [] }, { fixtureSecret: "합성비공개" }, { event: "tool.offer" }]) {
    rejected([{ ...timed[0], ...change }, init, result], { origin: "event_subtype" });
  }
  rejected([timed[0], { ...init, written_at: iso(), unknown: true }], { origin: "refresh_init" });
  rejected([timed[0], init, { ...result, written_at: iso(), uuid: notice.uuid }], { origin: "refresh_session" });
  rejected([timed[0], init, { ...result, written_at: iso(), session_id: id(8) }], { origin: "refresh_session" });
});

test("T02-B | BUG-014 첫 갱신과 바로 온 초기화의 두 경계를 구분하고 양 끝은 허용한다", t => {
  let now = baseTime;
  t.mock.method(Date, "now", () => now);
  for (const [row, event, label] of [[notice, "refresh", "화면 갱신"], [init, "init", "초기화"]] as const) {
    for (const offset of [-1, 0, 10, 11]) {
      for (const terminal of ["\r\n", ""]) {
        now = baseTime;
        const stream = new CliStream("claude", true);
        const bytes = Buffer.from(lines([{ ...row, written_at: iso(offset) }]) + terminal);
        stream.write(bytes.subarray(0, 7));
        now += 10;
        if (offset === 0 || offset === 10) {
          stream.write(bytes.subarray(7));
          const tail = event === "refresh" ? [init, result] : [result];
          stream.write(Buffer.from((terminal ? "" : "\n") + lines(tail)));
          assert.equal(stream.finish(0), answer);
          continue;
        }
        const reason = offset < 0 ? "before_stream" : "after_check";
        assert.throws(() => {
          stream.write(bytes.subarray(7));
          if (!terminal) stream.finish(0);
        }, error => {
          assert.ok(error instanceof CliFailure);
          assert.equal(error.origin, "write_order");
          assert.deepEqual(error.writeOrder, { event, reason });
          assert.ok(error.message.includes(label + " · " + (offset < 0 ? "스트림 생성 시각 이전" : "검사 시각 이후")));
          assert.doesNotMatch(error.message + JSON.stringify(error), privateFields);
          return true;
        });
        assert.deepEqual(stream.claudeTrace, { refresh: false, stage: "none", result: false });
        assert.throws(() => stream.finish(0), { code: "malformed" });
      }
    }
  }
});

test("T02-B | BUG-014 다섯 사건의 시각 판정을 기존 허용 구간과 대조한다", t => {
  let now = baseTime;
  t.mock.method(Date, "now", () => now);
  for (const event of ["refresh", "init", "rate_limit", "assistant", "result"] as const) {
    for (let floor = baseTime; floor <= baseTime + 8; floor++) {
      for (now = baseTime - 2; now <= baseTime + 12; now++) {
        assert.equal(checkWriteTime({}, event, baseTime, floor), floor);
        for (let at = baseTime - 2; at <= baseTime + 12; at++) {
          const check = () => checkWriteTime({ written_at: new Date(at).toISOString() }, event, baseTime, floor);
          if (at < floor || at > now) assert.throws(check, { code: "unexpected", origin: "write_order" });
          else assert.equal(check(), at);
        }
      }
    }
  }
});

test("T02-B | BUG-014 검사 시점이 다른 별개 스트림을 대조하고 중단된 스트림은 복구하지 않는다", t => {
  let now = baseTime;
  t.mock.method(Date, "now", () => now);
  const immediate = new CliStream("claude", true);
  const buffered = new CliStream("claude", true);
  const chunk = Buffer.from(lines([{ ...notice, written_at: iso(1) }]) + "\n");
  assert.throws(() => immediate.write(chunk), { origin: "write_order", writeOrder: { event: "refresh", reason: "after_check" } });
  now += 10;
  assert.throws(() => immediate.write(chunk), { code: "malformed" });
  buffered.write(chunk);
  assert.equal(buffered.claudeTrace.timedRefresh, true);
  assert.throws(() => buffered.finish(0), { origin: "missing_init" });
});

test("T02-B | BUG-014 허용 구간 자체가 뒤집히면 방향을 추정하지 않는다", t => {
  let now = baseTime;
  t.mock.method(Date, "now", () => now);
  for (const prior of [false, true]) {
    now = baseTime;
    const stream = new CliStream("claude", true);
    if (prior) {
      now += 10;
      stream.write(Buffer.from(lines([{ ...notice, written_at: iso(10) }]) + "\n"));
    }
    now -= 2;
    const tail = Buffer.from(lines([{ ...init, written_at: iso(now - baseTime + 1) }]) + "\n");
    assert.throws(() => stream.write(tail), {
      origin: "write_order", writeOrder: { event: "init", reason: "inverted_window" },
    });
    assert.equal(stream.claudeTrace.refresh, prior);
    assert.equal(stream.claudeTrace.stage, "none");
  }
});

test("T02-B | BUG-014 갱신 후 각 단계의 역순과 스트림 생성 이전을 구분한다", t => {
  let now = baseTime;
  t.mock.method(Date, "now", () => now);
  for (const [i, event] of ["init", "rate_limit", "assistant", "result"].entries()) {
    for (const [offset, reason] of [[-1, "before_stream"], [1, "regression"], [11, "after_check"]] as const) {
      now = baseTime;
      const stream = new CliStream("claude", true);
      now += 10;
      // 첫 갱신 뒤 시각이 없는 사건을 통과해도 하한을 되돌리지 않는다.
      const prefix = [{ ...notice, written_at: iso(2) }, ...valid.slice(1, i + 1)];
      stream.write(Buffer.from(lines(prefix) + "\n"));
      const before = stream.claudeTrace;
      const rejectedRow = { ...valid[i + 1], written_at: iso(offset) };
      assert.throws(() => stream.write(Buffer.from(lines([rejectedRow, result]) + "\n")), {
        origin: "write_order", writeOrder: { event, reason },
      });
      assert.deepEqual(stream.claudeTrace, before);
      assert.throws(() => stream.finish(0), { code: "malformed" });
    }
  }
});

test("T02-B | BUG-014 시각 진단의 원시값·임의 속성·상속값·접근자를 배제하고 복사본을 동결한다", () => {
  const data = { event: "init", reason: "after_check", written_at: iso(), extra: "합성비공개" } as const;
  const error = CliFailure.unexpected("write_order", data);
  const copy = CliFailure.copy(Object.assign(error, { message: "합성비공개", raw: iso() }));
  assert.deepEqual(copy.writeOrder, { event: "init", reason: "after_check" });
  assert.notEqual(copy.writeOrder, error.writeOrder);
  assert.ok(Object.isFrozen(copy.writeOrder));
  assert.doesNotMatch(copy.message + JSON.stringify(copy), privateFields);
  assert.equal(new CliFailure("billing", undefined, "write_order", undefined, data).writeOrder, undefined);
  assert.equal(CliFailure.unexpected("write_time", data).writeOrder, undefined);
  for (const forged of [Object.create(data), { ...data, event: "constructor" }, { ...data, reason: "합성비공개" },
    { ...data, event: ["init"] }, { ...data, get reason() { throw Error("접근자 호출 금지"); } }]) {
    const failure = CliFailure.unexpected("write_order", forged as WriteOrderDetail);
    assert.equal(failure.writeOrder, undefined);
    assert.doesNotMatch(failure.message + JSON.stringify(failure), privateFields);
  }
});

test("T02-B | BUG-014 요청 이전·미래·역순 시각은 거부하고 시각 생략으로 순서를 초기화하지 않는다", t => {
  let now = baseTime;
  t.mock.method(Date, "now", () => now);
  for (const offset of [-1, 1]) {
    rejected([{ ...notice, written_at: iso(offset) }], { origin: "write_order" });
    rejected([notice, init, { ...result, written_at: iso(offset) }], { origin: "write_order" });
  }
  const stream = new CliStream("claude", true);
  now += 10;
  stream.write(Buffer.from(lines([timed[0], timed[1], rate, assistant]) + "\n"));
  assert.throws(() => stream.write(Buffer.from(lines([{ ...result, written_at: iso() }]) + "\n")),
    { origin: "write_order" });
  assert.equal(stream.claudeTrace.result, false);
  assert.throws(() => stream.finish(0), { code: "malformed" });
});

test("T02-B | BUG-014 첫 갱신 뒤 정상 응답은 UTF-8의 모든 분할 위치에서 개행·EOF에 관계없이 최종 결과만 반환한다", () => {
  for (const [sep, tail] of [["\r\n", "\r\n"], ["\n", ""]] as const) {
    const bytes = Buffer.from(lines(valid, sep) + tail);
    for (let i = 0; i <= bytes.length; i++) {
      const stream = new CliStream("claude", true);
      stream.write(bytes.subarray(0, i));
      stream.write(bytes.subarray(i));
      assert.equal(stream.finish(0), answer);
    }
  }
  for (const rows of [[init, result], [{ ...notice, uuid: id(1).replace("-4000-", "-7000-") }, init, result],
    [notice, { ...init, agents: undefined, effort: undefined, capabilities: undefined }, result]]) {
    const stream = new CliStream("claude", true);
    stream.write(Buffer.from(lines(rows)));
    assert.equal(stream.finish(0), answer);
    assert.throws(() => stream.finish(0), { code: "malformed" });
  }
});

test("T02-B | BUG-014 첫 갱신은 다섯 필드와 두 식별자를 요구하고 유사 표기·부가 제어·중복 키를 거부한다", () => {
  for (const key of Object.keys(notice)) rejected([{ ...notice, [key]: undefined }, init, result]);
  for (const fields of [
    { type: "System" }, { subtype: "UI_INVALIDATE" }, { subtype: "ui_invalidate_v2" }, { event: "ui.render " },
    { event: "ui.Render" }, { event: { text: "ui.render" } }, { event: ["ui.render"] }, { event: null },
    { uuid: null }, { session_id: id(1) }, { uuid: id(1).replace("-4000-", "-1000-") },
    { uuid: id(1).replace("-8000-", "-7000-") }, { session_id: id(9) + "\n" }, { uuid: "합성비공개" },
    { prompts_screened: false }, { prompts_screened: true }, { unhooked: [] }, { instances: [] },
    { instances: [{ type: "tool_use" }] }, { message: "합성비공개" }, { extra: null }, { ["__proto__"]: {} },
    { model: init.model }, { capabilities: [] }, { tools: [] }, { plugin_errors: [] }, { permission_denials: [] },
  ]) rejected([{ ...notice, ...fields }, init, result]);
  const raw = JSON.stringify(notice);
  for (const line of [raw.replace("ui.render", "ui\\u002erender"), raw.replace("event", "\\u0065vent"),
    raw + " ".repeat(257), raw.slice(0, -1), raw + raw]) rejected([line, init, result]);
  for (const prefix of ['"event":"합성비공개",', '"\\u0065vent":null,', '"uuid":null,', '"subtype":"hook_started",']) {
    rejected(["{" + prefix + raw.slice(1), init, result], { origin: "duplicate_field" });
  }
});

test("T02-B | BUG-014 첫 갱신은 초기화를 대체하지 못하고 반복·순서 변경·세션 교체·사건 재사용을 거부한다", () => {
  for (const row of [undefined, rate, assistant, result]) {
    rejected(row ? [notice, row, init, result] : [notice], { origin: "missing_init" });
  }
  for (const rows of [[notice, notice], [init, notice], [notice, init, rate, { ...notice, ...meta(6) }]]) {
    rejected([...rows, result], { origin: "refresh_order" });
  }
  rejected([notice, init, init, result], { origin: "repeated_init" });
  rejected([notice, { type: "system", subtype: "status" }, init, result], { origin: "event_subtype" });
  rejected([notice, init], { code: "incomplete" });
  rejected([...valid, notice], { code: "malformed" });
  for (const i of [1, 2, 3, 4]) {
    for (const change of [{ session_id: id(8) }, { session_id: undefined }, { uuid: id(i) }, { uuid: id(9) },
      { uuid: undefined }, { uuid: id(1) }, { uuid: false }]) {
      rejected(valid.map((row, index) => index === i ? { ...row, ...change } : row), { origin: "refresh_session" });
    }
  }
});

test("T02-B | BUG-014 갱신 직후 초기화에 실행 조건과 빈 목록을 요구하고 새 기능·누락·모델 변경을 차단한다", () => {
  for (const key of ["model", "apiKeySource", "permissionMode", "claude_code_version", "cwd", "output_style",
    "tools", "plugins", "skills", "mcp_servers", "slash_commands"]) {
    rejected([notice, { ...init, [key]: undefined }, result], { origin: "refresh_init" });
  }
  for (const change of [
    { permissionMode: "default" }, { claude_code_version: "2.1.357" }, { capabilities: ["합성비공개"] },
    { slash_commands: ["합성비공개"] }, { terminal_slash_commands: 0 }, { betas: ["합성비공개"] },
    { cwd: {} }, { unknown: true }, { fast_mode_state: null }, { effort: null },
  ]) rejected([notice, { ...init, ...change }, result], { origin: "refresh_init" });
  for (const key of ["tools", "agents", "skills", "mcp_servers", "plugins", "plugin_errors", "mcp_server_errors"]) {
    rejected([notice, { ...init, [key]: ["합성비공개"] }, result], { code: "tool", signalKind: key });
  }
  for (const change of [{ model: "합성비공개" }, { effort: "high" }, { fallback_used: true }]) {
    rejected([notice, { ...init, ...change }, result], { code: "model_unavailable" });
  }
  for (const change of [{ apiKeySource: "env" }, { fast_mode_state: "on" }]) {
    rejected([notice, { ...init, ...change }, result], { code: "billing" });
  }
});

test("T02-B | BUG-014 정상 사건과 중첩 제어 위치에 섞인 갱신·입력 변경·초기화 필드를 거부한다", () => {
  for (const prefix of [[], [notice]]) {
    for (const change of [{ event: "ui.render" }, { instances: [] }, { unhooked: null }, { prompts_screened: false },
      { capabilities: ["prompts_screened_v1"] }, { capabilities: "prompts_screened_v1" }]) {
      rejected([...prefix, { ...init, ...change }, result], { origin: "unexpected_control" });
      rejected([...prefix, init, { ...result, ...change }], { origin: "unexpected_control" });
    }
    for (const change of [{ tools: ["합성비공개"] }, { plugin_errors: [] }, { apiKeySource: "env" },
      { tool_calls: ["합성비공개"] }, { tool_result: null }, { tool_use: {} }]) {
      rejected([...prefix, init, { ...result, ...change }], { origin: "unexpected_control" });
    }
    const tag = { event: "ui.render" };
    for (const row of [{ ...rate, ...tag }, { ...rate, rate_limit_info: { ...rate.rate_limit_info, ...tag } },
      { ...assistant, ...tag }, { ...assistant, message: { ...assistant.message, ...tag } },
      { ...assistant, message: { ...assistant.message, subtype: "ui_invalidate" } },
      { ...assistant, message: { content: [{ ...block, ...tag }] } }]) {
      rejected([...prefix, init, row, result], { origin: "unexpected_control" });
    }
  }
});

test("T02-B | BUG-014 갱신과 섞인 도구 요청·거부·서버 사용·하위 작업과 한도·과금 신호가 우선한다", () => {
  for (const [change, signalKind] of [
    [{ event: { type: "tool_use" } }, "request"], [{ message: { content: [{ type: "tool_use" }] } }, "request"],
    [{ content_block: { type: "tool_use" } }, "request"], [{ stop_reason: "tool_use" }, "request"],
    [{ tool_use_id: "합성비공개" }, "activity"], [{ agent_id: "합성비공개" }, "activity"],
    [{ permission_denials: ["합성비공개"] }, "denied"], [{ usage: { server_tool_use: { web_search_requests: 1 } } }, "usage"],
  ] as const) {
    rejected([{ ...notice, ...change }, init, result], { code: "tool", signalKind });
    rejected([notice, init, { ...result, ...change }], { code: "tool", signalKind });
  }
  rejected([notice, { type: "system", subtype: "hook_started" }, init, result], { code: "tool" });
  rejected([notice, init, { ...rate, rate_limit_info: { status: "rejected" } }, result], { code: "limit" });
  rejected([notice, init, { ...rate, rate_limit_info: { status: "allowed", isUsingOverage: true } }, result],
    { code: "billing" });
});

test("T02-B | BUG-014 갱신 대기 중 표준 오류·취소와 초기화 실패가 오면 즉시 폐기하고 뒤늦은 출력은 무시한다", async () => {
  for (const variant of ["stderr", "cancelled", "tools"] as const) {
    const parent = new AbortController();
    const risks: CliFailure[] = [];
    let interrupted = false;
    const driver: ProcessDriver = {
      mode: "mock", strictModelOutput: true,
      onRisk(error) { risks.push(error); },
      async run(_command, signal, send) {
        send("stdout", Buffer.from(lines([notice]) + "\n"));
        assert.equal(signal.aborted, false);
        if (variant === "cancelled") parent.abort();
        else if (variant === "stderr") send("stderr", Buffer.from("합성비공개"));
        else send("stdout", Buffer.from(lines([{ ...init, tools: ["합성비공개"] }]) + "\n"));
        interrupted = signal.aborted;
        send("stdout", Buffer.from(lines([init, result]) + "\n"));
        return 0;
      },
    };
    await assert.rejects(execute(driver, { purpose: "model", provider: "claude", input: "합성", executable: "mock" },
      parent.signal), { code: variant === "tools" ? "tool" : variant === "stderr" ? "unexpected" : "cancelled" });
    assert.equal(interrupted, true);
    assert.equal(risks.length, variant === "cancelled" ? 0 : 1);
    assert.doesNotMatch(JSON.stringify(risks), privateFields);
  }
});

async function verifyExchange(rows: unknown[]) {
  const providers: string[] = [];
  const driver = new MockProcess(command => {
    if (command.purpose === "auth") return simulate(command);
    providers.push(command.provider);
    assert.doesNotMatch(command.input, privateFields);
    assert.doesNotMatch(command.input, /공유 금지|note|모든 파일/);
    if (providers.length === 3) assert.ok(command.input.includes('{"eligible":10,"amount":20000000}'));
    if (providers.length === 4) assert.ok(command.input.includes(answer));
    if (command.provider === "claude") return output(lines(rows));
    return { chunks: simulate(command).chunks.filter(chunk => chunk.channel === "stdout"), exitCode: 0, waitMs: 5 };
  }, { strictModelOutput: true });
  const report = await runMockTrial(driver, ready);
  assert.equal(report.status, "completed");
  assert.deepEqual(providers, ["codex", "claude", "claude", "codex"]);
  assert.deepEqual(report.result, totals);
  assert.equal(report.events.length, 4);
  for (const event of report.events) assert.deepEqual(Object.keys(JSON.parse(event.summary)), ["eligible", "amount"]);
  assert.doesNotMatch(JSON.stringify(report), privateFields);
  assert.equal(driver.peak, 2);
  assert.equal(driver.active, 0);
}

test("T02-B | BUG-014 정상 모의 협업은 요청마다 다시 초기화하고 합성 예산의 검산된 숫자만 전달한다", async () => {
  await verifyExchange(valid);
});

test("T02-B | BUG-014 시각이 있는 두 검토도 매번 초기화하며 시각과 식별자를 전달하지 않는다", async t => {
  t.mock.method(Date, "now", () => baseTime);
  await verifyExchange(valid.map(row => ({ ...row, written_at: iso() })));
});

test("T02-B | BUG-014 병렬 단계에서 갱신 위장·도구·한도·과금 신호가 오면 양쪽을 중단하고 교환·재시도를 막는다", async t => {
  t.mock.method(Date, "now", () => baseTime);
  for (const [rows, code, origin, writeOrder] of [
    [[{ ...notice, written_at: "합성비공개" }], "unexpected", "write_time"],
    [[{ ...notice, written_at: iso(-1) }], "unexpected", "write_order", { event: "refresh", reason: "before_stream" }],
    [[{ ...notice, written_at: iso(1) }], "unexpected", "write_order", { event: "refresh", reason: "after_check" }],
    [[{ ...init, written_at: iso(-1) }], "unexpected", "write_order", { event: "init", reason: "before_stream" }],
    [[{ ...init, written_at: iso(1) }], "unexpected", "write_order", { event: "init", reason: "after_check" }],
    [[timed[0], init, { ...result, written_at: iso(-1) }], "unexpected", "write_order",
      { event: "result", reason: "before_stream" }],
    [[{ ...timed[0], unknown: "합성비공개" }], "unexpected", "event_subtype"],
    [[{ ...notice, written_at: null, agent_id: "합성비공개" }], "tool", "stdout"],
    [[timed[0], { ...init, written_at: iso(), tools: ["합성비공개"] }], "tool", "stdout"],
    [[timed[0], init, { ...rate, written_at: false, rate_limit_info: { status: "rejected" } }], "limit", "stdout"],
    [[timed[0], { ...init, written_at: {}, fast_mode_state: "on" }], "billing", "stdout"],
    [[{ ...init, written_at: iso(-1), tools: ["합성비공개"] }], "tool", "stdout"],
    [[{ ...init, written_at: iso(1), fast_mode_state: "on" }], "billing", "stdout"],
    [[notice, { ...init, written_at: iso(1), session_id: id(7) }], "unexpected", "refresh_session"],
    [[{ ...notice, unhooked: [] }, init], "unexpected", "event_subtype"],
    [[notice, notice, init], "unexpected", "refresh_order"],
    [[notice, { ...init, unknown: "합성비공개" }], "unexpected", "refresh_init"],
    [[notice, { ...init, session_id: id(7) }], "unexpected", "refresh_session"],
    [[notice, init, { ...assistant, event: "ui.render" }], "unexpected", "unexpected_control"],
    [[notice, { ...init, plugins: ["합성비공개"] }], "tool", "stdout"],
    [[notice, init, { ...rate, rate_limit_info: { status: "rejected" } }], "limit", "stdout"],
    [[notice, init, { ...rate, rate_limit_info: { status: "allowed", overageEnabled: true } }], "billing", "stdout"],
  ] as const) {
    const driver = new MockProcess(command => {
      if (command.purpose === "auth") return simulate(command);
      if (command.provider === "codex") return { ...simulate(command), waitMs: 500 };
      return output(lines([...rows, result]) + "\n");
    }, { strictModelOutput: true });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, code === "billing" || code === "limit" ? "blocked" : "failed");
    assert.equal(report.code, code);
    assert.equal(report.origin, origin);
    assert.deepEqual(report.writeOrder, writeOrder);
    assert.equal(report.modelCalls, 2);
    assert.deepEqual(report.events, []);
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.peak, 2);
    assert.equal(driver.active, 0);
    assert.doesNotMatch(JSON.stringify(report), privateFields);
  }
});

test("T02-B | BUG-014 세 번째 모의 요청에서 세션이 바뀌면 마지막 전송을 금지한다", async () => {
  let reviews = 0;
  const driver = new MockProcess(command => {
    if (command.purpose === "auth") return simulate(command);
    if (command.provider === "codex") return { chunks: simulate(command).chunks.filter(c => c.channel === "stdout"), exitCode: 0 };
    return output(lines(++reviews === 1 ? valid : [notice, init, { ...result, session_id: id(7) }]));
  }, { strictModelOutput: true });
  const report = await runMockTrial(driver, ready);
  assert.equal(report.status, "failed");
  assert.equal(report.origin, "refresh_session");
  assert.equal(report.modelCalls, 3);
  assert.equal(driver.modelCalls, 3);
  assert.equal(report.events.length, 2);
  assert.equal(driver.active, 0);
  assert.doesNotMatch(JSON.stringify(report), privateFields);
});

test("T02-B | BUG-014 종료 진단은 식별자 없이 통과한 갱신·단계·결과만 남기고 최초 중단을 보존한다", async () => {
  for (const [rows, refresh, stage, resultChecked, failure] of [
    [[{ ...notice, unhooked: [] }], false, "none", false, "event_subtype"],
    [[notice, { ...init, session_id: id(7) }], true, "none", false, "refresh_session"],
    [[notice, init, rate, { ...result, uuid: id(1) }], true, "rate_limit", false, "refresh_session"],
    [[notice, init, assistant, { ...result, event: "ui.render" }], true, "assistant", false, "unexpected_control"],
    [[init, result], false, "init", true, null],
    [valid, true, "assistant", true, null],
  ] as const) {
    const traces: unknown[] = [];
    const driver: ProcessDriver = new MockProcess(() => output(lines([...rows])), { strictModelOutput: true });
    driver.onClaudeTrace = trace => { traces.push(trace); throw new Error("합성비공개"); };
    const job = execute(driver, { purpose: "model", provider: "claude", input: "합성", executable: "mock" },
      new AbortController().signal);
    if (failure) await assert.rejects(job, { origin: failure });
    else assert.deepEqual(await job, { purpose: "model", text: answer });
    assert.deepEqual(traces, [{ refresh, stage, result: resultChecked }]);
    assert.doesNotMatch(JSON.stringify(traces), privateFields);
  }
});
