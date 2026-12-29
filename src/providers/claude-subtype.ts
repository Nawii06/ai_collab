// 엄격한 Claude 사건 검사가 이미 거부한 경우에만 사용한다. 허용 여부는 여기서 결정하지 않는다.
const events = {
  system: "시스템 상태", rate_limit: "사용 한도", assistant: "AI 답변", result: "최종 결과",
} as const;
const writeEvents = {
  refresh: "화면 갱신", init: "초기화", rate_limit: events.rate_limit, assistant: events.assistant, result: events.result,
} as const;
const writeReasons = {
  before_stream: "스트림 생성 시각 이전", after_check: "검사 시각 이후",
  regression: "직전 통과 기록보다 앞섬", inverted_window: "검사 시각이 허용 하한보다 앞섬",
} as const;
export type WriteOrderDetail = Readonly<{ event: keyof typeof writeEvents; reason: keyof typeof writeReasons }>;
const shapes = {
  missing: "하위 유형 누락", null: "하위 유형 null", blank: "빈 문자열", text: "기타 문자열",
  number: "숫자", boolean: "논리값", array: "배열", object: "객체",
} as const;
const subtypes = {
  ...shapes,
  status: "상태 알림", session: "세션 상태 변경 알림", retry: "재시도 알림", install: "플러그인 설치 알림",
  banner: "시스템 안내", compact: "대화 압축 경계", worker: "작업자 종료", lost: "기록 저장 실패",
  task: "작업 갱신", background: "백그라운드 작업 변경", commands: "명령 목록 변경",
  control: "제어 요청 진행", saved: "파일 저장 알림", local: "로컬 명령 출력", thinking: "추론량 알림",
  notification: "일반 알림", memory: "기억 조회 알림", permission: "권한 거부 알림",
  elicitation: "추가 입력 완료", mirror: "미러 오류",
} as const;
const systemNames = {
  status: "status", session_state_changed: "session", api_retry: "retry", plugin_install: "install",
  informational: "banner", compact_boundary: "compact", worker_shutting_down: "worker", session_writes_lost: "lost",
  task_updated: "task", background_tasks_changed: "background", commands_changed: "commands",
  control_request_progress: "control", files_persisted: "saved", local_command_output: "local",
  thinking_tokens: "thinking", notification: "notification", memory_recall: "memory", permission_denied: "permission",
  elicitation_complete: "elicitation", mirror_error: "mirror",
} as const satisfies Record<string, keyof typeof subtypes>;
const levels = { info: "정보", notice: "공지", suggestion: "제안", warning: "경고", unknown: "수준 미확인" };
const tags = { settings: "설정 미적용 태그", other: "기타 태그", absent: "태그 없음" };
const stops = { yes: "진행 금지 참", no: "진행 금지 거짓", absent: "금지 표시 없음", invalid: "금지 표시 형식 오류" };
const hints = {
  shell: "셸 도구", rule: "도구 규칙", settings: "설정", safe: "안전 모드", model: "모델·강도",
  hook: "훅", plugin: "플러그인", billing: "과금", limit: "한도", auth: "인증", option: "실행 옵션",
  other: "분류 불가",
};
type Banner = Readonly<{
  level: keyof typeof levels; tag: keyof typeof tags; stop: keyof typeof stops; hint: keyof typeof hints;
}>;
const spelling = {
  variant: "등록 이름 표기 차이", token: "소문자 식별자 형태", other: "기타 표기",
};
const topics = {
  startup: "시작·세션", config: "설정·정책", access: "인증·권한", quota: "구독·한도",
  extension: "확장·명령", execution: "작업·프로세스", model: "모델·추론", notice: "알림·상태", other: "미분류",
  invalidate: "화면 무효화", render: "화면 무효화·렌더링 표시 일치", uiLog: "화면 로그", devIntent: "개발 작업 감지",
};
const structures = {
  setup: "초기화 필드", control: "제어 필드", usage: "사용량 필드", notice: "안내 필드",
  state: "상태 필드", message: "메시지 필드",
  mcp: "MCP 오류 필드 있음", plugin: "플러그인 오류 필드 있음", both: "MCP·플러그인 오류 필드 있음",
  uiScreen: "입력 검사 표시 필드", uiHooks: "훅 정보 필드", uiTargets: "개별 화면 요소 필드",
  uiMissing: "화면 갱신 식별 필드 누락",
  bare: "사건 종류·하위 유형만 있음", metadata: "공통 식별 필드만 추가됨", other: "기타 필드 포함",
};
type UnknownSystem = Readonly<{
  style: keyof typeof spelling; topic: keyof typeof topics; structure: keyof typeof structures;
}>;
const refreshLabels = {
  extra: "허용 목록 밖 필드", overLength: "줄 길이 제한 초과", escaped: "이스케이프 표기",
  eventFormat: "사건 식별자 형식 불일치", sessionFormat: "세션 식별자 형식 불일치", sameId: "두 식별자 동일",
} as const;
export type RefreshIssue = keyof typeof refreshLabels;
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
  banner?: Banner;
  unknownSystem?: UnknownSystem;
  refreshIssues?: readonly RefreshIssue[];
}>;

