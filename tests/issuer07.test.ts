import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { sampleA } from "../src/core/budget.ts";
import { openMemory } from "../src/providers/mock-protocol.ts";
import type { Meter } from "../src/qualification/billing.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { memoryCounts, memoryPort } from "../src/qualification/memory.ts";
import { requestFor } from "../src/qualification/protocol.ts";
import { routes } from "../src/qualification/routes.ts";
import { prepareRecordedSimulation, prepareSimulation } from "../src/qualification/trial.ts";

const channels = ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const;
for (const channel of channels) {
  const { provider } = routes[channel];
  for (const kind of ["nested", "shared"]) {
    test("BUG-109 | " + channel + " 생성 중 " + kind + " 재진입 예외를 감춰도 송신 0건", () => {
      const db = new DatabaseSync(":memory:");
      try {
        const before = memoryCounts();
        let entered = 0, rejected = 0;
        const port = memoryPort(provider, 1, channel, { onOpen(signal) {
          if (entered++ !== 0) return;
          try {
            const nested = kind === "nested" ? port.open(signal) : openMemory(signal, () => []);
            nested.send(sampleA);
            nested.close();
          } catch { rejected++; }
        } });
        const result = prepareRecordedSimulation(channel, 1, new ResearchJournal(db))(port);
        const after = memoryCounts();
        assert.deepEqual([result.status, result.sent, after.sent - before.sent, entered, rejected],
          ["BLOCKED", 0, 0, 1, 1]);
        assert.ok(after.opened - before.opened <= 1);
        assert.equal(after.opened - before.opened, after.closed - before.closed);
        assert.equal(result.result, null);
        const restored = new ResearchJournal(db, "restore");
        assert.notEqual(restored.audit().freeze, null);
        assert.throws(() => restored.issue(channel, 2));
      } finally { db.close(); }
    });
  }

  for (const stage of ["before", "immediate", "final"]) {
    test("BUG-113 | " + channel + " 이전 계량에 현재 표식을 붙여도 거부 · " + stage, () => {
      const execute = () => prepareSimulation(provider, 1, channel);
      let previous: Meter | undefined;
      const first = execute()(memoryPort(provider, 1, channel, { measure(at, row) {
        if (at === stage) previous = row;
        return row;
      } }));
      assert.equal(first.status, "PASS");
      assert.ok(previous);
      const next = execute()(memoryPort(provider, 1, channel, { measure(at, row) {
        return at !== stage ? row : { ...previous, target: row.target, ticket: row.ticket, receipt: row.receipt };
      } }));
      assert.deepEqual([next.status, next.billing, next.sent, next.result],
        ["BLOCKED", stage === "before" ? "NOT_RUN" : "BLOCKED", stage === "before" ? 0 : 1, null]);
    });
  }
  test("BUG-113 | " + channel + " 현재 측정 원본의 포함량 변형도 거부", () => {
    const r = prepareSimulation(provider, 1, channel)(memoryPort(provider, 1, channel, {
      measure(stage, row) {
        if (stage === "final") row.included = 7;
        return row;
      },
    }));
    assert.deepEqual([r.status, r.billing, r.usage?.included, r.result], ["BLOCKED", "BLOCKED", null, null]);
  });
  test("BUG-109 | " + channel + " 임의 조회표와 실행 신호만으로는 생성 불가", () => {
    const port = memoryPort(provider, 1, channel);
    const before = memoryCounts();
    const signal = new AbortController().signal;
    const ticket = Object.freeze({ stage: "before", target: port.target, binding: port.binding,
      request: requestFor(signal) } as const);
    assert.throws(() => {
      port.meter("before", ticket);
      port.open(signal);
    });
    assert.deepEqual(memoryCounts(), before);
  });
  test("BUG-113 | " + channel + " 정상 발행 표본은 반영량 0과 1을 독립 정산", () => {
    for (const includedDelta of [0, 1] as const) {
      const log: Meter[] = [];
      const result = prepareSimulation(provider, 1, channel)(memoryPort(provider, 1, channel, {
        includedDelta, measure(_, sample) { log.push(sample); return sample; },
      }));
      assert.deepEqual([result.status, result.billing, result.usage?.included], ["PASS", "PASS", includedDelta]);
      assert.deepEqual(log.map(r => r.reading), [1, 2, 3]);
      assert.equal(new Set(log.map(r => r.ticket)).size, 3);
      assert.equal(log[0]?.receipt, null);
      assert.equal(typeof log[1]?.receipt, "symbol");
      assert.equal(log[2]?.receipt, log[1]?.receipt);
    }
  });
  test("BUG-113 | " + channel + " 사후 측정 원본 변형도 추가 차감 징후는 보존", () => {
    const result = prepareSimulation(provider, 1, channel)(memoryPort(provider, 1, channel, {
      measure(stage, row) {
        if (stage === "immediate") row.debit = 1;
        return row;
      },
    }));
    assert.deepEqual([result.status, result.billing, result.usage?.violations, result.result],
      ["FAIL", "FAIL", ["debit"], null]);
  });
}

for (const [channel, event, cause] of [
  ["codex-app-server", { type: "error", willRetry: true }, "retry"],
  ["claude-sdk", { type: "allowed_warning", overageEnabled: true }, "quota_warning"],
  ["claude-sdk", { type: "allowed_warning", overageEnabled: false }, "quota_warning"],
] as const) {
  test("P2 | " + channel + " 위험 세부 필드 분류 " + JSON.stringify(event), () => {
    const { provider } = routes[channel];
    const r = prepareSimulation(provider, 1, channel)(memoryPort(provider, 1, channel, {
      events([start], wrap) { return [start, wrap({ provider, attempt: 1, seq: 2, ...event })]; },
    }));
    assert.deepEqual([r.firstStop, r.terminal, r.result], [cause, "FAIL", null]);
  });
}

test("P2 | 공용 메모리 대역 직접 생성·송신·종료도 한 번씩 계측", () => {
  const start = memoryCounts();
  const direct = openMemory(new AbortController().signal, () => ["OK"]);
  assert.deepEqual(direct.send(sampleA), ["OK"]);
  assert.deepEqual(direct.send(sampleA), []);
  direct.close();
  direct.close();
  assert.deepEqual(memoryCounts(), { opened: start.opened + 1, sent: start.sent + 1, closed: start.closed + 1 });
});

for (const [channel, event] of [
  ["codex-app-server", { type: "error", willRetry: true, extra: "FAKE_SECRET" }],
  ["codex-app-server", { type: "error", willRetry: "true" }],
  ["claude-sdk", { type: "allowed_warning", overageEnabled: true, extra: "FAKE_SECRET" }],
  ["claude-sdk", { type: "allowed_warning", overageEnabled: "true" }],
] as const) {
  test("P2 | " + channel + " 미등록 위험 필드·자료형은 위장 사건으로 거부 · " +
      (Object.hasOwn(event, "extra") ? "필드" : "자료형"), () => {
    const { provider } = routes[channel];
    const r = prepareSimulation(provider, 1, channel)(memoryPort(provider, 1, channel, {
      events([start], wrap) { return [start, wrap({ provider, attempt: 1, seq: 2, ...event })]; },
    }));
    assert.deepEqual([r.firstStop, r.terminal, r.result], ["invalid_event", "FAIL", null]);
    assert.doesNotMatch(JSON.stringify(r), /FAKE_SECRET/);
  });
}
