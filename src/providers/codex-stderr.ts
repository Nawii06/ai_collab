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
  none: "응답 사건 확인 전",
  thread: "대화 시작 사건 후",
  turn: "턴 시작 사건 후",
  item: "응답 항목 사건 후",
  complete: "턴 완료 사건 후",
} as const;
export type StderrStage = keyof typeof stages;
export type StderrDetail = Readonly<{ kind: keyof typeof kinds; stage: StderrStage }>;

// 예외 복제 시에도 외부 객체·부가 필드·원문을 그대로 전달하지 않는다.
export function safeDetail(detail?: StderrDetail) {
  const kind = detail?.kind;
  const stage = detail?.stage;
  if (typeof kind !== "string" || !Object.hasOwn(kinds, kind) ||
      typeof stage !== "string" || !Object.hasOwn(stages, stage)) return undefined;
  return Object.freeze({ kind, stage });
}

export function describe(detail: StderrDetail) {
  return kinds[detail.kind] + " · " + stages[detail.stage];
}

// 기존 위험 검사와 비공백 중단 결정 후에만 호출한다. 첫 조각의 첫 줄만 검사한다.
// 색상·시각은 분류할 때만 제거한다. 개행이나 잘린 접두사의 나머지를 기다리지 않는다.
export function classifyCodexStderr(text: string): StderrDetail["kind"] {
  const line = text.slice(0, 512).split(/[\r\n\u0085\u2028\u2029]/, 1)[0]!
    .replace(/\x1b\[[\d;]{0,32}m/g, "").trim();
  const body = line.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)(?:\s+|$)/, "");
  if (!body) return "prefix";
  if (/^warning: (?:proceeding, even though we could not create PATH aliases|failed to clean up stale arg0 temp dirs):/i.test(body)) return "path";
  if (/^warning: Untrusted project-local configuration is disabled\b/i.test(body)) return "project";
  if (/^Not inside a trusted directory and --skip-git-repo-check\b/.test(body)) return "git";
  if (/^Error finding codex home:/i.test(body)) return "home";
  if (/^Error loading rules:/i.test(body)) return "rules";
  if (/^Error (?:loading config\.toml|parsing -c overrides):/i.test(body)) return "config";
  if (/^error: (?:unknown feature flag|unexpected argument|invalid value|unrecognized subcommand|the following required arguments)\b/i.test(body)) return "arguments";
  if (/^(?:Reading (?:prompt|additional input) from|Failed to read prompt from|No prompt provided via) stdin\b/.test(body)) return "stdin";
  if (/^Could not create otel exporter:/.test(body)) return "telemetry";
  if (/^(?:WARN|ERROR)\s+codex_mcp_startup:/.test(body)) return "mcp";
  if (/^(?:Error: )?(?:app-server (?:stream )?disconnected|stream disconnected before completion|error sending request for url)\b/i.test(body)) return "connection";
  if (/^warn(?:ing)?:/i.test(body) || /^WARN\s/.test(body)) return "warning";
  if (/^(?:error|fatal):/i.test(body) || /^ERROR\s/.test(body)) return "error";
  return "unknown";
}
