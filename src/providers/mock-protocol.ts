import type { Provider } from "../core/contracts.ts";
import { record, type Row } from "./mock-records.ts";

// 공용 대역으로 직접 진입한 경우도 포함한다. 사본만 제공하며 취소·중복 요청은 송신 수에서 제외한다.
const counts = { opened: 0, sent: 0, closed: 0 };
export function memoryCounts() { return { ...counts }; }

// 단독 연구 시도의 신호는 생성 관측자 호출 전에 선점한다. 관측자가 내부 예외를 삼켜도
// 원시도에서 거절하며 정리 후에도 같은 신호로 실행기를 다시 만들 수 없다.
type Exclusive = { prepare(): void; revoke(): void };
const owners = new WeakMap<AbortSignal, () => void>();
// 호출한 포트가 자기 자격을 검사하기 전에 기존 소유자에게도 중복 시도를 알린다.
export function assertUnusedSignal(signal: AbortSignal) {
  const owner = owners.get(signal);
  if (owner) {
    owner();
    throw new Error("단독 실행 신호 중복 사용");
  }
}
export function openMemory<T>(signal: AbortSignal, respond: (input: T) => unknown[], exclusive?: Exclusive) {
  assertUnusedSignal(signal);
  if (exclusive) {
    let revoked = false;
    owners.set(signal, () => {
      revoked = true;
      exclusive.revoke();
    });
    exclusive.prepare();
    if (revoked || signal.aborted) throw new Error("생성 중 폐기한 단독 승인");
  }
  counts.opened++;
  let used = false;
  let closed = false;
  return {
    send(input: T) {
      if (signal.aborted || closed || used) return [];
      used = true;
      counts.sent++;
      return respond(input);
    },
    close() {
      if (!closed) counts.closed++;
      closed = true;
      return { exitCode: 0, cleaned: true };
    },
  };
}

// 07-2·08-1 합성 대역의 정규화된 사건이다. 실제 CLI의 원시 스트림이나 실행 권한을 받지 않는다.
type Answer = Readonly<{ people: number; amount: number; cancelled: number }>;
export type NoticeAnswer = Readonly<{ priority: "original" | "extension"; deadline: string; basis: string }>;
// 문서 본문·변경표는 사건에 넣지 않는다. 08-1에서 해당 요청의 발행 원본과 대조하는 값만 받는다.
export type ComparisonReceipt = Readonly<{ binding: string; marker: string; changes: string }>;
type Status = "NOT_RUN" | "PASS" | "FAIL";
type Stop = "invalid_event" | "wrong_order" | "extra_event" | "invalid_answer" | "invalid_result"
  | "provider_failed" | "cancelled" | "tool" | "credits_required" | "auth_error" | "quota_warning"
  | "retry" | "model_changed" | "server_excluded" | "server_request" | "server_resolved" | "network_request";

