import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareRunner } from "../src/providers/cli.ts";
import { CliFailure } from "../src/providers/failure.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { execute, limits, type ProcessDriver } from "../src/providers/process.ts";
import { windowsUtc } from "../src/providers/windows-utc.ts";
import { output, response, simulate } from "./fixtures/cli.ts";
import { ready } from "./fixtures/readiness.ts";

for (const provider of ["codex", "claude"] as const) {
  const job = {
    provider, role: "writer", taskId: "합성 작업", attemptId: "첫 시도", input: "검산 & echo 테스트",
  } as const;
  const request = { provider, executable: ready(provider).executable!, purpose: "model", input: job.input } as const;

  test(`T02-A | ${provider} 실행기는 표준 오류를 분리하고 한 시도에서 한 번만 결과를 낸다`, async () => {
    const driver = new MockProcess(simulate);
    const { signal } = new AbortController();
    const activate = await prepareRunner(driver, ready, job, signal);
    const runner = activate();
    const collect = async () => {
      const events = [];
      for await (const event of runner.run(job, signal)) events.push(event);
      return events;
    };
    const events = await collect();
    assert.equal(events.length, 1);
    const [event] = events;
    assert.ok(event);
    assert.equal(event.kind, "result");
    assert.equal(event.source, provider);
    assert.equal(event.taskId, job.taskId);
    assert.equal(event.attemptId, job.attemptId);
    assert.ok("mode" in event && event.mode === "mock");
    assert.doesNotMatch(event.summary, /합성 진단/);
    await assert.rejects(collect(), { code: "denied" });
    assert.equal(driver.modelCalls, 1);
    assert.equal(driver.active, 0);
  });

  test(`T02-A | ${provider} 표준 출력과 오류 합산 4MiB 초과 시 즉시 중단한다`, async () => {
    const valid = response(provider, "합성 성공");
    const size = valid.chunks.reduce((sum, chunk) => sum + Buffer.byteLength(chunk.data), 0);
    for (const extra of [0, 1]) {
      const driver = new MockProcess(() => ({
        chunks: [...valid.chunks, { channel: "stderr", data: Buffer.alloc(limits.bytes - size + extra, 32) }],
        exitCode: 0,
      }));
      const promise = execute(driver, request, new AbortController().signal);
      if (extra) await assert.rejects(promise, { code: "overflow" });
      else assert.deepEqual(await promise, { purpose: "model", text: "합성 성공" });
      assert.equal(driver.active, 0);
    }
  });

  test(`T02-B | ${provider} 최초 확인 뒤 바뀐 작업·시도·역할·입력은 실행할 수 없다`, async () => {
    const driver = new MockProcess(simulate);
    const { signal } = new AbortController();
    const activate = await prepareRunner(driver, ready, job, signal);
    const runner = activate();
    for (const change of [
      { taskId: "별도 작업" }, { attemptId: "새 시도" }, { role: "reviewer" }, { input: "다른 본문" },
    ] as const) {
      await assert.rejects(runner.run({ ...job, ...change }, signal)[Symbol.asyncIterator]().next(),
        { code: "denied" });
    }
    assert.equal(driver.authChecks, 1);
    assert.equal(driver.modelCalls, 0);
  });

  test(`T02-A | ${provider} 시간 초과·사용자 취소·시작 전 취소를 구분하고 정리한다`, async () => {
    assert.equal(limits.timeoutMs, 120_000);
    const driver = new MockProcess(() => ({ ...response(provider, "늦은 결과"), waitMs: 30_000 }));
    const controller = new AbortController();
    await assert.rejects(execute(driver, request, controller.signal, { ...limits, timeoutMs: 10 }),
      { code: "timeout" });
    assert.equal(driver.active, 0);
    const running = execute(driver, request, controller.signal);
    assert.equal(driver.active, 1);
    controller.abort();
    await assert.rejects(running, { code: "cancelled" });
    await assert.rejects(execute(driver, request, controller.signal), { code: "cancelled" });
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.active, 0);
  });

  test(`T02-A | ${provider} 손상·비정상 종료·실행 실패·한도 오류를 구분한다`, async () => {
    for (const [code, script] of [
      ["malformed", () => output("{잘못된 줄\n")],
      ["exit", () => ({ ...response(provider, "무시"), exitCode: 1 })],
      ["process", () => { throw new Error("공유 금지"); }],
      ["limit", () => ({ chunks: [{ channel: "stderr", data: "rate limit 공유 금지" }], exitCode: 1 } as const)],
    ] as const) {
      const driver = new MockProcess(script);
      await assert.rejects(execute(driver, request, new AbortController().signal), (error: Error) => {
        assert.ok("code" in error && error.code === code);
        assert.doesNotMatch(error.message, /공유 금지|잘못된 줄/);
        return true;
      });
      assert.equal(driver.active, 0);
    }
  });

  test(`T02-A | ${provider} 취소 뒤 대역이 늦게 성공을 보내도 무시한다`, async () => {
    const controller = new AbortController();
    const driver: ProcessDriver = {
      mode: "mock",
      async run(_, signal, receive) {
        controller.abort();
        assert.equal(signal.aborted, true);
        receive("stdout", Buffer.from("공유 금지"));
        return 0;
      },
    };
    await assert.rejects(execute(driver, request, controller.signal), { code: "cancelled" });
  });

  test(`T02-A | ${provider} 정상 최종 출력과 종료 0도 표준 오류의 실패를 덮지 못한다`, async () => {
    for (const [message, code] of [
      ["HTTP 429", "limit"], ["session expired", "expired"], ["invalid_api_key", "provider_error"],
      ["ERROR_CODE", "provider_error"], ["추가 결제 필요", "billing"], ["미분류 오류", "provider_error"],
    ] as const) {
      const driver = new MockProcess(() => ({
        chunks: [...response(provider, "합성 결과").chunks, { channel: "stderr", data: "\n" + message }],
        exitCode: 0,
      }));
      await assert.rejects(execute(driver, request, new AbortController().signal), { code });
      assert.equal(driver.active, 0);
    }
  });
}