function key<T extends object>(labels: T, value: unknown): value is keyof T {
  return typeof value === "string" && Object.hasOwn(labels, value);
}

// 차단이 결정된 system/informational의 첫 안내 줄만 제한적으로 분류한다.
// 일치는 단서일 뿐이다. 실행 허용이나 원인 확정에 쓰지 않고 답변·임의 필드는 검색하지 않는다.
function bannerHint(content: unknown): Banner["hint"] {
  if (typeof content !== "string") return "other";
  const first = content.slice(0, 512).split(/[\r\n]/, 1)[0] ?? "";
  if (/billing|credits?|overage|payment|결제|크레딧/i.test(first)) return "billing";
  if (/(?:rate|usage)[ _.-]limit|quota|한도/i.test(first)) return "limit";
  if (/authentication|api[ _.-]key|login|sign[ _.-]in|인증/i.test(first)) return "auth";
  if (/\bhooks?\b|UserPromptSubmit|SessionStart|PostToolUse|PreToolUse|훅/i.test(first)) return "hook";
  if (/\b(?:PowerShell|Bash|shell tools?)\b/i.test(first)) return "shell";
  if (/--(?:disallowed-?tools|allowed-?tools|tools)\b|tool rule/i.test(first)) return "rule";
  if (/safe[ _-]mode/i.test(first)) return "safe";
  if (/plugin|marketplace|플러그인/i.test(first)) return "plugin";
  if (/settings|configuration|설정/i.test(first)) return "settings";
  if (/\b(?:model|effort|opus)\b|모델/i.test(first)) return "model";
  if (/--[a-z]|deprecated|unknown (?:flag|option)/i.test(first)) return "option";
  return "other";
}

function classifyBanner(row: Record<string, unknown>): Banner {
  const flag = row.prevent_continuation;
  return {
    level: key(levels, row.level) ? row.level : "unknown",
    tag: row.tag === "settings_not_in_effect" ? "settings" : row.tag === undefined ? "absent" : "other",
    stop: flag === undefined ? "absent" : flag === true ? "yes" : flag === false ? "no" : "invalid",
    hint: bannerHint(row.content),
  };
}

