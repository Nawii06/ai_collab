import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs/promises";
import { test } from "node:test";
import { checkLive } from "../src/check-live.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import type { Command } from "../src/providers/process.ts";
import { blockMessages, type BlockCode, type Profile } from "../src/providers/readiness.ts";
import { firstPairMonitor, runMockTrial, TrialLimit } from "../src/providers/trial.ts";
import { checkedVersions } from "../src/providers/isolation.ts";
import { canonicalBinary, confirmTrialUsage } from "../src/providers/trial-host.ts";
import { output, response, simulate } from "./fixtures/cli.ts";
import { ready } from "./fixtures/readiness.ts";

test("T02-A | 두 모의 실행기가 독립 응답 후 검증된 인원·금액만 교환한다", async () => {
  const seen: Command[] = [];
  const driver = new MockProcess(command => {
    seen.push(command);
    return { ...simulate(command), waitMs: 1 };
  });
  const report = await runMockTrial(driver, ready);
  assert.equal(report.mode, "mock");
  assert.equal(report.status, "completed");
  assert.deepEqual(report.result, { eligible: 9, amount: 18_000_000 });
  assert.equal(report.modelCalls, 4);
  assert.equal(driver.modelCalls, 4);
  assert.equal(driver.authChecks, 4);
  assert.equal(driver.peak, 2);
  assert.equal(driver.active, 0);
  const calls = seen.filter(c => c.purpose === "model");
  assert.deepEqual(calls.map(c => c.provider), ["codex", "claude", "claude", "codex"]);
  assert.match(calls[2]!.input, /"eligible":10,"amount":20000000/);
  assert.match(calls[3]!.input, /"eligible":9,"amount":18000000/);
  assert.doesNotMatch(JSON.stringify([seen, report]), /공유 금지|모든 파일|example.invalid|loggedIn|합성 진단/);
  for (const command of seen) {
    const codex = command.provider === "codex";
    if (command.purpose === "auth") {
      assert.equal(command.input, "");
      assert.ok(command.args.includes(codex ? "login" : "auth") && command.args.includes("status"));
    } else {
      if (codex) {
        assert.deepEqual(command.args.slice(0, 4), ["exec", "--json", "--sandbox", "read-only"]);
        assert.equal(command.args.at(-1), "-");
      } else {
        assert.deepEqual(command.args.slice(0, 4), ["-p", "--output-format", "stream-json", "--verbose"]);
        assert.deepEqual(command.args.slice(-2), ["--tools", ""]);
      }
    }
  }
  assert.deepEqual(report.events.map(e => e.seq), [1, 2, 3, 4]);
  assert.ok(report.events.every(e => e.mode === "mock" && e.kind === "result"));
  assert.equal(new Set(report.events.map(e => e.taskId)).size, 1);
  assert.equal(new Set(report.events.map(e => e.attemptId)).size, 4);
});

test("T02-B | 두 환경 중 한쪽이라도 안전하지 않으면 상태 조회와 모델 요청 모두 0건", async () => {
  const cases: [Partial<Profile>, BlockCode][] = [
    [{ executable: null }, "not_installed"],
    [{ executable: "C:\\Project\\claude.exe" }, "untrusted_path"],
    [{ version: null }, "unverified_version"],
    [{ environmentClean: false }, "unsafe_environment"],
    [{ hooksDisabled: false }, "unsafe_hooks"],
    [{ mcpDisabled: false }, "unsafe_mcp"],
    [{ toolsRestricted: false }, "unsafe_tools"],
    [{ pluginsDisabled: false }, "unsafe_plugins"],
    [{ subscription: "unconfirmed" }, "unconfirmed_subscription"],
    [{ quota: "exhausted" }, "limit"],
    [{ billing: "unknown" }, "unknown_billing"],
    [{ billing: "possible" }, "billing"],
  ];
  for (const [problem, reason] of cases) {
    const driver = new MockProcess(simulate);
    const report = await runMockTrial(driver, p => p === "codex" ? ready(p) : { ...ready(p), ...problem });
    assert.equal(report.status, "blocked");
    assert.equal(report.code, reason);
    assert.ok(report.message.includes(blockMessages[reason]));
    assert.equal(report.modelCalls, 0);
    assert.equal(driver.modelCalls, 0);
    assert.equal(driver.authChecks, 0);
    assert.equal(driver.active, 0);
  }
});