const sample = { provider: "codex", executable: ready("codex").executable!, purpose: "model", input: "합성 요청" } as const;

test("T02-B | BUG-013 Codex는 첫 비공백 조각의 접두사만 분류하고 즉시 중단한다", async () => {
  for (const [prefix, kind, warning, line] of [
    ["error: unexpected argument ", "arguments"],
    ["Error: Unknown feature flag: ", "arguments"],
    ["Error parsing -c overrides: ", "config"],
    ["Error loading config.toml:\n", "config"],
    ["Error loading rules:\n", "rules"],
    ["warning: Untrusted project-local configuration is disabled. ", "project", "project", "open"],
    ["Not inside a trusted directory and --skip-git-repo-check was not specified.", "git"],
    ["WARNING: proceeding, even though we could not create PATH aliases: ", "path", "aliases", "open"],
    ["WARNING: failed to clean up stale arg0 temp dirs: ", "path", "cleanup", "open"],
    ["Error finding codex home: ", "home"],
    ["Failed to read prompt from stdin: ", "stdin"],
    ["Could not create otel exporter: ", "telemetry"],
    ["2026-01-01T00:00:00.123456Z  \x1b[33mWARN\x1b[0m codex_mcp_startup: ", "mcp", "mcp", "open"],
    ["Error: app-server stream disconnected: ", "connection"],
    ["\x1b[31mwarning:\x1b[0m tool_call\nError loading rules: ", "warning", "direct", "ended"],
    ["ERROR codex_test: Error loading rules: ", "error"],
    ["\x1b[33m", "prefix"],
    ["2026-01-01T00:00:00.123Z ", "prefix"],
    ["W", "unknown"], ["b", "unknown"], ["합성 경로\\warning: ", "unknown"],
    ["한 줄\nwarning: ", "unknown"], ["\x1b[0m".repeat(128) + "Error loading rules:", "prefix"],
    ["2026-01-01T00:00:00Z\u2028WARN codex_mcp_startup: ", "prefix"],
  ] as const) {
    const notices: CliFailure[] = [];
    let stopped = false;
    const driver: ProcessDriver = {
      mode: "mock", strictModelOutput: true,
      onRisk(error) { notices.push(error); },
      async run(_, signal, receive) {
        receive("stderr", Buffer.from(" \r\n\t"));
        receive("stderr", Buffer.from("\r\n " + prefix));
        stopped = signal.aborted && notices.length === 1;
        receive("stderr", Buffer.from("illing 비공개"));
        receive("stdout", Buffer.from('{"type":"turn.started"}\n'));
        return 0;
      },
    };
    await assert.rejects(execute(driver, sample, new AbortController().signal), error => {
      assert.ok(error instanceof CliFailure);
      assert.equal(error.code, "unexpected");
      assert.equal(error.origin, "stderr");
      assert.equal(error.signalKind, undefined);
      assert.deepEqual(error.stderrDetail, { kind, stage: "none", ...(warning ? { warning, line } : {}) });
      assert.deepEqual(error.stderrDetail, notices[0]?.stderrDetail);
      assert.equal(error.message, notices[0]?.message);
      assert.doesNotMatch(error.message + JSON.stringify(notices), /비공개|합성 경로|tool_call|2026-|\\u001b|codex_test/);
      return true;
    });
    assert.ok(stopped);
    assert.equal(notices.length, 1);
  }
});