// 이미 거부한 미등록 사건에서만 최상위 키의 유무를 본다. init과 같은 의미라고 가정하지 않는다.
function unknownStructure(row: Record<string, unknown>): UnknownSystem["structure"] {
  const has = (...names: string[]) => names.some(field => Object.hasOwn(row, field));
  const mcp = has("mcp_server_errors"), plugin = has("plugin_errors");
  if (mcp || plugin) return mcp && plugin ? "both" : mcp ? "mcp" : "plugin";
  if (field(row, "subtype") === "ui_invalidate") {
    if (has("prompts_screened")) return "uiScreen";
    if (has("unhooked")) return "uiHooks";
    if (has("instances")) return "uiTargets";
  }
  if (has("claude_code_version", "apiKeySource", "permissionMode", "slash_commands")) return "setup";
  if (has("tools", "mcp_servers", "skills", "plugins", "agents", "task_id", "tasks", "commands")) return "control";
  if (has("usage", "usage_report", "rate_limit_info")) return "usage";
  if (has("level", "tag", "prevent_continuation")) return "notice";
  if (has("status", "state", "reason")) return "state";
  if (has("content", "message")) return "message";
  if (field(row, "subtype") === "ui_invalidate" && field(row, "event") === "ui.render" &&
      (!has("uuid") || !has("session_id"))) return "uiMissing";
  for (const name of Object.keys(row)) {
    if (name !== "type" && name !== "subtype" && name !== "uuid" && name !== "session_id") return "other";
  }
  return has("uuid", "session_id") ? "metadata" : "bare";
}

// 미등록 이름은 원문·해시·길이를 남기지 않는다. 표기 변형도 정상 유형으로 보정하지 않는다.
function unknownSystem(row: Record<string, unknown>): UnknownSystem {
  const name = typeof row.subtype === "string" ? row.subtype : "";
  const token = name.length <= 96 ? name.trim().replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/[.-]/g, "_").toLowerCase() : "";
  const variant = token === "init" || key(systemNames, token);
  const parts = new Set(token.split("_"));
  const any = (...words: string[]) => words.some(word => parts.has(word));
  return {
    style: variant ? "variant" : /^[a-z][a-z0-9_]{0,95}$/.test(name) ? "token" : "other",
    // 공개 클라이언트에서 보고된 선행 사건 후보. 정확한 표기만 구분하며 SDK 허용 목록에 넣지 않는다.
    topic: name === "ui_invalidate" ? (field(row, "event") === "ui.render" ? "render" : "invalidate")
      : name === "ui_log" ? "uiLog"
      : name === "dev_intent" ? "devIntent"
      : any("auth", "login", "permission", "account", "access") ? "access"
      : any("quota", "billing", "credits", "limit", "usage", "subscription") ? "quota"
      : any("config", "settings", "policy", "flag", "flags", "environment") ? "config"
      : any("plugin", "plugins", "commands", "command", "skills", "skill", "extension") ? "extension"
      : any("task", "tasks", "process", "worker", "background") ? "execution"
      : any("model", "thinking", "effort", "reasoning") ? "model"
      : any("start", "started", "init", "initialize", "startup", "session", "bootstrap") ? "startup"
      : any("notification", "informational", "warning", "status", "notice", "message") ? "notice" : "other",
    structure: unknownStructure(row),
  };
}

export function rejectedClaudeDetail(
  event: ClaudeDetail["event"], row: Record<string, unknown>, stage: ClaudeStage, line: ClaudeDetail["line"],
): ClaudeDetail {
  const subtype = classifyClaudeSubtype(event, row.subtype);
  const base = { event, subtype, stage, line };
  if (subtype === "banner") return { ...base, banner: classifyBanner(row) };
  if (event === "system" && subtype === "text") return { ...base, unknownSystem: unknownSystem(row) };
  return base;
}

// 최상위 제어 필드만 분류한다. 임의 이름·값, 배열 원소나 객체 내용은 전달하지 않는다.
export function classifyClaudeSubtype(event: ClaudeDetail["event"], value: unknown): ClaudeDetail["subtype"] {
  if (value === undefined) return "missing"; // JSON에서 undefined는 필드 부재
  if (value === null) return "null";
  if (typeof value === "string") {
    if (event === "system" && key(systemNames, value)) return systemNames[value];
    return value.trim() ? "text" : "blank";
  }
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return Array.isArray(value) ? "array" : "object";
}

function field(value: unknown, name: string): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return Object.getOwnPropertyDescriptor(value, name)?.value;
}