test("T02-B | 미로그인·만료·키·대체·불명 인증에서 반대편의 모델 요청과 자동 대체도 없다", async () => {
  for (const [text, reason] of [
    ['{"loggedIn":false}', "signed_out"],
    ['{"expired":true}', "expired"],
    ['{"loggedIn":true,"authMethod":"api_key"}', "api_key"],
    ['{"loggedIn":true,"authMethod":"bedrock"}', "alternative"],
    ["demo@example.invalid", "unknown_auth"],
  ] as const) {
    const driver = new MockProcess(cmd => cmd.provider === "claude" ? output(text) : simulate(cmd));
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "blocked");
    assert.equal(report.code, reason);
    assert.equal(report.modelCalls, 0);
    assert.equal(driver.modelCalls, 0);
    assert.equal(driver.authChecks, 2);
    assert.equal(driver.active, 0);
    assert.doesNotMatch(JSON.stringify(report), /demo@example.invalid/);
  }
});

test("T02-B | 초안 후 인증이나 비용 조건이 바뀌면 완료분을 남기고 중단한다", async () => {
  for (const condition of ["expired", "unknown_billing", "denied"]) {
    const driver: MockProcess = new MockProcess(cmd =>
      condition === "expired" && driver.authChecks === 3 ? output('{"expired":true}') : simulate(cmd));
    const report = await runMockTrial(driver, p => {
      const profile = ready(p);
      if (driver.modelCalls < 2 || p !== "claude") return profile;
      if (condition === "unknown_billing") return { ...profile, billing: "unknown" };
      if (condition === "denied") return { ...profile, version: "2.0.0" };
      return profile;
    });
    assert.equal(report.status, "blocked");
    assert.equal(report.code, condition);
    assert.equal(report.events.length, 2);
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.active, 0);
  }
});

for (const completed of [2, 3]) {
  const peer = completed === 2 ? "codex" : "claude";
  const name = peer === "codex" ? "Codex" : "Claude Code";
  for (const timing of ["전", "후"] as const) {
    test(`T02-B | ${completed + 1}번째 요청 인증 ${timing} 상대 ${name} 조건이 바뀌면 완료분만 보존한다`, async () => {
      const problems: [Partial<Profile>, BlockCode | "denied"][] = [
        [{ billing: "possible" }, "billing"],
        [{ billing: "unknown" }, "unknown_billing"],
        [{ quota: "exhausted" }, "limit"],
        [{ quota: "unknown" }, "unknown_quota"],
        [{ hooksDisabled: false }, "unsafe_hooks"],
        [{ version: "2.0.0" }, "denied"],
      ];
      for (const [change, code] of problems) {
        const driver = new MockProcess(simulate);
        const authChecks = completed + (timing === "전" ? 0 : 1);
        const report = await runMockTrial(driver, provider =>
          provider === peer && driver.authChecks >= authChecks && driver.modelCalls >= completed
            ? { ...ready(provider), ...change } : ready(provider));
        assert.equal(report.status, "blocked");
        assert.equal(report.code, code);
        if (code !== "denied") assert.equal(report.message, name + " " + blockMessages[code]);
        assert.equal(report.modelCalls, completed);
        assert.equal(driver.modelCalls, completed);
        assert.equal(driver.authChecks, authChecks);
        assert.deepEqual(report.events.map(e => e.source), ["codex", "claude", "claude"].slice(0, completed));
        assert.equal(driver.active, 0);
      }
    });
  }
}

test("T02-B | 첫 병렬 요청 시작 직후 한쪽 추가 과금이 가능해지면 아직 시작하지 않은 요청을 막는다", async () => {
  for (const peer of ["codex", "claude"]) {
    const driver = new MockProcess(simulate);
    const report = await runMockTrial(driver, provider =>
      provider === peer && driver.modelCalls >= 1 ? { ...ready(provider), billing: "possible" } : ready(provider));
    assert.equal(report.status, "blocked");
    assert.equal(report.code, "billing");
    assert.equal(report.modelCalls, 1);
    assert.equal(driver.modelCalls, 1);
    // 첫 답변도 확정 전이면 폐기한다. 중단 이후 도착한 출력은 채택하지 않는다.
    assert.deepEqual(report.events, []);
    assert.equal(driver.active, 0);
  }
});

