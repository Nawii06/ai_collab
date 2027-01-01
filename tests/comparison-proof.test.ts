import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { defaultSharing } from "../src/core/collaboration.ts";
import { comparisonSource } from "../src/core/comparison.ts";
import { accept, begin, expiredApproval, pauseWork, prepare, resumeWork } from "../src/core/room-state.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

// 실제 비교 대역으로 성공한 사건·실행 증거를 모두 기록한 뒤 과거 진입 증거만 유실시킨다.
async function comparison(t: TestContext, count: 2 | 3 | 4) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const store = new SqliteStore(db);
  const work = begin({
    projectId: "project-a", requestId: randomUUID(), subject: "comparison",
    document: comparisonSource("comparison").binding, request: "합성 문서 두 판본 비교",
    workflow: "cross", writer: "codex", scenario: "normal", assignment: "auto",
    sharing: defaultSharing("comparison"), maxRounds: 1,
  }, "project-a");
  store.save(work);
  while (work.turns.length < count) {
    const jobs = prepare(work);
    assert.ok(jobs.length);
    store.save(work);
    store.arm(work);
    const replies = await Promise.all(jobs.map(job => mockAnswer(job, false, new AbortController().signal, 1, {
      beforeStart: () => store.checkStart(work, job.attemptId!),
      entered: () => store.checkStart(work, job.attemptId!, true),
      interval: (start, end) => assert.ok(end >= start),
      risk: reason => assert.fail(reason),
    })));
    for (const [i, job] of jobs.entries()) {
      accept(work, job, replies[i]!);
      store.save(work);
    }
  }
  assert.equal(work.calls, count);
  assert.deepEqual(store.confirmed([work])[work.taskId], work.attempts.map(a => a.attemptId));
  assert.deepEqual(new SqliteStore(db).latest("project-a"), work);
  return { db, store, work };
}

const removeFirst = "DELETE FROM execution_proof WHERE attempt_id=(SELECT attempt_id FROM attempts WHERE ordinal=1)";
for (const [count, loss, sql] of [
  [2, "첫 응답", removeFirst],
  [3, "수정안", "DELETE FROM execution_proof WHERE attempt_id=(SELECT attempt_id FROM attempts WHERE ordinal=3)"],
  [4, "재검토", "DELETE FROM execution_proof WHERE attempt_id=(SELECT attempt_id FROM attempts WHERE ordinal=4)"],
  [4, "전체 행", "DELETE FROM execution_proof"],
  [4, "표와 인덱스", "DROP TABLE execution_proof; DROP INDEX execution_proof_v1"],
] as const) {
  test("08-1 문서 | 성공 시도 실행 증거 유실 후 반복 복원 거부 · " + loss, async t => {
    const { db } = await comparison(t, count);
    const before = db.prepare("SELECT snapshot FROM tasks").get();
    db.exec(sql);
    for (let retry = 0; retry < 2; retry++) assert.throws(() => new SqliteStore(db), /실행/);
    assert.deepEqual(db.prepare("SELECT snapshot FROM tasks").get(), before);
    assert.equal(db.prepare("SELECT count(*) n FROM attempts WHERE status='succeeded'").get()?.n, count);
  });
}

for (const stage of ["재개", "수정 예약", "재검토 예약", "최종 확정"] as const) {
  for (const timing of ["거래 전", "커밋 직전"] as const) {
    test(`08-1 문서 | ${stage} ${timing} 과거 성공 증거 유실 시 상태·예약·사건 보존`, async t => {
      const count = stage === "최종 확정" ? 4 : stage === "재검토 예약" ? 3 : 2;
      const { db, store, work } = await comparison(t, count);
      if (stage === "재개") {
        pauseWork(work, true);
        store.save(work);
        assert.ok(expiredApproval(work));
      }
      const before = structuredClone(work);
      if (stage === "재개") resumeWork(work, expiredApproval(work));
      else {
        const jobs = prepare(work);
        if (stage === "최종 확정") assert.equal(work.status, "completed");
        else assert.equal(jobs[0]?.phase, count === 2 ? "revision" : "recheck");
      }
      if (timing === "거래 전") db.exec(removeFirst);
      else db.exec("CREATE TRIGGER lose_proof AFTER INSERT ON events BEGIN " + removeFirst + "; END");
      assert.throws(() => store.save(work), /실행/);
      assert.equal(db.prepare("SELECT snapshot FROM tasks").get()?.snapshot, JSON.stringify(before));
      assert.equal(db.prepare("SELECT count(*) n FROM attempts").get()?.n, count);
      assert.equal(db.prepare("SELECT count(*) n FROM events").get()?.n, before.events.length);
      assert.equal(db.prepare("SELECT count(*) n FROM execution_proof").get()?.n, count - Number(timing === "거래 전"));
      if (timing === "커밋 직전") {
        db.exec("DROP TRIGGER lose_proof");
        store.save(work);
        assert.deepEqual(new SqliteStore(db).latest("project-a"), work);
      }
    });
  }
}
