import assert from "node:assert/strict";
import { test } from "node:test";
import { CliFailure } from "../src/providers/failure.ts";
import { rejectedClaudeDetail } from "../src/providers/claude-subtype.ts";
import { execute, type ProcessDriver } from "../src/providers/process.ts";
import { CliStream } from "../src/providers/stream.ts";

const init = { type: "system", subtype: "init" };
const rate = { type: "rate_limit_event", rate_limit_info: { status: "allowed" } };
const answer = { type: "assistant", message: { content: [{ type: "text", text: "합성비공개" }] } };
const result = { type: "result", is_error: false, stop_reason: "end_turn", result: "합성비공개" };
const encode = (row: unknown) => Buffer.from(JSON.stringify(row) + "\r\n");

test("T02-B | BUG-014 초기 시스템 안내는 검증한 표지와 첫 줄 단서만 남기고 즉시 거부한다", () => {
  const base = { type: "system", subtype: "informational", level: "warning", tag: "settings_not_in_effect",
    prevent_continuation: true, session_id: "합성비공개" };
  for (const [content, hint] of [
    ["settings ignored", "settings"], ["PowerShell and Bash disabled", "shell"], ["--disallowedTools", "rule"],
    ["safe mode", "safe"], ["model selection", "model"], ["hook", "hook"], ["plugin", "plugin"],
    ["additional credits", "billing"], ["usage limit", "limit"], ["authentication", "auth"], ["--flag", "option"],
    ["notice\nPowerShell", "other"], ["notice\rsettings", "other"], ["x".repeat(512) + " --tools", "other"],
  ]) {
    const stream = new CliStream("claude", true);
    assert.throws(() => stream.write(encode({ ...base, content: content + " 합성비공개" })), error => {
      const cleared = RegExp.input === "" && RegExp.lastMatch === "";
      assert.ok(error instanceof CliFailure && cleared);
      assert.equal(error.code, "unexpected");
      assert.equal(error.origin, "event_subtype");
      assert.deepEqual(error.claudeDetail, { event: "system", subtype: "banner", stage: "none", line: "lf",
        banner: { level: "warning", tag: "settings", stop: "yes", hint } });
      assert.match(error.message, /시스템 안내.*경고.*설정 미적용 태그.*진행 금지 참/);
      assert.doesNotMatch(error.message + JSON.stringify(error), /informational|합성비공개|settings_not_in_effect|PowerShell/);
      return true;
    });
  }
  for (const [data, code] of [
    [{ tool_use_id: "합성비공개" }, "tool"], [{ fastMode: true }, "billing"], [{ error: "quota" }, "limit"],
    [{ error: "unauthorized" }, "expired"], [{ effort: "high" }, "model_unavailable"],
  ] as const) {
    assert.throws(() => new CliStream("claude", true).write(encode({ ...base, ...data })),
      { code, claudeDetail: undefined });
  }
});

test("T02-B | BUG-014 안내 분류는 임의 값과 중첩 접근자를 버리고 다른 사건으로 옮기지 않는다", () => {
  const banner = { level: "info", tag: "other", stop: "no", hint: "other" };
  const base = { event: "system", subtype: "banner", stage: "none", line: "lf", banner };
  const copy = (value: unknown) => CliFailure.copy(CliFailure.unexpected("event_subtype", value as never));
  const clean = copy({ ...base, banner: { ...banner, content: "합성비공개" } });
  assert.deepEqual(clean.claudeDetail, base);
  assert.ok(Object.isFrozen(clean.claudeDetail?.banner));
  assert.equal(copy({ ...base, event: "assistant" }).claudeDetail, undefined);
  assert.equal(copy({ ...base, subtype: "text" }).claudeDetail?.banner, undefined);
  for (const name of Object.keys(banner)) {
    for (const value of ["constructor", "__proto__", null, ["info"], "합성비공개"]) {
      assert.equal(copy({ ...base, banner: { ...banner, [name]: value } }).claudeDetail, undefined);
    }
    const getter = Object.defineProperty({ ...banner }, name, { get: () => assert.fail("접근자 금지") });
    assert.equal(copy({ ...base, banner: getter }).claudeDetail, undefined);
  }
  const row = { type: "system", subtype: "informational", level: "__proto__", tag: "합성비공개",
    prevent_continuation: "false", content: { text: "합성비공개" } };
  const stream = new CliStream("claude", true);
  stream.write(encode(row).subarray(0, -2));
  assert.throws(() => stream.finish(0), { code: "unexpected", origin: "event_subtype", claudeDetail: {
    ...base, line: "eof", banner: { level: "unknown", tag: "other", stop: "invalid", hint: "other" },
  } });
});