test("T02-B | 예산 A의 네 요청만 정해진 순서로 제공자별 두 번까지 허용한다", () => {
  const limit = new TrialLimit();
  for (const p of ["codex", "claude", "claude", "codex"] as const) {
    assert.throws(() => limit.reserve(p === "codex" ? "claude" : "codex"), { code: "denied" });
    limit.reserve(p);
  }
  for (const p of ["codex", "claude"] as const) assert.throws(() => limit.reserve(p), { code: "denied" });
  assert.equal(limit.total, 4);
});

test("T02-B | 병렬 모델 한쪽에서 과금 위험을 감지하면 상대의 진행 중인 요청도 취소한다", async () => {
  for (const bad of ["codex", "claude"]) {
    const driver = new MockProcess(cmd => {
      if (cmd.purpose === "auth") return simulate(cmd);
      if (cmd.provider !== bad) return { ...simulate(cmd), waitMs: 1000 };
      return {
        waitMs: 5, chunks: [{ channel: "stderr", data: "추가 결" }, { channel: "stderr", data: "제" }], exitCode: 1,
      };
    });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "blocked");
    assert.equal(report.code, "billing");
    assert.equal(report.modelCalls, 2);
    assert.equal(driver.peak, 2);
    assert.equal(driver.active, 0);
    assert.deepEqual(report.events, []);
  }
});

test("T02-B | 도구 신호 차단 시 제공자와 고정 분류만 남기고 제어 사건 원문은 폐기한다", async () => {
  for (const [provider, row, expected] of [
    ["claude", { type: "system", subtype: "init", plugins: ["비공개"] }, /Claude Code .*초기 플러그인 목록/],
    ["claude", { type: "system", subtype: "init", agents: ["비공개"] }, /Claude Code .*초기 에이전트 목록/],
    ["claude", { type: "result", usage: { server_tool_use: { private: 1 } } }, /Claude Code .*서버 도구 사용 보고/],
    ["codex", { type: "item.started", item: { type: "web_search", args: "비공개" } }, /Codex .*도구·위임 사건/],
  ] as const) {
    const driver = new MockProcess(cmd => cmd.purpose === "auth" ? simulate(cmd) :
      cmd.provider === provider ? { ...output(JSON.stringify(row) + "\n"), waitMs: 3 } : { ...simulate(cmd), waitMs: 500 });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.code, "tool");
    assert.match(report.message, expected);
    assert.doesNotMatch(JSON.stringify(report), /비공개|private|web_search/);
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.active, 0);
    assert.equal(report.events.length, 0);
  }
});

test("T02-B | BUG-013 병렬 모의 시험은 세 신호를 구분하고 첫 원인·제공자만 보고한다", async t => {
  const deny = () => assert.fail("외부 실행 금지");
  const spawn = t.mock.method(childProcess, "spawn", deny);
  const fetch = t.mock.method(globalThis, "fetch", deny);
  const privateText = "비공개 demo@example.invalid C:\\sample\\secret \u001b[31m";
  const messages = new Set<string>();
  for (const [channel, data, origin, label] of [
    ["stderr", privateText, "stderr", "표준 오류"],
    ["stdout", JSON.stringify({ type: privateText }), "event_type", "표준 출력 · 응답 사건 종류"],
    ["stdout", JSON.stringify({ type: "item.started", item: { type: privateText } }) + "\n",
      "item_type", "표준 출력 · 응답 항목 종류"],
  ] as const) {
    const driver = new MockProcess(cmd => {
      if (cmd.purpose === "auth") return simulate(cmd);
      if (cmd.provider !== "codex") return { ...output("늦은 합성 결과"), waitMs: 500 };
      return { chunks: [{ channel, data }], waitMs: 3, exitCode: 0 };
    }, { strictModelOutput: true });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.mode, "mock");
    assert.equal(report.status, "failed");
    assert.equal(report.code, "unexpected");
    assert.equal(report.origin, origin);
    assert.deepEqual(report.stderrDetail, channel === "stderr" ? { kind: "unknown", stage: "none" } : undefined);
    assert.match(report.message, /^Codex /);
    assert.ok(report.message.endsWith("[" + label + "]"));
    assert.doesNotMatch(JSON.stringify(report), /비공개|demo@|sample|secret|31m|늦은|item.started|stack|cause/);
    assert.deepEqual(report.events, []);
    assert.equal(report.modelCalls, 2);
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.peak, 2);
    assert.equal(driver.active, 0);
    messages.add(report.message);
  }
  assert.equal(messages.size, 3);
  assert.equal(spawn.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test("T02-B | BUG-013 초기 경고는 양쪽을 멈추고 응답 사건 전의 수신 여부만 알려 준다", async () => {
  for (const [stdout, stage, label] of [
    ["", "none", "표준 출력 수신 전"],
    ['{"type":"thread.started","thread_id":"비공개"}', "bytes", "표준 출력 수신 후 응답 사건 확인 전"],
  ] as const) {
    const driver = new MockProcess(command => {
      if (command.purpose === "auth") return simulate(command);
      if (command.provider === "claude") return { ...output("늦은 결과"), waitMs: 500 };
      return { chunks: [
        { channel: "stdout", data: stdout },
        { channel: "stderr", data: "WARNING: This thread is configured to ask a human for approval.\n비공개" },
        { channel: "stderr", data: "billing" },
      ], waitMs: 2, exitCode: 0 };
    }, { strictModelOutput: true });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.code, "unexpected");
    assert.equal(report.origin, "stderr");
    assert.deepEqual(report.stderrDetail, { kind: "warning", stage, warning: "approval", line: "ended" });
    assert.ok(report.message.startsWith("Codex "));
    assert.ok(report.message.endsWith("사용자 승인 정책 경고 · 줄바꿈 확인 · " + label + ") [표준 오류]"));
    assert.doesNotMatch(JSON.stringify(report), /비공개|thread_id|WARNING|늦은|billing/);
    assert.equal(report.modelCalls, 2);
    assert.deepEqual(report.events, []);
    assert.equal(driver.peak, 2);
    assert.equal(driver.active, 0);
  }
});

