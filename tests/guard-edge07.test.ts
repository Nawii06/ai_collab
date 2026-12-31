import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "./research-db.ts";
import { ResearchJournal, type Lease } from "../src/qualification/journal.ts";
import { memoryCounts, memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { routes } from "../src/qualification/routes.ts";
import { prepareRecordedTransfer, syntheticTransfer } from "../src/qualification/transfer.ts";
import { prepareRecordedSimulation, prepareSimulation } from "../src/qualification/trial.ts";

const channels = ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const;
const success = { response: "PASS", terminal: "PASS", exit: "PASS", cleanup: "PASS",
  verification: "PASS", billing: "PASS" } as const;

function countsSince(before: ReturnType<typeof memoryCounts>) {
  const after = memoryCounts();
  return [after.opened - before.opened, after.sent - before.sent, after.closed - before.closed];
}

for (const channel of channels) {
  const provider = routes[channel].provider;
  test("BUG-112·118 대조 | 같은 승인 범위와 기한의 새 관측은 정상 확정 · " + channel, () => {
    const db = new DatabaseSync(":memory:");
    try {
      const before = memoryCounts();
      const port = memoryPort(provider, 1, channel);
      let current = syntheticObservation(port.target);
      const result = prepareRecordedSimulation(channel, 1, new ResearchJournal(db))({
        ...port,
        observe: () => current,
        now() {
          current = syntheticObservation(port.target);
          return port.now();
        },
      });
      assert.deepEqual([result.status, result.firstStop, result.result?.amount], ["PASS", null, 18_000_000]);
      assert.deepEqual(countsSince(before), [1, 1, 1]);
      const restored = new ResearchJournal(db, "restore").audit();
      assert.deepEqual([restored.freeze, restored.proofs.map(p => p.outcome)], [null, ["PASS"]]);
    } finally { db.close(); }
  });

  for (const recorded of [false, true]) {
    for (const phase of ["enter", "submit", "settled"] as const) {
      test("BUG-112·118 | 마지막 시계 조회 중 자격 원본 교체 · " + channel + "/" + phase + "/" + recorded, () => {
        const db = new DatabaseSync(":memory:");
        try {
          const before = memoryCounts();
          const port = memoryPort(provider, 1, channel);
          const run = recorded ? prepareRecordedSimulation(channel, 1, new ResearchJournal(db))
            : prepareSimulation(provider, 1, channel);
          let current = syntheticObservation(port.target);
          let finalRow = false, watching = false, changed = false, reads = 0;
          if (recorded && phase === "settled") {
            // 첫 번째 최종 검사도 통과한 후 마지막 확인 행의 거래 안에서만 교체한다.
            db.function("markFinal", () => { finalRow = true; return 0; });
            db.exec("CREATE TEMP TRIGGER last_edge AFTER INSERT ON research_finalized " +
              "WHEN NEW.outcome='PASS' BEGIN SELECT markFinal(); END");
          }
          const result = run({ ...port,
            observe(stage) {
              watching = stage === phase && (!recorded || (db.isTransaction && (phase !== "settled" || finalRow)));
              return current;
            },
            now() {
              if (watching && ++reads === (recorded ? 3 : 2)) {
                changed = true;
                current = syntheticObservation(port.target);
                current.evidence.facts = { ...current.evidence.facts, session: "expired", fallback: "possible" };
              }
              return port.now();
            },
          });
          assert.ok(changed);
          const open = phase === "enter" ? 0 : 1;
          const sent = phase === "settled" ? 1 : 0;
          assert.deepEqual(countsSince(before), [open, sent, open]);
          assert.deepEqual([result.firstStop, result.status, result.result, result.created, result.sent],
            [phase, "BLOCKED", null, open, sent]);
          assert.ok(result.reasons.some(r => r.field === "session"));
          assert.ok(result.reasons.some(r => r.field === "fallback"));
          if (recorded) {
            assert.equal(db.isTransaction, false);
            const restored = new ResearchJournal(db, "restore");
            assert.notEqual(restored.audit().freeze, null);
            assert.ok(!restored.audit().proofs.some(p => p.outcome === "PASS"));
            for (const next of channels) assert.throws(() => restored.issue(next, 2));
          }
        } finally { db.close(); }
      });
    }
  }

  for (const phase of ["enter", "submit"] as const) {
    test("BUG-103·117 | 예약 안의 중첩 확정 거절을 숨겨도 진입 차단 · " + channel + "/" + phase, () => {
      const db = new DatabaseSync(":memory:");
      try {
        const journal = new ResearchJournal(db);
        const issue = journal.issue.bind(journal);
        let handle: Lease | undefined;
        journal.issue = (route, attempt) => {
          const claim = issue(route, attempt);
          return () => handle = claim();
        };
        const before = memoryCounts();
        const port = memoryPort(provider, 1, channel);
        let attempted = false, rejected = false;
        const result = prepareRecordedSimulation(channel, 1, journal)({ ...port, observe(stage) {
          if (!attempted && stage === phase && db.isTransaction && handle) {
            attempted = true;
            try { handle.finish("PASS", success, () => true); } catch { rejected = true; }
          }
          return port.observe(stage);
        } });
        assert.deepEqual([attempted, rejected, db.isTransaction], [true, true, false]);
        const open = phase === "enter" ? 0 : 1;
        assert.deepEqual(countsSince(before), [open, 0, open]);
        assert.deepEqual([result.status, result.firstStop, result.created, result.sent, result.result],
          ["BLOCKED", "journal", open, 0, null]);
        const restored = new ResearchJournal(db, "restore");
        assert.deepEqual([restored.audit().freeze, restored.audit().proofs.length], ["IN_FLIGHT", 0]);
        for (const next of channels) assert.throws(() => restored.issue(next, 2));
      } finally { db.close(); }
    });
  }
}

const pair = ["codex-app-server", "claude-sdk", 3] as const;
test("BUG-112·118 대조 | 동등한 공유 근거 재발행은 허용하고 재시작 시에는 폐기", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const before = memoryCounts();
    let current = syntheticTransfer(...pair);
    const inspect = prepareRecordedTransfer(...pair, db, "create");
    const result = inspect(() => current, () => {
      current = syntheticTransfer(...pair);
      return 11;
    });
    assert.deepEqual([result.status, result.actual, result.firstStop, result.sent], ["PASS", "BLOCKED", null, 0]);
    const restored = prepareRecordedTransfer(...pair, db, "restore")(() => current, () => 12);
    assert.deepEqual([restored.status, restored.firstStop], ["BLOCKED", "restart"]);
    assert.deepEqual(countsSince(before), [0, 0, 0]);
  } finally { db.close(); }
});

