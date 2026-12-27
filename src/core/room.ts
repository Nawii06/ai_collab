import type { BudgetResult } from "./budget.ts";
import type { Provider, Status, Task, WorkEvent } from "./contracts.ts";

export type Scenario = "normal" | "failure" | "auth" | "approval";
export type CreateInput = {
  requestId: string;
  request: string;
  assignment: "auto" | "manual";
  writer: Provider;
  workflow: Task["workflow"];
  scenario: Scenario;
};
export type TaskRef = { taskId: string; attemptId: string };
export type ApprovalInput = TaskRef & { approved: boolean };

export type ProviderState = {
  attemptId: string;
  status: Status;
  stage: string;
  error?: string;
};
export type RoomTask = TaskRef & {
  task: Task;
  scenario: Scenario;
  status: Status;
  providers: Record<Provider, ProviderState>;
  events: readonly WorkEvent[];
  result?: BudgetResult;
  error?: string;
};
export type Snapshot = { revision: number; current: RoomTask | null };

export interface RoomBridge {
  createTask(input: CreateInput): Promise<Snapshot>;
  pauseTask(ref: TaskRef): Promise<Snapshot>;
  resumeTask(ref: TaskRef): Promise<Snapshot>;
  cancelTask(ref: TaskRef): Promise<Snapshot>;
  retryTask(ref: TaskRef): Promise<Snapshot>;
  resolveApproval(input: ApprovalInput): Promise<Snapshot>;
  getSnapshot(): Promise<Snapshot>;
  onEvent(listener: (snapshot: Snapshot) => void): () => void;
}
