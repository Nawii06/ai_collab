import { readBudget, verifyBudget, won } from "../core/budget.ts";

export const services = Object.freeze(["notion", "slack", "drive", "github", "excel", "hwp"] as const);
export type Service = typeof services[number];
export type ToolPermission = "off" | "read" | "draft";
export type ToolAction = "read" | "draft";
export type ToolState = {
  service: Service;
  label: string;
  status: "모의" | "미연결" | "미설치";
  permission: ToolPermission;
  hasDraft: boolean;
};

const labels = {
  notion: "Notion", slack: "Slack", drive: "Google Drive", github: "GitHub", excel: "Excel", hwp: "한글 HWP·HWPX",
};
const targets = {
  notion: "page-A", slack: "thread-A", drive: "folder-A", github: "repository-A", excel: "table-A", hwp: "document-A",
};

// 외부 경로·식별자와 별개의 고정된 가상 대상이다. 호출자는 대상을 바꿀 수 없다.
export function virtualSample(service: Service) {
  if (!services.includes(service)) throw new Error("등록되지 않은 도구입니다.");
  const target = targets[service];
  switch (service) {
    case "notion": return { target, body: "3월 12일", proposal: "3월 19일" };
    case "slack": return { target, messages: [
      { thread: target, deadline: "3월 12일" }, { thread: target, deadline: "3월 19일" },
      { thread: "thread-B", deadline: "다른 대화" },
    ] };
    case "drive": return { target, files: [
      { folder: target, name: "예산.csv" }, { folder: "folder-B", name: "다른 폴더 자료" },
    ] };
    case "github": return { target, changes: [
      { path: "예산.csv", kind: "수정" }, { path: "안내.md", kind: "추가" },
    ] };
    case "excel": return { target, columns: ["단가", "신청", "취소"], row: [2_000_000, 10, 1] };
    case "hwp": return { target, format: "HWPX", paragraph: "회신 기한", deadline: "3월 19일", columns: ["대상", "금액"] };
  }
}

function refuse(): never {
  throw new Error("허용된 가상 자료와 일치하지 않습니다.");
}

// 자유 본문·첨부·미등록 필드·접근자는 사용하지 않는다. 허용값만 새 문장으로 만든다.
function field(data: unknown, key: string): unknown {
  if (!data || typeof data !== "object") refuse();
  const entry = Object.getOwnPropertyDescriptor(data, key);
  if (!entry?.enumerable || !("value" in entry)) refuse();
  return entry.value;
}

function rows(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) refuse();
  return Array.from({ length: value.length }, (_, index) => field(value, String(index)));
}

function member(value: unknown, ...choices: string[]): string {
  if (typeof value !== "string" || !choices.includes(value)) refuse();
  return value;
}

const date = (value: unknown) => member(value, "3월 12일", "3월 19일");
const filename = (value: unknown) => member(value, "안내.md", "예산.csv");

