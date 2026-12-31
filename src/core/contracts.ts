export type Provider = "codex" | "claude";
// 인계는 사람이 옮긴 텍스트만 처리한다. 실행기와 인계 상태는 서로 전환하지 않는다.
export type Mode = "mock" | "handoff" | "live";
export type RunnerMode = Exclude<Mode, "handoff">;
export type Status =
  | "queued" | "running" | "waiting_approval" | "waiting_decision" | "stopping" | "uncertain" | "paused"
  | "completed" | "failed" | "cancelled";
export type Workflow = "parallel" | "cross" | "consensus";

export type Task = Readonly<{
  projectId: string;
  taskId: string;
  mode: RunnerMode;
  assignment: "auto" | "manual";
  workflow: Workflow;
  writer: Provider;
  reviewer: Provider;
  request: string;
  maxRounds: 1 | 2;
}>;

export type WorkEvent = Readonly<{
  grantId?: string;
  renewal?: string;
  stopIntent?: "pause" | "cancel" | "risk";
  taskId: string;
  attemptId: string;
  eventId: string;
  seq: number;
  at: string;
  source: Provider | "system" | "user";
  kind: "status" | "proposal" | "evidence" | "objection" | "decision"
    | "approval" | "artifact" | "error" | "result";
  summary: string;
}>;

export type Invocation = Readonly<{
  taskId: string;
  attemptId: string;
  provider: Provider;
  role: "writer" | "reviewer";
  input: string;
}>;

export interface Runner {
  run(job: Invocation, signal: AbortSignal): AsyncIterable<WorkEvent>;
}

// v1.2 01의 실행 경계. 기존 SQLite 스냅숏과 구버전 실행기에는 새 권한이나 버전을 부여하지 않는다.
export type Scope = Readonly<{
  projectId: string;
  taskId: string;
  revision: number;
  inputVersion: string;
}>;

export type BudgetRequest = Scope & Pick<Task, "assignment" | "writer" | "reviewer" | "request"> & Readonly<{
  mode: "mock";
  workflow: "parallel";
  maxRounds: 0;
  maxAttempts: 2;
}>;
export type BudgetInvocation = Invocation & Scope & Readonly<{
  stepId: string;
  phase: "initial";
  round: 0;
}>;

// 모의 어댑터의 순번은 시도별로 검사하고 작업 전체의 사건 번호는 수신 측에서만 발급한다.
export type BudgetSignal = Scope & Readonly<{
  stepId: string;
  attemptId: string;
  source: Provider;
  sourceId: string;
  sourceSeq: number;
  kind: "proposal" | "objection" | "evidence" | "artifact" | "result" | "error";
  figures?: Readonly<{ eligible: number; amount: number }>;
  summary?: string;
}>;
export type BudgetEvent = WorkEvent & BudgetSignal & Readonly<{
  origin: "synthetic";
  role: BudgetInvocation["role"];
}>;
export interface BudgetRunner {
  run(job: BudgetInvocation, signal: AbortSignal): AsyncIterable<BudgetSignal>;
}
