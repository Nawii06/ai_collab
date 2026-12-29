import assert from "node:assert/strict";
import { test } from "node:test";
import type { Provider } from "../src/core/contracts.ts";
import { checkAccount } from "../src/providers/account.ts";
import { CleanupFailure, CliFailure, closeUnconfirmed, type CleanupIssue } from "../src/providers/failure.ts";
import { checkedVersions } from "../src/providers/isolation.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { execute, type Output } from "../src/providers/process.ts";
import { runMockTrial } from "../src/providers/trial.ts";
import { simulate } from "./fixtures/cli.ts";
import { ready } from "./fixtures/readiness.ts";

const privateData = /합성비공개|fixture_only|demo@|00000000-|written_at|session_id|ui_invalidate|공유 금지|taskkill|\\private|\u001b|2032-02/;
const meta = { type: "system", session_id: "00000000-0000-4000-8000-000000000009" };
const init = { ...meta, subtype: "init", uuid: "00000000-0000-4000-8000-000000000002" };
const write = (output: Output, row: object) => output("stdout", Buffer.from(JSON.stringify(row) + "\n"));
const stderr = (output: Output) => output("stderr", Buffer.from("합성비공개 C:\\private\\taskkill.exe"));
const examples = [
  [init, "unexpected", "refresh_init"],
  [{ ...init, tools: ["합성비공개"] }, "tool", "stdout"],
  [{ type: "rate_limit_event", rate_limit_info: { status: "rejected" } }, "limit", "stdout"],
  [{ ...init, fast_mode: true }, "billing", "stdout"],
  [null, "unexpected", "stderr"],
] as const;

function strictMock() {
  return new MockProcess(command => {
    const response = simulate(command);
    return { ...response, chunks: response.chunks.filter(chunk => chunk.channel === "stdout") };
  }, { strictModelOutput: true });
}

test("T02-B | BUG-015 계정 조회의 닫힘 미확인은 상위 폴더 보존 판단까지 유지한다", async () => {
  for (const provider of ["codex", "claude"] as const) {
    for (const pending of [true, false]) {
      const failure = new CleanupFailure(pending ? ["kill_exit", "close_timeout"] : ["kill_exit"],
        new CliFailure("timeout"));
      const profile = { provider, executable: provider + ".exe", version: checkedVersions[provider] };
      let calls = 0;
      await assert.rejects(checkAccount({ mode: "mock", async run(command) {
        calls++;
        assert.equal(command.purpose, "auth");
        throw failure;
      } }, profile, new AbortController().signal), error => {
        assert.ok(error instanceof CleanupFailure);
        assert.equal(error.primary?.code, "timeout");
        assert.equal(closeUnconfirmed(error), pending);
        return true;
      });
      assert.equal(calls, 1);
    }
  }
});

