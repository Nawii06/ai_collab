import { CliFailure } from "./failure.ts";
import type { RefreshIssue, WriteOrderDetail } from "./claude-subtype.ts";
import { checkedVersions, fixedModels } from "./stream-contract.ts";

type Row = Record<string, unknown>;

// 시작 알림을 본 한 요청에만 유지한다. 다른 프로세스나 출력·진단에 전달하지 않는다.
export type RefreshSession = { session: string; seen: Set<string> };

function isUuid(value: unknown): value is string {
  return typeof value === "string" && value.length === 36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

const refreshFields = ["type", "subtype", "event", "uuid", "session_id"];
const hasExtra = (row: Row) => Object.keys(row).some(key => key !== "written_at" && !refreshFields.includes(key));
const tooLong = (line: string) => line.length > 256;
const hasEscape = (line: string) => line.includes("\\");
export const writeTimeWidth = "YYYY-MM-DDTHH:mm:ss.sssZ".length;

// 설치본이 표준 출력에 붙이는 선택적 기록 시각이다. 로컬 수신 시각이나 세션 검사를 대체하지 않는다.
// 동일 밀리초에 여러 사건이 올 수 있다. 시각이 없는 사건도 이전 하한을 초기화하지 않는다.
export function checkWriteTime(row: Row, event: WriteOrderDetail["event"], start: number, floor: number,
  utc: () => number = Date.now): number {
  if (!Object.hasOwn(row, "written_at")) return floor;
  const value = row.written_at;
  if (checkedVersions.claude !== "2.1.356" || Object.hasOwn(row, "timestamp") ||
      typeof value !== "string" || value.length !== writeTimeWidth ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw CliFailure.unexpected("write_time");
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) {
    throw CliFailure.unexpected("write_time");
  }
  // 상한을 한 번만 읽는다. 하한보다 앞서면 유효한 구간이 없어 한쪽 방향을 추정할 수 없다.
  const now = utc();
  if (![start, floor, now].every(Number.isSafeInteger) || floor < start) throw CliFailure.unexpected("utc_clock");
  if (now < floor) throw CliFailure.unexpected("write_order", { event, reason: "inverted_window" });
  if (time < floor) {
    throw CliFailure.unexpected("write_order", { event, reason: time < start ? "before_stream" : "regression" });
  }
  if (time > now) throw CliFailure.unexpected("write_order", { event, reason: "after_check" });
  return time;
}

// 이미 위험 검사와 중복 키 검사를 마친 JSON 객체만 받는다. 원문 보정이나 진단 결과로 승인하지 않는다.
export function readRefresh(row: Row, line: string): RefreshSession | undefined {
  if (checkedVersions.claude !== "2.1.356" || row.type !== "system" || row.subtype !== "ui_invalidate" ||
      row.event !== "ui.render" || tooLong(line) || hasEscape(line) ||
      hasExtra(row) || !refreshFields.every(k => Object.hasOwn(row, k)) ||
      !isUuid(row.uuid) || !isUuid(row.session_id) || row.uuid === row.session_id) return undefined;
  return { session: row.session_id, seen: new Set([row.uuid]) };
}

// 첫 갱신을 거부한 뒤에만 호출한다. 원래 줄의 이스케이프·길이와 파싱된 값의 형식은 독립적이다.
// 누락은 기존 구조 진단에 맡긴다. 일치 여부는 두 값이 모두 문자열일 때만 의미가 있다.
export function rejectedRefreshIssues(row: Row, line: string): readonly RefreshIssue[] {
  const issues: RefreshIssue[] = [];
  const event = Object.getOwnPropertyDescriptor(row, "uuid");
  const session = Object.getOwnPropertyDescriptor(row, "session_id");
  if (hasExtra(row)) issues.push("extra");
  if (tooLong(line)) issues.push("overLength");
  if (hasEscape(line)) issues.push("escaped");
  if (event && !isUuid(event.value)) issues.push("eventFormat");
  if (session && !isUuid(session.value)) issues.push("sessionFormat");
  if (typeof event?.value === "string" && event.value === session?.value) issues.push("sameId");
  return issues;
}

const capabilities = new Set([
  "interrupt_receipt_v1", "interrupt_cancel_queued_v1", "ask_user_question_unanswered_v1",
  "sdk_mcp_manifests", "sdk_mcp_tools_list_changed",
]);
const requiredLists = ["tools", "mcp_servers", "plugins", "skills", "slash_commands"];
const optionalLists = ["agents", "terminal_slash_commands", "plugin_errors", "mcp_server_errors", "betas"];
const lists = [...requiredLists, ...optionalLists];
const initOnly = [...lists, "apiKeySource", "permissionMode", "capabilities", "claude_code_version"];
const initFields = new Set([...initOnly, "type", "subtype", "uuid", "session_id", "cwd", "model",
  "effort", "output_style", "fast_mode_state", "fast_mode_disabled_reason", "written_at"]);
const controlFields = ["event", "instances", "prompts_screened", "unhooked", "tool_use", "tool_calls", "tool_result"];

// 판정된 정상 사건과 정해진 제어 위치에 다른 사건의 표지를 섞을 수 없다. 본문 문자열은 검사하지 않는다.
export function checkControlFields(row: Row, init = false) {
  if (row.subtype === "ui_invalidate" || controlFields.some(key => Object.hasOwn(row, key)) ||
      (!init && initOnly.some(key => Object.hasOwn(row, key))) ||
      (init && row.capabilities !== undefined && (!Array.isArray(row.capabilities) ||
        row.capabilities.some(v => typeof v !== "string" || v === "prompts_screened_v1")))) {
    throw CliFailure.unexpected("unexpected_control");
  }
}

// 도구·플러그인 목록, 로드 오류와 과금 등은 스트림의 기존 검사에서 먼저 거부한다.
// 갱신 알림 직후에는 누락된 필드를 '사용 안 함'으로 해석하지 않는다.
function checkRefreshInit(row: Row) {
  if (row.claude_code_version !== checkedVersions.claude || row.model !== fixedModels.claude.model ||
      row.permissionMode !== "dontAsk" || row.apiKeySource !== "none" ||
      (row.effort !== undefined && row.effort !== fixedModels.claude.effort) ||
      (row.fast_mode_state !== undefined && row.fast_mode_state !== "off") ||
      Object.keys(row).some(key => !initFields.has(key))) {
    throw CliFailure.unexpected("refresh_init");
  }
  for (const key of lists) {
    const list = row[key];
    if (list === undefined && optionalLists.includes(key)) continue;
    if (!Array.isArray(list) || list.length !== 0) throw CliFailure.unexpected("refresh_init");
  }
  if (typeof row.cwd !== "string" || !row.cwd.trim() ||
      typeof row.output_style !== "string" || !row.output_style.trim() ||
      (row.fast_mode_disabled_reason !== undefined && typeof row.fast_mode_disabled_reason !== "string") ||
      (Array.isArray(row.capabilities) && row.capabilities.some(v => !capabilities.has(v)))) {
    throw CliFailure.unexpected("refresh_init");
  }
}

// 식별자 일치는 한 스트림 안의 연결 검사일 뿐이다. 서명·계정·프로세스의 별도 검증을 대신하지 않는다.
export function checkRefreshSession(state: RefreshSession, row: Row, init: boolean) {
  if (row.session_id !== state.session || !isUuid(row.uuid) || row.uuid === state.session || state.seen.has(row.uuid)) {
    throw CliFailure.unexpected("refresh_session");
  }
  if (init) checkRefreshInit(row);
  state.seen.add(row.uuid);
}
