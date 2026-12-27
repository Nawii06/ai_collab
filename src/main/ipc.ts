import type { ApprovalInput, CreateInput, DecisionInput, FormatInput, Project, Snapshot, TaskRef } from "../core/room.ts";

export const commands = [
  "room:createTask", "room:pauseTask", "room:resumeTask", "room:cancelTask",
  "room:retryTask", "room:resolveApproval", "room:choose", "room:changeFormat", "room:selectProject", "room:getSnapshot",
] as const;

type Actions = {
  create(input: CreateInput): Snapshot;
  pause(ref: TaskRef): Snapshot;
  resume(ref: TaskRef): Snapshot;
  cancel(ref: TaskRef): Snapshot;
  retry(ref: TaskRef): Snapshot;
  resolve(input: ApprovalInput): Snapshot;
  choose(input: DecisionInput): Snapshot;
  changeFormat(input: FormatInput): Snapshot;
  selectProject(projectId: Project): Snapshot;
  snapshot(): Snapshot;
};
type Frame = { readonly url: string; readonly parent: unknown; readonly detached: boolean };
type Owner = { readonly mainFrame: Frame; getURL(): string; isDestroyed(): boolean };
type Source = { readonly sender: Owner; readonly senderFrame: Frame | null };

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

function shape(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length && keys.every(key => {
      const field = Object.getOwnPropertyDescriptor(value, key);
      return field?.enumerable === true && "value" in field;
    });
}

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
}

export function creation(value: unknown): value is CreateInput {
  const keys = ["requestId", "request", "assignment", "writer", "workflow", "scenario"];
  if (typeof value !== "object" || value === null) return false;
  for (const key of ["subject", "projectId"]) if (Object.hasOwn(value, key)) keys.push(key);
  return shape(value, keys) &&
    (!Object.hasOwn(value, "subject") || value.subject === "budget" || value.subject === "notice" || value.subject === "uncertain") &&
    (!Object.hasOwn(value, "projectId") || project(value.projectId)) &&
    uuid(value.requestId) && typeof value.request === "string" && value.request.length <= 2000 &&
    value.request.trim() !== "" && !value.request.includes("\0") &&
    (value.assignment === "auto" || value.assignment === "manual") &&
    (value.writer === "codex" || value.writer === "claude") &&
    (value.workflow === "parallel" || value.workflow === "review" || value.workflow === "debate") &&
    (value.scenario === "normal" || value.scenario === "failure" ||
     value.scenario === "auth" || value.scenario === "approval" ||
     value.scenario === "permission" || value.scenario === "conflict");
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
    if (channel === "room:createTask" && creation(input)) return room.create(input);
    if (channel === "room:resolveApproval" && approval(input)) return room.resolve(input);
    if (channel === "room:choose" && choice(input)) return room.choose(input);
    if (channel === "room:changeFormat" && format(input)) return room.changeFormat(input);
    if (channel === "room:selectProject" && project(input)) return room.selectProject(input);
    if (reference(input)) {
      switch (channel) {
        case "room:pauseTask": return room.pause(input);
        case "room:resumeTask": return room.resume(input);
        case "room:cancelTask": return room.cancel(input);
        case "room:retryTask": return room.retry(input);
      }
    }
  }
  throw new Error("허용되지 않은 요청이거나 입력 형식이 잘못됐습니다.");
}