// 스트림 감지, 반대편 취소, 두 정리 완료의 순서를 실제 병렬 실행기와 같은 경로에서 대조한다.
for (const [row, code, origin] of examples) {
  test("T02-B | BUG-015 첫 갱신 뒤 " + code + " " + origin + " 신호와 정리 실패를 따로 보고한다", async () => {
    for (const failure of ["none", "codex", "claude", "both"]) {
      const driver = strictMock();
      const run = driver.run.bind(driver);
      const started: Provider[] = [];
      const aborted: Provider[] = [];
      driver.run = async (command, signal, output) => {
        if (command.purpose === "auth") return run(command, signal, output);
        const provider = command.provider;
        started.push(provider);
        signal.addEventListener("abort", () => aborted.push(provider));
        if (provider === "codex") {
          await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
        } else {
          write(output, { ...meta, subtype: "ui_invalidate", event: "ui.render",
            uuid: "00000000-0000-4000-8000-000000000001", written_at: new Date().toISOString() });
          assert.equal(signal.aborted, false);
          if (row) write(output, row);
          else stderr(output);
          assert.equal(signal.aborted, true);
          write(output, { ...init, agents: ["합성비공개"] });
        }
        if (failure === provider || failure === "both") {
          const error = new CleanupFailure(provider === "codex" ? ["kill_exit"] : ["already_exited", "workspace_remove"]);
          error.message = "합성비공개";
          throw error;
        }
        return null;
      };
      const report = await runMockTrial(driver, ready);
      assert.ok(report.status !== "completed");
      assert.equal(report.modelCalls, 2);
      assert.deepEqual(started, ["codex", "claude"]);
      assert.deepEqual(aborted, ["claude", "codex"]);
      assert.deepEqual(report.events, []);
      assert.doesNotMatch(JSON.stringify(report), privateData);
      if (failure === "none") {
        assert.equal(report.code, code);
        assert.equal(report.origin, origin);
        assert.equal(report.cleanup, undefined);
      } else {
        assert.equal(report.status, "failed");
        assert.equal(report.code, "cleanup");
        assert.equal(report.firstSignal?.provider, "claude");
        assert.equal(report.firstSignal?.code, code);
        assert.equal(report.firstSignal?.origin, origin);
        if (code === "tool") assert.equal(report.firstSignal?.signalKind, "tools");
        assert.match(report.message, /\[최초 중단\] Claude Code/);
        assert.equal(report.cleanup?.length, failure === "both" ? 2 : 1);
        for (const entry of report.cleanup ?? []) {
          assert.ok(failure === "both" || entry.provider === failure);
          assert.equal(entry.purpose, "model");
          assert.deepEqual(entry.issues, entry.provider === "codex" ? ["kill_exit"] : ["already_exited", "workspace_remove"]);
          assert.ok(report.message.includes("[정리 실패] " + (entry.provider === "codex" ? "Codex" : "Claude Code")));
        }
        if (failure === "both") assert.equal(new Set(report.cleanup?.map(entry => entry.provider)).size, 2);
      }
    }
  });
}

test("T02-B | BUG-015 수정·검토 단계에서도 최초 BUG-013·014 상세 분류를 남기고 확정하지 않는다", async () => {
  for (const at of [3, 4]) {
    const driver = strictMock();
    const run = driver.run.bind(driver);
    let requests = 0;
    driver.run = async (command, signal, output) => {
      if (command.purpose === "auth" || ++requests !== at) return run(command, signal, output);
      if (at === 3) write(output, { type: "system", subtype: "fixture_only", detail: "합성비공개" });
      else output("stderr", Buffer.from("WARNING: 합성비공개\n"));
      if (signal.aborted) throw new CleanupFailure(["workspace_check"]);
      return null;
    };
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.code, "cleanup");
    assert.equal(report.firstSignal?.code, "unexpected");
    if (at === 3) {
      assert.equal(report.firstSignal?.provider, "claude");
      assert.equal(report.firstSignal?.claudeDetail?.event, "system");
    } else {
      assert.equal(report.firstSignal?.provider, "codex");
      assert.equal(report.firstSignal?.stderrDetail?.kind, "warning");
    }
    assert.equal(report.modelCalls, at);
    assert.equal(report.events.length, at - 1);
    assert.ok(!("result" in report));
    assert.doesNotMatch(JSON.stringify(report), privateData);
  }
});

