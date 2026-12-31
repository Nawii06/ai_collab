import { describe, safeDetail, type StderrDetail } from "./codex-stderr.ts";
import { describePlugins, safePluginDetail, type PluginDetail } from "./claude-plugins.ts";
import {
  describeClaude, describeWriteOrder, safeClaudeDetail, safeWriteOrder, type ClaudeDetail, type WriteOrderDetail,
} from "./claude-subtype.ts";

const messages = {
  malformed: "CLI 응답의 문자 인코딩 또는 JSON 형식이 잘못됐습니다.",
  incomplete: "최종 응답 또는 정상 종료 사건이 누락됐습니다.",
  mismatch: "제공자의 인원 또는 금액이 로컬 검산 결과와 다릅니다.",
  provider_error: "제공자가 오류를 보고했습니다.",
  exit: "실행기가 비정상 종료됐습니다.",
  limit: "사용 한도가 소진됐습니다.",
  expired: "인증이 만료됐습니다.",
  billing: "추가 과금 가능성이 있어 중단했습니다.",
  model_unavailable: "승인된 모델과 추론 강도 조합을 확인하지 못했습니다.",
  no_overlap: "첫 두 모델 프로세스의 실행 시간 중첩을 확인하지 못해 추가 요청을 중단했습니다.",
  subscription_unknown: "구독 한도나 크레딧 차단 근거가 불충분합니다.",
  account_unknown: "구독 계정과 작업 공간을 확인할 수 없어 승인을 무효화했습니다.",
  account_changed: "계정, 구독 또는 작업 공간이 바뀌어 승인이 만료됐습니다. 다시 확인하세요.",
  tool: "도구 또는 위임 관련 제어 신호를 감지했습니다.",
  unexpected: "예상하지 못한 CLI 제어 신호 또는 진단이 있어 중단했습니다.",
  timeout: "실행 제한 시간을 초과했습니다.",
  overflow: "표준 출력과 표준 오류의 합계가 제한을 초과했습니다.",
  cancelled: "실행을 취소했습니다.",
  process: "실행기를 시작하거나 통신할 수 없습니다.",
  cleanup: "실행기 또는 작업 공간 정리를 확인하지 못했습니다.",
  denied: "실행 조건을 확인할 수 없어 보류했습니다.",
};

export type FailureCode = keyof typeof messages;

// 종료 도구의 인수·종료 코드·오류 문구와 작업 경로는 보존하지 않는다.
export const cleanupLabels = Object.freeze({
  pid_missing: "프로세스 번호 미확인",
  already_exited: "트리 종료 요청 전 프로세스 종료",
  kill_start: "종료 도구 실행 실패",
  kill_exit: "종료 도구 비정상 종료",
  kill_timeout: "트리 종료 확인 시간 초과",
  close_timeout: "자식 프로세스 닫힘 미확인 · 임시 폴더 회수 보류",
  workspace_create: "임시 작업 경로 생성 확인 실패",
  workspace_check: "회수 전 작업 경로 재검증 실패",
  workspace_remove: "임시 작업 폴더 제거 실패",
  unknown: "정리 단계 미확인",
});
export type CleanupIssue = keyof typeof cleanupLabels;

const toolSignals = {
  tools: "초기 도구 목록", mcp_servers: "초기 MCP 목록", plugins: "초기 플러그인 목록",
  agents: "초기 에이전트 목록", skills: "초기 스킬 목록", plugin_errors: "초기 플러그인 로드 오류",
  mcp_server_errors: "초기 MCP 서버 설정 오류",
  status: "도구·위임 상태 알림", request: "도구·위임 요청", denied: "도구 권한 거부",
  result: "도구 결과 보고 · 실행 성공 미확인",
  usage: "서버 도구 사용 보고", activity: "도구·위임 사건", invalid: "도구 제어 정보 형식 오류",
} as const;
type ToolSignal = keyof typeof toolSignals;

// 고정된 검사 위치만 노출한다. CLI가 보낸 이름·값·본문은 받지 않는다.
const origins = {
  stderr: "표준 오류",
  stdout: "표준 출력",
  event_type: "표준 출력 · 응답 사건 종류",
  event_subtype: "표준 출력 · 응답 사건 하위 종류",
  missing_init: "표준 출력 · Claude 초기화 이전에 응답 수신",
  repeated_init: "표준 출력 · Claude 초기화 반복",
  refresh_init: "표준 출력 · 화면 갱신 후 초기화 조건 불일치",
  refresh_session: "표준 출력 · 화면 갱신 후 세션 또는 사건 식별자 불일치",
  refresh_order: "표준 출력 · 화면 갱신 반복 또는 초기화 이후 수신",
  write_time: "표준 출력 · Claude 기록 시각의 형식 또는 위치 불일치",
  utc_clock: "Windows UTC 시각을 확인할 수 없거나 검사 시계가 역행함",
  write_order: "표준 출력 · Claude 기록 시각이 실행 구간을 벗어나거나 역순",
  unexpected_control: "표준 출력 · 허용되지 않은 제어 필드",
  duplicate_field: "표준 출력 · 중복 JSON 필드",
  item_type: "표준 출력 · 응답 항목 종류",
  item_subtype: "표준 출력 · 응답 항목 하위 종류",
  item_phase: "표준 출력 · 응답 항목 단계",
  message: "표준 출력 · 메시지 구조",
  content_block: "표준 출력 · 본문 블록 종류",
  stop_reason: "표준 출력 · 종료 사유",
  internal: "실행기 내부",
} as const;
export type FailureOrigin = keyof typeof origins;

