// 진단 이름은 관측된 접두사만 뜻한다. 경고도 예외 없이 중단하며 허용 판정에 쓰지 않는다.
const kinds = {
  arguments: "인수·기능 옵션",
  config: "설정 읽기·해석",
  rules: "실행 규칙 읽기",
  project: "프로젝트 신뢰 경고",
  git: "Git 작업 위치 검사",
  path: "실행 경로 별칭·임시 폴더",
  home: "Codex 홈 탐색",
  stdin: "표준 입력",
  telemetry: "진단 전송기 초기화",
  mcp: "MCP 시작 로그",
  connection: "연결·스트림",
  warning: "일반 경고",
  error: "일반 오류",
  prefix: "로그 서식만 관측",
  unknown: "미확인 조각",
} as const;

// 두 파이프의 수신 순서에 한정한다. 서버의 요청 수락·과금 여부는 알 수 없다.
const stages = {
  none: "표준 출력 수신 전",
  bytes: "표준 출력 수신 후 응답 사건 확인 전",
  thread: "대화 시작 사건 후",
  turn: "턴 시작 사건 후",
  item: "응답 항목 사건 후",
  complete: "턴 완료 사건 후",
} as const;
// 기존 유형을 유지하고 경고에서만 고정된 세부 문구와 줄 경계를 함께 표시한다.
const warnings = {
  approval: { kind: "warning", label: "사용자 승인 정책 경고" },
  search_option: { kind: "warning", label: "웹 검색 설정 옵션 폐기 예고" },
  agents_option: { kind: "warning", label: "하위 에이전트 설정 옵션 폐기 예고" },
  effort_option: { kind: "warning", label: "추론 강도 설정 옵션 폐기 예고" },
  server_option: { kind: "warning", label: "서버 설정 옵션 폐기 예고" },
  other_option: { kind: "warning", label: "기타 설정 옵션 폐기 예고" },
  otel_headers: { kind: "warning", label: "진단 전송 헤더 도우미 경고" },
  last_message: { kind: "warning", label: "마지막 응답 파일 내용 없음" },
  aliases: { kind: "path", label: "실행 경로 별칭 생성 경고" },
  cleanup: { kind: "path", label: "이전 실행 임시 폴더 정리 경고" },
  project: { kind: "project", label: kinds.project },
  mcp: { kind: "mcp", label: kinds.mcp },
  label: { kind: "warning", label: "콜론 형식 경고 표지만 관측" },
  log_label: { kind: "warning", label: "로그 경고 표지만 관측" },
  direct: { kind: "warning", label: "기타 콜론 형식 경고" },
  log: { kind: "warning", label: "기타 로그 형식 경고" },
} as const;
const lines = {
  ended: "줄바꿈 확인",
  open: "줄바꿈 미관측",
  bounded: "첫 줄 검사 범위 초과",
} as const;
export type StderrStage = keyof typeof stages;
export type StderrDetail = Readonly<{
  kind: keyof typeof kinds;
  stage: StderrStage;
  warning?: keyof typeof warnings;
  line?: keyof typeof lines;
}>;

// 예외 복제 시에도 외부 객체·부가 필드·원문을 그대로 전달하지 않는다.
export function safeDetail(detail?: StderrDetail) {
  if (!detail || !Object.hasOwn(detail, "kind") || !Object.hasOwn(detail, "stage")) return undefined;
  const { kind, stage } = detail;
  if (typeof kind !== "string" || !Object.hasOwn(kinds, kind) ||
      typeof stage !== "string" || !Object.hasOwn(stages, stage)) return undefined;
  if (Object.hasOwn(detail, "warning") && Object.hasOwn(detail, "line")) {
    const { warning, line } = detail;
    if (typeof warning === "string" && Object.hasOwn(warnings, warning) && warnings[warning].kind === kind &&
        typeof line === "string" && Object.hasOwn(lines, line)) return Object.freeze({ kind, stage, warning, line });
  }
  return Object.freeze({ kind, stage });
}

export function describe(detail: StderrDetail) {
  const label = detail.warning && detail.line
    ? warnings[detail.warning].label + " · " + lines[detail.line] : kinds[detail.kind];
  return label + " · " + stages[detail.stage];
}

