import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "./research-db.ts";
import { memoryCounts, memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { routes } from "../src/qualification/routes.ts";
import { prepareRecordedSimulation, prepareSimulation } from "../src/qualification/trial.ts";

for (const phase of ["enter", "submit", "settled"]) {
  test("BUG-112 | 시각을 읽는 동안 최초 거절 근거를 제자리에서 정상으로 바꿔도 폐기 · " + phase, () => {
    const port = memoryPort("codex");
    const value = syntheticObservation(port.target);
    let changed = false;
    const r = prepareSimulation("codex", 1)({
      ...port,
      observe(stage) {
        if (stage === phase && !changed) value.research.enforcement!.checks.noPurchase = false;
        return value;
      },
      now() {
        if (!value.research.enforcement!.checks.noPurchase) {
          changed = true;
          value.research.enforcement!.checks.noPurchase = true;
        }
        return port.now();
      },
    });
    assert.ok(changed);
    assert.deepEqual([r.status, r.firstStop, r.sent, r.result], ["BLOCKED", phase, phase === "settled" ? 1 : 0, null]);
  });
}

for (const channel of ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const) {
  for (const recorded of [false, true]) {
    for (const phase of ["enter", "submit", "settled"]) {
      test("BUG-112 | " + channel + " 최종 시각 읽는 동안 자격 자료 교체 · " + phase + "/" + recorded, () => {
        const db = new DatabaseSync(":memory:");
        try {
          const before = memoryCounts();
          const journal = new ResearchJournal(db);
          const provider = routes[channel].provider;
          const port = memoryPort(provider, 1, channel);
          const run = recorded ? prepareRecordedSimulation(channel, 1, journal) : prepareSimulation(provider, 1, channel);
          let changed = false, reads = 0, watching = false;
          let current = syntheticObservation(port.target);
          const result = run({
            ...port,
            observe(at) {
              watching = at === phase && (!recorded || db.isTransaction);
              return current;
            },
            now() {
              if (watching && ++reads === (recorded ? 2 : 1)) {
                changed = true;
                current = syntheticObservation(port.target);
                current.evidence.facts = { ...current.evidence.facts, session: "expired", fallback: "possible" };
              }
              return port.now();
            },
          });
          assert.ok(changed);
          const after = memoryCounts();
          assert.deepEqual([result.firstStop, result.status, result.result], [phase, "BLOCKED", null]);
          assert.ok(result.reasons.some(reason => reason.field === "session"));
          assert.ok(result.reasons.some(reason => reason.field === "fallback"));
          assert.deepEqual([after.opened - before.opened, after.sent - before.sent, after.closed - before.closed],
            [phase === "enter" ? 0 : 1, phase === "settled" ? 1 : 0, phase === "enter" ? 0 : 1]);
          if (recorded) {
            const restored = new ResearchJournal(db, "restore");
            assert.notEqual(restored.audit().freeze, null);
            assert.throws(() => restored.issue(channel, 2));
          }
        } finally { db.close(); }
      });
    }
  }
}