// 인덱스 접근자·상속값·임의 속성을 복사하지 않는다. 외부 배열과 표시 순서도 공유하지 않는다.
const refreshOrder = Object.keys(refreshLabels) as RefreshIssue[];
function safeRefreshIssues(value: unknown, structure: UnknownSystem["structure"]): readonly RefreshIssue[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > refreshOrder.length) return;
  const flags = new Set<RefreshIssue>();
  for (let i = 0; i < value.length; i++) {
    const flag: unknown = Object.getOwnPropertyDescriptor(value, String(i))?.value;
    if (!key(refreshLabels, flag) || flags.has(flag)) return;
    flags.add(flag);
  }
  if (flags.has("sameId") && flags.has("eventFormat") !== flags.has("sessionFormat")) return;
  if (structure === "uiMissing" && (flags.has("sameId") || (flags.has("eventFormat") && flags.has("sessionFormat")))) return;
  if (structure !== "uiMissing" && structure !== "other" && !flags.has("extra")) return;
  return Object.freeze(refreshOrder.filter(flag => flags.has(flag)));
}

// 사건 원문·시각·차이를 복사하지 않는다. 고정된 두 분류만 다시 만든다.
export function safeWriteOrder(detail: unknown): WriteOrderDetail | undefined {
  const event = field(detail, "event"), reason = field(detail, "reason");
  if (!key(writeEvents, event) || !key(writeReasons, reason)) return undefined;
  return Object.freeze({ event, reason });
}

export function describeWriteOrder(detail: WriteOrderDetail) {
  return writeEvents[detail.event] + " · " + writeReasons[detail.reason];
}

// 예외를 복제할 때도 검증된 필드만 새로 구성한다. 접근자와 상속값은 읽지 않는다.
export function safeClaudeDetail(detail?: unknown): ClaudeDetail | undefined {
  const event = field(detail, "event"), subtype = field(detail, "subtype");
  const stage = field(detail, "stage"), line = field(detail, "line");
  if (!key(events, event) || !key(subtypes, subtype) || !key(stages, stage) || !key(lines, line)) return undefined;
  if (event === "result" && subtype !== "missing") return undefined;
  if ((event === "assistant" || event === "rate_limit") && (subtype === "missing" || subtype === "null")) {
    return undefined;
  }
  if (event !== "system" && !key(shapes, subtype)) return undefined;
  if (event === "system" && subtype === "text") {
    const data = field(detail, "unknownSystem");
    const style = field(data, "style"), topic = field(data, "topic"), structure = field(data, "structure");
    if (!key(spelling, style) || !key(topics, topic) || !key(structures, structure)) return undefined;
    const issues = stage === "none" && style === "token" && topic === "render" &&
      structure !== "bare" && structure !== "metadata" ? safeRefreshIssues(field(detail, "refreshIssues"), structure) : undefined;
    return Object.freeze({ event, subtype, stage, line, unknownSystem: Object.freeze({ style, topic, structure }),
      ...(issues ? { refreshIssues: issues } : {}) });
  }
  if (subtype === "banner") {
    const data = field(detail, "banner");
    const level = field(data, "level"), tag = field(data, "tag");
    const stop = field(data, "stop"), hint = field(data, "hint");
    if (!key(levels, level) || !key(tags, tag) || !key(stops, stop) || !key(hints, hint)) return undefined;
    return Object.freeze({ event, subtype, stage, line, banner: Object.freeze({ level, tag, stop, hint }) });
  }
  return Object.freeze({ event, subtype, stage, line });
}

export function describeClaude(detail: ClaudeDetail) {
  const labels: string[] = [events[detail.event], subtypes[detail.subtype], stages[detail.stage], lines[detail.line]];
  const b = detail.banner;
  if (b) labels.push(levels[b.level], tags[b.tag], stops[b.stop], "안내 문구 단서 " + hints[b.hint]);
  const u = detail.unknownSystem;
  if (u) {
    labels.push(spelling[u.style], "이름 단서 " + topics[u.topic]);
    // 렌더링 표지 자체도 other가 되므로 추가 키의 존재는 별도 검사 결과로만 표시한다.
    if (u.topic !== "render" || u.structure !== "other") labels.push(structures[u.structure]);
  }
  for (const issue of detail.refreshIssues ?? []) labels.push(refreshLabels[issue]);
  return labels.join(" · ");
}