// Codex 0.180.0-alpha.5.1의 고정된 경고 시작 문구만 대조한다.
// 경고에 덧붙는 경로·설정 이름·서버 이름과 로그 본문은 진단 필드로 사용하지 않는다.
function warningType(body: string): keyof typeof warnings | undefined {
  if (/^warn(?:ing)?:/i.test(body)) {
    if (/^WARNING: This thread is configured to ask a human for approval\.(?=\s|$)/.test(body)) return "approval";
    // 대화 옵션과 서버 옵션은 같은 접두사를 쓴다. 미리 정한 키만 구분하고 키 자체는 전달하지 않는다.
    const option = /^Warning: -c\/--config for ([a-z0-9_.-]{1,64}) is deprecated\.(?=\s|$)/.exec(body);
    if (option) {
      switch (option[1]) {
        case "web_search": return "search_option";
        case "agents.enabled": return "agents_option";
        case "model_reasoning_effort": return "effort_option";
        case "log_dir":
        case "forced_login_method": return "server_option";
        default: return "other_option";
      }
    }
    if (/^WARNING: OTel headers helper failed; telemetry is not being exported:(?=\s|$)/.test(body)) return "otel_headers";
    if (/^Warning: no last agent message; wrote empty content to(?=\s|$)/.test(body)) return "last_message";
    if (/^warning: proceeding, even though we could not create PATH aliases:/i.test(body)) return "aliases";
    if (/^warning: failed to clean up stale arg0 temp dirs:/i.test(body)) return "cleanup";
    if (/^warning: Untrusted project-local configuration is disabled\b/i.test(body)) return "project";
    return /^warn(?:ing)?:$/i.test(body) ? "label" : "direct";
  }
  if (body === "WARN") return "log_label";
  if (/^WARN\s+codex_mcp_startup:(?=\s|$)/.test(body)) return "mcp";
  if (/^WARN\s/.test(body)) return "log";
  return undefined;
}

function otherType(body: string): StderrDetail["kind"] {
  if (!body) return "prefix";
  if (/^Not inside a trusted directory and --skip-git-repo-check\b/.test(body)) return "git";
  if (/^Error finding codex home:/i.test(body)) return "home";
  if (/^Error loading rules:/i.test(body)) return "rules";
  if (/^Error (?:loading config\.toml|parsing -c overrides):/i.test(body)) return "config";
  if (/^error: (?:unknown feature flag|unexpected argument|invalid value|unrecognized subcommand|the following required arguments)\b/i.test(body)) return "arguments";
  if (/^(?:Reading (?:prompt|additional input) from|Failed to read prompt from|No prompt provided via) stdin\b/.test(body)) return "stdin";
  if (/^Could not create otel exporter:/.test(body)) return "telemetry";
  if (/^ERROR\s+codex_mcp_startup:/.test(body)) return "mcp";
  if (/^(?:Error: )?(?:app-server (?:stream )?disconnected|stream disconnected before completion|error sending request for url)\b/i.test(body)) return "connection";
  if (/^(?:error|fatal):/i.test(body) || /^ERROR\s/.test(body)) return "error";
  return "unknown";
}

// 기존 위험 검사와 비공백 중단 결정 후에만 호출한다. 첫 조각에서 더 기다리지 않는다.
// 줄바꿈 미관측은 출력이 잘렸다는 증거가 아니다. 색상·시각은 분류할 때만 제거한다.
export function classifyCodexStderr(text: string, stage: StderrStage): StderrDetail {
  const sample = text.slice(0, 512);
  const end = sample.search(/[\r\n\u0085\u2028\u2029]/);
  const first = end < 0 ? sample : sample.slice(0, end);
  const body = first.replace(/\x1b\[[\d;]{0,32}m/g, "").trim()
    .replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)(?:\s+|$)/, "");
  const warning = warningType(body);
  if (!warning) return { kind: otherType(body), stage };
  const line = end >= 0 ? "ended" : text.length > sample.length ? "bounded" : "open";
  return { kind: warnings[warning].kind, stage, warning, line };
}
