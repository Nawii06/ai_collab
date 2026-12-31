import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "./research-db.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { memoryCounts, memoryPort } from "../src/qualification/memory.ts";
import { createExecutionProtocol, packet, requestFor } from "../src/qualification/protocol.ts";
import { prepareRecordedSimulation, prepareSimulation, type MemoryPort } from "../src/qualification/trial.ts";
import { routes } from "../src/qualification/routes.ts";

const channels = ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const;
for (const previous of [false, true]) {
  test("07-2 동결 표시 | 미사용 발급과 이전 성공·빈 원장 구분 · " + previous, () => {
    const db = new DatabaseSync(":memory:");
    try {
      const journal = new ResearchJournal(db);
      if (previous) assert.equal(prepareRecordedSimulation("claude-cli", 1, journal)(memoryPort("claude")).status, "PASS");
      prepareRecordedSimulation("codex-cli", 1, journal);
      const restored = new ResearchJournal(db, "restore");
      const r = prepareRecordedSimulation("codex-cli", 2, restored)(memoryPort("codex", 2));
      assert.deepEqual([r.status, r.sent, restored.audit().freeze], ["BLOCKED", 0, "ISSUED"]);
      assert.match(r.reasons[0]!.label, /발급 후 사용 기록 미확정/);
    } finally { db.close(); }
  });
}
for (const channel of channels) {
  const provider = routes[channel].provider;
  const peer = channels.find(c => routes[c].provider === provider && c !== channel)!;
  for (const method of ["open", "send", "close"]) {
    test("BUG-101 | " + channel + " 타 경로 " + method + " 결합 시 해당 함수 진입 0건", () => {
      const port = memoryPort(provider, 1, channel);
      const other = memoryPort(provider, 1, peer);
      let entered = 0;
      const r = prepareSimulation(provider, 1, channel)({ ...port, open(signal) {
        if (method === "open") { entered++; return other.open(signal); }
        const runner = port.open(signal);
        const wrong = other.open(signal);
        if (method === "send") return { ...runner, send(input) { entered++; return wrong.send(input); } };
        return { ...runner, close() { entered++; return wrong.close(); } };
      } });
      assert.deepEqual([entered, r.sent, r.result], [0, 0, null]);
      assert.equal(r.status, "BLOCKED");
    });
  }

  test("BUG-102 | " + channel + " 동일 범위의 미실행 계량기로 정산 불가", () => {
    const a = memoryPort(provider, 1, channel);
    const b = memoryPort(provider, 1, channel);
    const r = prepareSimulation(provider, 1, channel)({ ...a, meter: b.meter, now: b.now });
    assert.deepEqual([r.status, r.created, r.sent, r.result], ["BLOCKED", 0, 0, null]);
  });
}

for (const channel of ["claude-sdk", "codex-app-server"] as const) {
  const provider = routes[channel].provider;
  for (const cause of ["tool", "auth_error", "credits_required", "retry"]) {
    test("07-2 위험 분류 | " + channel + " " + cause, () => {
      const { target, binding } = memoryPort(provider, 1, channel);
      const request = requestFor(new AbortController().signal);
      const check = createExecutionProtocol(target, binding, request);
      check.push(packet(binding, request, { provider, attempt: 1, seq: 1, type: cause }));
      assert.equal(check.snapshot().stop, cause);
      assert.equal(check.snapshot().answer, null);
    });
  }
}

test("07-2 진단 | 원장과 무관한 생성 예외의 최초 원인 보존", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const port = memoryPort("codex", 1, undefined, {
      onOpen() { throw new Error("FAKE_SECRET"); },
    });
    const result = prepareRecordedSimulation("codex-cli", 1, new ResearchJournal(db))(port);
    assert.deepEqual([result.firstStop, result.sent, result.result], ["open", 0, null]);
    assert.doesNotMatch(JSON.stringify(result), /FAKE_SECRET/);
  } finally { db.close(); }
});

