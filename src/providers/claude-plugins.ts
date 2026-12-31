// 2.1.356의 서명된 빈 홈에서 비교한 이름이다. 실행 허용 목록으로 쓰지 않는다.
const retained = ["cc-plugin-privacy", "cc-plugin-flag-gate", "cc-plugin-flag"];
const disabled = ["cc-plugin-agents-md", "cc-plugin-plugin-authoring", "cc-plugin-verbs"];
const names = [...retained, ...disabled];
const byId = new Map(names.map(name => [name + "@builtin", name]));

// plugin list는 설치 상태 대조용이다. system/init의 로드 보고와는 형식도 목적도 다르다.
// 이 설치본은 내장 항목에도 user 범위를 표시한다. scope 하나로 출처를 판정하지 않는다.
export function matchesPluginCatalog(entries: unknown, session: "default" | "isolated"): boolean {
  if ((session !== "default" && session !== "isolated") ||
      !Array.isArray(entries) || entries.length !== names.length) return false;
  const seen = new Set<string>();
  for (const item of entries) {
    const id = field(item, "id");
    const name = typeof id === "string" ? byId.get(id) : undefined;
    if (!name || seen.has(name) || field(item, "scope") !== "user" ||
        field(item, "enabled") !== (session === "default" || retained.includes(name))) return false;
    seen.add(name);
  }
  return true;
}

const groups = {
  protected: "보호용 내장 이름 일치", restricted: "세션 차단 대상 내장 이름 일치",
  other: "대조한 내장 이름 외 항목", mixed: "서로 다른 분류의 항목", unknown: "목록 출처 불명",
};
const states = {
  reported: "초기화 로드 보고", disabled: "비표준 비활성 표시", enabled: "비표준 활성 표시",
  mixed: "활성 표시 혼재", unknown: "상태 판정 불가",
};
const evidenceLabels = {
  unconfirmed: "도구 실행 미확인", request: "도구 요청 동반", result: "도구 결과 보고 동반",
  activity: "도구·위임 활동 신호 동반", usage: "서버 도구 사용량 양수",
  denied: "권한 거부 동반", status: "도구 상태 신호 동반", invalid: "추가 제어 신호 판정 불가",
};
export type PluginDetail = Readonly<{
  group: keyof typeof groups;
  state: keyof typeof states;
  evidence: keyof typeof evidenceLabels;
}>;

function field(value: unknown, key: string): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function known<T extends object>(labels: T, value: unknown): value is keyof T {
  return typeof value === "string" && Object.hasOwn(labels, value);
}

// 원문·경로·임의 필드는 예외를 복제할 때도 진단 객체에 남기지 않는다.
export function safePluginDetail(value: unknown): PluginDetail | undefined {
  const group = field(value, "group"), state = field(value, "state"), evidence = field(value, "evidence");
  if (!known(groups, group) || !known(states, state) || !known(evidenceLabels, evidence)) return undefined;
  return Object.freeze({ group, state, evidence });
}

export function describePlugins(detail: PluginDetail) {
  return [groups[detail.group], states[detail.state], evidenceLabels[detail.evidence]].join(" · ");
}

// 이미 거부된 목록만 진단한다. 디스크나 경로를 조회하지 않고 이름 일치도 출처 증명으로 보지 않는다.
export function classifyPlugins(entries: unknown[], evidence: PluginDetail["evidence"]): PluginDetail {
  const unknown = { group: "unknown", state: "unknown", evidence } as const;
  if (!entries.length || entries.length > 32) return unknown;
  const seen = new Set<string>();
  let group: PluginDetail["group"] | undefined;
  let state: PluginDetail["state"] | undefined;
  for (const item of entries) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return unknown;
    const name = field(item, "name"), path = field(item, "path"), enabled = field(item, "enabled");
    const validPath = Object.hasOwn(item, "path") ? typeof path === "string" && !!path.trim()
      : typeof enabled === "boolean";
    if (typeof name !== "string" || !name.trim() || name.length > 128 || !validPath ||
        Object.keys(item).some(k => k !== "name" && k !== "path" && k !== "enabled") ||
        (Object.hasOwn(item, "enabled") && typeof enabled !== "boolean")) return unknown;
    const match = byId.get(name) ?? name;
    if (seen.has(match)) return unknown;
    seen.add(match);
    const category = retained.includes(match) ? "protected" : disabled.includes(match) ? "restricted" : "other";
    const marker = enabled === false ? "disabled" : enabled === true ? "enabled" : "reported";
    group = group && group !== category ? "mixed" : category;
    state = state && state !== marker ? "mixed" : marker;
  }
  return group && state ? { group, state, evidence } : unknown;
}
