import { randomUUID } from "node:crypto";
import { readBudget, verifyBudget, type BudgetInput, type BudgetResult } from "./budget.ts";
import type { Invocation, Provider, Runner, Status, Task, WorkEvent } from "./contracts.ts";

export class BudgetTask {
  readonly task: Task = Object.freeze({
    projectId: "budget-demo",
    taskId: randomUUID(),
    mode: "mock",
    assignment: "auto",
    workflow: "review",
    writer: "codex",
    reviewer: "claude",
    request: "취소 인원을 제외한 지급 예정액 검산",
    maxRounds: 1,
  });
  readonly attempts = Object.freeze({ codex: randomUUID(), claude: randomUUID() });
  readonly #controller = new AbortController();
  readonly #seen = new Set<string>();
  readonly #events: WorkEvent[] = [];
  #status: Status = "queued";
  #result?: BudgetResult;
  #error?: string;

  get status(): Status { return this.#status; }
  get events(): readonly WorkEvent[] { return this.#events.slice(); }
  get result(): BudgetResult | undefined { return this.#result; }
  get error(): string | undefined { return this.#error; }

  cancel(): void {
    if (this.#status !== "running" && this.#status !== "queued") return;
    this.#status = "cancelled";
    this.#controller.abort();
  }

  accept(event: WorkEvent): boolean {
    if (this.#status !== "running" || event.taskId !== this.task.taskId ||
        (event.source !== "codex" && event.source !== "claude") ||
        event.attemptId !== this.attempts[event.source] || this.#seen.has(event.eventId)) {
      return false;
    }
    this.#seen.add(event.eventId);
    this.#events.push(Object.freeze({ ...event, seq: this.#events.length + 1 }));
    return true;
  }

  async #collect(provider: Provider, input: string, runner: Runner): Promise<void> {
    const job: Invocation = {
      taskId: this.task.taskId,
      attemptId: this.attempts[provider],
      provider,
      role: provider === this.task.writer ? "writer" : "reviewer",
      input,
    };
    for await (const event of runner.run(job, this.#controller.signal)) {
      if (this.#controller.signal.aborted) break;
      if (event.source === provider) this.accept(event);
    }
  }

  async run(input: BudgetInput, runners: Record<Provider, Runner>): Promise<void> {
    if (this.#status !== "queued") return;
    this.#status = "running";
    let budget: BudgetInput;
    try {
      budget = readBudget(input);
    } catch (error) {
      this.#status = "failed";
      this.#error = error instanceof RangeError ? error.message : "예산 입력을 확인하세요.";
      return;
    }

    try {
      const data = JSON.stringify(budget);
      await Promise.all([
        this.#collect("codex", data, runners.codex),
        this.#collect("claude", data, runners.claude),
      ]);
      if (this.#controller.signal.aborted) return;
      const review = budget.cancelled > 0 ? "objection" : "evidence";
      if (!this.#events.some(e => e.source === this.task.writer && e.kind === "proposal") ||
          !this.#events.some(e => e.source === this.task.reviewer && e.kind === review) ||
          this.#events.some(e => e.kind === "error")) {
        throw new Error("모의 응답 누락 또는 오류");
      }
      this.#result = Object.freeze(verifyBudget(budget));
      this.#status = "completed";
    } catch {
      if (this.#controller.signal.aborted) return;
      this.#status = "failed";
      this.#error = "작성 또는 검토에 실패해 검산을 완료하지 못했습니다.";
      this.#controller.abort();
    }
  }
}
