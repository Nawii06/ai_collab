import { randomUUID } from "node:crypto";
import { isSampleA, readBudget, verifyBudget, won, type BudgetInput, type BudgetResult } from "./budget.ts";
import type { BudgetEvent, BudgetInvocation, BudgetRequest, BudgetRunner, BudgetSignal, Provider, Status } from "./contracts.ts";

export class BudgetTask {
  readonly task: BudgetRequest;
  readonly attempts = Object.freeze({ codex: randomUUID(), claude: randomUUID() });
  readonly steps = Object.freeze({ codex: randomUUID(), claude: randomUUID() });
  readonly #controller = new AbortController();
  readonly #seen = { codex: new Set<string>(), claude: new Set<string>() };
  readonly #active = new Map<Provider, BudgetInvocation>();
  readonly #events: BudgetEvent[] = [];
  #status: Status = "queued";
  #budget?: BudgetInput;
  #result?: BudgetResult;
  #error?: string;

  constructor(revision = 1) {
    if (!Number.isSafeInteger(revision) || revision < 1) throw new RangeError("요청 버전이 잘못됐습니다.");
    this.task = Object.freeze({
      projectId: "budget-demo", taskId: randomUUID(), revision, inputVersion: randomUUID(),
      mode: "mock", assignment: "auto", workflow: "parallel", writer: "codex", reviewer: "claude",
      request: "취소 인원을 제외한 지급 예정액 검산", maxRounds: 0, maxAttempts: 2,
    });
  }

  get status(): Status { return this.#status; }
  get events(): readonly BudgetEvent[] { return this.#events.slice(); }
  get result(): BudgetResult | undefined { return this.#result; }
  get error(): string | undefined { return this.#error; }

  cancel(): void {
    if (this.#status !== "running" && this.#status !== "queued") return;
    this.#status = "cancelled";
    this.#controller.abort();
  }

  #fail(reason: string) {
    this.#status = "failed";
    this.#error = reason;
    this.#controller.abort();
  }

  accept(event: BudgetSignal): boolean {
    const job = this.#active.get(event.source);
    const budget = this.#budget;
    if (!job || !budget || this.#status !== "running" || event.projectId !== job.projectId ||
        event.taskId !== job.taskId || event.revision !== job.revision || event.inputVersion !== job.inputVersion ||
        event.stepId !== job.stepId || event.attemptId !== job.attemptId ||
        typeof event.sourceId !== "string" || !event.sourceId.trim()) {
      return false;
    }
    const seen = this.#seen[job.provider];
    if (seen.has(event.sourceId)) return false;
    // 현재 시도의 새 오류는 선행 사건 누락과 관계없이 중단한다. 역순 사건 자체는 원장에 넣지 않는다.
    if (event.kind === "error") this.#fail("현재 모의 시도에서 오류를 수신해 양쪽을 중단했습니다.");
    if (event.sourceSeq !== seen.size + 1) return false;
    // 잘못 도착한 조각은 순번을 소비하지 않는다. 한 시도의 초안 또는 검토는 하나만 반영한다.
    let summary: string;
    let figures: BudgetSignal["figures"];
    if (event.kind === "error") summary = "모의 응답 오류";
    else if (event.kind === "artifact") {
      if (typeof event.summary !== "string" || !event.summary.trim()) return false;
      summary = event.summary;
    } else {
      const writer = job.role === "writer";
      const sample = isSampleA(budget);
      const expected = writer ? "proposal" : (sample ? "objection" : "evidence");
      if (event.kind !== expected || this.#events.some(e => e.source === job.provider && e.figures)) return false;
      const { applicants, cancelled, unitPrice } = budget;
      const eligible = writer && sample ? applicants : applicants - cancelled;
      const amount = eligible * unitPrice;
      if (event.figures?.eligible !== eligible || event.figures.amount !== amount) {
        this.#fail("모의 응답의 인원 또는 금액이 원자료와 일치하지 않습니다.");
        return false;
      }
      figures = Object.freeze({ eligible, amount });
      summary = writer
        ? `${sample ? "초안(고의 오류)" : "초안"} 지급 대상 ${eligible}명 × ${won(unitPrice)} = ${won(amount)}`
        : `${sample ? "오류 원인 확인 · " : ""}원자료 독립 검산 · 신청 ${applicants}명 − 취소 ${cancelled}명 = ${eligible}명, ${won(amount)}`;
    }
    seen.add(event.sourceId);
    this.#events.push(Object.freeze({
      projectId: job.projectId, taskId: job.taskId, revision: job.revision, inputVersion: job.inputVersion,
      stepId: job.stepId, attemptId: job.attemptId, source: job.provider, role: job.role, origin: "synthetic",
      sourceId: event.sourceId, sourceSeq: event.sourceSeq, eventId: randomUUID(),
      seq: this.#events.length + 1, at: new Date().toISOString(), kind: event.kind, summary,
      ...(figures && { figures }),
    }));
    return true;
  }

  async #collect(provider: Provider, input: string, runner: BudgetRunner): Promise<void> {
    const job: BudgetInvocation = Object.freeze({
      projectId: this.task.projectId,
      taskId: this.task.taskId,
      revision: this.task.revision,
      inputVersion: this.task.inputVersion,
      stepId: this.steps[provider],
      attemptId: this.attempts[provider],
      phase: "initial", round: 0,
      provider,
      role: provider === this.task.writer ? "writer" : "reviewer",
      input,
    });
    this.#active.set(provider, job);
    try {
      for await (const event of runner.run(job, this.#controller.signal)) {
        if (this.#controller.signal.aborted) break;
        if (event.source === provider) this.accept(event);
      }
    } finally {
      this.#active.delete(provider);
    }
  }

  async run(input: BudgetInput, runners: Record<Provider, BudgetRunner>): Promise<void> {
    if (this.#status !== "queued") return;
    this.#status = "running";
    let budget: BudgetInput;
    try {
      budget = Object.freeze(readBudget(input));
      this.#budget = budget;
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
      const review = isSampleA(budget) ? "objection" : "evidence";
      if (!this.#events.some(e => e.source === this.task.writer && e.kind === "proposal") ||
          !this.#events.some(e => e.source === this.task.reviewer && e.kind === review) ||
          this.#events.some(e => e.kind === "error")) {
        throw new Error("모의 응답 누락 또는 오류");
      }
      this.#result = Object.freeze(verifyBudget(budget));
      this.#status = "completed";
    } catch {
      if (this.#controller.signal.aborted) return;
      this.#fail("작성 또는 검토에 실패해 검산을 완료하지 못했습니다.");
    }
  }
}
