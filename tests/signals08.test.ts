import assert from "node:assert/strict";
import { approvedSharing } from "./sharing-fixture.ts";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { begin, prepare } from "../src/core/room-state.ts";
import { CleanupFailure, CliFailure } from "../src/providers/failure.ts";
import { MockProcess, type PairHooks } from "../src/providers/mock-process.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";

function initial(provider: "codex" | "claude") {
  const work = begin({ requestId: randomUUID(), assignment: "auto", writer: "codex", workflow: "cross",
    ...approvedSharing(),
    request: "합성 검산", scenario: "normal" }, "project-a");
  return prepare(work).find(j => j.provider === provider)!;
}

function wrap(job: ReturnType<typeof initial>, types: readonly string[]) {
  const { provider, ordinal } = job;
  const text = JSON.stringify({ events: types.map((type, i) => ({ provider, attempt: ordinal, seq: i + 1, type })) });
  return JSON.stringify(provider === "claude"
    ? { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: text }
    : { type: "item.completed", item: { type: "agent_message", text } });
}

for (const [provider, type, code, reason] of [
  ["claude", "credits_required", "billing", "cost"],
  ["claude", "allowed_warning", "limit", "quotaWarning"],
  ["codex", "allowed_warning", "limit", "quotaWarning"],
  ["claude", "auth_error", "expired", "expired"],
  ["codex", "tool", "tool", "isolation"],
  ["codex", "network/request", "tool", "isolation"],
  ["claude", "model_changed", "unexpected", "protocol"],
] as const) {
  test("08-1 | " + provider + " " + type + " 신호와 비정상 종료가 겹쳐도 수신 중 최초 신호로 두 실행기를 중단한다", async t => {
    const job = initial(provider);
    const control = new AbortController();
    const order: string[] = [];
    const hooks: PairHooks = {
      risk: cause => { order.push(cause); control.abort(); },
      interval: () => order.push("대역 구간"),
    };
    const run = MockProcess.prototype.run;
    t.mock.method(MockProcess.prototype, "run", async function (
      this: MockProcess, ...args: Parameters<MockProcess["run"]>
    ) {
      const [command, signal, write] = args;
      if (command.provider !== provider) {
        signal.addEventListener("abort", () => order.push("상대 중단"), { once: true });
        return run.apply(this, args);
      }
      const text = wrap(job, [provider === "claude" ? "system.init" : "turn.started", type, "tool"]);
      write("stdout", Buffer.from(text.slice(0, -1)));
      order.push("분할 수신");
      try { write("stdout", Buffer.from(text.slice(-1) + "\n")); }
      catch { order.push(signal.aborted ? "본인 중단" : "중단 누락"); }
      order.push("비정상 종료");
      return 1;
    });
    const other = mockAnswer(initial(provider === "codex" ? "claude" : "codex"), false, control.signal, 500, hooks);
    const target = mockAnswer(job, false, control.signal, 0, hooks);
    await Promise.all([assert.rejects(target, { code }), assert.rejects(other, { code: "cancelled" })]);
    // 실제 run을 대체한 공급자는 구간을 보고하지 않는다. 상대는 실제 대역이 취소된 구간만 남긴다.
    assert.deepEqual(order, ["분할 수신", reason, "상대 중단", "본인 중단", "비정상 종료", "대역 구간"]);
  });
}

