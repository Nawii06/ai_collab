import assert from "node:assert/strict";
import { test } from "node:test";
import { CliFailure } from "../src/providers/failure.ts";
import { execute, type ProcessDriver } from "../src/providers/process.ts";
import { CliStream } from "../src/providers/stream.ts";

const init = { type: "system", subtype: "init" };
const rate = { type: "rate_limit_event", rate_limit_info: { status: "allowed" } };
const answer = { type: "assistant", message: { content: [{ type: "text", text: "합성비공개" }] } };
const result = { type: "result", is_error: false, result: "합성비공개" };
const encode = (row: unknown) => Buffer.from(JSON.stringify(row) + "\r\n");

test("T02-B | BUG-014 시스템 하위 유형과 자료형을 고정값으로만 구분한다", () => {
  for (const [value, subtype] of [
    [undefined, "missing"], [null, "null"], ["", "blank"], [" \t", "blank"],
    ["status", "status"], ["session_state_changed", "session"], ["api_retry", "retry"],
    ["plugin_install", "install"], ["status.합성비공개", "text"], ["__proto__", "text"],
    [42, "number"], [false, "boolean"], [["합성비공개"], "array"], [{ private: "합성비공개" }, "object"],
  ] as const) {
    const stream = new CliStream("claude", true);
    assert.throws(() => stream.write(encode({ type: "system", subtype: value, message: "합성비공개" })), error => {
      assert.ok(error instanceof CliFailure);
      assert.equal(error.code, "unexpected");
      assert.equal(error.origin, "event_subtype");
      assert.deepEqual(error.claudeDetail, { event: "system", subtype, stage: "none", line: "lf" });
      assert.doesNotMatch(error.message + JSON.stringify(error), /합성비공개|private|__proto__|session_state_changed|api_retry|plugin_install/);
      return true;
    });
  }
});

test("T02-B | BUG-014 기존 위험·오류와 다른 검사 위치에는 Claude 하위 유형을 붙이지 않는다", () => {
  for (const [row, code, origin] of [
    [{ type: "system", subtype: "hook_started" }, "tool", "stdout"],
    [{ type: "system", subtype: "task_started" }, "tool", "stdout"],
    [{ type: "system", subtype: "status", tool_use_id: "합성비공개" }, "tool", "stdout"],
    [{ ...answer, subtype: "future", message: { content: [{ type: "tool_use" }] } }, "tool", "stdout"],
    [{ ...rate, subtype: "future", rate_limit_info: { status: "rejected" } }, "limit", "stdout"],
    [{ ...rate, subtype: "future", rate_limit_info: { status: "allowed", overageEnabled: true } }, "billing", "stdout"],
    [{ ...rate, subtype: "future", rate_limit_info: null }, "malformed", "stdout"],
    [{ type: "system", subtype: "api_retry", error: "authentication_failed" }, "expired", "stdout"],
    [{ type: "system", subtype: "status", effort: "high" }, "model_unavailable", "stdout"],
    [{ ...result, subtype: null }, "provider_error", "stdout"],
    [{ ...result, subtype: "future" }, "provider_error", "stdout"],
    [{ ...result, result: "" }, "malformed", "stdout"],
    [{ ...result, subtype: "success", stop_reason: "future" }, "unexpected", "stop_reason"],
    [{ type: "future", subtype: "status" }, "unexpected", "event_type"],
  ] as const) {
    assert.throws(() => new CliStream("claude", true).write(encode(row)), error => {
      assert.ok(error instanceof CliFailure);
      assert.equal(error.code, code);
      assert.equal(error.origin, origin);
      assert.equal(error.claudeDetail, undefined);
      return true;
    });
  }
  assert.throws(() => new CliStream("codex", true).write(encode({ type: "thread.started", subtype: "status" })),
    { code: "unexpected", origin: "event_subtype", claudeDetail: undefined });
});