const approvalWarning = "WARNING: This thread is configured to ask a human for approval.";

test("T02-B | BUG-013 첫 경고의 문구·형식·줄 경계를 고정값으로만 보고한다", async () => {
  for (const [first, warning, line] of [
    [approvalWarning + "\r\n비공개", "approval", "ended"],
    ["Warning: -c/--config for fixture_key is deprecated. Set fixture_key in config.toml.", "other_option", "open"],
    ["Warning: -c/--config for web_search.extra is deprecated.\n", "other_option", "ended"],
    ["Warning: -c/--config for agents.enabled is deprecated", "direct", "open"],
    ["Warning: -c/--config for model_reasoning_effort is deprecated.fixture", "direct", "open"],
    ["Warning: -c/--config for constructor is deprecated.", "other_option", "open"],
    ["WARNING: OTel headers helper failed; telemetry is not being exported: 비공개", "otel_headers", "open"],
    ["Warning: no last agent message; wrote empty content to C:\\private\\fixture", "last_message", "open"],
    ["WARNING:", "label", "open"],
    ["\x1b[33mWARN\x1b[0m ", "log_label", "open"],
    ["2026-01-01T00:00:00Z WARN codex_mcp", "log", "open"],
    ["WARN codex_mcp_startup_extra: 비공개", "log", "open"],
    ["WARN codex_mcp_startup::fixture: 비공개", "log", "open"],
    ["WARN fixture: " + approvalWarning, "log", "open"],
    [approvalWarning + "fixture", "direct", "open"],
    ["Warning: -c/--config for fixture_key is deprecated.fixture", "direct", "open"],
    ["warning: 비공개\u2028" + approvalWarning, "direct", "ended"],
    ["Warning: -c/--config for fixture_key", "direct", "open"],
    ["warning:".padEnd(511, "x") + "\n", "direct", "ended"],
    ["warning:".padEnd(512, "x"), "direct", "open"],
    ["warning:".padEnd(512, "x") + "\n", "direct", "bounded"],
  ] as const) {
    const alerts: CliFailure[] = [];
    let immediate = false;
    const driver: ProcessDriver = {
      mode: "mock", strictModelOutput: true,
      onRisk(error) { alerts.push(error); },
      async run(_, signal, receive) {
        receive("stderr", Buffer.from(first));
        immediate = signal.aborted && alerts.length === 1;
        receive("stderr", Buffer.from("billing"));
        receive("stdout", Buffer.from('{"type":"thread.started"}\n'));
        return 0;
      },
    };
    await assert.rejects(execute(driver, sample, new AbortController().signal), error => {
      assert.ok(error instanceof CliFailure);
      assert.equal(error.code, "unexpected");
      assert.equal(error.origin, "stderr");
      assert.equal(error.signalKind, undefined);
      assert.deepEqual(error.stderrDetail, { kind: "warning", stage: "none", warning, line });
      assert.deepEqual(alerts[0]?.stderrDetail, error.stderrDetail);
      assert.equal(error.message, alerts[0]?.message);
      assert.doesNotMatch(error.message + JSON.stringify(alerts), /비공개|fixture|private|codex_mcp|billing|2026-|WARNING|OTel/);
      return true;
    });
    assert.ok(immediate);
    assert.equal(alerts.length, 1);
  }
});

