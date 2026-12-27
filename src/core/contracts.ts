export type Provider = "codex" | "claude";
export type Mode = "mock" | "live";
export type Status =
  | "queued" | "running" | "waiting_approval" | "paused"
  | "completed" | "failed" | "cancelled";
export type Workflow = "parallel" | "review" | "debate";

export type Task = Readonly<{
  projectId: string;
  taskId: string;
  mode: Mode;
  assignment: "auto" | "manual";
  workflow: Workflow;
  writer: Provider;
  reviewer: Provider;
  request: string;
  maxRounds: 1 | 2;
}>;

export type WorkEvent = Readonly<{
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