function exact(row: Row, ...keys: string[]) {
  return Object.keys(row).length === keys.length && keys.every(k => Object.hasOwn(row, k));
}
function natural(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
export function createProtocol(provider: Provider, attempt: number) {
  return protocol<Answer>(provider, attempt, ["people", "amount", "cancelled"], (_, value) => natural(value));
}

// 공지 원문을 받지 않는다. 04에서 재구성한 발췌와 동일한 세 항목만 사건에 허용한다.
function noticeData(input: unknown): NoticeAnswer | null {
  const row = record(input, 3);
  if (!row) return null;
  const { priority, deadline, basis } = row;
  if ((priority !== "original" && priority !== "extension") || typeof deadline !== "string" ||
      !/^(?:[1-9]|1[0-2])월 (?:[1-9]|[12]\d|3[01])일$/.test(deadline) || typeof basis !== "string") return null;
  const allowed = priority === "original"
    ? basis === `최초 모집안 N-01 · 참여기업 · ${deadline}`
    : basis === `승인된 변경 공지 N-02 · 참여기업 · N-01 대체 · ${deadline}` ||
      basis === `변경 공지 N-02 · 참여기업 · 대체 효력 미확인 · ${deadline}`;
  return allowed ? { priority, deadline, basis } : null;
}

export function createNoticeProtocol(provider: Provider, attempt: number, answer: NoticeAnswer) {
  const expected = noticeData(answer);
  return protocol<NoticeAnswer>(provider, attempt, ["priority", "deadline", "basis"],
    (key, value) => expected !== null && expected[key] === value);
}

// 자료·검증기 형식이 바뀌면 기존 모의 권한도 자동으로 승계하지 않는다.
export function comparisonSubject(binding: unknown): string | undefined {
  return typeof binding === "string"
    ? /^compare\/v1:(comparison|comparisonB|deadlineOnly|identical|ambiguous|semantic):A1:B1:2027-03-01:3,4,5$/.exec(binding)?.[1]
    : undefined;
}

function comparisonData(input: unknown): ComparisonReceipt | null {
  const row = record(input, 3);
  if (!row) return null;
  const { binding, marker, changes } = row;
  if (typeof binding !== "string" || !comparisonSubject(binding) ||
      typeof marker !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(marker) ||
      typeof changes !== "string" || !/^[a-f0-9]{64}$/.test(changes)) return null;
  return { binding, marker, changes };
}

export function createComparisonProtocol(provider: Provider, attempt: number, issued: ComparisonReceipt | undefined) {
  const expected = comparisonData(issued);
  return protocol<ComparisonReceipt>(provider, attempt, ["binding", "marker", "changes"],
    (key, value) => expected !== null && expected[key] === value);
}

function protocol<A extends Row>(provider: Provider, attempt: number, fields: readonly (keyof A & string)[],
  valid: (key: keyof A & string, value: unknown) => boolean) {
  function complete(value: Row): value is A {
    return fields.every(k => Object.hasOwn(value, k) && valid(k, value[k]));
  }
  let seq = 0;
  let blocks = 0;
  let message: number | undefined;
  let candidate: Row = {};
  let response: Status = "NOT_RUN";
  let terminal: Status = "NOT_RUN";
  let stop: Stop | null = null;

  function reject(reason: Stop) {
    stop = reason;
    terminal = "FAIL";
    candidate = {};
  }

  function push(input: unknown): void {
    if (stop) return;
    if (terminal === "PASS") return reject("extra_event");
    const row = record(input, 10);
    if (!row || (provider !== "codex" && provider !== "claude") || !natural(attempt) || attempt === 0 ||
        row.provider !== provider || row.attempt !== attempt) return reject("invalid_event");
    if (row.seq !== ++seq || seq > 128) return reject("wrong_order");
    const shape = (...keys: string[]) => exact(row, "provider", "attempt", "seq", "type", ...keys);

    if (row.type === "cancel" && shape()) return reject("cancelled");
    if (row.type === "tool" && shape()) return reject("tool");
    if (provider === "codex") {
      if (row.type === "turn.failed" && shape()) return reject("provider_failed");
      // App Server는 미채택 경로다. 중단 원인만 분류하고 요청 ID·승인·내부 재시도를 계승하지 않는다.
      if (row.type === "turn/completed") return reject(row.status === "failed" ? "provider_failed" : "server_excluded");
      if (row.type === "error" && shape("willRetry") && row.willRetry === true) return reject("retry");
      if (row.type === "serverRequest") return reject("server_request");
      if (row.type === "serverRequest/resolved") return reject("server_resolved");
      if (row.type === "network/request") return reject("network_request");
    } else {
      if (row.type === "credits_required" && shape()) return reject("credits_required");
      if (row.type === "auth_error" && shape()) return reject("auth_error");
      if (row.type === "system/api_retry" && shape()) return reject("retry");
      if (row.type === "model_changed" && shape()) return reject("model_changed");
      if (row.type === "allowed_warning" &&
          (shape() || (shape("overageEnabled") && typeof row.overageEnabled === "boolean"))) return reject("quota_warning");
      if (row.type === "system.init" && (row.mcp === true || row.artifacts === true)) return reject("tool");
    }
    if (seq === 1) {
      if (!shape() || row.type !== (provider === "codex" ? "turn.started" : "system.init")) return reject("invalid_event");
      return;
    }

    if (provider === "claude" && (row.type === "assistant" || row.type === "delta")) {
      if (!natural(row.message) || row.message === 0 || row.block !== blocks ||
          (message !== undefined && row.message !== message)) return reject("wrong_order");
      message = row.message;
      // 증분은 완성 블록에 더하지 않는다. 한 메시지의 완성 블록마다 서로 다른 항목만 받는다.
      if (row.type === "delta") {
        if (!shape("message", "block") || complete(candidate)) return reject("invalid_event");
        return;
      }
      if (!shape("message", "block", "answer")) return reject("invalid_event");
      const part = record(row.answer);
      if (!part || !Object.keys(part).length || Object.keys(part).some(k =>
        !fields.some(name => name === k && valid(name, part[k])) || Object.hasOwn(candidate, k))) {
        response = "FAIL";
        return reject("invalid_answer");
      }
      candidate = { ...candidate, ...part };
      blocks++;
      if (complete(candidate)) response = "PASS";
      return;
    }
    if (provider === "codex" && row.type === "item.completed" && shape("answer")) {
      if (blocks) return reject("extra_event");
      const data = record(row.answer);
      if (!data || !exact(data, ...fields) || !complete(data)) {
        response = "FAIL";
        return reject("invalid_answer");
      }
      candidate = data;
      blocks++;
      response = "PASS";
      return;
    }

    if (!complete(candidate)) return reject("invalid_event");
    if (provider === "codex") {
      if (row.type !== "turn.completed" || !shape("status")) return reject("invalid_event");
      if (row.status !== "completed") return reject("provider_failed");
    } else {
      if (row.type !== "result") return reject("invalid_event");
      const result = record(row.answer);
      if (!shape("subtype", "is_error", "answer") || row.subtype !== "success" || row.is_error !== false ||
          !result || !exact(result, ...fields) || fields.some(k => candidate[k] !== result[k])) return reject("invalid_result");
    }
    terminal = "PASS";
  }

  function snapshot() {
    const answer: { -readonly [K in keyof A]: A[K] } | null =
      terminal === "PASS" && complete(candidate) ? { ...candidate } : null;
    return { response, terminal, stop, blocks, answer };
  }
  return { push, snapshot };
}

export function sampleEvents(provider: Provider, attempt: number, answer: Answer): unknown[] {
  return eventSequence(provider, attempt, answer);
}

export function sampleNoticeEvents(provider: Provider, attempt: number, answer: NoticeAnswer): unknown[] {
  const data = noticeData(answer);
  return data ? eventSequence(provider, attempt, data) : [];
}

export function sampleComparisonEvents(provider: Provider, attempt: number, issued: ComparisonReceipt): unknown[] {
  const data = comparisonData(issued);
  return data ? eventSequence(provider, attempt, data) : [];
}

function eventSequence(provider: Provider, attempt: number, answer: Answer | NoticeAnswer | ComparisonReceipt): unknown[] {
  const base = { provider, attempt };
  return provider === "codex" ? [
    { ...base, seq: 1, type: "turn.started" },
    { ...base, seq: 2, type: "item.completed", answer: { ...answer } },
    { ...base, seq: 3, type: "turn.completed", status: "completed" },
  ] : [
    { ...base, seq: 1, type: "system.init" },
    { ...base, seq: 2, type: "assistant", message: 1, block: 0, answer: { ...answer } },
    { ...base, seq: 3, type: "result", subtype: "success", is_error: false, answer: { ...answer } },
  ];
}
