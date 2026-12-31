import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve } from "node:path";
import { test } from "node:test";

for (const child of [false, true]) {
  const target = child ? "권한 제한 없는 시험 자식" : "시험 부모";
  test("BUG-100 | " + target + "에서 연구 모듈을 읽기 전에 거절", async t => {
    const entry = new URL(child ? "./restart07-child.mjs" : "./restart07.mjs", import.meta.url).href;
    let attempted = 0;
    const hooks = registerHooks({ resolve(name, context, next) {
      if (name !== entry && !name.startsWith("node:")) {
        attempted++;
        throw new Error("시험 진입점이 별도 모듈을 불러왔습니다.");
      }
      return next(name, context);
    } });
    try {
      const dir = resolve("ai-collab-07-ABC123");
      t.mock.method(process, "cwd", () => dir);
      t.mock.property(process, "argv", ["node", "recovery", "prepare", "interrupt", "0".repeat(64)]);
      t.mock.property(process, "execArgv", []);
      await assert.rejects(import(entry), child ? /자식의 권한 범위/ : /부모는 실행 인수/);
      assert.equal(attempted, 0);
    } finally {
      hooks.deregister();
      t.mock.reset();
    }
  });
}

test("07-2 복구 계측 | 재시작 거절 구간의 별도 합성 대역까지 생성·송신·종료 각 1건 검출", async () => {
  const { DatabaseSync } = await import("./research-db.ts");
  const { ResearchJournal } = await import("../src/qualification/journal.ts");
  const { memoryCounts, memoryPort } = await import("../src/qualification/memory.ts");
  const { prepareRecordedSimulation, prepareSimulation } = await import("../src/qualification/trial.ts");
  const db = new DatabaseSync(":memory:");
  try {
    new ResearchJournal(db).reserve("claude-cli", 1);
    const start = memoryCounts();
    const journal = new ResearchJournal(db, "restore");
    const denied = prepareRecordedSimulation("claude-cli", 2, journal);
    assert.deepEqual(memoryCounts(), start);
    const control = prepareSimulation("codex", 1)(memoryPort("codex"));
    const report = denied(memoryPort("claude", 2));
    assert.deepEqual([control.status, report.firstStop, report.created, report.sent], ["PASS", "journal", 0, 0]);
    assert.deepEqual(memoryCounts(), { opened: start.opened + 1, sent: start.sent + 1, closed: start.closed + 1 });
  } finally { db.close(); }
});
