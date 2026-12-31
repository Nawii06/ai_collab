import { createProtocol, sampleEvents } from "../providers/mock-protocol.ts";
import type { Target } from "./policy.ts";
import { data, matches, record } from "./records.ts";

export { createProtocol, sampleEvents };

// 연구용 합성 계약이다. 실제 앱 서버·SDK의 원시 응답을 받아들이지 않는다.
export const formats = Object.freeze({
  "codex-cli": "memory/exec-json/1",
  "codex-app-server": "memory/server-notice/1",
  "claude-cli": "memory/print-stream/1",
  "claude-sdk": "memory/sdk-message/1",
});

export function bindExecution(target: Target) {
  if (target.channel === "siwc") throw new RangeError("검토 전용 경로입니다.");
  return Object.freeze({ target, format: formats[target.channel] });
}
export type Execution = ReturnType<typeof bindExecution>;

export function isExecution(binding: Execution, target: Target) {
  const bound = data(binding).target;
  return target.channel !== "siwc" && target.protocol === formats[target.channel] &&
    Object.isFrozen(binding) && matches(binding, { target: bound, format: target.protocol }) &&
    Object.isFrozen(bound) && matches(bound, target);
}

const requests = new WeakMap<AbortSignal, symbol>();
export function requestFor(signal: AbortSignal) {
  let id = requests.get(signal);
  if (!id) {
    id = Symbol();
    requests.set(signal, id);
  }
  return id;
}

const risks = ["tool", "auth_error", "credits_required", "retry", "quota_warning", "model_changed"] as const;
type Risk = typeof risks[number];
function riskName(type: unknown) {
  if (type === "system/api_retry") return "retry";
  if (type === "allowed_warning") return "quota_warning";
  return risks.find(name => type === name);
}

// 객체 동일성은 이 메모리 시도 안에서만 유효하다. 경로·버전 외에 실행 인스턴스도 대조한다.
export function packet(binding: Execution, request: symbol, event: unknown) {
  const { type, ...body } = data(event);
  const risk = type === "error" && body.willRetry === true && binding.target.channel === "codex-app-server"
    ? "retry" : riskName(type);
  switch (binding.target.channel) {
    case "codex-cli": return { binding, request, line: event };
    case "claude-cli": return { binding, request, stream: event };
    case "codex-app-server": return { binding, request, method: type === "turn.started" ? "turn/started" :
      type === "item.completed" ? "item/completed" : type === "turn.completed" ? "turn/completed" :
        risk ? "risk/" + risk : null,
      params: body };
    case "claude-sdk": return { binding, request, kind: type === "system.init" ? "sdk.init" :
      type === "assistant" ? "sdk.answer" : type === "result" ? "sdk.result" :
        risk ? "sdk.risk." + risk : null, message: body };
    default: throw new RangeError("검토 전용 경로입니다.");
  }
}

// 공개 packet()은 형식 변환만 한다. 포트가 외부에 공개되기 전 한 번만 받은
// 발행 함수로 만든 원본이어야 하며 본문·답변을 다른 발행에 재사용할 수 없다.
const issuers = new WeakSet<Execution>();
const issuedParts = new WeakSet<object>();
const originals = new WeakMap<object, () => unknown>();
export function claimPacketIssuer(binding: Execution) {
  if (issuers.has(binding)) throw new Error("이미 등록한 합성 사건 발행자입니다.");
  issuers.add(binding);
  const field = binding.target.channel === "codex-cli" ? "line" :
    binding.target.channel === "claude-cli" ? "stream" :
    binding.target.channel === "codex-app-server" ? "params" : "message";
  return (request: symbol, event: unknown) => {
    const envelope = packet(binding, request, event);
    const header = data(envelope);
    const body = header[field];
    const fields = record(body);
    if (!fields || !event || typeof event !== "object" || !body || typeof body !== "object") return null;
    const answer = fields.answer;
    const values = record(answer);
    if (Object.hasOwn(fields, "answer") && !values) return null;
    const parts = [event, body];
    if (answer && typeof answer === "object") parts.push(answer);
    if (parts.some(part => issuedParts.has(part))) return null;
    for (const part of parts) issuedParts.add(part);
    originals.set(envelope, () => {
      if (!matches(envelope, header) || !matches(body, fields) || (values && !matches(answer, values))) return null;
      // 발행 당시의 복사본만 해석한다. 외부에서 바꿀 수 있는 참조는 전달하지 않는다.
      return { ...header, [field]: values ? { ...fields, answer: values } : fields };
    });
    return envelope;
  };
}

function consume(input: unknown) {
  if (!input || typeof input !== "object") return null;
  const snapshot = originals.get(input);
  originals.delete(input);
  return snapshot?.() ?? null;
}

function decode(binding: Execution, request: symbol, input: unknown): unknown {
  const row = data(input);
  if (row.binding !== binding || row.request !== request) return null;
  const count = Object.keys(row).length;
  if (binding.target.channel === "codex-cli") return count === 3 ? row.line : null;
  if (binding.target.channel === "claude-cli") return count === 3 ? row.stream : null;
  if (count !== 4) return null;
  const server = binding.target.channel === "codex-app-server";
  const body = data(server ? row.params : row.message);
  if (Object.hasOwn(body, "type")) return null;
  const risk = risks.find(name => server ? row.method === "risk/" + name : row.kind === "sdk.risk." + name);
  if (risk) return { ...body, type: risk };
  const type = server
    ? row.method === "turn/started" ? "turn.started" : row.method === "item/completed" ? "item.completed" :
      row.method === "turn/completed" ? "turn.completed" : null
    : row.kind === "sdk.init" ? "system.init" : row.kind === "sdk.answer" ? "assistant" :
      row.kind === "sdk.result" ? "result" : null;
  return type ? { ...body, type } : null;
}

export function createExecutionProtocol(target: Target, binding: Execution, request: symbol) {
  const normalized = createProtocol(target.provider, target.attempt);
  let risk: Risk | undefined;
  let seq = 0;
  return {
    push(event: unknown) {
      if (normalized.snapshot().stop) return;
      const issued = consume(event);
      // 단독 형식 시험에서 주입한 위험은 분류만 허용하며 정상 응답으로 승인하지 않는다.
      const value = isExecution(binding, target) ? decode(binding, request, issued ?? event) : null;
      const row = data(value);
      seq++;
      if (target.channel === "codex-app-server" || target.channel === "claude-sdk") {
        const required = { provider: target.provider, attempt: target.attempt, seq, type: row.type };
        // 추가 위험 표시는 정해진 사건·필드·자료형으로만 분류한다. 정상 본문의 허용 범위는 그대로 둔다.
        if (matches(row, required)) risk = risks.find(name => name === row.type);
        else if (target.channel === "codex-app-server" && row.type === "retry" &&
            matches(row, { ...required, willRetry: true })) risk = "retry";
        else if (target.channel === "claude-sdk" && row.type === "quota_warning" &&
            typeof row.overageEnabled === "boolean" && matches(row, { ...required, overageEnabled: row.overageEnabled })) {
          risk = "quota_warning";
        }
      }
      // 위험도 정상 응답 검사를 통과하지 않는다. 외부 본문은 진단에 남기지 않는다.
      normalized.push(risk || !issued ? null : value);
    },
    snapshot() {
      const state = normalized.snapshot();
      return { ...state, stop: risk ?? state.stop };
    },
  };
}
