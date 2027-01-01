import type { BudgetResult } from "./budget.ts";
import type { ComparisonSubject, ComparisonAnswer } from "./comparison.ts";
import type { Provider, Status, Task, WorkEvent } from "./contracts.ts";
import type { Turn } from "./collaboration.ts";
import type { ManualAction, ManualCopy, ManualStart, ManualView } from "./manual.ts";

export type Scenario = "normal" | "failure" | "auth" | "approval" | "conflict" | "permission" | "wrong" | "expired";
export type Subject = "budget" | "budgetB" | "notice" | "uncertain" | ComparisonSubject;
export type Project = "project-a" | "project-b";
export type Choice = "verified" | "original" | "extension" | "reassign" | "cancel";
export type Format = "summary" | "detail";
// 키는 발신자다. 상대는 다른 한 제공자로 한정한다.
export type Sharing = Record<Provider, { approved: boolean; fields: string[]; minutes: number }>;
export type Grant = Pick<Task, "taskId" | "projectId" | "writer" | "reviewer" | "workflow" | "assignment"> & {
  subject: Subject; revision: number; maxAttempts: number; issued: number; directions?: Sharing;
  document?: string;
  /** 기존 승인에는 이 표본이 없다. 신규 승인부터 최초 예약 전 대기도 포함한다. */
  issuedTick?: number;
  /** 2부터 정지와 재승인 때 직전까지의 누적 소비량을 함께 남긴다. */
  clockVersion?: 2;
};
export type StopIntent = "pause" | "cancel" | "risk";
export type CreateInput = {
  sharing?: Sharing;
  requestId: string;
  subject?: Subject;
  document?: string;
  projectId?: Project;
  request: string;
  assignment: "auto" | "manual";
  writer: Provider;
  workflow: Task["workflow"];
  maxRounds?: 1 | 2;
  scenario: Scenario;
};
export type TaskRef = { taskId: string; attemptId: string };
export type ContinueInput = TaskRef & { reapproval?: string };
export type ApprovalInput = TaskRef & { approved: boolean };
export type DecisionInput = TaskRef & { choice: Choice };
export type FormatInput = TaskRef & { format: Format };

export type ProviderState = {
  attemptId: string;
  status: Status;
  stage: string;
  error?: string;
};
export type RunAttempt = {
  attemptId: string;
  replyTo?: string;
  revision: number;
  stepId: string;
  provider: Provider;
  role: "writer" | "reviewer";
  phase: "initial" | "revision" | "recheck";
  round: number;
  status: "reserved" | "succeeded" | "failed" | "interrupted" | "uncertain";
};
export type RoomTask = TaskRef & {
  grant?: Grant;
  stopIntent?: StopIntent;
  automation?: {
    version: 1;
    overlapMs?: number;
    intervals?: Record<Provider, { attemptId: string; start: number; end: number }>;
  };
  revision: number;
  maxAttempts: number;
  attempts: RunAttempt[];
  legacy?: true;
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
  // 자동 대역의 예약·응답 시각이다. 복구 전후 프로세스의 단조 시계 원점은 다르다.
  events: readonly (WorkEvent & { readonly tick?: number; readonly elapsedMs?: number })[];
  result?: BudgetResult;
  comparison?: ComparisonAnswer;
  error?: string;
};
export type Snapshot = {
  // 저장된 시도 수와 독립적으로 실행기 입구에서 확인한 시도만 이력에 표시한다.
  confirmed?: Record<string, string[]>;
  receipt?: { taskId: string; requestId: string; duplicate: true; mode: "mock" | "handoff" | "legacy" };
  reapproval?: string;
  needsReapproval?: boolean;
  executionBlocked?: string;
  revision: number;
  current: RoomTask | null;
  projectId: Project;
  history: RoomTask[];
  handoff?: ManualView;
  handoffHistory?: ManualRecord[];
  storageError?: string;
};

export type ManualRecord = Pick<ManualView, "mode" | "taskId" | "projectId" | "subject" | "status" | "used" | "summary"> &
  { at: string; imported: number };

export function canStartNewTask(work: RoomTask | ManualView | null | undefined) {
  if (!work || ["completed", "cancelled", "failed"].includes(work.status)) return true;
  // 반입 형식만 불명확한 인계는 재전송하지 않는다. 미결 시도가 없으면 별도 요청은 가능하다.
  return "mode" in work && work.status === "uncertain" &&
    work.attempts.every(a => a.status === "succeeded" || a.status === "failed");
}

export type WaitClock = { wall: number; elapsed: number };
export interface RoomStore {
  waitClock(work: RoomTask): WaitClock | undefined;
  saveWaitClocks(samples: readonly (WaitClock & { work: RoomTask })[]): void;
  saveManual(view: ManualView): void;
  latestManual(projectId: string): ManualView | null;
  manualHistory(projectId: string): ManualRecord[];
  save(work: RoomTask): void;
  stageStop(work: RoomTask): void;
  stageStops(works: readonly RoomTask[]): void;
  arm(work: RoomTask): void;
  checkStart(work: RoomTask, attemptId: string, entered?: boolean): void;
  confirmed(history: readonly RoomTask[]): Record<string, string[]>;
  hold(reason: string, ref?: TaskRef): void;
  recoverHold(): void;
  stageUncertain(work: RoomTask): void;
  hasUnconfirmed(): boolean;
  saveStops(works: readonly RoomTask[]): void;
  pendingStop(taskId: string): { intent: "cancel" | "risk"; reason: string } | undefined;
  latest(projectId: string): RoomTask | null;
  history(projectId: string): RoomTask[];
  hasRequest(projectId: string, requestId: string, mode?: "mock" | "handoff"): boolean;
  receiptId(projectId: string, requestId: string, mode: "mock" | "handoff" | "legacy"): string | undefined;
  selected(): string;
  select(projectId: string): void;
  close(): void;
}

export interface RoomBridge {
  tools: import("./tools.ts").ToolBridge;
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
  prepareHandoff(input: ManualStart): Promise<Snapshot>;
  updateHandoff(input: Exclude<ManualAction, { action: "paste" }>): Promise<Snapshot>;
  importReply(input: Extract<ManualAction, { action: "paste" }>): Promise<Snapshot>;
  copyHandoff(input: ManualCopy): Promise<Snapshot>;
  onEvent(listener: (snapshot: Snapshot) => void): () => void;
}
