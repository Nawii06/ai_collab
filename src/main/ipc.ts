import type { ApprovalInput, ContinueInput, CreateInput, DecisionInput, FormatInput, Project, Snapshot, TaskRef } from "../core/room.ts";
import type { ManualAction, ManualCopy, ManualStart } from "../core/manual.ts";
import { isManualAction, isManualCopy, isManualStart } from "./manual.ts";
import { validSharing } from "../core/collaboration.ts";
import { comparisonSource, isComparison } from "../core/comparison.ts";

export const commands = [
  "room:createTask", "room:pauseTask", "room:resumeTask", "room:cancelTask",
  "room:retryTask", "room:resolveApproval", "room:choose", "room:changeFormat", "room:selectProject", "room:getSnapshot",
  "room:prepareHandoff", "room:updateHandoff", "room:importReply", "room:copyHandoff",
] as const;

type Actions = {
  create(input: CreateInput): Snapshot;
  pause(ref: TaskRef): Snapshot;
  resume(ref: ContinueInput): Snapshot;
  cancel(ref: TaskRef): Snapshot;
  retry(ref: ContinueInput): Snapshot;
  resolve(input: ApprovalInput): Snapshot;
  choose(input: DecisionInput): Snapshot;
  changeFormat(input: FormatInput): Snapshot;
  selectProject(projectId: Project): Snapshot;
  snapshot(): Snapshot;
  prepareHandoff(input: ManualStart): Snapshot;
  updateHandoff(input: ManualAction): Snapshot;
  copyHandoff(input: ManualCopy): Snapshot;
};
type Frame = { readonly url: string; readonly parent: unknown; readonly detached: boolean };
export type Owner = { readonly mainFrame: Frame; getURL(): string; isDestroyed(): boolean };
export type Source = { readonly sender: Owner; readonly senderFrame: Frame | null };

export function isRoomPage(owner: Owner, page: string): boolean {
  if (owner.isDestroyed()) return false;
  const frame = owner.mainFrame;
  return !frame.detached && frame.parent === null && frame.url === page && owner.getURL() === page;
}

export function allowResource(page: string, resource: {
  url: string; method: string; resourceType: string;
}): boolean {
  if (resource.method !== "GET") return false;
  switch (resource.resourceType) {
    case "mainFrame": return resource.url === page;
    case "script": return resource.url === new URL("app.js", page).href;
    case "stylesheet": return resource.url === new URL("style.css", page).href;
    default: return false;
  }
}

export function shape(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length && keys.every(key => {
      const field = Object.getOwnPropertyDescriptor(value, key);
      return field?.enumerable === true && "value" in field;
    });
}

export function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
}

export function creation(value: unknown): value is CreateInput {
  const keys = ["requestId", "request", "assignment", "writer", "workflow", "scenario"];
  if (typeof value !== "object" || value === null) return false;
  for (const key of ["subject", "projectId", "maxRounds", "sharing", "document"]) if (Object.hasOwn(value, key)) keys.push(key);
  return shape(value, keys) &&
    (!Object.hasOwn(value, "maxRounds") || value.maxRounds === 1 || value.maxRounds === 2) &&
    (!Object.hasOwn(value, "subject") || value.subject === "budget" || value.subject === "budgetB" ||
     value.subject === "notice" || value.subject === "uncertain" || isComparison(value.subject)) &&
    (isComparison(value.subject) ? value.document === comparisonSource(value.subject).binding : !Object.hasOwn(value, "document")) &&
    (!Object.hasOwn(value, "projectId") || project(value.projectId)) &&
    uuid(value.requestId) && typeof value.request === "string" && value.request.length <= 2000 &&
    value.request.trim() !== "" && !value.request.includes("\0") &&
    (value.assignment === "auto" || value.assignment === "manual") &&
    (value.writer === "codex" || value.writer === "claude") &&
    (value.workflow === "parallel" || value.workflow === "cross" || value.workflow === "consensus") &&
    (value.workflow === "parallel" ? !Object.hasOwn(value, "sharing") : Object.hasOwn(value, "sharing") &&
      validSharing(value.sharing, (value.subject ?? "budget") as NonNullable<CreateInput["subject"]>)) &&
    !((value.subject === "budgetB" || value.subject === "notice" || value.subject === "uncertain" ||
       value.subject === "identical" || value.subject === "ambiguous" || value.subject === "semantic") &&
      (value.scenario === "wrong" || value.scenario === "conflict")) &&
    (value.scenario === "normal" || value.scenario === "failure" || value.scenario === "expired" ||
     value.scenario === "auth" || value.scenario === "approval" ||
     value.scenario === "permission" || value.scenario === "conflict" || value.scenario === "wrong");
}

