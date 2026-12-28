// 엄격한 Claude 사건 검사가 이미 거부한 경우에만 사용한다. 허용 여부는 여기서 결정하지 않는다.
const events = {
  system: "시스템 상태", rate_limit: "사용 한도", assistant: "AI 답변", result: "최종 결과",
} as const;
const subtypes = {
  missing: "하위 유형 누락", null: "하위 유형 null", blank: "빈 문자열", text: "기타 문자열",
  number: "숫자", boolean: "논리값", array: "배열", object: "객체",
  status: "상태 알림", session: "세션 상태 변경 알림", retry: "재시도 알림", install: "플러그인 설치 알림",
} as const;
const stages = {
  none: "이전 검사 완료 사건 없음", init: "초기화 검사 후",
  rate_limit: "사용 한도 검사 후", assistant: "AI 답변 검사 후",
} as const;
const lines = { lf: "줄바꿈 확인", eof: "출력 종료 시 개행 없음" } as const;

export type ClaudeStage = keyof typeof stages;
export type ClaudeDetail = Readonly<{
  event: keyof typeof events;
  subtype: keyof typeof subtypes;
  stage: ClaudeStage;
  line: keyof typeof lines;
}>;

// 최상위 제어 필드만 분류한다. 임의 이름·값, 배열 원소나 객체 내용은 전달하지 않는다.
export function classifyClaudeSubtype(event: ClaudeDetail["event"], value: unknown): ClaudeDetail["subtype"] {
  if (value === undefined) return "missing"; // JSON에서 undefined는 필드 부재
  if (value === null) return "null";
  if (typeof value === "string") {
    if (event === "system") {
      if (value === "status") return "status";
      if (value === "session_state_changed") return "session";
      if (value === "api_retry") return "retry";
      if (value === "plugin_install") return "install";
    }
    return value.trim() ? "text" : "blank";
  }
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return Array.isArray(value) ? "array" : "object";
}

// 예외를 복제할 때도 필드 네 개만 새로 구성한다. 다른 경로나 허용된 조합에는 진단을 붙이지 않는다.
export function safeClaudeDetail(detail?: ClaudeDetail): ClaudeDetail | undefined {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return undefined;
  for (const key of ["event", "subtype", "stage", "line"]) {
    const field = Object.getOwnPropertyDescriptor(detail, key);
    if (!field || !("value" in field)) return undefined;
  }
  const { event, subtype, stage, line } = detail;
  if (typeof event !== "string" || !Object.hasOwn(events, event) ||
      typeof subtype !== "string" || !Object.hasOwn(subtypes, subtype) ||
      typeof stage !== "string" || !Object.hasOwn(stages, stage) ||
      typeof line !== "string" || !Object.hasOwn(lines, line)) return undefined;
  if (event === "result" && subtype !== "missing") return undefined;
  if ((event === "assistant" || event === "rate_limit") && (subtype === "missing" || subtype === "null")) {
    return undefined;
  }
  if (event !== "system" && ["status", "session", "retry", "install"].includes(subtype)) return undefined;
  return Object.freeze({ event, subtype, stage, line });
}

export function describeClaude(detail: ClaudeDetail) {
  return [events[detail.event], subtypes[detail.subtype], stages[detail.stage], lines[detail.line]].join(" · ");
}