for (const phase of ["enter", "submit", "settled"]) {
  test("BUG-101 | 잠금 안 최종 시각 조회 도중 경로 변경 거부 · " + phase, () => {
    const db = new DatabaseSync(":memory:");
    try {
      const journal = new ResearchJournal(db);
      const before = memoryCounts();
      const port = memoryPort("codex");
      let observing = false, reads = 0, foreign = 0;
      const replacement = memoryPort("codex", 1, "codex-app-server", { onOpen() { foreign++; } });
      const input: MemoryPort = { ...port,
        observe(stage) {
          observing = stage === phase && db.isTransaction;
          return port.observe(stage);
        },
        now() {
          if (observing && ++reads === 2) input.open = replacement.open;
          return port.now();
        },
      };
      const r = prepareRecordedSimulation("codex-cli", 1, journal)(input);
      assert.ok(reads >= 2);
      const after = memoryCounts();
      assert.deepEqual([r.status, r.firstStop, r.result, foreign], ["BLOCKED", phase, null, 0]);
      assert.deepEqual([after.opened - before.opened, after.sent - before.sent, after.closed - before.closed],
        [phase === "enter" ? 0 : 1, phase === "settled" ? 1 : 0, phase === "enter" ? 0 : 1]);
      assert.notEqual(new ResearchJournal(db, "restore").audit().freeze, null);
    } finally { db.close(); }
  });
}

for (const stage of ["immediate", "final"]) {
  test("BUG-102 | 현행 조회표에 종료한 타 실행의 정산 영수증 혼입 거부 · " + stage, () => {
    let previous: symbol | null = null;
    const execute = prepareSimulation("claude", 1, "claude-sdk");
    const ok = execute(memoryPort("claude", 1, "claude-sdk", { measure(at, sample) {
      if (at === stage) previous = sample.receipt;
      return sample;
    } }));
    assert.equal(ok.status, "PASS");
    assert.equal(typeof previous, "symbol");
    const db = new DatabaseSync(":memory:");
    try {
      const run = prepareRecordedSimulation("claude-sdk", 1, new ResearchJournal(db));
      const r = run(memoryPort("claude", 1, "claude-sdk", { measure(at, sample) {
        return at === stage ? { ...sample, receipt: previous } : sample;
      } }));
      assert.deepEqual([r.status, r.sent, r.verification, r.billing, r.result], ["BLOCKED", 1, "PASS", "BLOCKED", null]);
      assert.equal(new ResearchJournal(db, "restore").audit().proofs[0]?.billing, "BLOCKED");
    } finally { db.close(); }
  });
}

for (const phase of ["send", "receive"]) {
  for (const failedWrite of [false, true]) {
    test("07-2 진단 | 실행 예외와 정리·저장 장애 분리 · " + phase + "/" + failedWrite, () => {
      const db = new DatabaseSync(":memory:");
      try {
        const journal = new ResearchJournal(db);
        if (failedWrite) db.exec("CREATE TEMP TRIGGER fault BEFORE INSERT ON research_proofs BEGIN SELECT RAISE(IGNORE); END");
        const port = memoryPort("claude", 1, "claude-sdk", {
          onSend() { if (phase === "send") throw new Error("FAKE_SECRET"); },
          *events() { throw new Error("FAKE_SECRET"); },
          close() { throw new Error("FAKE_SECRET"); },
        });
        const r = prepareRecordedSimulation("claude-sdk", 1, journal)(port);
        assert.deepEqual([r.status, r.firstStop, r.cleanup, r.reasons.some(reason => reason.field === "journal")],
          ["BLOCKED", phase, "BLOCKED", failedWrite]);
        assert.doesNotMatch(JSON.stringify(r), /FAKE_SECRET/);
        const restored = new ResearchJournal(db, "restore").audit();
        assert.equal(restored.freeze, failedWrite ? "IN_FLIGHT" : "BLOCKED");
        assert.equal(restored.proofs.length, failedWrite ? 0 : 1);
      } finally { db.close(); }
    });
  }
}