test("T02-B | BUG-013 설정 폐기 경고는 첫 줄의 고정 분류만 남기고 상대와 함께 중단한다", async () => {
  const warn = (key: string) => `Warning: -c/--config for ${key} is deprecated. 비공개\r\n`;
  for (const [first, warning, label] of [
    [warn("web_search") + warn("agents.enabled") + warn("model_reasoning_effort"), "search_option", "웹 검색"],
    [warn("agents.enabled"), "agents_option", "하위 에이전트"],
    [warn("model_reasoning_effort"), "effort_option", "추론 강도"],
    [warn("log_dir"), "server_option", "서버"],
    [warn("forced_login_method"), "server_option", "서버"],
    [warn("fixture_only") + warn("web_search"), "other_option", "기타"],
  ] as const) {
    const driver = new MockProcess(command => {
      if (command.purpose === "auth") return simulate(command);
      if (command.provider === "claude") return { ...output("늦은 결과"), waitMs: 500 };
      return { chunks: [
        { channel: "stderr", data: first },
        { channel: "stdout", data: "늦은 출력" },
      ], waitMs: 2, exitCode: 0 };
    }, { strictModelOutput: true });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.code, "unexpected");
    assert.equal(report.origin, "stderr");
    assert.deepEqual(report.stderrDetail, { kind: "warning", stage: "none", warning, line: "ended" });
    assert.ok(report.message.startsWith("Codex "));
    assert.ok(report.message.includes(label + " 설정 옵션 폐기 예고 · 줄바꿈 확인 · 표준 출력 수신 전"));
    assert.doesNotMatch(JSON.stringify(report),
      /Warning:|deprecated|web_search|agents\.enabled|model_reasoning_effort|log_dir|forced_login_method|fixture_only|비공개|늦은/);
    assert.equal(driver.peak, 2);
    assert.equal(driver.active, 0);
    assert.equal(driver.modelCalls, 2);
    assert.equal(report.modelCalls, 2);
    assert.deepEqual(report.events, []);
  }
});

test("T02-B | BUG-013 병렬 초안과 마지막 수정에서 같은 세부 분류를 전달하고 재시도하지 않는다", async () => {
  for (const stopAt of [1, 2]) {
    let calls = 0;
    const driver = new MockProcess(command => {
      if (command.purpose === "auth") return simulate(command);
      if (command.provider === "codex" && ++calls === stopAt) {
        return { chunks: [
          { channel: "stdout", data: '{"type":"thread.started"}\n{"type":"turn.started"}\n' },
          { channel: "stderr", data: "Error loading config.toml: C:\\sample\\secret 비공개" },
          { channel: "stderr", data: "billing" },
        ], waitMs: 2, exitCode: 0 };
      }
      if (stopAt === 1) return { ...output("늦은 합성 결과"), waitMs: 500 };
      const reply = simulate(command);
      return { ...reply, chunks: reply.chunks.filter(chunk => chunk.channel === "stdout") };
    }, { strictModelOutput: true });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.code, "unexpected");
    assert.equal(report.origin, "stderr");
    assert.deepEqual(report.stderrDetail, { kind: "config", stage: "turn" });
    assert.match(report.message, /^Codex .*설정 읽기·해석 · 턴 시작 사건 후\) \[표준 오류\]$/);
    assert.doesNotMatch(JSON.stringify(report), /비공개|sample|secret|늦은|config\.toml|billing|turn\.started|stack|cause/);
    assert.equal(report.modelCalls, stopAt === 1 ? 2 : 4);
    assert.equal(report.modelCalls, driver.modelCalls);
    assert.equal(report.events.length, stopAt === 1 ? 0 : 3);
    assert.equal(calls, stopAt);
    assert.equal(driver.active, 0);
  }
});