for (const direction of ["toClaude", "toCodex"] as const) {
  for (const party of ["sender", "receiver", "user"] as const) {
    test("BUG-112·118 | 잠정 기록 후 두 번째 시계 조회 중 공유 승인 교체 · " + direction + "." + party, () => {
      const db = new DatabaseSync(":memory:");
      try {
        const before = memoryCounts();
        const inspect = prepareRecordedTransfer(...pair, db, "create");
        let current = syntheticTransfer(...pair);
        assert.equal(inspect(() => current, () => 10).status, "PASS");
        let reads = 0, changed = false;
        const result = inspect(() => current, () => {
          if (db.isTransaction && db.prepare("SELECT seq FROM transfer_plan").get()?.seq === 3 && ++reads === 2) {
            changed = true;
            current = syntheticTransfer(...pair);
            current[direction][party].state = "withdrawn";
          }
          return 11;
        });
        assert.ok(changed);
        assert.equal(db.isTransaction, false);
        const restore = prepareRecordedTransfer(...pair, db, "restore");
        const recovered = restore(() => syntheticTransfer(...pair), () => 12);
        for (const check of [result, recovered]) {
          assert.deepEqual([check.status, check.firstStop, check.detail, check.durable, check.sent, check.actual],
            ["BLOCKED", "revoked", direction + "." + party, true, 0, "BLOCKED"]);
        }
        assert.deepEqual(countsSince(before), [0, 0, 0]);
      } finally { db.close(); }
    });
  }
}
