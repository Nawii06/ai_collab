import { randomUUID } from "node:crypto";
import { isSampleA, readBudget } from "../core/budget.ts";
import type { BudgetInvocation, BudgetRunner, BudgetSignal } from "../core/contracts.ts";

function reply(job: BudgetInvocation, kind: BudgetSignal["kind"], eligible: number, unitPrice: number): BudgetSignal {
  return {
    projectId: job.projectId,
    taskId: job.taskId,
    revision: job.revision,
    inputVersion: job.inputVersion,
    stepId: job.stepId,
    attemptId: job.attemptId,
    sourceId: randomUUID(),
    sourceSeq: 1,
    source: job.provider,
    kind,
    figures: { eligible, amount: eligible * unitPrice },
  };
}

export const mockCodex: BudgetRunner = {
  async *run(job, signal) {
    if (signal.aborted) return;
    if (job.provider !== "codex" || job.role !== "writer") {
      throw new Error("모의 작성자 배정이 잘못됐습니다.");
    }
    const budget = readBudget(JSON.parse(job.input));
    const { applicants, cancelled, unitPrice } = budget;
    const draft = isSampleA(budget) ? applicants : applicants - cancelled;
    yield reply(job, "proposal", draft, unitPrice);
  },
};

export const mockClaude: BudgetRunner = {
  async *run(job, signal) {
    if (signal.aborted) return;
    if (job.provider !== "claude" || job.role !== "reviewer") {
      throw new Error("모의 검토자 배정이 잘못됐습니다.");
    }
    const budget = readBudget(JSON.parse(job.input));
    const { applicants, cancelled, unitPrice } = budget;
    const eligible = applicants - cancelled;
    yield reply(job, isSampleA(budget) ? "objection" : "evidence", eligible, unitPrice);
  },
};