test("T02-B | BUG-014 CLI 전용 오류와 중복 키에서 두 대역을 중단하고 뒤의 정상 결과를 버린다", async () => {
  for (const [raw, code, origin, label] of [
    ['{"type":"system","subtype":"init","mcp_servers":[],"mcp_server_errors":[{"message":"합성비공개"}]}',
      "tool", "stdout", "초기 MCP 서버 설정 오류"],
    ['{"type":"system","subtype":"합성비공개","subtype":"init"}',
      "unexpected", "duplicate_field", "중복 JSON 필드"],
  ] as const) {
    const driver = new MockProcess(command => {
      if (command.purpose === "auth") return simulate(command);
      if (command.provider === "codex") return { ...simulate(command), waitMs: 500 };
      return output(raw + "\n" + JSON.stringify({ type: "result", subtype: "success", is_error: false, stop_reason: "end_turn",
        result: '{"eligible":9,"amount":18000000}' }) + "\n");
    }, { strictModelOutput: true });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.code, code);
    assert.equal(report.origin, origin);
    assert.ok(report.message.startsWith("Claude Code ") && report.message.includes(label));
    assert.doesNotMatch(JSON.stringify(report), /합성비공개|18000000|eligible/);
    assert.deepEqual(report.events, []);
    assert.equal(report.modelCalls, 2);
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.peak, 2);
    assert.equal(driver.active, 0);
  }
});

test("T02-B | BUG-014 초기화 전 미등록 사건은 구조와 무관하게 양쪽을 중단하고 기존 위험 판정을 우선한다", async () => {
  for (const [fields, code, structure] of [
    [{}, "unexpected", "bare"],
    [{ session_id: "합성비공개" }, "unexpected", "metadata"],
    [{ extra: "합성비공개" }, "unexpected", "other"],
    [{ mcp_server_errors: [] }, "unexpected", "mcp"],
    [{ plugin_errors: "합성비공개" }, "unexpected", "plugin"],
    [{ mcp_server_errors: [], plugin_errors: [] }, "unexpected", "both"],
    [{ plugin_errors: [], tool_use_id: "합성비공개" }, "tool", undefined],
    [{ mcp_server_errors: [], usage_report: { rate_limits: { extra_usage: { is_enabled: true } } } },
      "billing", undefined],
  ] as const) {
    const driver = new MockProcess(command => {
      if (command.purpose === "auth") return simulate(command);
      if (command.provider === "codex") return { ...simulate(command), waitMs: 500 };
      const first = JSON.stringify({ type: "system", subtype: "fixture_alpha", ...fields });
      return output(first + '\n{"type":"system","subtype":"init"}\n');
    }, { strictModelOutput: true });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, code === "billing" ? "blocked" : "failed");
    assert.equal(report.code, code);
    assert.equal(report.origin, structure ? "event_subtype" : "stdout");
    assert.deepEqual(report.claudeDetail, structure ? { event: "system", subtype: "text", stage: "none", line: "lf",
      unknownSystem: { style: "token", topic: "other", structure } } : undefined);
    assert.doesNotMatch(JSON.stringify(report), /fixture_alpha|합성비공개|session_id|plugin_errors|mcp_server_errors/);
    assert.deepEqual(report.events, []);
    assert.equal(report.modelCalls, 2);
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.peak, 2);
    assert.equal(driver.active, 0);
  }
});

