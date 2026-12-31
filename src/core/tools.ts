import type { Provider } from "./contracts.ts";
import type { ManualView } from "./manual.ts";
import type { Project, RoomTask, Subject } from "./room.ts";
import type { Service, ToolAction, ToolPermission, ToolState } from "../tools/connectors.ts";
import type { CopyFormat } from "../tools/formats.ts";

export type ToolRef = {
  projectId: Project; taskId: string; revision: number; writer: Provider;
  mode: "mock" | "handoff"; subject: Subject;
};

export function toolRef(work: RoomTask | ManualView): ToolRef {
  const { taskId, revision, subject } = work;
  const { projectId, writer } = "mode" in work ? work : work.task;
  if (work.status !== "completed" || (projectId !== "project-a" && projectId !== "project-b") ||
      !("mode" in work) && (work.legacy || work.task.mode !== "mock")) {
    throw new Error("완료된 로컬 검토가 필요합니다.");
  }
  return { projectId, taskId, revision, subject, writer, mode: "mode" in work ? "handoff" : "mock" };
}

export function sameTask(input: ToolRef, ref: ToolRef) {
  return input.projectId === ref.projectId && input.taskId === ref.taskId && input.revision === ref.revision &&
    input.subject === ref.subject && input.mode === ref.mode && input.writer === ref.writer;
}

// 미합의 후 사용자 선택으로 끝난 결과는 복원 후에도 합의한 사본으로 바꾸지 않는다.
export function copyAgreed(work: RoomTask | ManualView) {
  return "mode" in work ? !work.events.some(e => e.operation.action === "choose" &&
    e.operation.choice !== "reassign") : work.verification?.startsWith("양쪽 합의") === true;
}

export function copyGrant(work: RoomTask | ManualView) {
  if ("mode" in work || !work.grant) return undefined;
  const id = work.events.findLast(e => e.grantId !== undefined)?.grantId;
  if (!id) throw new Error("완료된 작업의 승인 범위를 확인하세요.");
  return id;
}

export type CopyState = "pending" | "declined" | "cancelled" | "expired" | "blocked" | "intent" |
  "writing" | "conflict" | "failed" | "uncertain" | "saved" | "matched";
export type CopyRecord = { id: string; name: string; format: CopyFormat; state: CopyState; bytes: number };
export type CopyPreview = CopyRecord & { text: string; expires: number; target: string; fingerprint: string };
export type ToolView = {
  connectors: ToolState[];
  files?: { fileId: string; input: string; output: string; version: string };
  copies: (CopyRecord & { consumed: boolean })[];
  pending?: CopyPreview;
  message?: string;
  content?: string;
};
export type ToolInputs = {
  status: ToolRef;
  prepareFiles: ToolRef;
  readSource: ToolRef & { fileId: string };
  previewCopy: ToolRef & { fileId: string; name: string; format: CopyFormat };
  decideCopy: ToolRef & { id: string; fingerprint: string; choice: "save" | "decline" | "cancel" };
  readCopy: ToolRef & { id: string };
  setConnector: ToolRef & { service: Service; permission: ToolPermission };
  runConnector: ToolRef & { service: Service; action: ToolAction };
};
export type ToolBridge = { [K in keyof ToolInputs]: (input: ToolInputs[K]) => Promise<ToolView> };

export function copyName(subject: Subject, format: CopyFormat, number: number) {
  return "예산-" + (subject === "budget" ? "A" : "B") + "-검산" + (number ? "-" + number : "") + "." + format;
}

// 합성 자료명과 1~999번 사본만 지원한다. 임의 사용자 경로나 민감한 파일명은 기록하지 않는다.
export function validTarget(subject: Subject, format: CopyFormat, name: string) {
  if ((subject !== "budget" && subject !== "budgetB") || (format !== "md" && format !== "csv")) return false;
  const n = /-([1-9]\d{0,2})\.(?:md|csv)$/.exec(name);
  return name === copyName(subject, format, n ? Number(n[1]) : 0);
}