// 공급자 출력, 경로, 예외 원문은 호출자에게 전달하지 않는다.
export class CliFailure extends Error {
  readonly code: FailureCode;
  readonly signalKind: ToolSignal | undefined;
  readonly origin: FailureOrigin | undefined;
  readonly stderrDetail: StderrDetail | undefined;
  readonly claudeDetail: ClaudeDetail | undefined;
  readonly writeOrder: WriteOrderDetail | undefined;
  readonly pluginDetail: PluginDetail | undefined;

  constructor(code: FailureCode, kind?: ToolSignal, origin?: FailureOrigin, detail?: StderrDetail,
    claude?: ClaudeDetail | WriteOrderDetail | PluginDetail) {
    const safeCode = typeof code === "string" && Object.hasOwn(messages, code) ? code : "process";
    const signalKind = safeCode === "tool" && typeof kind === "string" && Object.hasOwn(toolSignals, kind)
      ? kind : undefined;
    const source = typeof origin === "string" && Object.hasOwn(origins, origin) ? origin : undefined;
    const stderrDetail = safeCode === "unexpected" && source === "stderr" ? safeDetail(detail) : undefined;
    const claudeDetail = safeCode === "unexpected" && source === "event_subtype" ? safeClaudeDetail(claude) : undefined;
    const writeOrder = safeCode === "unexpected" && source === "write_order" ? safeWriteOrder(claude) : undefined;
    const pluginDetail = signalKind === "plugins" && source === "stdout" ? safePluginDetail(claude) : undefined;
    super(messages[safeCode] + (signalKind ? " (" + toolSignals[signalKind] + ")" : "") +
      (pluginDetail ? " (" + describePlugins(pluginDetail) + ")" : "") +
      (stderrDetail ? " (" + describe(stderrDetail) + ")" : "") +
      (claudeDetail ? " (" + describeClaude(claudeDetail) + ")" : "") +
      (writeOrder ? " [표준 출력 · Claude 기록 시각 · " + describeWriteOrder(writeOrder) + "]" :
        source ? " [" + origins[source] + "]" : ""));
    this.code = safeCode;
    this.signalKind = signalKind;
    this.origin = source;
    this.stderrDetail = stderrDetail;
    this.claudeDetail = claudeDetail;
    this.writeOrder = writeOrder;
    this.pluginDetail = pluginDetail;
  }

  static unexpected(origin: FailureOrigin, claude?: ClaudeDetail | WriteOrderDetail) {
    return new CliFailure("unexpected", undefined, origin, undefined, claude);
  }

  // 원본 예외의 메시지·스택·임의 속성을 중단 알림이나 호출자에게 복사하지 않는다.
  static copy(error: CliFailure, fallback?: FailureOrigin) {
    if (error.code === "limit" && error instanceof MemoryQuotaWarning) return new MemoryQuotaWarning();
    return new CliFailure(error.code, error.signalKind, error.origin ?? fallback, error.stderrDetail,
      error.signalKind === "plugins" ? error.pluginDetail :
        error.origin === "write_order" ? error.writeOrder : error.claudeDetail);
  }
}

// 상위 차단 분류는 limit으로 유지한다. 대역의 표준 출력 경고만으로 소진을 단정하지 않는다.
export class MemoryQuotaWarning extends CliFailure {
  constructor() {
    super("limit", undefined, "stdout");
    this.message = "사용 한도 경고로 모의 실행을 중단했습니다.";
  }
}

// 정리 오류는 계속 실패로 처리한다. 선행 신호와 트리·폴더의 동시 실패를 별도로 유지한다.
export class CleanupFailure extends CliFailure {
  readonly issues: readonly CleanupIssue[];
  readonly primary: CliFailure | undefined;

  constructor(issues: readonly CleanupIssue[], primary?: CliFailure) {
    super("cleanup");
    const safe = issues.filter(key => typeof key === "string" && Object.hasOwn(cleanupLabels, key));
    this.issues = Object.freeze(safe.length ? [...new Set(safe)] : ["unknown"]);
    this.primary = primary && primary.code !== "cleanup" ? CliFailure.copy(primary) : undefined;
  }
}

// 하위 작업 폴더를 보존할 때는 그것을 포함하는 임시 루트도 재귀 삭제하지 않는다.
export function closeUnconfirmed(error: unknown): boolean {
  return error instanceof CleanupFailure && error.issues.includes("close_timeout");
}