test("T02-B | BUG-013 승인 경고가 어느 위치에서 잘려도 첫 조각에서 중단하고 뒷부분은 사용하지 않는다", async () => {
  for (let split = 1; split < approvalWarning.length; split++) {
    let immediate = false;
    const driver: ProcessDriver = {
      mode: "mock", strictModelOutput: true,
      async run(_, signal, receive) {
        receive("stderr", Buffer.from(approvalWarning.slice(0, split)));
        immediate = signal.aborted;
        receive("stderr", Buffer.from(approvalWarning.slice(split) + "\n"));
        return 0;
      },
    };
    await assert.rejects(execute(driver, sample, new AbortController().signal), error => {
      assert.ok(error instanceof CliFailure);
      assert.equal(error.code, "unexpected");
      assert.equal(error.origin, "stderr");
      assert.notEqual(error.stderrDetail?.warning, "approval");
      assert.notEqual(error.stderrDetail?.line, "ended");
      return true;
    });
    assert.ok(immediate);
  }
});

test("T02-B | BUG-013 중단 알림에서 정규식의 마지막 입력과 캡처로 합성 원문을 읽을 수 없다", async () => {
  for (const [text, code] of [
    ["Warning: -c/--config for fixture_key is deprecated. 비공개", "unexpected"],
    ["Error loading config.toml: 비공개", "unexpected"],
    ["비공개 billing", "billing"],
    ["비공개\n경고", "unexpected"],
  ] as const) {
    let clean = false;
    const driver: ProcessDriver = {
      mode: "mock", strictModelOutput: true,
      onRisk() {
        clean = [RegExp.input, RegExp.lastMatch, RegExp.$1, RegExp.leftContext, RegExp.rightContext]
          .every(value => value === "");
      },
      async run(_, _signal, receive) {
        receive("stderr", Buffer.from(text));
        return 0;
      },
    };
    await assert.rejects(execute(driver, sample, new AbortController().signal), { code });
    assert.ok(clean);
  }
});

test("T02-B | BUG-013 위험 신호는 조각 전체에서 우선하며 다른 실행 경로에 세부 분류를 붙이지 않는다", async () => {
  for (const [provider, strict, data, code] of [
    ["codex", true, "warning: " + "x".repeat(1024) + "\n추가 결제", "billing"],
    ["codex", true, "Warning: -c/--config for web_search is deprecated.\n추가 결제", "billing"],
    ["codex", true, approvalWarning + "\nHTTP 429 billing", "limit"],
    ["codex", true, approvalWarning + " unauthorized", "expired"],
    ["claude", true, approvalWarning, "unexpected"],
    ["codex", true, "Error loading rules:\nHTTP 429 billing", "limit"],
    ["codex", true, "Error: unauthorized 429", "expired"],
    ["codex", true, Buffer.from([0xff]), "malformed"],
    ["claude", true, "Error loading config.toml: ", "unexpected"],
    ["codex", false, "Error loading config.toml: ", "provider_error"],
  ] as const) {
    const driver = new MockProcess(() => ({ chunks: [{ channel: "stderr", data }], exitCode: 0 }),
      strict ? { strictModelOutput: true } : undefined);
    await assert.rejects(execute(driver, { ...sample, provider }, new AbortController().signal), error => {
      assert.ok(error instanceof CliFailure);
      assert.equal(error.code, code);
      assert.equal(error.origin, "stderr");
      assert.equal(error.stderrDetail, undefined);
      return true;
    });
    assert.equal(driver.active, 0);
  }
});

test("T02-B | BUG-013 Codex는 표준 오류 직전까지 검사가 끝난 마지막 사건만 구분한다", async () => {
  const answer = '{"type":"item.completed","item":{"type":"agent_message","text":"공유 금지"}}\n';
  for (const [stdout, stage] of [
    [Buffer.alloc(0), "none"],
    [Buffer.of(0xe3), "bytes"],
    [" \r\n", "bytes"],
    ['{"type":"thread.started"}', "bytes"],
    ['{"type":"thread.started"}\n{"type":"turn.started"}', "thread"],
    ['{"type":"turn.started"}\n', "turn"],
    [answer, "item"],
    [answer + '{"type":"turn.completed"}\n', "complete"],
  ] as const) {
    const driver = new MockProcess(() => ({
      chunks: [{ channel: "stdout", data: stdout }, { channel: "stderr", data: "warning: 비공개" }], exitCode: 0,
    }), { strictModelOutput: true });
    await assert.rejects(execute(driver, sample, new AbortController().signal), error => {
      assert.ok(error instanceof CliFailure);
      assert.deepEqual(error.stderrDetail, { kind: "warning", stage, warning: "direct", line: "open" });
      assert.doesNotMatch(error.message + JSON.stringify(error), /공유 금지|비공개|turn\.|agent_message/);
      return true;
    });
  }
});

