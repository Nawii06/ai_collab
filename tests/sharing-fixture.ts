import { defaultSharing } from "../src/core/collaboration.ts";
import type { CreateInput } from "../src/core/room.ts";

// 새 요청에서 두 방향을 승인한 시험 입력만 만든다. 복원한 작업에는 적용하지 않는다.
export function approvedSharing(options: Partial<CreateInput> = {}): Pick<CreateInput, "sharing"> {
  return options.workflow === "parallel" ? {} : { sharing: defaultSharing(options.subject ?? "budget") };
}
