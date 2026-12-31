import type { Provider, Workflow } from "./contracts.ts";
import type { Preview, Ticket } from "./handoff.ts";
import type { Choice, Project, RunAttempt, Subject } from "./room.ts";
import type { Field } from "../providers/handoff.ts";

export type ManualField = Field;
export type ManualAliases = Record<Provider, "A" | "B">;
export type ManualStart = {
  requestId: string;
  projectId: Project;
  subject: Subject;
  request: string;
  assignment: "auto" | "manual";
  writer: Provider;
  aliases: ManualAliases;
  workflow?: Workflow;
  maxRounds?: 1 | 2;
  scenario?: "normal" | "permission";
};
export type ManualRef = { taskId: string; revision: number };
export type ManualCopy = ManualRef & { provider: Provider; attemptId: string };
type Change =
  | { action: "pause" | "resume" | "cancel" }
  | { action: "revise"; aliases: ManualAliases; assignment: "auto" | "manual"; writer: Provider }
  | { action: "choose"; choice: Exclude<Choice, "cancel"> };
export type ManualAction = ManualRef & (
  | Change
  | { action: "fail"; provider: Provider; attemptId: string }
  | { action: "retry"; provider: Provider }
  | { action: "fields"; provider: Provider; previewId: string; fields: ManualField[] }
  | { action: "issue"; provider: Provider; previewId: string; reviewed: boolean; subscriptionOnly: boolean; reshare?: boolean }
  | { action: "paste"; provider: Provider; attemptId: string; text: string }
);
// 반입 본문과 실행 가능한 승인 정보 대신 로컬 검산 분류와 상태 전이만 기록한다.
export type ManualFinding = "match" | "disagree" | "invalid";
export type ManualOperation =
  | { action: "start"; aliases: ManualAliases; assignment: "auto" | "manual"; writer: Provider }
  | Change
  | { action: "restore" }
  | { action: "fail"; provider: Provider }
  | { action: "retry"; provider: Provider }
  | { action: "fields"; provider: Provider; fields: ManualField[] }
  | { action: "issue"; provider: Provider }
  | { action: "paste"; provider: Provider; finding: ManualFinding };
export type ManualEvent = {
  eventId: string;
  seq: number;
  at: string;
  source: "user" | "system";
  origin?: "user_input";
  attemptId?: string;
  fields?: readonly ManualField[];
  replyTo?: string;
  remaining?: number;
  summary: string;
  operation: ManualOperation;
  ids: string[];
};
export type ManualCard = {
  preview: Preview;
  ticket?: Ticket;
  answer?: string;
  label?: string;
  error?: string;
  confirmAgain?: true;
  failed?: true;
  finding?: ManualFinding;
};
export type ManualView = ManualStart & ManualRef & {
  mode: "handoff";
  status: "waiting_approval" | "waiting_handoff" | "paused" | "cancelled" | "completed" | "uncertain" | "waiting_decision";
  workflow: Workflow;
  maxRounds: 1 | 2;
  rounds: number;
  pending?: "role" | "decision" | "retry";
  decisionReason?: string;
  attempts: RunAttempt[];
  used: number;
  maxAttempts: 2 | 4 | 6;
  cards: Record<Provider, ManualCard>;
  events: ManualEvent[];
  summary: string;
};