function render(service: Service, data: unknown, action: ToolAction): string {
  const target = targets[service];
  if (field(data, "target") !== target) refuse();
  const draft = action === "draft";
  switch (service) {
    case "notion": {
      const previous = date(field(data, "body"));
      const proposed = date(field(data, "proposal"));
      const change = proposed === previous ? "변경 없음" : "기한 변경";
      return (draft ? "수정 제안 초안" : "페이지 비교") + " · 본문 " + previous + " → 제안 " + proposed + " · " + change;
    }
    case "slack": {
      const messages = rows(field(data, "messages")).filter(m => field(m, "thread") === target);
      if (!messages.length) refuse();
      const dates = messages.map(m => date(field(m, "deadline")));
      return draft ? "회신 초안 · " + dates.at(-1) + "까지 회신하겠습니다."
        : "지정 스레드 " + dates.length + "건 · 회신 기한 " + dates.join(" → ");
    }
    case "drive": {
      const files = rows(field(data, "files")).filter(f => field(f, "folder") === target);
      const names = files.map(f => filename(field(f, "name")));
      if (!names.length || new Set(names).size !== names.length) refuse();
      return (draft ? "선택 목록 초안" : "허용 폴더") + " · " + names.join(", ");
    }
    case "github": {
      const changes = rows(field(data, "changes")).map(change =>
        filename(field(change, "path")) + " " + member(field(change, "kind"), "수정", "추가", "삭제"));
      return (draft ? "댓글 초안 · 다음 변경을 검토했습니다. " : "변경 목록 · ") + changes.join(", ");
    }
    case "excel": {
      const columns = rows(field(data, "columns"));
      const row = rows(field(data, "row"));
      if (columns.length !== 3 || row.length !== 3) refuse();
      const input = readBudget({
        applicants: row[columns.indexOf("신청")], cancelled: row[columns.indexOf("취소")], unitPrice: row[columns.indexOf("단가")],
      });
      const { eligible, amount } = verifyBudget(input);
      return (draft ? "검산표 초안" : "열 매핑") + " · 신청 " + input.applicants + "명, 취소 " + input.cancelled +
        "명 · " + eligible + "명 × " + won(input.unitPrice) + " = " + won(amount);
    }
    case "hwp": {
      const format = member(field(data, "format"), "HWP", "HWPX");
      const paragraph = member(field(data, "paragraph"), "회신 기한");
      const columns = rows(field(data, "columns")).map(c => member(c, "대상", "금액"));
      if (columns.length !== 2 || new Set(columns).size !== 2) refuse();
      return format + (draft ? " 배치 초안" : " 매핑 미리보기") +
        " · 문단 " + paragraph + " " + date(field(data, "deadline")) + " · 표 " + columns.join(" / ");
    }
  }
}

// 메인 프로세스가 프로젝트를 전환하면 이 인스턴스의 권한과 초안을 폐기한다.
// 합성 시험용 가상 응답은 앱의 IPC 인자가 아니다. 읽기·쓰기 경계 모두 외부 실행기를 갖지 않는다.
export class VirtualTools {
  readonly #permissions = new Map<Service, ToolPermission>();
  readonly #drafts = new Map<Service, string>();
  readonly #samples: Partial<Record<Service, unknown>>;

  constructor(samples: Partial<Record<Service, unknown>> = {}) {
    this.#samples = samples;
  }

  list(): ToolState[] {
    return services.map(service => {
      const permission = this.#permissions.get(service) ?? "off";
      return {
        service, label: labels[service], permission, hasDraft: this.#drafts.has(service),
        status: permission !== "off" ? "모의" : service === "excel" || service === "hwp" ? "미설치" : "미연결",
      };
    });
  }

  configure(service: Service, permission: ToolPermission): void {
    if (arguments.length !== 2 || !services.includes(service) ||
        (permission !== "off" && permission !== "read" && permission !== "draft")) {
      throw new Error("등록된 모의 도구와 권한을 확인하세요.");
    }
    if (permission !== "draft") this.#drafts.delete(service);
    this.#permissions.set(service, permission);
  }

  run(service: Service, action: ToolAction): string {
    if (arguments.length !== 2 || !services.includes(service) || (action !== "read" && action !== "draft")) {
      throw new Error("허용된 모의 읽기와 초안 작성만 가능합니다.");
    }
    const permission = this.#permissions.get(service);
    if (!permission || permission === "off") throw new Error("모의 도구가 꺼져 있습니다.");
    if (action === "draft" && permission !== "draft") throw new Error("모의 쓰기 권한이 없습니다.");
    try {
      const data = Object.hasOwn(this.#samples, service) ? field(this.#samples, service) : virtualSample(service);
      const result = render(service, data, action);
      if (action === "draft") this.#drafts.set(service, result);
      return "모의 · " + labels[service] + " · " + result +
        (action === "draft" ? " · 메모리에만 보관" : "") + " · 외부 반영 없음";
    } catch {
      return refuse();
    }
  }

  clear(): void {
    this.#permissions.clear();
    this.#drafts.clear();
  }
}