test("T02-B | BUG-013 경고 종류와 줄 경계는 검증한 조합만 재구성한다", () => {
  const base = { kind: "warning", stage: "none" } as const;
  const fixed = { ...base, warning: "approval", line: "ended" } as const;
  const copy = (detail: unknown) => new CliFailure("unexpected", undefined, "stderr", detail as never);
  const ok = copy({ ...fixed, raw: "비공개" });
  assert.deepEqual(ok.stderrDetail, fixed);
  assert.ok(Object.isFrozen(ok.stderrDetail));
  for (const invalid of ["__proto__", "constructor", "toString", "비공개", ["approval"], { toString: () => "ended" }]) {
    for (const detail of [{ ...fixed, warning: invalid }, { ...fixed, line: invalid }]) {
      const failure = copy(detail);
      assert.deepEqual(failure.stderrDetail, base);
      assert.doesNotMatch(failure.message + JSON.stringify(failure), /비공개|__proto__|constructor|toString/);
    }
  }
  assert.deepEqual(copy({ ...fixed, warning: "cleanup" }).stderrDetail, base);
  assert.deepEqual(copy(Object.assign(Object.create(fixed), base)).stderrDetail, base);
  assert.equal(copy(Object.create(fixed)).stderrDetail, undefined);
});

test("T02-B | BUG-013 세부 분류에 외부 값·상속 이름·부가 필드를 전달할 수 없다", () => {
  const extra = { kind: "warning", stage: "none", raw: "비공개" } as const;
  const failure = new CliFailure("unexpected", undefined, "stderr", extra);
  assert.deepEqual(failure.stderrDetail, { kind: "warning", stage: "none" });
  assert.ok(Object.isFrozen(failure.stderrDetail));
  assert.equal(new CliFailure("unexpected", undefined, "stdout", extra).stderrDetail, undefined);
  assert.equal(new CliFailure("billing", undefined, "stderr", extra).stderrDetail, undefined);
  for (const value of ["__proto__", "toString", "constructor", "비공개", ["warning"], { toString: () => "none" }]) {
    for (const detail of [{ ...extra, kind: value }, { ...extra, stage: value }]) {
      const invalid = new CliFailure("unexpected", undefined, "stderr", detail as never);
      assert.equal(invalid.stderrDetail, undefined);
      assert.doesNotMatch(invalid.message + JSON.stringify(invalid), /비공개|__proto__|constructor|toString/);
    }
  }
});

test("T02-B | 실연동 정책 대역은 미확인 사건·진단·손상 신호에서 상대 중단을 즉시 요청한다", async t => {
  t.mock.method(windowsUtc, "now", Date.now);
  for (const [provider, channel, line, expected, origin] of [
    ["codex", "stdout", '{"type":"future.notice","detail":"비공개"}', "unexpected", "event_type"],
    ["codex", "stdout", '{"type":"thread.started","subtype":"future"}', "unexpected", "event_subtype"],
    ["codex", "stdout", '{"type":"item.started","item":{"type":"future_action"}}', "unexpected", "item_type"],
    ["codex", "stdout", '{"type":"item.updated","item":{"type":"reasoning","subtype":"future"}}', "unexpected", "item_subtype"],
    ["codex", "stdout", '{"type":"item.completed","item":{"type":"agent_message","phase":"future"}}', "unexpected", "item_phase"],
    ["codex", "stdout", '{"type":"item.started","item":{"type":"web_search"}}', "tool", "stdout"],
    ["claude", "stdout", '{"type":"system","subtype":"future_event"}', "unexpected", "event_subtype"],
    ["claude", "stdout", '{"type":"assistant","message":{"content":[{"type":"future"}]}}', "unexpected", "content_block"],
    ["claude", "stdout", '{"type":"assistant","message":{}}', "unexpected", "message"],
    ["claude", "stdout", '{"type":"assistant","message":{"content":[],"stop_reason":"future"}}', "unexpected", "stop_reason"],
    ["claude", "stdout", '{"type":"system","subtype":"init","tools":["비공개"]}', "tool", "stdout"],
    ["codex", "stderr", "비공개", "unexpected", "stderr"],
    ["claude", "stderr", "billing", "billing", "stderr"],
    ["claude", "stdout", "{", "malformed", "stdout"],
  ] as const) {
    const risks: CliFailure[] = [];
    let immediate = false;
    const driver: ProcessDriver = {
      mode: "live", strictModelOutput: false, // 모의 옵션으로 실연동 차단을 해제할 수 없다.
      onRisk(error) { risks.push(error); },
      async run(_, signal, receive) {
        receive(channel, Buffer.from(line + "\n"));
        immediate = signal.aborted && risks.length === 1;
        receive("stdout", Buffer.from('{"type":"result","subtype":"success","is_error":false,"stop_reason":"end_turn","result":"늦은 응답"}\n'));
        return 0;
      },
    };
    await assert.rejects(execute(driver, { ...sample, provider }, new AbortController().signal), error => {
      assert.ok(error instanceof CliFailure);
      assert.equal(error.code, expected);
      assert.equal(error.origin, origin);
      assert.equal(error.message, risks[0]?.message);
      assert.match(error.message, channel === "stderr" ? /표준 오류/ : /표준 출력/);
      return true;
    });
    assert.ok(immediate);
    assert.deepEqual(risks.map(e => [e.code, e.origin]), [[expected, origin]]);
    assert.doesNotMatch(JSON.stringify(risks) + risks[0]?.message, /비공개|늦은 응답|future|web_search/);
  }
});

