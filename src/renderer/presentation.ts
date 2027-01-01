import type { Provider, Status, WorkEvent } from "../core/contracts.ts";
import type { Project, RoomTask, Scenario, Subject } from "../core/room.ts";

export const example = "신청 10명 중 1명이 취소했습니다. 1인당 2,000,000원 기준으로 지급 총액을 검토해 주세요.";
export const sampleFile = "현장실습_참여자별_지원금_신청현황_및_지급대상자_취소내역_검산용.csv";
export const projects: Record<Project, string> = { "project-a": "프로젝트 A", "project-b": "프로젝트 B" };
export const samples: Record<Subject, { label: string; title: string; request: string; file: string }> = {
  budget: { label: "예산 A", title: "지급 예정액 검산", request: example, file: sampleFile },
  budgetB: { label: "예산 B", title: "지원액 검산",
    request: "7명 중 2명이 취소했습니다. 1인당 300,000원 기준으로 총액을 검토해 주세요.", file: "지원금_신청_취소_예시_B.csv" },
  notice: {
    label: "공지 A", title: "참여기업 안내문",
    request: "승인된 변경 공지를 반영해 참여기업 회신 기한을 안내하는 제목과 본문을 작성해 주세요.",
    file: "참여기업_모집안_및_회신기한_연장_승인_공지.txt",
  },
  uncertain: {
    label: "공지 B", title: "회신 기한 확인",
    request: "두 공지의 기한이 다릅니다. 어느 날짜를 적용할지 먼저 확인하고 참여기업 안내문을 작성해 주세요.",
    file: "참여기업_모집안_및_적용_순서가_불분명한_변경_공지.txt",
  },
  comparison: {
    label: "문서 비교 A", title: "두 판본의 차이",
    request: "두 판본을 비교하고 승인한 조항의 변경 전후 값과 근거 위치를 정리해 주세요. 누락된 변경은 보완하고 다시 확인해 주세요.",
    file: "합성 문서 A · 비교할 두 판본 보기",
  },
  comparisonB: {
    label: "문서 비교 B", title: "기한 변경",
    request: "기한이 다시 변경된 합성 문서 B에서 승인한 조항의 차이와 근거 위치를 대조해 주세요.",
    file: "합성 문서 B · 비교할 두 판본 보기",
  },
  deadlineOnly: {
    label: "문서 비교", title: "기한만 변경",
    request: "두 판본의 승인 조항을 비교하고 달라진 기한과 그 근거 위치만 정리해 주세요.",
    file: "기한만 변경 · 비교할 두 판본 보기",
  },
  identical: {
    label: "문서 비교", title: "같은 내용",
    request: "두 판본의 승인 범위에 실제로 바뀐 조항이 있는지 확인해 주세요.",
    file: "같은 내용 · 비교할 두 판본 보기",
  },
  ambiguous: {
    label: "문서 비교", title: "기준일 충돌",
    request: "승인한 조항의 변경과 적용 기준일을 확인하고 근거가 불충분한 사항은 미결로 남겨 주세요.",
    file: "기준일 충돌 · 비교할 두 판본 보기",
  },
  semantic: {
    label: "문서 비교", title: "의미 해석 필요",
    request: "두 판본의 접수 방법을 비교하고 변경 후 문구로 확정할 수 없는 내용은 미결로 남겨 주세요.",
    file: "의미 해석 필요 · 비교할 두 판본 보기",
  },
};
export const names = { codex: "GPT", claude: "Claude", system: "협업실", user: "나" };
export const states: Record<Status, string> = {
  queued: "대기 중", running: "진행 중", waiting_approval: "확인 대기", paused: "일시정지",
  completed: "완료", cancelled: "취소됨", failed: "실패", stopping: "종료 확인 중",
  uncertain: "종료 미확정", waiting_decision: "판단 대기",
};
export const kinds: Record<WorkEvent["kind"], string> = {
  status: "진행", proposal: "제안", evidence: "근거", objection: "이견", decision: "결정",
  error: "오류", approval: "승인", result: "최종 결과", artifact: "산출물",
};
export const workflows = { parallel: "병렬 작업", cross: "교차 검토", consensus: "의견 조율" };
export const scenarios: Record<Scenario, string> = {
  normal: "정상 진행", failure: "검토자 실패", auth: "인증 필요", approval: "공유 승인 요청",
  permission: "작성 권한 부족", conflict: "이견 지속 · 예산 A", wrong: "동일 오답 · 예산 A",
  expired: "진행 중 자격 상실",
};
export const permitsDifference = (subject: Subject) =>
  subject === "budget" || subject === "comparison" || subject === "comparisonB" || subject === "deadlineOnly";
export function scenarioName(subject: Subject, scenario: Scenario) {
  if (subject === "comparison" || subject === "comparisonB" || subject === "deadlineOnly") {
    if (scenario === "wrong") return "양쪽 모두 한 조항 누락";
    if (scenario === "conflict") return "변경표 이견 지속";
  }
  return scenarios[scenario];
}
export const other = (p: Provider) => p === "codex" ? "claude" : "codex";
export const role = (p: Provider, writer: Provider) => p === writer ? "작성자" : "검토자";
export const isBusy = (task: RoomTask | null) =>
  !!task && ["queued", "running", "paused", "waiting_approval", "waiting_decision", "stopping", "uncertain"].includes(task.status);
export const time = (at: string) =>
  new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

// 시도 한도는 예약부터 차감한다. 실행은 대역 진입이 확인된 이 작업의 시도만 센다.
export function attemptSummary(work: Pick<RoomTask, "calls" | "attempts">, confirmed?: readonly string[]) {
  const used = "예약 포함 시도 " + work.calls + "건";
  if (!confirmed || new Set(confirmed).size !== confirmed.length ||
      confirmed.some(id => !work.attempts.some(attempt => attempt.attemptId === id))) {
    return used + " · 실행 확인 자료 없음";
  }
  return used + " · 실행 확인 " + confirmed.length + "건";
}

export function enterSubmits(key: string, shift: boolean, composing: boolean, code: number) {
  return key === "Enter" && !shift && !composing && code !== 229;
}