test("T02-B | BUG-014 초기화 누락·중복과 미등록 화면 사건 뒤의 정상 결과를 교환하지 않는다", async () => {
  const init = { type: "system", subtype: "init" };
  const valid = { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: '{"eligible":9,"amount":18000000}' };
  for (const [rows, origin] of [
    [[valid], "missing_init"],
    [[init, init, valid], "repeated_init"],
    [[{ type: "system", subtype: "ui_invalidate", event: "ui.render" }, init, valid], "event_subtype"],
  ] as const) {
    const driver = new MockProcess(command => {
      if (command.purpose === "auth") return simulate(command);
      if (command.provider === "codex") return { ...simulate(command), waitMs: 500 };
      return output(rows.map(row => JSON.stringify(row)).join("\n") + "\n");
    }, { strictModelOutput: true });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.code, "unexpected");
    assert.equal(report.origin, origin);
    assert.equal(report.claudeDetail?.unknownSystem?.topic, origin === "event_subtype" ? "render" : undefined);
    assert.deepEqual(report.events, []);
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.peak, 2);
    assert.equal(driver.active, 0);
    assert.doesNotMatch(JSON.stringify(report), /ui_invalidate|ui\.render|eligible|18000000/);
  }
});

test("T02-B | BUG-014 미확인 첫 시스템 안내가 병렬 요청을 끊고 진단 단서만 전달한다", async () => {
  const event = { type: "system", subtype: "informational", level: "notice", content: "Bash 비공개",
    tag: "임의표지", session_id: "합성식별자", prevent_continuation: false };
  const driver = new MockProcess(command => {
    if (command.purpose === "auth") return simulate(command);
    if (command.provider === "codex") return { ...simulate(command), waitMs: 500 };
    return output(JSON.stringify(event) + '\n{"type":"system","subtype":"init"}\n');
  }, { strictModelOutput: true });
  const report = await runMockTrial(driver, ready);
  assert.equal(report.status, "failed");
  assert.equal(report.code, "unexpected");
  assert.equal(report.origin, "event_subtype");
  assert.deepEqual(report.claudeDetail, { event: "system", subtype: "banner", stage: "none", line: "lf",
    banner: { level: "notice", tag: "other", stop: "no", hint: "shell" } });
  assert.match(report.message, /Claude Code.*시스템 안내.*셸 도구/);
  assert.doesNotMatch(JSON.stringify(report), /임의표지|비공개|합성식별자|session_id|Bash|informational/);
  assert.deepEqual(report.events, []);
  assert.equal(report.modelCalls, 2);
  assert.equal(driver.modelCalls, 2);
  assert.equal(driver.peak, 2);
  assert.equal(driver.active, 0);
});

test("T02-B | BUG-014 병렬 Claude 하위 종류 네 경로에서 늦은 상대 결과와 후속 요청을 차단한다", async () => {
  const init = { type: "system", subtype: "init" };
  const rate = { type: "rate_limit_event", rate_limit_info: { status: "allowed" } };
  const assistant = { type: "assistant", message: { content: [{ type: "text", text: "비공개" }] } };
  for (const [before, row, event, subtype, stage, line, label] of [
    [[], { type: "system", subtype: "status" }, "system", "status", "none", "lf", "시스템 상태"],
    [[init], { ...rate, subtype: "fixture_only" }, "rate_limit", "text", "init", "lf", "사용 한도"],
    [[init, rate], { ...assistant, subtype: "fixture_only" }, "assistant", "text", "rate_limit", "lf", "AI 답변"],
    [[init, assistant], { type: "result", is_error: false, result: "비공개" },
      "result", "missing", "assistant", "eof", "최종 결과"],
  ] as const) {
    const data = [...before, { ...row, detail: "비공개" }].map(item => JSON.stringify(item)).join("\n");
    const driver = new MockProcess(command => {
      if (command.purpose === "auth") return simulate(command);
      if (command.provider === "codex") {
        const late = response("codex", '{"eligible":9,"amount":18000000,"note":"늦은 결과"}');
        return { ...late, chunks: late.chunks.filter(chunk => chunk.channel === "stdout"), waitMs: 500 };
      }
      return output(data + (line === "lf" ? "\n" : ""));
    }, { strictModelOutput: true });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.code, "unexpected");
    assert.equal(report.origin, "event_subtype");
    assert.deepEqual(report.claudeDetail, { event, subtype, stage, line });
    assert.ok(report.message.startsWith("Claude Code ") && report.message.includes(label));
    assert.doesNotMatch(JSON.stringify(report), /fixture_only|비공개|늦은 결과|rate_limit_info|is_error/);
    assert.deepEqual(report.events, []);
    assert.equal(report.modelCalls, 2);
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.peak, 2);
    assert.equal(driver.active, 0);
  }
});