test("T02-B | 분할된 표준 오류와 개행 없는 마지막 사건도 최초 검사 위치만 알린다", async () => {
  for (const [channel, input, code, origin, firstStopByte] of [
    ["stderr", Buffer.from(" \r\n비공개"), "unexpected", "stderr", 6],
    // 결제 문구가 완성되기 전이라도 비공백 첫 바이트에서 즉시 중단한다.
    ["stderr", Buffer.from("billing"), "unexpected", "stderr", 1],
    ["stdout", Buffer.from('{"type":"비공개"}'), "unexpected", "event_type", undefined],
    ["stderr", Buffer.of(0xea, 0xb0), "malformed", "stderr", undefined],
    ["stdout", Buffer.of(0xea, 0xb0), "malformed", "stdout", undefined],
  ] as const) {
    const risks: CliFailure[] = [];
    let stoppedAt: number | undefined;
    const driver: ProcessDriver = {
      mode: "live",
      onRisk(error) { risks.push(error); throw Error("합성 예외 원문"); },
      async run(_, signal, receive) {
        for (const [index, byte] of input.entries()) {
          receive(channel, Buffer.of(byte));
          if (signal.aborted) stoppedAt ??= index + 1;
        }
        if (signal.aborted) receive("stdout", Buffer.from('{"type":"billing"}\n'));
        return 0;
      },
    };
    await assert.rejects(execute(driver, sample, new AbortController().signal), { code, origin });
    assert.equal(stoppedAt, firstStopByte);
    assert.deepEqual(risks.map(e => [e.code, e.origin]), [[code, origin]]);
    assert.doesNotMatch(JSON.stringify(risks) + risks[0]?.message, /비공개|합성 예외/);
  }
});

test("T02-B | 외부 문자열이나 객체를 진단 분류로 사용할 수 없다", () => {
  for (const value of ["비공개", "__proto__", "constructor", "toString", ["stderr", "비공개"],
    { toString: () => "stderr", raw: "비공개" }]) {
    const failure = new CliFailure("tool", value as never, value as never);
    assert.equal(failure.signalKind, undefined);
    assert.equal(failure.origin, undefined);
    assert.equal(new CliFailure(value as never).code, "process");
    assert.doesNotMatch(failure.message + JSON.stringify(failure), /비공개|__proto__|constructor|toString/);
  }
});

