import assert from "node:assert/strict";
import { approvedSharing } from "./sharing-fixture.ts";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { attemptLimit, canRetryReview, completedRounds } from "../src/core/collaboration.ts";
import { accept, begin, choose, pauseWork, prepare, resumeWork, retryReview, stop } from "../src/core/room-state.ts";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";

function create(fields: Partial<CreateInput> = {}) {
  return begin({
    ...approvedSharing(fields),
    requestId: randomUUID(), request: "합성 예산 검산", assignment: "auto", writer: "codex",
    workflow: "cross", scenario: "normal", ...fields,
  }, "project-a");
}

async function advance(work: RoomTask) {
  const jobs = prepare(work);
  for (const job of jobs) accept(work, job, await mockAnswer(job, false, new AbortController().signal));
}

test("T03-A | 병렬·교차·조율의 설정별 시도 한도와 수정 후 재검토 수를 구분한다", async () => {
  for (const workflow of ["parallel", "cross", "consensus"] as const) {
    for (const maxRounds of [1, 2] as const) {
      const work = create({ workflow, maxRounds, scenario: "conflict" });
      const limit = workflow === "parallel" ? 2 : maxRounds === 1 ? 4 : 6;
      assert.equal(work.task.maxRounds, maxRounds);
      assert.equal(attemptLimit(workflow, maxRounds), limit);
      await advance(work);
      assert.equal(work.calls, 2);
      assert.equal(completedRounds(work), 0);
      while (work.status === "running") {
        await advance(work);
        assert.ok(work.calls <= limit);
        assert.equal(completedRounds(work), Math.floor((work.calls - 2) / 2));
      }
      assert.equal(work.calls, limit);
      assert.equal(work.pending, "decision");
      assert.equal(Boolean(work.result), false);
      choose(work, "verified");
      assert.equal(work.calls, limit);
      assert.equal(work.result?.amount, 18_000_000);
    }
  }
  assert.throws(() => attemptLimit("cross", 3 as never));
  assert.throws(() => attemptLimit("unknown" as never, 1));
  assert.throws(() => create({ maxRounds: 0 as never }));
});

test("T03-A | 기존 SQLite의 수정 횟수나 로컬 검산 완료가 수정 후 재검토를 대신하지 않는다", async () => {
  const work = create({ assignment: "manual", writer: "claude", maxRounds: 1 });
  while (work.status === "running") await advance(work);
  assert.equal(work.calls, 4);
  assert.equal(work.rounds, 1);
  assert.equal(work.status, "completed");
  assert.equal(work.result?.amount, 18_000_000);
  assert.equal(completedRounds(work), 1);
  work.legacy = true;
  work.turns[2]!.phase = "challenge";
  work.turns[2]!.provider = work.task.reviewer;
  work.turns[3]!.phase = "revision";
  work.turns[3]!.provider = work.task.writer;
  assert.equal(completedRounds(work), 0);
});

test("T03-A | 수정 뒤 다른 역할의 응답과 순서가 바뀐 응답을 재검토로 집계하지 않는다", async () => {
  const work = create({ maxRounds: 2, scenario: "conflict" });
  while (work.status === "running") await advance(work);
  assert.equal(completedRounds(work), 2);
  const swapped = structuredClone(work);
  [swapped.turns[3], swapped.turns[4]] = [work.turns[4]!, work.turns[3]!];
  assert.equal(completedRounds(swapped), 0);
  work.turns[3]!.provider = work.task.writer;
  assert.equal(completedRounds(work), 0);
});

test("T03-B | 검토 실패를 보존하고 남은 1건으로 다음 조율을 시작하지 않는다", async () => {
  const work = create({ maxRounds: 1, scenario: "failure" });
  const [draft, review] = prepare(work);
  const signal = new AbortController().signal;
  accept(work, draft!, await mockAnswer(draft!, false, signal));
  await assert.rejects(mockAnswer(review!, true, signal));
  work.status = "failed";
  work.providers.claude.status = "failed";
  work.attempts[1]!.status = "failed";
  const original = structuredClone(work.turns[0]);
  const previousId = work.providers.claude.attemptId;
  assert.ok(canRetryReview(work));
  retryReview(work);
  assert.notEqual(work.providers.claude.attemptId, previousId);
  assert.equal(work.calls, 2);
  assert.throws(() => retryReview(work));
  await advance(work);
  assert.equal(work.calls, 3);
  assert.deepEqual(work.turns[0], original);
  assert.deepEqual(prepare(work), []);
  assert.equal(work.calls, 3);
  assert.match(work.question!, /남은 시도 1건/);
  assert.equal(work.pending, "decision");
  assert.equal(work.result, undefined);
  assert.equal(completedRounds(work), 0);
});

test("T03-B | 중단한 병렬 시도도 소진된다. 지연 응답·취소 뒤 재개로 한도를 되돌리지 않는다", async () => {
  for (const cancelled of [true, false]) {
    const work = create({ workflow: "parallel" });
    const [draft, review] = prepare(work);
    const signal = new AbortController().signal;
    accept(work, draft!, await mockAnswer(draft!, false, signal));
    const late = await mockAnswer(review!, false, signal);
    if (cancelled) stop(work, "취소");
    else pauseWork(work, false);
    assert.throws(() => accept(work, review!, late));
    assert.throws(() => prepare(work));
    if (!cancelled) {
      resumeWork(work);
      assert.deepEqual(prepare(work), []);
      assert.equal(work.status, "failed");
      assert.match(work.error!, /상한 2건/);
    }
    assert.equal(work.calls, 2);
    assert.equal(work.turns.length, 1);
    assert.equal(canRetryReview(work), false);
    assert.equal(work.result, undefined);
  }
});