test("T02-B | BUG-014 미등록 시스템 사건은 표기와 분류 단서만 남기고 등록 이름으로 자동 보정하지 않는다", () => {
  for (const [subtype, fields, style, topic, structure] of [
    [" INIT ", { claude_code_version: "비공개" }, "variant", "startup", "setup"],
    ["sessionStateChanged", { state: "비공개" }, "variant", "startup", "state"],
    ["settings_changed", { level: "비공개" }, "token", "config", "notice"],
    ["auth_secret", { message: "비공개" }, "token", "access", "message"],
    ["subscription_notice", { usage: {} }, "token", "quota", "usage"],
    ["plugin_change", { plugins: ["비공개"] }, "token", "extension", "control"],
    ["taskDelta", { task_id: "비공개" }, "other", "execution", "control"],
    ["model_info", { content: "비공개" }, "token", "model", "message"],
    ["xyz".repeat(40), { private: "비공개" }, "other", "other", "other"],
  ] as const) {
    const stream = new CliStream("claude", true);
    const data = encode({ type: "system", subtype, ...fields, session_id: "비공개" });
    assert.throws(() => stream.write(data), error => {
      assert.ok(error instanceof CliFailure);
      const copy = CliFailure.copy(error);
      assert.equal(copy.origin, "event_subtype");
      assert.equal(copy.code, "unexpected");
      assert.deepEqual(copy.claudeDetail, { event: "system", subtype: "text", stage: "none", line: "lf",
        unknownSystem: { style, topic, structure } });
      assert.ok(Object.isFrozen(copy.claudeDetail.unknownSystem));
      assert.doesNotMatch(copy.message + JSON.stringify(copy), /비공개|session_id|auth_secret|secret|xyz/);
      const validate = (value: unknown) => CliFailure.unexpected("event_subtype", value as never).claudeDetail;
      for (const name of ["style", "topic", "structure"]) {
        const altered: Record<string, string> = { ...copy.claudeDetail.unknownSystem, [name]: "__proto__" };
        assert.equal(validate({ ...copy.claudeDetail, unknownSystem: altered }), undefined);
      }
      return true;
    });
  }
});

test("T02-B | BUG-014 미등록 첫 사건의 최상위 구조만 구분하고 식별자·오류 필드 값은 노출하지 않는다", () => {
  const base = { type: "system", subtype: "fixture_alpha" };
  for (const [fields, structure] of [
    [{}, "bare"],
    [{ uuid: "합성비공개" }, "metadata"],
    [{ session_id: null }, "metadata"],
    [{ uuid: "합성비공개", session_id: "합성비공개" }, "metadata"],
    [{ uuid: "합성비공개", extra: { plugin_errors: ["합성비공개"] } }, "other"],
    [{ ["__proto__"]: { mcp_server_errors: [] } }, "other"],
    [{ mcp_server_errors: [], mcp_servers: [] }, "mcp"],
    [{ mcp_server_errors: [{ message: "합성비공개" }] }, "mcp"],
    [{ plugin_errors: null }, "plugin"],
    [{ plugin_errors: ["합성비공개"], uuid: "합성비공개" }, "plugin"],
    [{ plugin_errors: [], mcp_server_errors: {} }, "both"],
  ] as const) {
    const stream = new CliStream("claude", true);
    assert.throws(() => stream.write(encode({ ...base, ...fields })), error => {
      assert.ok(error instanceof CliFailure);
      const copy = CliFailure.copy(error);
      assert.equal(copy.code, "unexpected");
      assert.equal(copy.origin, "event_subtype");
      assert.equal(copy.signalKind, undefined);
      assert.deepEqual(copy.claudeDetail, { event: "system", subtype: "text", stage: "none", line: "lf",
        unknownSystem: { style: "token", topic: "other", structure } });
      assert.doesNotMatch(copy.message + JSON.stringify(copy),
        /fixture_alpha|합성비공개|uuid|session_id|extra|__proto__|mcp_server_errors|plugin_errors/);
      return true;
    });
  }
  const row = Object.create({ mcp_server_errors: [] });
  Object.assign(row, base);
  Object.defineProperty(row, "uuid", { enumerable: true, get() { throw new Error("식별자 접근"); } });
  const classify = () => rejectedClaudeDetail("system", row, "none", "lf").unknownSystem?.structure;
  assert.equal(classify(), "metadata");
  Object.defineProperty(row, "plugin_errors", { enumerable: true, get() { throw new Error("오류 값 접근"); } });
  assert.equal(classify(), "plugin");
});

