import assert from "node:assert/strict";
import { test } from "node:test";
import { createProtocol, sampleEvents } from "../src/qualification/protocol.ts";

const answer = { people: 9, amount: 18_000_000, cancelled: 1 };
const codex = { provider: "codex", attempt: 1 } as const;
const claude = { provider: "claude", attempt: 1 } as const;

for (const provider of ["codex", "claude"] as const) {
  test(`07-2 · D13 | ${provider} 후보·성공 말단·검산의 근거를 분리한다`, () => {
    const p = createProtocol(provider, 1);
    const [init, body, end] = sampleEvents(provider, 1, answer);
    p.push(init);
    assert.equal(p.snapshot().response, "NOT_RUN");
    p.push(body);
    assert.equal(p.snapshot().response, "PASS");
    assert.equal(p.snapshot().terminal, "NOT_RUN");
    assert.equal(p.snapshot().answer, null);
    p.push(end);
    assert.deepEqual(p.snapshot(), { response: "PASS", terminal: "PASS", answer, stop: null, blocks: 1 });
    p.snapshot().answer!.people = 999;
    assert.deepEqual(p.snapshot().answer, answer);
    p.push(end);
    assert.equal(p.snapshot().stop, "extra_event");
    assert.equal(p.snapshot().answer, null);
  });

  test(`07-2 · D08·D13·D14 | ${provider} 위조·타 시도·추가 필드·손상 수치가 포함된 사건은 복구 불가`, () => {
    const [init, body, end] = sampleEvents(provider, 1, answer);
    const message = body as Record<string, unknown>;
    let calls = 0;
    const secret = "미승인_비공개";
    const other = provider === "codex" ? "claude" : "codex";
    for (const bad of [
      null, [], end, init, { ...message, type: secret }, { ...message, provider: other }, { ...message, attempt: 2 },
      { ...message, seq: 3 }, { ...message, path: secret }, { ...message, [Symbol(secret)]: true },
      { ...message, answer: { ...answer, secret } }, { ...message, answer: { ...answer, amount: -1 } },
      { ...message, answer: { ...answer, people: 1.5 } }, { ...message, answer: { ...answer, cancelled: Infinity } },
      { ...message, answer: { ...answer, amount: Number.MAX_SAFE_INTEGER + 1 } },
      { ...message, get answer() { calls++; return answer; } },
      Object.create(message), Object.defineProperty({ ...message }, secret, { value: true }),
    ]) {
      const p = createProtocol(provider, 1);
      [init, bad, body, end].forEach(p.push);
      const snapshot = p.snapshot();
      assert.ok(snapshot.stop);
      assert.equal(snapshot.terminal, "FAIL");
      assert.equal(snapshot.answer, null);
      assert.equal(JSON.stringify(snapshot).includes(secret), false);
    }
    assert.equal(calls, 0);
  });

  test(`07-2 · OA-09·AC-13 | ${provider} 중단 뒤의 지연 응답·종료는 채택하지 않는다`, () => {
    const p = createProtocol(provider, 1);
    const [init, body, end] = sampleEvents(provider, 1, answer);
    p.push(init);
    p.push({ provider, attempt: 1, seq: 2, type: "cancel" });
    const stopped = p.snapshot();
    assert.equal(stopped.stop, "cancelled");
    assert.equal(stopped.answer, null);
    [body, end].forEach(p.push);
    assert.deepEqual(p.snapshot(), stopped);
  });
}

test("07-2 · OA-07 | Codex 후보 뒤 실패는 성공 응답과 독립적으로 중단한다", () => {
  const p = createProtocol("codex", 1);
  const [init, body, end] = sampleEvents("codex", 1, answer);
  [init, body, { ...codex, seq: 3, type: "turn.failed" }, end].forEach(p.push);
  assert.deepEqual(p.snapshot(), {
    response: "PASS", terminal: "FAIL", answer: null, stop: "provider_failed", blocks: 1,
  });
});

