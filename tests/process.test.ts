import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareRunner } from "../src/providers/cli.ts";
import { CliFailure } from "../src/providers/failure.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { execute, limits, type ProcessDriver } from "../src/providers/process.ts";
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
