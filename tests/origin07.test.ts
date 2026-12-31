import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "./research-db.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { memoryCounts, memoryPort } from "../src/qualification/memory.ts";
import { data } from "../src/qualification/records.ts";
import { routes } from "../src/qualification/routes.ts";
import { prepareRecordedSimulation, prepareSimulation } from "../src/qualification/trial.ts";

for (const channel of ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const) {
  const { provider } = routes[channel];
  const payload = { "codex-cli": "line", "claude-cli": "stream", "codex-app-server": "params", "claude-sdk": "message" }[channel]!;
  for (const other of [channel, provider === "codex" ? "claude-sdk" : "codex-cli"] as const) {
    test("BUG-119 | " + channel + " 생성 중 다른 " + other + " 대역의 동일 신호 중첩 시 원승인 폐기", () => {
      const db = new DatabaseSync(":memory:");
      try {
        const before = memoryCounts();
        const another = memoryPort(routes[other].provider, 1, other);
        let refused = false;
        const port = memoryPort(provider, 1, channel, { onOpen(signal) {
          try { another.open(signal); } catch { refused = true; }
        } });
        const report = prepareRecordedSimulation(channel, 1, new ResearchJournal(db))(port);
        assert.deepEqual([refused, report.firstStop, report.created, report.sent, report.result],
          [true, "open", 0, 0, null]);
        assert.deepEqual(memoryCounts(), before);
        const restored = new ResearchJournal(db, "restore");
        assert.equal(restored.audit().freeze, "BLOCKED");
        assert.throws(() => restored.issue(channel, 2));
      } finally { db.close(); }
    });
  }

  for (const fault of ["both", "body", "answer", "copy", "rewrap", "mutate", "repeat", "untouched"]) {
    test("BUG-120 | " + channel + " 사건 원본 및 발행 값 대조 · " + fault, () => {
      let previous: readonly unknown[] = [];
      const prior = memoryPort(provider, 1, channel, { events(replies) { previous = replies; return replies; } });
      assert.equal(prepareSimulation(provider, 1, channel)(prior).status, "PASS");
      const db = new DatabaseSync(":memory:");
      try {
        const port = memoryPort(provider, 1, channel, { events(replies, wrap) {
          const { binding, request } = data(replies[0]);
          const second = replies[1] as Record<string, unknown>;
          const body = second[payload] as Record<string, unknown>;
          const old = data(previous[1])[payload];
          if (fault === "both") return previous.map(item => ({ ...data(item), binding, request }));
          if (fault === "body") second[payload] = old;
          if (fault === "answer") body.answer = data(old).answer;
          if (fault === "copy") return replies.map(data);
          if (fault === "repeat") return [replies[0], ...replies];
          if (fault === "rewrap") {
            const type = provider === "codex" ? "item.completed" : "assistant";
            return [replies[0], wrap({ ...data(old), type }), replies[2]];
          }
          if (fault === "mutate") (body.answer as Record<string, unknown>).amount = 0;
          return replies;
        } });
        const result = prepareRecordedSimulation(channel, 1, new ResearchJournal(db))(port);
        const restored = new ResearchJournal(db, "restore").audit();
        assert.deepEqual([result.sent, result.billing, result.cleanup], [1, "PASS", "PASS"]);
        if (fault === "untouched") {
          assert.deepEqual([result.status, result.result?.amount, restored.freeze], ["PASS", 18_000_000, null]);
        } else {
          assert.deepEqual([result.firstStop, result.verification, result.result, restored.freeze],
            ["invalid_event", "NOT_RUN", null, "FAIL"]);
        }
      } finally { db.close(); }
    });
  }
}

test("BUG-120 | Claude CLI가 새로 발행한 증분 및 분할 답변은 순서대로 검산", () => {
  const port = memoryPort("claude", 1, "claude-cli", {
    events([start], wrap) {
      const base = { provider: "claude", attempt: 1, message: 1 };
      return [start,
        wrap({ ...base, type: "delta", seq: 2, block: 0 }),
        wrap({ ...base, type: "assistant", seq: 3, block: 0, answer: { people: 9 } }),
        wrap({ ...base, type: "assistant", seq: 4, block: 1, answer: { cancelled: 1, amount: 18_000_000 } }),
        wrap({ provider: "claude", attempt: 1, type: "result", seq: 5, subtype: "success", is_error: false,
          answer: { people: 9, amount: 18_000_000, cancelled: 1 } })];
    },
  });
  const result = prepareSimulation("claude", 1, "claude-cli")(port);
  assert.deepEqual([result.status, result.received, result.verification], ["PASS", 5, "PASS"]);
});

for (const [channel, event, stop] of [
  ["codex-cli", { type: "error", willRetry: true }, "retry"],
  ["codex-cli", { type: "error", willRetry: true, extra: "FAKE_SECRET" }, "invalid_event"],
  ["codex-cli", { type: "error", willRetry: "true" }, "invalid_event"],
  ["claude-cli", { type: "allowed_warning", overageEnabled: false }, "quota_warning"],
  ["claude-cli", { type: "allowed_warning", overageEnabled: true, extra: "FAKE_SECRET" }, "invalid_event"],
  ["claude-cli", { type: "allowed_warning", overageEnabled: "true" }, "invalid_event"],
] as const) {
  test("P2 | " + channel + " 위험 원인 분류 · " + (Object.hasOwn(event, "extra") ? "필드" :
    stop === "invalid_event" ? "자료형" : "정상 위험"), () => {
    const { provider } = routes[channel];
    const port = memoryPort(provider, 1, channel, { events([start], wrap) {
      return [start, wrap({ provider, attempt: 1, seq: 2, ...event })];
    } });
    const result = prepareSimulation(provider, 1, channel)(port);
    assert.deepEqual([result.firstStop, result.terminal, result.sent, result.result], [stop, "FAIL", 1, null]);
    assert.doesNotMatch(JSON.stringify(result), /FAKE_SECRET/);
  });
}