test("07-2 · OA-08·OA-10·OA-11·OA-12·OA-13 | 미채택 App Server의 실패·재시도·승인 신호는 거절 사유만 분류한다", () => {
  const cases = [
    [{ type: "turn/completed", status: "failed" }, "provider_failed"],
    [{ type: "turn/completed", status: "completed" }, "server_excluded"],
    [{ type: "error", willRetry: true }, "retry"],
    [{ type: "serverRequest", id: 7 }, "server_request"],
    [{ type: "serverRequest/resolved", id: 7 }, "server_resolved"],
    [{ type: "network/request", purposes: ["a", "b"] }, "network_request"],
  ] as const;
  // 새 연결에서 같은 숫자 ID를 제시해도 이전 요청과 결합하거나 허용하지 않는다.
  for (const attempt of [1, 2]) {
    for (const [bad, stop] of cases) {
      const p = createProtocol("codex", attempt);
      const [init, body, end] = sampleEvents("codex", attempt, answer);
      const signal = { ...codex, attempt, seq: 3, ...bad };
      [init, body, signal, signal, { ...codex, attempt, seq: 4, type: "turn.failed" }, end].forEach(p.push);
      assert.equal(p.snapshot().stop, stop);
      assert.equal(p.snapshot().answer, null);
      assert.equal(p.snapshot().terminal, "FAIL");
    }
  }
});

test("07-2 · AC-06·AC-07·AC-13 | 한도 경고의 누락 필드·인증 실패·내부 재시도·모델 변경을 보류한다", () => {
  const [init, body, end] = sampleEvents("claude", 1, answer);
  for (const [bad, stop] of [
    [{ type: "allowed_warning" }, "quota_warning"],
    [{ type: "allowed_warning", overageEnabled: true }, "quota_warning"],
    [{ type: "credits_required" }, "credits_required"],
    [{ type: "auth_error" }, "auth_error"],
    [{ type: "system/api_retry" }, "retry"],
    [{ type: "model_changed" }, "model_changed"],
  ] as const) {
    const p = createProtocol("claude", 1);
    [init, { ...claude, seq: 2, ...bad }, body, end].forEach(p.push);
    assert.equal(p.snapshot().stop, stop);
    assert.equal(p.snapshot().answer, null);
  }
});

test("07-2 · AC-09 | 내장 도구가 비어도 외부 서버가 보이면 즉시 중단한다", () => {
  for (const server of ["mcp", "artifacts"]) {
    const p = createProtocol("claude", 1);
    p.push({ ...claude, seq: 1, type: "system.init", tools: [], [server]: true });
    assert.equal(p.snapshot().stop, "tool");
  }
});

test("07-2 · AC-10 | 한 메시지의 완성 블록은 한 번씩만 결합하고 증분은 더하지 않는다", () => {
  const [init, , end] = sampleEvents("claude", 1, answer);
  const a = { ...claude, message: 5 };
  const first = { ...a, seq: 3, type: "assistant", block: 0, answer: { people: 9, cancelled: 1 } };
  const second = { ...a, seq: 5, type: "assistant", block: 1, answer: { amount: 18_000_000 } };
  for (const last of [
    second, { ...second, block: 0 }, { ...second, message: 6 }, { ...second, answer: { ...answer } },
  ]) {
    const p = createProtocol("claude", 1);
    [init, { ...a, seq: 2, type: "delta", block: 0 }, first,
      { ...a, seq: 4, type: "delta", block: 1 }, last, { ...end as object, seq: 6 }].forEach(p.push);
    if (last === second) {
      assert.equal(p.snapshot().blocks, 2);
      assert.deepEqual(p.snapshot().answer, answer);
    } else {
      assert.ok(p.snapshot().stop);
      assert.equal(p.snapshot().answer, null);
    }
  }
});

test("07-2 · AC-11·AC-12 | 오류 플래그·누락·불일치와 마지막 결과 뒤 추가 턴을 격리한다", () => {
  const [init, body, end] = sampleEvents("claude", 1, answer);
  const result = end as Record<string, unknown>;
  for (const bad of [
    { ...result, is_error: true }, { ...result, subtype: "error" },
    { ...claude, seq: 3, type: "result", subtype: "success", is_error: false },
    { ...result, answer: { ...answer, amount: 20_000_000 } }, { ...result, answer: { ...answer, extra: 0 } },
  ]) {
    const p = createProtocol("claude", 1);
    [init, body, bad, end].forEach(p.push);
    assert.equal(p.snapshot().stop, "invalid_result");
    assert.equal(p.snapshot().answer, null);
  }
  const p = createProtocol("claude", 1);
  [init, body, end, { ...claude, seq: 4, type: "system.init" }].forEach(p.push);
  assert.equal(p.snapshot().stop, "extra_event");
  assert.equal(p.snapshot().answer, null);
});
