import assert from "node:assert/strict";
import test from "node:test";
import type { Provider } from "../src/core/contracts.ts";
import { CleanupFailure } from "../src/providers/failure.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import type { ProcessDriver } from "../src/providers/process.ts";
import { runMockTrial } from "../src/providers/trial.ts";
import { simulate } from "./fixtures/cli.ts";
import { ready } from "./fixtures/readiness.ts";

const instant = "2032-02-29T01:02:03.456Z";
const meta = { type: "system", session_id: "00000000-0000-4000-8000-000000000009", written_at: instant };
const refresh = { ...meta, subtype: "ui_invalidate", event: "ui.render", uuid: "00000000-0000-4000-8000-000000000001" };
const init = {
  ...meta, subtype: "init", uuid: "00000000-0000-4000-8000-000000000002",
  apiKeySource: "none", permissionMode: "dontAsk", claude_code_version: "2.1.356",
  model: "claude-opus-5-6", effort: "medium", cwd: "synthetic-private", output_style: "default",
  tools: [], mcp_servers: [], skills: [], agents: [], slash_commands: [],
  plugins: [{ name: "cc-plugin-privacy", path: "synthetic-private" }],
};
const line = (row: object) => Buffer.from(JSON.stringify(row) + "\n");
const detail = { group: "protected", state: "reported", evidence: "unconfirmed" };
const privateData = /cc-plugin-privacy|synthetic-private|합성비공개|00000000-|2032-02|written_at|session_id|ui_invalidate|demo@/;

for (const cleanupFails of [false, true]) {
  const outcome = cleanupFails ? "양쪽 정리 실패" : "정상 정리";
  test("T02-B | BUG-016 초기 플러그인 목록에서 즉시 양쪽을 중단하고 최초 분류를 보존한다 · " + outcome, async t => {
    t.mock.method(Date, "now", () => Date.parse(instant));
    const driver = new MockProcess(simulate, { strictModelOutput: true });
    const auth = driver.run.bind(driver);
    const started: Provider[] = [];
    const stopped: Provider[] = [];
    const traces: unknown[] = [];
    const observer: ProcessDriver = driver;
    observer.onClaudeTrace = trace => traces.push(trace);
    let stoppedAtInit: Provider[] = [];
    driver.run = async (command, signal, output) => {
      if (command.purpose === "auth") return auth(command, signal, output);
      const { provider } = command;
      started.push(provider);
      signal.addEventListener("abort", () => stopped.push(provider), { once: true });
      if (provider === "codex") {
        await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
      } else {
        output("stdout", line(refresh));
        output("stdout", line(init));
        stoppedAtInit = [...stopped];
        // 뒤늦은 도구 사용 보고나 종료 진단이 최초 목록 신호를 대체하면 안 된다.
        output("stdout", line({ type: "assistant", usage: { server_tool_use: { web_search_requests: 1 } } }));
      }
      output("stderr", Buffer.from("합성비공개"));
      if (cleanupFails) {
        const error = new CleanupFailure(provider === "codex" ? ["kill_exit"] : ["workspace_remove"]);
        throw Object.assign(error, { message: "합성비공개" });
      }
      return null;
    };

    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.modelCalls, 2);
    assert.deepEqual(started, ["codex", "claude"]);
    assert.deepEqual(stoppedAtInit, ["claude", "codex"]);
    assert.deepEqual(stopped, stoppedAtInit);
    assert.deepEqual(traces, [{ refresh: true, timedRefresh: true, stage: "none", result: false }]);
    assert.deepEqual(report.events, []);
    assert.ok(!("result" in report));
    assert.doesNotMatch(JSON.stringify({ report, traces }), privateData);
    assert.match(report.message, /초기 플러그인 목록/);
    if (cleanupFails) {
      assert.equal(report.code, "cleanup");
      assert.deepEqual(report.firstSignal, {
        provider: "claude", code: "tool", origin: "stdout", signalKind: "plugins", pluginDetail: detail,
      });
      assert.equal(report.cleanup?.length, 2);
      for (const provider of ["codex", "claude"]) {
        assert.deepEqual(report.cleanup?.find(entry => entry.provider === provider), {
          provider, purpose: "model", issues: provider === "codex" ? ["kill_exit"] : ["workspace_remove"],
        });
      }
    } else {
      assert.equal(report.code, "tool");
      assert.equal(report.origin, "stdout");
      assert.equal(report.signalKind, "plugins");
      assert.deepEqual(report.pluginDetail, detail);
      assert.equal(report.cleanup, undefined);
    }
  });
}