export function project(id: unknown): id is Project {
  return id === "project-a" || id === "project-b";
}

function choice(value: unknown): value is DecisionInput {
  return shape(value, ["taskId", "attemptId", "choice"]) && uuid(value.taskId) && uuid(value.attemptId) &&
    typeof value.choice === "string" && ["verified", "original", "extension", "reassign", "cancel"].includes(value.choice);
}

function format(value: unknown): value is FormatInput {
  return shape(value, ["taskId", "attemptId", "format"]) && uuid(value.taskId) && uuid(value.attemptId) &&
    (value.format === "summary" || value.format === "detail");
}

function reference(value: unknown): value is TaskRef {
  return shape(value, ["taskId", "attemptId"]) && uuid(value.taskId) && uuid(value.attemptId);
}

function continuation(value: unknown): value is ContinueInput {
  return reference(value) || (shape(value, ["taskId", "attemptId", "reapproval"]) &&
    uuid(value.taskId) && uuid(value.attemptId) && uuid(value.reapproval));
}

function approval(value: unknown): value is ApprovalInput {
  return shape(value, ["taskId", "attemptId", "approved"]) &&
    uuid(value.taskId) && uuid(value.attemptId) && typeof value.approved === "boolean";
}

// 창마다 별도 Session을 갖는다. 해당 Session이 현재 작업·시도와 상태 전이를 확인한다.
export function dispatchRoom(
  owner: Owner, page: string, room: Actions, source: Source, channel: string, args: unknown[],
): Snapshot {
  if (source.sender !== owner || !isRoomPage(owner, page) || source.senderFrame !== owner.mainFrame) {
    throw new Error("허용된 업무 화면에서만 요청할 수 있습니다.");
  }
  if (channel === "room:getSnapshot" && args.length === 0) return room.snapshot();
  const [input] = args;
  if (args.length === 1) {
    if (channel === "room:prepareHandoff" && isManualStart(input)) return room.prepareHandoff(input);
    if (channel === "room:updateHandoff" && isManualAction(input) && input.action !== "paste") return room.updateHandoff(input);
    if (channel === "room:importReply" && isManualAction(input) && input.action === "paste") return room.updateHandoff(input);
    if (channel === "room:copyHandoff" && isManualCopy(input)) return room.copyHandoff(input);
    if (channel === "room:createTask" && creation(input)) return room.create(input);
    if (channel === "room:resolveApproval" && approval(input)) return room.resolve(input);
    if (channel === "room:choose" && choice(input)) return room.choose(input);
    if (channel === "room:changeFormat" && format(input)) return room.changeFormat(input);
    if (channel === "room:selectProject" && project(input)) return room.selectProject(input);
    if (channel === "room:resumeTask" && continuation(input)) return room.resume(input);
    if (channel === "room:retryTask" && continuation(input)) return room.retry(input);
    if (reference(input)) {
      switch (channel) {
        case "room:pauseTask": return room.pause(input);
        case "room:cancelTask": return room.cancel(input);
      }
    }
  }
  throw new Error("허용되지 않은 요청이거나 입력 형식이 잘못됐습니다.");
}
