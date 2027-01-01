import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { defaultSharing, publicTurn } from "../src/core/collaboration.ts";
import { comparisonSource } from "../src/core/comparison.ts";
import type { RoomTask } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

// 정상 발행 후 비교표 한 행을 바꾸고 화면 요약·사건·반영 근거까지 서로 맞춘다.
// 복원 시 선행 시도와 원자료로 원래 발행한 행을 확인해야 한다.
for (const [count, role, phase] of [
  [2, "reviewer", "initial"], [2, "writer", "initial"],
  [3, "writer", "revision"], [4, "reviewer", "recheck"],
] as const) {
  test(`08-1 문서 | ${role} ${phase} 발행 표·요약·사건 동시 변경 시 복구 거부`, { timeout: 5000 }, async t => {
    const db = new DatabaseSync(":memory:");
    const store = new SqliteStore(db);
    t.mock.method(store, "close", () => {});
    const evidence = comparisonSource("comparison");
    let room: Session;
    t.after(() => { room.dispose(); db.close(); });
    const saved = await new Promise<RoomTask>((resolve, reject) => {
      room = new Session(({ current, storageError }) => {
        if (storageError) reject(new Error(storageError));
        if (current?.turns.length === count) resolve(current);
      }, 1, store);
      room.create({
        requestId: randomUUID(), projectId: "project-a", subject: evidence.subject, document: evidence.binding,
        request: "합성 두 판본 비교", assignment: "auto", writer: "codex", workflow: "cross",
        maxRounds: 1, scenario: "normal", sharing: defaultSharing(evidence.subject),
      });
    });
    room!.dispose();
    assert.deepEqual(new SqliteStore(db).latest("project-a"), saved);
    const work = structuredClone(saved);
    const turn = work.turns.find(t => t.phase === phase && t.role === role)!;
    const attempt = work.attempts.find(a => a.attemptId === turn.attemptId)!;
    const event = work.events.find(e => e.attemptId === turn.attemptId && e.source === turn.provider && e.kind === turn.kind)!;
    const peer = work.turns.find(t => t.attemptId === attempt.replyTo)?.answer;
    if (attempt.replyTo) assert.equal(peer?.type, "comparison");
    assert.ok(turn.answer.type === "comparison");
    assert.equal(turn.answer.rows.pop()!.clause, "제5항");
    Object.assign(turn, publicTurn({
      ...attempt, projectId: work.task.projectId, taskId: work.taskId, evidence, automatic: true,
      workflow: work.task.workflow, wrong: false, conflict: false, shared: "", ...(peer?.type === "comparison" && { peer }),
    }, turn.answer));
    Object.assign(event, { kind: turn.kind, summary: turn.summary });
    const altered = JSON.stringify(work);
    assert.equal(db.prepare("UPDATE tasks SET snapshot=? WHERE task_id=?").run(altered, work.taskId).changes, 1);
    for (let i = 0; i < 2; i++) assert.throws(() => new SqliteStore(db), /작업 기록/);
    assert.equal(db.prepare("SELECT snapshot FROM tasks WHERE task_id=?").get(work.taskId)!.snapshot, altered);
  });
}