test("T02-B | 실연동 정책 대역에서 정상적인 초기화·추론·본문·완료를 수락한다", async t => {
  t.mock.method(windowsUtc, "now", Date.now);
  const events = {
    codex: [{ type: "thread.started" }, { type: "turn.started" }, { type: "item.started", item: { type: "reasoning" } },
      { type: "item.completed", item: { type: "agent_message", text: "합성" } }, { type: "turn.completed" }],
    claude: [{ type: "system", subtype: "init", tools: [], plugins: [] },
      { type: "rate_limit_event", rate_limit_info: { status: "allowed" } },
      { type: "assistant", message: { content: [{ type: "thinking" }, { type: "text", text: "합성" }] } },
      { type: "result", subtype: "success", stop_reason: "end_turn", is_error: false, result: "합성" }],
  };
  for (const provider of ["codex", "claude"] as const) {
    const driver: ProcessDriver = {
      mode: "live",
      async run(_, _signal, receive) {
        receive("stderr", Buffer.from(" \r\n"));
        for (const event of events[provider]) receive("stdout", Buffer.from(JSON.stringify(event) + "\n"));
        return 0;
      },
    };
    assert.deepEqual(await execute(driver, { ...sample, provider }, new AbortController().signal),
      { purpose: "model", text: "합성" });
  }
});

test("T02-B | 모델 표준 오류가 한 바이트씩 들어와도 위험을 확인한 즉시 중단하고 최초 원인만 알린다", async () => {
  for (const [text, code] of [
    ["추가 결제", "billing"], ["사용 크레딧", "billing"], ["credit", "billing"],
    ["사용 한도", "limit"], ["rate_limit", "limit"], ["HTTP 429", "limit"],
    ["인증 만료", "expired"], ["authentication failed", "expired"],
  ] as const) {
    const risks: CliFailure[] = [];
    const parent = new AbortController();
    let stopped = false;
    const driver: ProcessDriver = {
      mode: "mock",
      onRisk(error) { risks.push(error); parent.abort(); },
      async run(_, signal, receive) {
        for (const byte of Buffer.from("info: 합성 진단\n공유 금지 " + text)) receive("stderr", Buffer.of(byte));
        stopped = signal.aborted && risks.length === 1;
        receive("stderr", Buffer.from("credit limit expired"));
        receive("stdout", Buffer.from("늦은 응답\n"));
        throw new CliFailure("cancelled");
      },
    };
    await assert.rejects(execute(driver, sample, parent.signal), { code });
    assert.equal(stopped, true);
    assert.deepEqual(risks.map(risk => risk.code), [code]);
    assert.doesNotMatch(JSON.stringify(risks), /공유 금지|늦은 응답/);
  }
});

test("T02-B | 같은 조각의 첫 위험과 개행 없는 마지막 제어 사건도 병렬 중단 신호로 전달한다", async () => {
  for (const [channel, text, code] of [
    ["stderr", "한도 도달 뒤 크레딧 사용", "limit"],
    ["stderr", "인증 만료 후 결제 안내", "expired"],
    ["stdout", '{"type":"billing.warning"}', "billing"],
    ["stdout", '{"type":"model.fallback"}\n', "model_unavailable"],
  ] as const) {
    const risks: string[] = [];
    const driver: ProcessDriver = {
      mode: "mock",
      onRisk(error) { risks.push(error.code); throw new Error("공유 금지"); },
      async run(_, _signal, receive) { receive(channel, Buffer.from(text)); return 0; },
    };
    await assert.rejects(execute(driver, sample, new AbortController().signal), { code });
    assert.deepEqual(risks, [code]);
  }
});

test("T02-B | 구독 인증 조회와 위험 없는 모델 답변은 병렬 중단을 요청하지 않는다", async () => {
  const risks: string[] = [];
  let aborted = false;
  const driver: ProcessDriver = {
    mode: "mock",
    onRisk(error) { risks.push(error.code); },
    async run(command, signal, receive) {
      if (command.purpose === "auth") receive("stderr", Buffer.from("Not logged in"));
      else {
        for (const byte of Buffer.from("info: 합성 확인")) receive("stderr", Buffer.of(byte));
        receive("stdout", Buffer.from(
          '{"type":"item.completed","item":{"type":"agent_message","text":"결제 429 만료"}}\n{"type":"turn.completed"}',
        ));
      }
      aborted ||= signal.aborted;
      return command.purpose === "auth" ? 1 : 0;
    },
  };
  const signal = new AbortController().signal;
  assert.deepEqual(await execute(driver, { ...sample, purpose: "auth", input: "" }, signal),
    { purpose: "auth", auth: "signed_out" });
  assert.deepEqual(await execute(driver, sample, signal), { purpose: "model", text: "결제 429 만료" });
  assert.equal(aborted, false);
  assert.deepEqual(risks, []);
});