test("T02-B | BUG-014 첫 줄 완성 즉시 중단하고 알림에서 정규식 입력·후속 사건을 배제한다", async () => {
  const job = { provider: "claude", executable: "synthetic", purpose: "model", input: "합성" } as const;
  const frame = encode({ ...rate, subtype: "fixtureOnly합성비공개" });
  for (const eof of [false, true]) {
    const notices: CliFailure[] = [];
    let clean = false;
    let stoppedAt = 0;
    const driver: ProcessDriver = {
      mode: "mock", strictModelOutput: true,
      onRisk(error) {
        clean = [RegExp.input, RegExp.lastMatch, RegExp.$1, RegExp.$2, RegExp.leftContext, RegExp.rightContext]
          .every(value => value === "");
        notices.push(error);
      },
      async run(_, signal, receive) {
        receive("stdout", encode(init));
        const data = eof ? frame.subarray(0, -2) : frame;
        for (const [index, byte] of data.entries()) {
          receive("stdout", Buffer.of(byte));
          if (signal.aborted) { stoppedAt = index + 1; break; }
        }
        if (signal.aborted) {
          receive("stdout", encode({ ...result, subtype: "success" }));
          receive("stderr", Buffer.from("billing"));
        }
        return 0;
      },
    };
    await assert.rejects(execute(driver, job, new AbortController().signal), error => {
      assert.ok(error instanceof CliFailure);
      assert.deepEqual(error.claudeDetail, { event: "rate_limit", subtype: "text", stage: "init", line: eof ? "eof" : "lf" });
      assert.equal(notices.length, 1);
      assert.equal(error.message, notices[0]?.message);
      assert.deepEqual(error.claudeDetail, notices[0]?.claudeDetail);
      assert.doesNotMatch(error.message + JSON.stringify(notices), /fixtureOnly|합성비공개|billing/);
      return true;
    });
    assert.ok(clean);
    assert.equal(stoppedAt, eof ? 0 : frame.length);
  }
});

test("T02-B | BUG-014 진단 복제 시 임의 필드와 불가능한 조합을 거부한다", () => {
  const valid = { event: "system", subtype: "status", stage: "init", line: "lf" } as const;
  const make = (detail: unknown) => CliFailure.unexpected("event_subtype", detail as never);
  const initial = make({ ...valid, raw: "합성비공개" });
  initial.message = "합성비공개";
  const copy = CliFailure.copy(initial);
  assert.ok(Object.isFrozen(copy.claudeDetail));
  assert.notEqual(copy.claudeDetail, initial.claudeDetail);
  assert.deepEqual(copy.claudeDetail, valid);
  assert.doesNotMatch(copy.message + JSON.stringify(copy), /합성비공개|raw/);
  for (const key of Object.keys(valid)) {
    for (const bad of ["constructor", "__proto__", "합성비공개", ["init"], null, 1]) {
      assert.equal(make({ ...valid, [key]: bad }).claudeDetail, undefined);
    }
  }
  for (const invalid of [
    Object.create(valid), Object.defineProperty({ ...valid }, "line", { get: () => assert.fail("접근자 실행 금지") }),
    { ...valid, event: "result", subtype: "null" }, { ...valid, event: "rate_limit" },
    { ...valid, event: "assistant", subtype: "missing" }, { ...valid, event: "rate_limit", subtype: "null" },
  ]) assert.equal(make(invalid).claudeDetail, undefined);
  assert.equal(CliFailure.unexpected("event_type", valid).claudeDetail, undefined);
  assert.equal(new CliFailure("billing", undefined, "event_subtype", undefined, valid).claudeDetail, undefined);
});

test("T02-B | BUG-014 정상 사건과 일반 모의 경로의 허용 범위는 그대로 둔다", () => {
  const strict = new CliStream("claude", true);
  for (const row of [init, { ...rate, subtype: null }, { ...answer, subtype: null }, { ...result, subtype: "success" }]) {
    strict.write(encode(row));
  }
  assert.equal(strict.finish(0), result.result);
  const relaxed = new CliStream("claude");
  relaxed.write(encode({ type: "system", subtype: "status" }));
  relaxed.write(encode(result));
  assert.equal(relaxed.finish(0), result.result);
});

test("T02-B | BUG-014 네 사건·직전 단계·개행 조합에서 UTF-8 분할 위치와 무관하게 같은 지점에 중단한다", () => {
  const stages = { none: [], init: [init], rate_limit: [init, rate], assistant: [init, rate, answer] };
  for (const [stage, previous] of Object.entries(stages)) {
    const prefix = Buffer.concat(previous.map(encode));
    for (const [event, row, subtype] of [
      ["system", { type: "system", subtype: "status" }, "status"],
      ["rate_limit", { ...rate, subtype: "fixtureOnly" }, "text"],
      ["assistant", { ...answer, subtype: "fixtureOnly" }, "text"],
      ["result", result, "missing"],
    ] as const) {
      const frame = encode({ ...row, extra: "합성비공개" });
      for (const line of ["lf", "eof"] as const) {
        const data = line === "lf" ? frame : frame.subarray(0, -2);
        for (let i = 0; i <= data.length; i++) {
          const stream = new CliStream("claude", true);
          stream.write(prefix);
          const expected = { code: "unexpected", origin: "event_subtype", claudeDetail: { event, subtype, stage, line } };
          if (line === "lf" && i === data.length) {
            assert.throws(() => stream.write(data), expected);
            continue;
          }
          stream.write(data.subarray(0, i));
          if (line === "lf") assert.throws(() => stream.write(data.subarray(i)), expected);
          else {
            stream.write(data.subarray(i));
            assert.throws(() => stream.finish(0), expected);
          }
        }
      }
    }
  }
});