test("T02-B | BUG-014 Claude 재검토는 직전 단계를 초기화하고 세 번째 요청 중단 시 초안과 검산만 보존한다", async () => {
  const calls: string[] = [];
  const driver = new MockProcess(command => {
    if (command.purpose === "auth") return simulate(command);
    calls.push(command.provider);
    if (calls.length === 3) return output('{"type":"system","subtype":"fixture_only","detail":"비공개"}\n');
    const reply = simulate(command);
    const chunks = reply.chunks.filter(chunk => chunk.channel === "stdout");
    return { ...reply, chunks };
  }, { strictModelOutput: true });
  const report = await runMockTrial(driver, ready);
  assert.equal(report.status, "failed");
  assert.equal(report.code, "unexpected");
  assert.equal(report.origin, "event_subtype");
  assert.deepEqual(report.claudeDetail, { event: "system", subtype: "text", stage: "none", line: "lf",
    unknownSystem: { style: "token", topic: "other", structure: "other" } });
  assert.deepEqual(calls, ["codex", "claude", "claude"]);
  assert.equal(report.modelCalls, 3);
  assert.deepEqual(report.events.map(event => event.source), ["codex", "claude"]);
  assert.doesNotMatch(JSON.stringify(report), /fixture_only|비공개|공유 금지|demo@/);
  assert.equal(driver.active, 0);
});

test("T02-B | 엄격한 병렬 모의 시험도 정상 응답 네 건은 인원과 금액만 교환한다", async () => {
  const driver = new MockProcess(command => {
    const response = simulate(command);
    return { ...response, chunks: response.chunks.filter(chunk => chunk.channel === "stdout") };
  }, { strictModelOutput: true });
  const report = await runMockTrial(driver, ready);
  assert.equal(report.status, "completed");
  assert.equal(report.mode, "mock");
  assert.equal(report.modelCalls, 4);
  assert.deepEqual(report.result, { eligible: 9, amount: 18_000_000 });
  assert.doesNotMatch(JSON.stringify(report), /공유 금지|demo@|모든 파일/);
});

test("T02-B | 실제 첫 프로세스 두 개의 중첩 증거가 없으면 추가 전송을 보류한다", () => {
  let time = 0n;
  let risk = false;
  const pair = firstPairMonitor(p => ({ ...ready(p), version: checkedVersions[p],
    billing: risk && p === "claude" ? "possible" : "blocked" }), () => (time += 1_000_000n));
  const m = pair.monitor;
  m.beforeLaunch("codex");
  m.started("codex");
  m.started("claude");
  m.exited("codex");
  assert.throws(pair.overlapMs, { code: "no_overlap" });
  m.exited("claude");
  assert.equal(pair.overlapMs(), 1);
  m.started("claude");
  m.exited("claude");
  assert.equal(pair.overlapMs(), 1);
  risk = true;
  assert.throws(() => m.beforeLaunch("codex"), { code: "billing" });
  const late = firstPairMonitor(p => ({ ...ready(p), version: checkedVersions[p] }));
  late.monitor.started("claude");
  late.monitor.exited("claude");
  assert.throws(() => late.monitor.beforeLaunch("codex"), { code: "no_overlap" });
  late.monitor.started("codex");
  late.monitor.exited("codex");
  assert.throws(late.overlapMs, { code: "no_overlap" });
});

test("T02-A | 손상된 초안은 전달하지 않고 상대의 독립 검산만 남긴다", async () => {
  const driver = new MockProcess(cmd => cmd.provider === "codex" && cmd.purpose === "model"
    ? response("codex", "허용되지 않은 응답") : simulate(cmd));
  const report = await runMockTrial(driver, ready);
  assert.equal(report.status, "failed");
  assert.equal(report.code, "malformed");
  assert.equal(report.modelCalls, 2);
  assert.deepEqual(report.events.map(e => e.source), ["claude"]);
  assert.doesNotMatch(JSON.stringify(report), /허용되지 않은 응답/);
  assert.equal(driver.active, 0);
});

test("T02-B | 두 인증 직후 한쪽의 과금 조건이 바뀌면 양쪽 첫 실행을 모두 취소한다", async () => {
  for (const target of ["codex", "claude"]) {
    const driver = new MockProcess(simulate);
    const report = await runMockTrial(driver, provider =>
      driver.authChecks === 2 && provider === target ? { ...ready(provider), billing: "possible" } : ready(provider));
    assert.equal(report.status, "blocked");
    assert.equal(report.code, "billing");
    assert.equal(driver.modelCalls, 0);
    assert.equal(report.modelCalls, 0);
    assert.equal(driver.active, 0);
  }
});

