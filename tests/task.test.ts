import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Runner, WorkEvent } from "../src/core/contracts.ts";
import { BudgetTask } from "../src/core/task.ts";
import { runDemo } from "../src/demo.ts";
import { mockClaude, mockCodex } from "../src/providers/mock.ts";
import { budgetA } from "./fixtures/budgets.ts";

function lateResult(work: BudgetTask): WorkEvent {
  return {
    taskId: work.task.taskId,
    attemptId: work.attempts.codex,
    eventId: randomUUID(),
    seq: 100,
    at: new Date().toISOString(),
    source: "codex",
    kind: "result",
    summary: "뒤늦게 도착한 완료 응답",
  };
}

test("T01-C | 중복·다른 작업·오래된 시도는 순번과 결과에 영향을 주지 않는다", async () => {
  const work = new BudgetTask();
  const duplicate: Runner = {
    async *run(job, signal) {
      for await (const draft of mockCodex.run(job, signal)) {
        yield { ...draft, taskId: randomUUID() };
        yield { ...draft, attemptId: randomUUID() };
        yield { ...draft, seq: 900 };
        yield { ...draft, summary: "같은 사건의 중복 입력" };
      }
    },
  };
  await work.run(budgetA, { codex: duplicate, claude: mockClaude });
  assert.equal(work.status, "completed");
  assert.equal(work.result?.amount, 18_000_000);
  assert.deepEqual(work.events.map(e => e.seq), [1, 2]);
  const draft = work.events.find(e => e.source === "codex");
  assert.ok(draft);
  assert.match(draft.summary, /20,000,000원/);
});

test("T01-C | 작성 중 취소하면 초안과 산출물을 보존하고 늦은 완료를 무시한다", async () => {
  const work = new BudgetTask();
  let stopped = false;
  const interrupted: Runner = {
    async *run(job, signal) {
      for await (const draft of mockCodex.run(job, signal)) {
        yield draft;
        yield draft;
        yield { ...draft, kind: "artifact", eventId: randomUUID(), summary: "이전 산출표" };
        work.cancel();
        stopped = signal.aborted;
        yield lateResult(work);
      }
    },
  };
  await work.run(budgetA, { codex: interrupted, claude: mockClaude });
  assert.ok(stopped);
  assert.equal(work.status, "cancelled");
  const saved = work.events;
  assert.equal(saved.filter(e => e.kind === "proposal").length, 1);
  assert.equal(saved.find(e => e.kind === "artifact")?.summary, "이전 산출표");
  assert.ok(!saved.some(e => e.kind === "result"));
  assert.equal(work.accept(lateResult(work)), false);
  await work.run(budgetA, { codex: mockCodex, claude: mockClaude });
  assert.equal(work.status, "cancelled");
  assert.equal(work.result, undefined);
  assert.deepEqual(work.events, saved);
});

test("T01-C | 완료 후 취소나 늦은 응답이 검산 결과를 바꾸지 않는다", async () => {
  const work = await runDemo();
  const saved = work.events;
  work.cancel();
  assert.equal(work.accept(lateResult(work)), false);
  assert.equal(work.status, "completed");
  assert.deepEqual(work.events, saved);
  assert.equal(work.result?.amount, 18_000_000);
});

test("T01-C | 검토 응답이 없으면 초안만 보존하고 실패한 작업을 다시 열지 않는다", async () => {
  const work = new BudgetTask();
  await work.run(budgetA, { codex: mockCodex, claude: { async *run() {} } });
  assert.equal(work.accept(lateResult(work)), false);
  assert.equal(work.status, "failed");
  assert.equal(work.result, undefined);
  assert.deepEqual(work.events.map(e => e.kind), ["proposal"]);
});
