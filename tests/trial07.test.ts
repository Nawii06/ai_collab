import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleA } from "../src/core/budget.ts";
import type { Provider } from "../src/core/contracts.ts";
import { paid } from "../src/qualification/billing.ts";
import { memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { targetFor } from "../src/qualification/policy.ts";
import { sampleEvents } from "../src/qualification/protocol.ts";
import { prepareSimulation, type MemoryPort } from "../src/qualification/trial.ts";

const providers = ["codex", "claude"] as const;
const execute = (port: MemoryPort) => prepareSimulation(port.target.provider, 1)(port);

for (const provider of providers) {
  test(`T07-A · D06·D10 | ${provider} 합성 A 세 필드만 한 번 받고 독립 검산·정산한다`, () => {
    const port = memoryPort(provider);
    const run = prepareSimulation(provider, 1);
    const inputs: unknown[] = [];
    const r = run({ ...port, open(signal) {
      const runner = port.open(signal);
      return { ...runner, send(input) { inputs.push(input); return runner.send(input); } };
    } });
    assert.deepEqual(inputs, [{ applicants: 10, cancelled: 1, unitPrice: 2_000_000 }]);
    assert.deepEqual([r.status, r.response, r.terminal, r.exit, r.cleanup, r.verification, r.billing], Array(7).fill("PASS"));
    assert.deepEqual([r.created, r.sent, r.received, r.firstStop, r.usage?.included], [1, 1, 3, null, 1]);
    assert.deepEqual(r.result, { people: 9, amount: 18_000_000, cancelled: 1 });
    assert.throws(() => run(memoryPort(provider)), /폐기/);
  });

  test(`T07-A · D01·D03 | ${provider} 다른 제공자·시도·비메모리 경로는 조회도 하지 않는다`, () => {
    let reads = 0;
    const port = memoryPort(provider);
    for (const change of [
      { kind: "live" as never }, { target: targetFor(provider, 2) },
      { target: targetFor(provider === "codex" ? "claude" : "codex", 1) },
    ]) {
      const r = prepareSimulation(provider, 1)({ ...port, ...change,
        observe() { reads++; }, meter() { reads++; }, now() { reads++; return 0; },
        open() { reads++; throw new Error(); },
      });
      assert.deepEqual([r.firstStop, r.created, r.sent, reads], ["prepare", 0, 0, 0]);
    }
  });

  test(`T07-A · OA-03·06·19 · AC-02·18 | ${provider} 예약·전송·수신·정리·정산 중 신원이나 한도가 바뀌면 즉시 중단`, () => {
    for (const phase of ["reserve", "submit", "receive", "finish", "close", "immediate", "settled"]) {
      const port = memoryPort(provider);
      const run = prepareSimulation(provider, 1);
      const signs: AbortSignal[] = [];
      let delivered = 0;
      const r = run({ ...port, observe(stage) {
        const sample = syntheticObservation(port.target);
        if (stage === phase) sample.evidence.facts = { ...sample.evidence.facts, identity: "changed",
          session: "expired", quota: "exhausted", fallback: "possible" };
        return sample;
      }, open(signal) {
        signs.push(signal);
        const inner = port.open(signal);
        return { ...inner, *send(input) {
          for (const event of inner.send(input)) { delivered++; yield event; }
        } };
      } });
      assert.equal(r.firstStop, phase);
      assert.equal(r.status, "BLOCKED");
      assert.equal(r.result, null);
      assert.equal(r.reasons.length, 4);
      assert.equal(r.created, phase === "reserve" ? 0 : 1);
      assert.equal(r.sent, phase === "reserve" || phase === "submit" ? 0 : 1);
      assert.equal(delivered, phase === "receive" ? 1 : r.sent * 3);
      assert.equal(signs.length, r.created);
      assert.ok(signs.every(s => s.aborted));
      assert.throws(() => run(port), /폐기/);
    }
  });

  test(`T07-A · D09·D13 | ${provider} 최초 오류·정리 실패 분리, 늦은 성공 격리, 자동 재전송 0건`, () => {
    const port = memoryPort(provider);
    let delivered = 0, stopped = false;
    const result = execute({ ...port, open(signal) {
      return {
        *send(input) {
          const [first, body, end] = port.open(signal).send(input);
          yield first;
          yield { provider, attempt: 1, seq: 2, type: "tool" };
          delivered++;
          yield body;
          yield end;
        },
        close() { stopped = signal.aborted; throw new Error("FAKE_SECRET"); },
      };
    } });
    assert.deepEqual([stopped, delivered, result.sent, result.firstStop, result.exit, result.cleanup],
      [true, 0, 1, "tool", "BLOCKED", "BLOCKED"]);
    assert.equal(result.billing, "PASS");
    assert.equal(result.result, null);
    assert.doesNotMatch(JSON.stringify(result), /FAKE_SECRET/);
  });

  test(`T07-A · OA-07·AC-16 | ${provider} 성공 말단도 종료·정리·수치·취소 근거가 틀리면 채택하지 않는다`, () => {
    for (const [exitCode, cleaned, people, amount, cancelled, first] of [
      [1, true, 9, 18_000_000, 1, "exit"], [null, true, 9, 18_000_000, 1, "exit"],
      [0, null, 9, 18_000_000, 1, "cleanup"], [0, false, 9, 18_000_000, 1, "cleanup"],
      [0, true, 10, 20_000_000, 1, "verification"], [0, true, 9, 18_000_000, 0, "verification"],
    ] as const) {
      const r = execute({ ...memoryPort(provider), open: () => ({
        send: () => sampleEvents(provider, 1, { people, amount, cancelled }), close: () => ({ exitCode, cleaned }),
      }) });
      assert.deepEqual([r.response, r.terminal, r.firstStop, r.billing, r.result], ["PASS", "PASS", first, "PASS", null]);
      assert.equal(r.verification, first === "verification" ? "FAIL" : "PASS");
      assert.equal(r.status, exitCode === null || cleaned === null ? "BLOCKED" : "FAIL");
    }
  });
}

test("T07-A · D09·D10 | 시계 역전·실행 중 승인 교체·반영 대기 중 만료는 모두 원승인을 무효화한다", () => {
  const port = memoryPort("codex");
  let tick = 10;
  const rollback = execute({ ...port, now: () => tick-- });
  assert.deepEqual([rollback.firstStop, rollback.created], ["reserve", 0]);
  for (const replace of [true, false]) {
    const p = memoryPort("claude");
    const report = execute({ ...p, observe(stage) {
      const sample = syntheticObservation(p.target);
      const grant = sample.evidence.proofs.approval!;
      grant.expires = 11;
      if (replace && stage === "receive") grant.expires = 100;
      return sample;
    } });
    assert.equal(report.firstStop, replace ? "receive" : "immediate");
    assert.equal(report.status, "BLOCKED");
    assert.equal(report.result, null);
  }
});

test("T07-A · D13 | 응답 누락·미지 종료·다른 시도와 빈 스트림은 검산과 채택을 막는다", () => {
  for (const provider of providers) {
    const port = memoryPort(provider);
    const events = [...port.open(new AbortController().signal).send(sampleA)];
    for (const invalid of [[], events.slice(0, 2), [events[0], events[2]], [...events, events[2]],
      sampleEvents(provider, 2, { people: 9, amount: 18_000_000, cancelled: 1 })]) {
      const fresh = memoryPort(provider);
      const r = execute({ ...fresh, open: signal => ({ ...fresh.open(signal), send: () => invalid }) });
      assert.notEqual(r.status, "PASS");
      assert.deepEqual([r.result, r.verification, r.sent], [null, "NOT_RUN", 1]);
    }
  }
});

function measured(provider: Provider, change: (stage: string, row: Record<string, unknown>) => unknown) {
  const port = memoryPort(provider);
  return execute({ ...port, meter(stage) {
    return change(stage, port.meter(stage) as Record<string, unknown>);
  } });
}

test("T07-A · D03 | 반영 대기·귀속 불명·누락·다른 작업의 청구 기록·시각 역전은 0원으로 추정하지 않는다", () => {
  for (const provider of providers) {
    for (const patch of [{ settled: false }, { attributable: false }, { debit: null }, { included: -1 },
      { target: targetFor(provider, 2) }, { at: 9 }, { at: 13 }, { unknownFee: 0 }]) {
      const r = measured(provider, (stage, row) => stage === "final" ? { ...row, ...patch } : row);
      assert.deepEqual([r.status, r.billing, r.usage?.included, r.result], ["BLOCKED", "BLOCKED", null, null]);
    }
    const missing = measured(provider, (stage, row) => stage === "before" ? {} : row);
    assert.deepEqual([missing.created, missing.sent, missing.firstStop], [0, 0, "baseline"]);
  }
});

test("T07-A · D13·D14 | 미등록 종료·청구 속성과 접근자를 성공으로 채택하거나 기록하지 않는다", () => {
  let reads = 0;
  for (const provider of providers) {
    const port = memoryPort(provider);
    const r = execute({ ...port, open: signal => ({
      ...port.open(signal), close: () => ({ exitCode: 0, cleaned: true, fallback: "FAKE_SECRET" }),
    }) });
    assert.deepEqual([r.status, r.result, r.firstStop], ["BLOCKED", null, "unexpected_close"]);
    const invalid = measured(provider, (stage, row) => stage === "immediate" ? {
      ...row, debit: { valueOf() { reads++; return 0; } },
    } : row);
    assert.equal(invalid.billing, "BLOCKED");
    const accessor = measured(provider, (stage, row) => stage === "before" ? {
      ...row, get hidden() { reads++; return "FAKE_SECRET"; },
    } : row);
    assert.equal(accessor.created, 0);
    assert.doesNotMatch(JSON.stringify([r, invalid, accessor]), /FAKE_SECRET/);
  }
  assert.equal(reads, 0);
});

test("T07-A · OA-06·AC-13 | 사건 상한과 모델 대체·내부 재시도 신호 뒤에 두 번째 요청을 만들지 않는다", () => {
  for (const provider of providers) {
    for (const fault of (provider === "codex" ? [{ type: "error", willRetry: true }] :
      [{ type: "system/api_retry" }, { type: "model_changed" }])) {
      const port = memoryPort(provider);
      const r = execute({ ...port, open: signal => ({
        ...port.open(signal), send(input) {
          const [start, ...success] = port.open(signal).send(input);
          return [start, { provider, seq: 2, attempt: 1, ...fault }, ...success];
        },
      }) });
      assert.deepEqual([r.created, r.sent, r.received, r.result], [1, 1, 2, null]);
      assert.equal(r.firstStop, fault.type === "model_changed" ? "model_changed" : "retry");
    }
  }
  const port = memoryPort("claude");
  const tooMany = execute({ ...port, open: signal => ({
    ...port.open(signal), *send() {
      yield { provider: "claude", attempt: 1, type: "system.init", seq: 1 };
      for (let seq = 2; seq <= 80; seq++) yield { provider: "claude", attempt: 1, type: "delta", message: 1, block: 0, seq };
    },
  }) });
  assert.deepEqual([tooMany.received, tooMany.firstStop, tooMany.result], [65, "overflow", null]);
});

test("T07-A · D03 | 금지한 각 차감·구매·후불은 결과가 정상이거나 잔액 변동이 상쇄돼도 FAIL", () => {
  for (const provider of providers) for (const key of paid) {
    const r = measured(provider, (stage, row) => stage === "final" ? { ...row, [key]: 1 } : row);
    assert.deepEqual([r.verification, r.billing, r.status, r.result, r.usage?.violations],
      ["PASS", "FAIL", "FAIL", null, [key]]);
  }
  for (const throws of [true, false]) {
    const shared = {};
    const r = measured("codex", (stage, row) => {
      if (throws && stage === "final") throw new Error("FAKE_SECRET");
      return Object.assign(shared, row, stage === "immediate" ? { debit: 1, purchase: 1 } : {});
    });
    assert.deepEqual([r.status, r.billing, r.usage?.violations], ["FAIL", "FAIL", ["debit", "purchase"]]);
    assert.doesNotMatch(JSON.stringify(r), /FAKE_SECRET/);
  }
});
