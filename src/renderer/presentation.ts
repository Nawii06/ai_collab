import type { Provider, Status, WorkEvent } from "../core/contracts.ts";
import type { RoomTask } from "../core/room.ts";

export const example = "신청 10명 중 1명이 취소했습니다. 1인당 2,000,000원 기준으로 지급 총액을 검토해 주세요.";
export const sampleFile = "현장실습_참여자별_지원금_신청현황_및_지급대상자_취소내역_검산용.csv";
export const names = { codex: "GPT", claude: "Claude", system: "협업실", user: "나" };
export const states: Record<Status, string> = {
  queued: "대기 중", running: "진행 중", waiting_approval: "승인 대기", paused: "일시정지",
  completed: "완료", cancelled: "취소됨", failed: "실패",
};
export const kinds: Record<WorkEvent["kind"], string> = {
  status: "진행", proposal: "제안", evidence: "근거", objection: "이견", decision: "결정",
  error: "오류", approval: "승인", result: "최종 결과", artifact: "산출물",
};
export const workflows = { parallel: "병렬 작업", review: "교차 검토", debate: "의견 조율" };
export const scenarios = { normal: "정상 진행", failure: "검토자 실패", auth: "인증 필요", approval: "승인 요청" };
export const other = (p: Provider) => p === "codex" ? "claude" : "codex";
export const role = (p: Provider, writer: Provider) => p === writer ? "작성자" : "검토자";
export const isBusy = (task: RoomTask | null) =>
  !!task && ["queued", "running", "paused", "waiting_approval"].includes(task.status);
export const time = (at: string) =>
  new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

export function enterSubmits(key: string, shift: boolean, composing: boolean, code: number) {
  return key === "Enter" && !shift && !composing && code !== 229;
}