for (const provider of ["codex", "claude"] as const) {
  test("08-1 | " + provider + " 외부 한도 경고와 초과 비용 가능성을 구분하고 종료 실패보다 먼저 중단", async t => {
    for (const [row, code, reason] of [
      [{ type: "allowed_warning", overageEnabled: false }, "limit", "quotaWarning"],
      [{ type: "allowed_warning", utilization: 1 }, "limit", "quota"],
      [{ type: "allowed_warning", overageEnabled: true }, "billing", "cost"],
      [{ type: "rate_limit_event", rate_limit_info: { status: "allowed_warning" } }, "limit", "quotaWarning"],
      [{ type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", is_using_overage: true } }, "billing", "cost"],
    ] as const) {
      const signals: string[] = [];
      const run = t.mock.method(MockProcess.prototype, "run", async (...args: Parameters<MockProcess["run"]>) => {
        try { args[2]("stdout", Buffer.from(JSON.stringify(row) + "\n")); }
        catch { /* 오류 응답 뒤 비정상 종료를 재현 */ }
        return 1;
      });
      await assert.rejects(mockAnswer(initial(provider), false, new AbortController().signal, 0, {
        risk: cause => signals.push(cause), interval: () => assert.fail(),
      }), { code });
      assert.deepEqual(signals, [reason]);
      run.mock.restore();
    }
  });
}

test("08-1 | 종료 확인 실패와 정리 오류가 겹쳐도 처음 수신한 신호와 정리 오류를 분리한다", async t => {
  const job = initial("claude");
  const control = new AbortController();
  const signals: string[] = [];
  t.mock.method(MockProcess.prototype, "run", async function (
    this: MockProcess, ...args: Parameters<MockProcess["run"]>
  ) {
    try { args[2]("stdout", Buffer.from(wrap(job, ["auth_error", "credits_required"]))); }
    finally { throw new CleanupFailure(["close_timeout"], new CliFailure("exit")); }
  });
  await assert.rejects(mockAnswer(job, false, control.signal, 0, {
    risk: cause => { signals.push(cause); control.abort(); }, interval: () => assert.fail(),
  }), (error: unknown) => {
    assert.ok(error instanceof CleanupFailure);
    assert.deepEqual(error.issues, ["close_timeout"]);
    assert.equal(error.primary?.code, "expired");
    return true;
  });
  assert.deepEqual(signals, ["expired"]);
});

test("08-1 | 줄바꿈 없는 마지막 신호도 종료 코드보다 먼저 검사하고 종료 미확정은 단독 실패와 구분한다", async t => {
  const job = initial("claude");
  for (const [payload, exitCode, code, reason] of [
    [wrap(job, ["credits_required"]), 1, "billing", "cost"],
    ['{"type":"auth_error"}', null, "expired", "expired"],
    ["", null, "cleanup", "protocol"],
    ["", 1, "exit", undefined],
  ] as const) {
    const signals: string[] = [];
    const run = t.mock.method(MockProcess.prototype, "run", async (...args: Parameters<MockProcess["run"]>) => {
      args[2]("stdout", Buffer.from(payload));
      return exitCode;
    });
    await assert.rejects(mockAnswer(job, false, new AbortController().signal, 0, {
      risk: cause => signals.push(cause), interval: () => assert.fail(),
    }), (failure: unknown) => {
      if (exitCode === null && code !== "cleanup") {
        assert.ok(failure instanceof CleanupFailure);
        assert.equal(failure.primary?.code, code);
      } else assert.ok(failure instanceof CliFailure && failure.code === code);
      return true;
    });
    assert.deepEqual(signals, reason ? [reason] : []);
    run.mock.restore();
  }
});

test("08-1 | 대역 실행 구간은 성공·단독 실패와 독립이고 순차 실행은 겹치지 않는다", async () => {
  const spans: { start: number; end: number }[] = [];
  const hooks: PairHooks = { risk: () => assert.fail(), interval: (start, end) => spans.push({ start, end }) };
  const signal = new AbortController().signal;
  await mockAnswer(initial("claude"), false, signal, 5, hooks);
  await assert.rejects(mockAnswer(initial("codex"), true, signal, 5, hooks), { code: "exit" });
  assert.equal(spans.length, 2);
  assert.ok(spans.every(s => s.end > s.start));
  assert.ok(spans[0]!.end <= spans[1]!.start);
});

test("08-1 | 실행 중의 중복 키로 초기 신호를 감추면 원문 없이 거부하고 취소된 구간을 한 번만 보고한다", async () => {
  const control = new AbortController();
  const signals: string[] = [];
  const payload = '{"events":[{"type":"tool"}],"events":[{"type":"system.init"}],"text":"비공개표식"}';
  const line = JSON.stringify({ type: "result", subtype: "success", is_error: false, result: payload });
  const memory = new MockProcess(() => ({
    chunks: [{ channel: "stdout", data: line + "\n" }], waitMs: 4, exitCode: 1,
  }), { memoryControls: true, hooks: {
    risk: reason => {
      signals.push(reason + " " + memory.active);
      control.abort();
    },
    interval: (start, end) => signals.push(start < end ? "실행 구간" : "계측 실패"),
  } });
  await assert.rejects(memory.readModel("claude", "", control.signal), (error: unknown) => {
    assert.ok(error instanceof CliFailure && error.code === "malformed");
    assert.doesNotMatch(error.message + JSON.stringify(error), /비공개표식/);
    return true;
  });
  assert.deepEqual(signals, ["protocol 1", "실행 구간"]);
  assert.equal(memory.active, 0);
  assert.equal(memory.authChecks, 0);
});