test("T02-B | BUG-014·BUG-015 시각 거부 직후 두 요청을 취소하고 정리 실패와 최초 분류를 분리한다", async t => {
  const base = Date.parse("2032-02-29T01:02:03.456Z");
  t.mock.method(Date, "now", () => base);
  for (const [event, row, offset, reason] of [
    ["init", init, 1, "after_check"],
    ["refresh", { ...init, subtype: "ui_invalidate", event: "ui.render" }, -1, "before_stream"],
  ] as const) {
    const driver = strictMock();
    const run = driver.run.bind(driver);
    const aborted: Provider[] = [];
    driver.run = async (command, signal, output) => {
      if (command.purpose === "auth") return run(command, signal, output);
      signal.addEventListener("abort", () => aborted.push(command.provider));
      if (command.provider === "codex") {
        await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
      } else {
        write(output, { ...row, written_at: new Date(base + offset).toISOString() });
        assert.deepEqual(aborted, ["claude", "codex"]);
        stderr(output);
        write(output, init);
      }
      throw new CleanupFailure(["workspace_remove"]);
    };
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.code, "cleanup");
    assert.deepEqual(report.firstSignal, {
      provider: "claude", code: "unexpected", origin: "write_order", writeOrder: { event, reason },
    });
    assert.equal(report.cleanup?.length, 2);
    assert.match(report.message, event === "init" ? /초기화 · 검사 시각 이후/ : /화면 갱신 · 스트림 생성 시각 이전/);
    assert.doesNotMatch(JSON.stringify(report), privateData);
    assert.deepEqual(aborted, ["claude", "codex"]);
    assert.equal(report.modelCalls, 2);
    assert.deepEqual(report.events, []);
  }
});

test("T02-B | BUG-015 정리만 실패하면 최초 신호를 추정하지 않고 미등록 값과 임의 속성은 버린다", async () => {
  for (const purpose of ["auth", "model"]) {
    const driver = strictMock();
    const run = driver.run.bind(driver);
    driver.run = async (command, signal, output) => {
      if (command.purpose !== purpose || command.provider !== "claude") return run(command, signal, output);
      const error = new CleanupFailure(["합성비공개" as CleanupIssue, "constructor" as CleanupIssue]);
      throw Object.assign(error, { message: "합성비공개", extra: "fixture_only" });
    };
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.code, "cleanup");
    assert.equal(report.firstSignal, undefined);
    assert.deepEqual(report.cleanup, [{ provider: "claude", purpose, issues: ["unknown"] }]);
    assert.match(report.message, /신호 기록 없음[\s\S]*정리 단계 미확인/);
    assert.equal(report.modelCalls, purpose === "auth" ? 0 : 2);
    assert.doesNotMatch(JSON.stringify(report), privateData);
  }
});

test("T02-B | BUG-015 정리 보고기가 실패해도 취소 신호와 정리 실패를 유지한다", async () => {
  const parent = new AbortController();
  const response = execute({
    mode: "mock", strictModelOutput: true,
    async run() { parent.abort(); throw new CliFailure("cleanup"); },
    onCleanupFailure(error) { error.message = "합성비공개"; throw Error("합성비공개"); },
  }, { provider: "codex", purpose: "model", executable: "synthetic", input: "" }, parent.signal);
  await assert.rejects(response, error => {
    assert.ok(error instanceof CleanupFailure);
    assert.equal(error.primary?.code, "cancelled");
    assert.deepEqual(error.issues, ["unknown"]);
    assert.doesNotMatch(error.message + JSON.stringify(error), privateData);
    return true;
  });
});

test("T02-B | BUG-015 전용 인증이 바뀌면 명시적 미로그인과 표준 오류를 구분하고 검토 전 중단한다", async () => {
  for (const explicit of [true, false]) {
    const driver = strictMock();
    const run = driver.run.bind(driver);
    let checks = 0;
    driver.run = async (command, signal, output) => {
      if (command.provider === "claude" && command.purpose === "auth" && ++checks === 2) {
        write(output, { loggedIn: !explicit, authMethod: "claude.ai", email: "demo@example.invalid" });
        if (!explicit) output("stderr", Buffer.from("Not logged in 합성비공개"));
        return 0;
      }
      return run(command, signal, output);
    };
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "blocked");
    assert.equal(report.code, "signed_out");
    assert.match(report.message, explicit ? /로그인 상태 필드/ : /표준 오류의 미로그인 문구/);
    assert.doesNotMatch(JSON.stringify(report), privateData);
    assert.equal(checks, 2);
    assert.equal(report.modelCalls, 2);
    assert.equal(report.events.length, 2);
    assert.equal(driver.active, 0);
  }
});
