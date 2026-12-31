import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { BudgetInvocation, BudgetRunner, BudgetSignal } from "../src/core/contracts.ts";
import { BudgetTask } from "../src/core/task.ts";
import { runDemo } from "../src/demo.ts";
import { mockClaude, mockCodex } from "../src/providers/mock.ts";
import { budgetA } from "./fixtures/budgets.ts";

function lateResult(work: BudgetTask): BudgetSignal {
  return {
    projectId: work.task.projectId,
    taskId: work.task.taskId,
    revision: work.task.revision,
    inputVersion: work.task.inputVersion,
    stepId: work.steps.codex,
    attemptId: work.attempts.codex,
    sourceId: randomUUID(),
    sourceSeq: work.events.filter(e => e.source === "codex").length + 1,
    source: "codex",
    kind: "result",
    summary: "뒤늦게 도착한 완료 응답",
  };
}

test("T01-C | 중복·다른 작업·오래된 시도는 순번과 결과에 영향을 주지 않는다", async () => {
  const work = new BudgetTask();
  const duplicate: BudgetRunner = {
    async *run(job, signal) {
      for await (const draft of mockCodex.run(job, signal)) {
        const invalid = { ...draft, figures: { eligible: -1, amount: -1 } };
        yield { ...invalid, taskId: randomUUID() };
        yield { ...invalid, attemptId: randomUUID() };
        yield { ...invalid, sourceSeq: 900, summary: "순번 이탈" };
        yield draft;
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
  const interrupted: BudgetRunner = {
    async *run(job, signal) {
      for await (const draft of mockCodex.run(job, signal)) {
        yield draft;
        yield draft;
        yield { ...draft, kind: "artifact", sourceSeq: 2, sourceId: randomUUID(), summary: "이전 산출표" };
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
  assert.ok(!saved.some(e => e.summary === "뒤늦게 도착한 완료 응답"));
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

test("T01-C | 요청 버전·입력·단계·소유권을 검증한 뒤 시도별 순번과 작업 순번을 분리한다", async () => {
  const work = new BudgetTask(2);
  const inputs: BudgetInvocation[] = [];
  const writer: BudgetRunner = {
    async *run(job, signal) {
      inputs.push(job);
      for await (const draft of mockCodex.run(job, signal)) {
        const invalid = { ...draft, summary: "무효", figures: { eligible: -1, amount: -1 } };
        yield { ...invalid, projectId: "other" };
        yield { ...invalid, revision: 1 };
        yield { ...invalid, revision: 3 };
        yield { ...invalid, stepId: work.steps.claude };
        yield { ...invalid, inputVersion: randomUUID() };
        yield { ...invalid, source: "claude" };
        yield { ...invalid, sourceSeq: 2 };
        yield draft;
        yield { ...invalid, kind: "artifact", sourceSeq: 2 };
        yield { ...invalid, kind: "artifact", sourceId: randomUUID() };
        yield { ...invalid, sourceId: randomUUID(), sourceSeq: 2 };
        yield { ...draft, sourceId: randomUUID(), sourceSeq: 2, kind: "artifact", summary: "확인본" };
      }
    },
  };
  const reviewer: BudgetRunner = {
    async *run(job, signal) {
      inputs.push(job);
      yield* mockClaude.run(job, signal);
    },
  };
  await work.run(budgetA, { codex: writer, claude: reviewer });
  assert.equal(work.status, "completed");
  assert.equal(inputs.length, 2);
  assert.equal(work.task.maxAttempts, inputs.length);
  assert.notEqual(inputs[0]!.attemptId, inputs[1]!.attemptId);
  assert.notEqual(inputs[0]!.stepId, inputs[1]!.stepId);
  for (const input of inputs) {
    assert.deepEqual(JSON.parse(input.input), budgetA);
    assert.equal(input.projectId, work.task.projectId);
    assert.equal(input.taskId, work.task.taskId);
    assert.equal(input.inputVersion, work.task.inputVersion);
    assert.equal(input.revision, 2);
    assert.equal(input.phase, "initial");
    assert.equal(input.round, 0);
  }
  assert.equal(work.events.some(e => e.summary === "무효"), false);
  assert.deepEqual(work.events.map(e => e.seq), [1, 2, 3]);
  assert.deepEqual(work.events.filter(e => e.source === "codex").map(e => e.sourceSeq), [1, 2]);
  assert.equal(work.events.find(e => e.kind === "artifact")?.summary, "확인본");
  assert.deepEqual(work.events.find(e => e.kind === "objection")?.figures, { eligible: 9, amount: 18_000_000 });
  const saved = work.events;
  await work.run({ ...budgetA, applicants: 9 }, { codex: writer, claude: reviewer });
  assert.equal(inputs.length, 2);
  assert.deepEqual(work.events, saved);
});

test("T01-C | 검토가 늦더라도 먼저 닫힌 작성 시도에 후속 사건을 추가하지 않는다", async () => {
  const work = new BudgetTask();
  const reviewer: BudgetRunner = {
    async *run(job, signal) {
      await new Promise<void>(resolve => setImmediate(resolve));
      assert.equal(work.accept({ ...lateResult(work), kind: "artifact" }), false);
      assert.equal(work.accept(lateResult(work)), false);
      yield* mockClaude.run(job, signal);
    },
  };
  await work.run(budgetA, { codex: mockCodex, claude: reviewer });
  assert.equal(work.status, "completed");
  assert.equal(work.events.length, 2);
});

test("T01-C | 활성 시도의 오류는 역순이어도 성공을 막고 이후 산출물을 받지 않는다", async () => {
  for (const sourceSeq of [2, 1]) {
    const work = new BudgetTask();
    const broken: BudgetRunner = {
      async *run(job, signal) {
        for await (const draft of mockCodex.run(job, signal)) {
          yield { ...draft, sourceId: randomUUID(), sourceSeq, kind: "error", summary: "오류" };
          yield draft;
          yield { ...draft, sourceId: randomUUID(), sourceSeq: 2, kind: "artifact", summary: "오류 이후" };
        }
      },
    };
    await work.run(budgetA, { codex: broken, claude: mockClaude });
    assert.equal(work.status, "failed");
    assert.equal(work.result, undefined);
    assert.equal(work.events.some(e => e.kind === "artifact" || e.kind === "proposal"), false);
  }
});

test("T01-C | 이전 버전의 오류 또는 동일 신호 재전달은 활성 요청을 중단시키지 않는다", async () => {
  const work = new BudgetTask(2);
  const writer: BudgetRunner = {
    async *run(job, signal) {
      for await (const draft of mockCodex.run(job, signal)) {
        yield { ...draft, kind: "error", revision: 1 };
        yield draft;
        yield { ...draft, kind: "error" };
      }
    },
  };
  await work.run(budgetA, { codex: writer, claude: mockClaude });
  assert.equal(work.status, "completed");
  assert.equal(work.events.length, 2);
});

test("T01-B | 양쪽이 같은 2천만 원을 제시해도 원자료 검산에 실패한 답은 채택하지 않는다", async () => {
  const work = new BudgetTask();
  const reviewer: BudgetRunner = {
    async *run(job, signal) {
      for await (const opinion of mockClaude.run(job, signal)) {
        yield { ...opinion, figures: { eligible: 10, amount: 20_000_000 } };
      }
    },
  };
  await work.run(budgetA, { codex: mockCodex, claude: reviewer });
  assert.equal(work.status, "failed");
  assert.equal(work.result, undefined);
  assert.match(work.error ?? "", /원자료/);
});