test("T02-B | BUG-014 불완전하거나 미등록인 시작 사건은 이후 초기화가 와도 거부한다", () => {
  for (const [subtype, fields, topic, structure] of [
    ["ui_invalidate", { event: "ui.render", instances: [{ instance_id: "합성비공개" }] }, "render", "uiTargets"],
    ["ui_invalidate", { event: "ui.render", prompts_screened: false }, "render", "uiScreen"],
    ["ui_invalidate", { event: "ui.render", unhooked: [] }, "render", "uiHooks"],
    ["ui_invalidate", { event: "ui.render" }, "render", "uiMissing"],
    ["ui_invalidate", { event: "ui.render " }, "invalidate", "other"],
    ["ui_invalidate", {}, "invalidate", "bare"],
    ["ui_invalidate", { event: { text: "ui.render" } }, "invalidate", "other"],
    ["ui_invalidate", { event: "ui.render", plugin_errors: [] }, "render", "plugin"],
    ["ui_invalidate_v2", { event: "ui.render" }, "other", "other"],
    ["UI_INVALIDATE", { event: "ui.render" }, "other", "other"],
    ["ui_log", { plugin: "합성비공개", text: "합성비공개" }, "uiLog", "other"],
    ["dev_intent", { kind: "합성비공개", trigger: "합성비공개" }, "devIntent", "other"],
    ["future", { text: "ui_invalidate", kind: "dev_intent" }, "other", "other"],
  ] as const) {
    const data = encode({ type: "system", subtype, ...fields });
    for (const prefix of [Buffer.alloc(0), encode(init)]) {
      const stream = new CliStream("claude", true);
      stream.write(prefix);
      stream.write(data.subarray(0, -1));
      assert.throws(() => stream.write(Buffer.concat([data.subarray(-1), encode(init)])), error => {
        assert.ok(error instanceof CliFailure);
        const copy = CliFailure.copy(error);
        assert.equal(copy.code, "unexpected");
        assert.equal(copy.origin, "event_subtype");
        assert.equal(copy.claudeDetail?.stage, prefix.length ? "init" : "none");
        assert.equal(copy.claudeDetail?.unknownSystem?.topic, topic);
        assert.equal(copy.claudeDetail?.unknownSystem?.structure, structure);
        assert.doesNotMatch(copy.message + JSON.stringify(copy), /합성비공개|ui_invalidate|ui\.render|ui_log|dev_intent|instance_id/);
        return true;
      });
      assert.throws(() => stream.finish(0), { code: "malformed" });
    }
  }
});

test("T02-B | BUG-014 엄격 모드는 정상 한도·응답·결과 전에 한 번의 초기화를 요구하고 위험 검사를 우선한다", () => {
  const success = { ...result, subtype: "success" };
  for (const [previous, row, code, origin] of [
    [[], rate, "unexpected", "missing_init"],
    [[], answer, "unexpected", "missing_init"],
    [[], success, "unexpected", "missing_init"],
    [[init], init, "unexpected", "repeated_init"],
    [[init, rate], init, "unexpected", "repeated_init"],
    [[init, answer], init, "unexpected", "repeated_init"],
    [[init], { ...init, tools: ["합성비공개"] }, "tool", "stdout"],
    [[], { ...success, fast_mode: true }, "billing", "stdout"],
    [[], { ...rate, rate_limit_info: { status: "rejected" } }, "limit", "stdout"],
    [[], { type: "system", subtype: "ui_invalidate", event: { type: "tool_use" } }, "tool", "stdout"],
  ] as const) {
    for (const eof of [false, true]) {
      const stream = new CliStream("claude", true);
      for (const event of previous) stream.write(encode(event));
      if (eof) stream.write(encode(row).subarray(0, -2));
      assert.throws(() => eof ? stream.finish(0) : stream.write(encode(row)), { code, origin });
      assert.throws(() => stream.write(encode(success)), { code: "malformed" });
    }
  }
});

