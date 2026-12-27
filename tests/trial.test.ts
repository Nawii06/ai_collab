import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs/promises";
import { test } from "node:test";
import { checkLive } from "../src/check-live.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import type { Command } from "../src/providers/process.ts";
import { blockMessages, type BlockCode, type Profile } from "../src/providers/readiness.ts";
import { runMockTrial } from "../src/providers/trial.ts";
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
    assert.deepEqual(report.events.map(e => e.source), ["codex"]);
    assert.equal(driver.active, 0);
  }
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
  assert.match(info.text, /최대 4건/);
  for (const args of [["--live"], ["--live", "--yes"], ["--force"], ["--live", "합성 입력"]]) {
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
    trust: {
      executables: { codex: ready("codex").executable!, claude: ready("claude").executable! },
      workRoot: "C:\\Synthetic", systemRoot: "C:\\Windows",
      profiles: { codex: "C:\\Profile-A", claude: "C:\\Profile-B" },
    },
  };
  const result = await checkLive(["--live"], setup);
  assert.equal(result.exitCode, 1);
  assert.match(result.text, /대화형 로컬 터미널/);
  assert.equal(inspect.mock.callCount(), 0);
  assert.equal(spawn.mock.callCount(), 0);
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
