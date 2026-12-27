import type { BudgetResult } from "./budget.ts";
import type { Provider, Status, Task, WorkEvent } from "./contracts.ts";
import type { Turn } from "./collaboration.ts";

export type Scenario = "normal" | "failure" | "auth" | "approval" | "conflict" | "permission";
export type Subject = "budget" | "notice" | "uncertain";
export type Project = "project-a" | "project-b";
export type Choice = "verified" | "original" | "extension" | "reassign" | "cancel";
export type Format = "summary" | "detail";
export type CreateInput = {
  requestId: string;
  subject?: Subject;
  projectId?: Project;
  request: string;
  assignment: "auto" | "manual";
  writer: Provider;
  workflow: Task["workflow"];
  scenario: Scenario;
};
export type TaskRef = { taskId: string; attemptId: string };
export type ApprovalInput = TaskRef & { approved: boolean };
export type DecisionInput = TaskRef & { choice: Choice };
export type FormatInput = TaskRef & { format: Format };

export type ProviderState = {
  attemptId: string;
  status: Status;
  stage: string;
  error?: string;
};
export type RoomTask = TaskRef & {
  task: Task;
  requestId: string;
  subject: Subject;
  reason: string;
  calls: number;
  rounds: number;
  turns: Turn[];
  pending?: "share" | "role" | "decision";
  question?: string;
  notice?: { title: string; body: string; basis: string };
  verification?: string;
  format?: Format;
  recovery?: string;
  scenario: Scenario;
  status: Status;
  providers: Record<Provider, ProviderState>;
  events: readonly WorkEvent[];
  result?: BudgetResult;
  error?: string;
};
export type Snapshot = {
  revision: number;
  current: RoomTask | null;
  projectId: Project;
  history: RoomTask[];
  storageError?: string;
};

export interface RoomStore {
  save(work: RoomTask): void;
  latest(projectId: string): RoomTask | null;
  history(projectId: string): RoomTask[];
  hasRequest(projectId: string, requestId: string): boolean;
  selected(): string;
  select(projectId: string): void;
  close(): void;
}

export interface RoomBridge {
  createTask(input: CreateInput): Promise<Snapshot>;
  pauseTask(ref: TaskRef): Promise<Snapshot>;
  resumeTask(ref: TaskRef): Promise<Snapshot>;
  cancelTask(ref: TaskRef): Promise<Snapshot>;
  retryTask(ref: TaskRef): Promise<Snapshot>;
  resolveApproval(input: ApprovalInput): Promise<Snapshot>;
  choose(input: DecisionInput): Promise<Snapshot>;
  changeFormat(input: FormatInput): Promise<Snapshot>;
  selectProject(projectId: Project): Promise<Snapshot>;
  getSnapshot(): Promise<Snapshot>;
  onEvent(listener: (snapshot: Snapshot) => void): () => void;
}