test("T02-B | BUG-014 공개 SDK 0.3.356의 system 이름 29개만 대조하면 미등록 분류와 구분된다", () => {
  const groups = {
    identified: ["api_retry", "background_tasks_changed", "commands_changed", "compact_boundary",
      "control_request_progress", "elicitation_complete", "files_persisted", "informational", "local_command_output",
      "memory_recall", "mirror_error", "notification", "permission_denied", "plugin_install", "session_state_changed",
      "session_writes_lost", "status", "task_updated", "thinking_tokens", "worker_shutting_down"],
    tool: ["hook_started", "hook_progress", "hook_response", "task_started", "task_progress", "task_notification"],
    model_unavailable: ["model_refusal_fallback", "model_refusal_no_fallback"],
  };
  assert.equal(new Set(["init", ...Object.values(groups).flat()]).size, 29);
  new CliStream("claude", true).write(encode(init));
  for (const [group, names] of Object.entries(groups)) for (const subtype of names) {
    const stream = new CliStream("claude", true);
    assert.throws(() => stream.write(encode({ type: "system", subtype })), error => {
      assert.ok(error instanceof CliFailure);
      if (group === "identified") {
        assert.equal(error.code, "unexpected");
        assert.equal(error.origin, "event_subtype");
        assert.equal(error.claudeDetail?.event, "system");
        assert.notEqual(error.claudeDetail?.subtype, "text");
      } else {
        assert.equal(error.code, group);
        assert.equal(error.claudeDetail, undefined);
      }
      return true;
    });
  }
});

test("T02-B | BUG-014 SDK 사건의 제어 필드는 단순 이름 대조보다 앞서 중단시킨다", () => {
  const base = { type: "system", uuid: "합성식별자", session_id: "합성식별자" };
  for (const [fields, code] of [
    [{ subtype: "api_retry", attempt: 1, max_retries: 1, retry_delay_ms: 0,
      error_status: 429, error: "rate_limit" }, "limit"],
    [{ subtype: "permission_denied", tool_name: "비공개", tool_use_id: "합성식별자", message: "비공개" }, "tool"],
    [{ subtype: "informational", level: "warning", content: "비공개", tool_use_id: "합성식별자" }, "tool"],
    [{ subtype: "mirror_error", error: "비공개", key: { projectKey: "비공개", sessionId: "합성식별자" } }, "provider_error"],
  ] as const) {
    const stream = new CliStream("claude", true);
    assert.throws(() => stream.write(encode({ ...base, ...fields })), error => {
      assert.ok(error instanceof CliFailure);
      assert.equal(error.code, code);
      assert.equal(error.origin, "stdout");
      assert.equal(error.claudeDetail, undefined);
      assert.doesNotMatch(error.message + JSON.stringify(error), /비공개|합성식별자|projectKey|session_id/);
      return true;
    });
  }
});

test("T02-B | BUG-014 시스템 하위 유형과 자료형을 고정값으로만 구분한다", () => {
  for (const [value, subtype] of [
    [undefined, "missing"], [null, "null"], ["", "blank"], [" \t", "blank"],
    ["status", "status"], ["session_state_changed", "session"], ["api_retry", "retry"],
    ["plugin_install", "install"], ["status.합성비공개", "text"], ["__proto__", "text"],
    ["compact_boundary", "compact"], ["worker_shutting_down", "worker"], ["session_writes_lost", "lost"],
    ["task_updated", "task"], ["background_tasks_changed", "background"], ["commands_changed", "commands"],
    ["control_request_progress", "control"], ["files_persisted", "saved"], ["local_command_output", "local"],
    ["thinking_tokens", "thinking"], ["notification", "notification"], ["permission_denied", "permission"],
    ["memory_recall", "memory"], ["elicitation_complete", "elicitation"], ["mirror_error", "mirror"],
    ["informational.합성비공개", "text"], ["constructor", "text"],
    [42, "number"], [false, "boolean"], [["합성비공개"], "array"], [{ private: "합성비공개" }, "object"],
  ] as const) {
    const stream = new CliStream("claude", true);
    assert.throws(() => stream.write(encode({ type: "system", subtype: value, message: "합성비공개" })), error => {
      assert.ok(error instanceof CliFailure);
      assert.equal(error.code, "unexpected");
      assert.equal(error.origin, "event_subtype");
      const extra = subtype === "text" ? { unknownSystem: {
        style: value === "constructor" ? "token" : "other",
        topic: value === "constructor" || value === "__proto__" ? "other" : "notice", structure: "message",
      } } : {};
      assert.deepEqual(error.claudeDetail, { event: "system", subtype, stage: "none", line: "lf", ...extra });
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

test("T02-B | BUG-014 정상 사건을 유지하고 일반 모의 경로도 미확인 상태와 불완전한 결과를 거부한다", () => {
  const strict = new CliStream("claude", true);
  for (const row of [init, { ...rate, subtype: null }, { ...answer, subtype: null }, { ...result, subtype: "success" }]) {
    strict.write(encode(row));
  }
  assert.equal(strict.finish(0), result.result);
  for (const row of [{ type: "system", subtype: "status" }, result]) {
    assert.throws(() => new CliStream("claude").write(encode(row)), { code: "unexpected", origin: "event_subtype" });
  }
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