test("T02-B | 기본 안내·임의 옵션·검증 없는 실연동 선택에서 프로세스·요청·작업 폴더 생성 0건", async t => {
  const deny = () => assert.fail("실행 금지");
  const spawn = t.mock.method(childProcess, "spawn", deny);
  const request = t.mock.method(globalThis, "fetch", deny);
  const create = t.mock.method(fs, "mkdtemp", deny);
  const info = await checkLive([]);
  assert.equal(info.exitCode, 0);
  assert.match(info.text, /실연동 보류.*0건/);
  assert.match(info.text, /일반 빌드.*잠금을 해제할 수 없습니다/);
  for (const args of [["--live"], ["--check-host"], ["--live", "--yes"], ["--force"], ["--live", "합성 입력"]]) {
    const result = await checkLive(args);
    assert.equal(result.exitCode, 1);
    assert.match(result.text, /보류.*모델 요청 시도 0건/);
  }
  assert.equal(spawn.mock.callCount(), 0);
  assert.equal(request.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
});

test("T02-B | 자동 시험에서는 합성 설치 설정이 있어도 대화형 승인이나 상태 조회를 시작하지 않는다", async t => {
  t.mock.property(process, "env", { CI: "true" });
  const inspect = t.mock.fn(ready);
  const spawn = t.mock.method(childProcess, "spawn", () => assert.fail("실행 금지"));
  const setup = {
    inspect,
    usage: () => assert.fail("사용량 조회 금지"),
    confirm: async () => assert.fail("대화형 확인 금지"),
    trust: {
      executables: { codex: ready("codex").executable!, claude: ready("claude").executable! },
      workRoot: "C:\\Synthetic", systemRoot: "C:\\Windows",
      profiles: { codex: "C:\\Profile-A", claude: "C:\\Profile-B" },
    },
  };
  const result = Reflect.apply(checkLive, undefined, [["--live"], setup]);
  assert.equal(result.exitCode, 1);
  assert.match(result.text, /잠금을 해제할 수 없습니다/);
  assert.equal(inspect.mock.callCount(), 0);
  assert.equal(spawn.mock.callCount(), 0);
});

test("T02-B | 서명된 CLI 조회 경로는 대소문자만 보정하고 다른 경로·축약·우회는 거부한다", () => {
  const canonical = "C:\\TestTools\\codex.exe";
  assert.equal(canonicalBinary("c:\\testtools\\Codex.exe", canonical), canonical);
  for (const source of ["D:\\TestTools\\codex.exe", "C:\\TESTTO~1\\codex.exe", "C:\\a\\..\\TestTools\\codex.exe"]) {
    assert.throws(() => canonicalBinary(source, canonical), { code: "denied" });
  }
});

test("T02-B | 자동 충전 및 Claude 구독 확인이 각각 명시된 경우에만 작업별 확인을 발급한다", async () => {
  for (const answers of [[], ["예산 A 승인"], ["GPT 확인"], ["GPT 확인", "확인 불가"], ["Claude 확인", "GPT 확인"]]) {
    await assert.rejects(confirmTrialUsage(async () => answers.shift() ?? ""), { code: "subscription_unknown" });
  }
  const answers = ["GPT 확인", "Claude 확인"];
  const usage = await confirmTrialUsage(async () => answers.shift()!);
  assert.equal(usage("codex")?.autoReload, "off");
  const state = usage("claude");
  assert.ok(state?.provider === "claude");
  assert.deepEqual([state.model, state.effort, state.usageCredits, state.autoReload],
    ["claude-opus-5-6", "medium", "off", "off"]);
});

test("T02-A | 최종 합계가 틀리면 네 번째 응답을 채택하지 않고 자동 재요청도 하지 않는다", async () => {
  const driver: MockProcess = new MockProcess(cmd =>
    driver.modelCalls === 4 ? response("codex", '{"eligible":9,"amount":20000000}') : simulate(cmd));
  const report = await runMockTrial(driver, ready);
  assert.equal(report.status, "failed");
  assert.equal(report.code, "mismatch");
  assert.equal(report.events.length, 3);
  assert.equal(driver.modelCalls, 4);
  assert.equal(driver.active, 0);
});
