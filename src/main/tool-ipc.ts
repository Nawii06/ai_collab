import type { ToolInputs, ToolView } from "../core/tools.ts";
import { validTarget } from "../core/tools.ts";
import { services } from "../tools/connectors.ts";
import { isRoomPage, project, shape, uuid, type Owner, type Source } from "./ipc.ts";
import type { ToolDesk } from "./tools.ts";

const fields = {
  status: [], prepareFiles: [], readSource: ["fileId"], previewCopy: ["fileId", "name", "format"],
  decideCopy: ["id", "choice", "fingerprint"], readCopy: ["id"],
  setConnector: ["service", "permission"], runConnector: ["service", "action"],
} satisfies Record<keyof ToolInputs, string[]>;
export const toolChannels = Object.keys(fields).map(key => "tool:" + key);

export function dispatchTool(owner: Owner, page: string, desk: ToolDesk, source: Source,
  channel: string, args: unknown[]): ToolView {
  const reject = () => new Error("현재 작업에서 사용할 수 없는 도구 요청입니다.");
  if (source.sender !== owner || source.senderFrame !== owner.mainFrame || !isRoomPage(owner, page) ||
      !toolChannels.includes(channel) || args.length !== 1) throw reject();
  const key = channel.slice(5) as keyof ToolInputs;
  const [v] = args;
  if (!shape(v, ["projectId", "taskId", "revision", "writer", "mode", "subject", ...fields[key]]) ||
      !project(v.projectId) || !uuid(v.taskId) || typeof v.revision !== "number" ||
      !Number.isSafeInteger(v.revision) || v.revision < 1 ||
      (v.writer !== "claude" && v.writer !== "codex") || (v.mode !== "mock" && v.mode !== "handoff") ||
      (v.subject !== "budget" && v.subject !== "budgetB" && v.subject !== "notice" && v.subject !== "uncertain")) throw reject();
  switch (key) {
    case "status": case "prepareFiles": break;
    case "readSource": if (!uuid(v.fileId)) throw reject(); break;
    case "readCopy": if (!uuid(v.id)) throw reject(); break;
    case "previewCopy":
      if (!uuid(v.fileId) || typeof v.name !== "string" || v.name.length > 120 ||
          (v.format !== "md" && v.format !== "csv") || !validTarget(v.subject, v.format, v.name)) throw reject();
      break;
    case "decideCopy":
      if (!uuid(v.id) || typeof v.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(v.fingerprint) ||
          (v.choice !== "save" && v.choice !== "cancel" && v.choice !== "decline")) throw reject();
      break;
    case "setConnector": case "runConnector":
      if (!services.some(s => s === v.service) || (key === "setConnector"
        ? v.permission !== "off" && v.permission !== "read" && v.permission !== "draft"
        : v.action !== "read" && v.action !== "draft")) throw reject();
      break;
  }
  return desk.execute(key, v as ToolInputs[typeof key]);
}
