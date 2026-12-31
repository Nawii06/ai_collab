import assert from "node:assert/strict";
import { test } from "node:test";
import { MockProcess, type Script } from "../src/providers/mock-process.ts";
import { limits } from "../src/providers/stream-contract.ts";

const valid: Script = {
  chunks: [{ channel: "stdout", data: JSON.stringify({
    type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: "합성 검산",
  }) }],
  exitCode: 0,
};

test("T01-A | GUI 합성 경로는 고정 실행기만 사용하고 계정 확인 없이 결과를 검증한다", async () => {
  const mock = new MockProcess(command => {
    assert.deepEqual(command, { provider: "claude", purpose: "model", executable: "mock", args: [], input: "합성" });
    return valid;
  });
  assert.equal(await mock.readModel("claude", "합성", new AbortController().signal), "합성 검산");
  assert.equal(mock.authChecks, 0);
  assert.equal(mock.active, 0);
});

test("T01-A | GUI 합성 응답에서 표준 오류·비정상 종료·용량 초과·취소를 거부한다", async () => {
  const cases: [Script, string][] = [
    [{ ...valid, chunks: [...valid.chunks, { channel: "stderr", data: "경고" }] }, "provider_error"],
    [{ ...valid, exitCode: 1 }, "exit"],
    [{ ...valid, chunks: [{ channel: "stdout", data: new Uint8Array(limits.bytes + 1) }] }, "overflow"],
    [{ ...valid, waitMs: 500 }, "cancelled"],
  ];
  for (const [script, code] of cases) {
    const mock = new MockProcess(() => script);
    const cancel = new AbortController();
    const pending = mock.readModel("claude", "합성", cancel.signal);
    if (script.waitMs) cancel.abort();
    await assert.rejects(pending, { code });
    assert.equal(mock.authChecks, 0);
    assert.equal(mock.active, 0);
  }
});

for (const provider of ["codex", "claude"] as const) {
  const text = provider === "codex"
    ? '{"type":"item.completed","item":{"type":"agent_message","text":"합성 검산"}}\n{"type":"turn.completed"}'
    : '{"type":"result","subtype":"success","is_error":false,"stop_reason":"end_turn","result":"합성 검산"}';

  test("T02-A · D13 | " + provider + " 합성 경로에서 양 채널 합계 한도와 미확정 종료를 검증한다", async () => {
    const payload = Buffer.from(text);
    const pad = { channel: "stdout", data: Buffer.alloc(limits.bytes - payload.byteLength, 32) } as const;
    const output = { channel: "stdout", data: payload } as const;
    const error = { channel: "stderr", data: "비공개" } as const;
    const exact = new MockProcess(() => ({ chunks: [output, pad], exitCode: 0 }));
    assert.equal(await exact.readModel(provider, "", new AbortController().signal), "합성 검산");
    for (const [script, code] of [
      [{ chunks: [output, pad, error], exitCode: 0 }, "overflow"],
      [{ chunks: [output, error], exitCode: 0 }, "provider_error"],
      [{ chunks: [output], exitCode: null }, "exit"],
      [{ chunks: [output], exitCode: 1 }, "exit"],
    ] as const) {
      const driver = new MockProcess(() => script);
      await assert.rejects(driver.readModel(provider, "", new AbortController().signal), { code });
      assert.equal(driver.active, 0);
      assert.equal(driver.authChecks, 0);
    }
  });

  test("T02-A · D13 | " + provider + " 합성 경로의 120초 만료·사전 취소·진행 중 취소 뒤 열린 작업은 없다", async t => {
    // 대기 중인 실제 타이머의 콜백만 앞당긴다. 합성 제한값 자체는 바꾸지 않는다.
    const timers = t.mock.method(globalThis, "setTimeout");
    const driver = new MockProcess(() => ({ chunks: [{ channel: "stdout", data: text }], exitCode: 0, waitMs: 5000 }));
    const timed = driver.readModel(provider, "", new AbortController().signal);
    const [expire, timeout] = timers.mock.calls[0]!.arguments;
    assert.equal(timeout, 120_000);
    assert.equal(driver.active, 1);
    assert.ok(typeof expire === "function");
    Reflect.apply(expire, undefined, []);
    await assert.rejects(timed, { code: "timeout" });
    assert.equal(driver.active, 0);
    const parent = new AbortController();
    const started = driver.readModel(provider, "", parent.signal);
    parent.abort();
    await assert.rejects(started, { code: "cancelled" });
    await assert.rejects(driver.readModel(provider, "", parent.signal), { code: "cancelled" });
    assert.equal(driver.active, 0);
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.authChecks, 0);
  });
}
