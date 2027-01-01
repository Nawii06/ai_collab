import { record, type Row } from "./records.ts";
import { formats } from "./protocol.ts";
import { routeInfo, type ResearchRoute } from "./routes.ts";
import { classify, type Channel, type Event, type Hazard, type Mode } from "./observed-events.ts";
import type { Windows } from "./observed-usage.ts";

type Risk = Hazard | "order" | "clock" | "incomplete" | "exit" | "cleanup" | "reentry";
type Check = "pending" | "ok" | "failed" | "unknown";
type Frame = Readonly<{
  channel: Channel; format: string; version: string; attempt: number; generation: number;
  mode: Mode; instance: symbol; seq: number;
}>;

// 관측 전용 일회성 표식. 기존 프로토콜의 발행 함수·중단 신호·실행 권한을 공유하지 않는다.
const frames = new WeakMap<Frame, { event: Event; at: number }>();
const used = new WeakSet<object>();

// 한 관측에 사용한 객체와 하위 보고서는 다른 실행의 새 봉투에 실을 수 없다.
// 접근자·숨은 키·희소 배열·순환·과대 입력은 거부하고, 본문은 분류가 끝나면 버린다.
function readEvent(channel: Channel, mode: Mode, input: unknown, at: number, seen = used): Event {
  let budget = 64;
  let error: Hazard = "schema";
  function copy(value: unknown, depth: number): unknown {
    if (!value || typeof value !== "object") {
      if (value === null || ["number", "string", "boolean"].includes(typeof value)) return value;
      throw new TypeError();
    }
    if (!depth || --budget < 0) throw new TypeError();
    if (seen.has(value)) {
      error = "origin";
      throw new TypeError();
    }
    seen.add(value);
    if (Array.isArray(value)) {
      const length = Object.getOwnPropertyDescriptor(value, "length")?.value;
      if (Object.getPrototypeOf(value) !== Array.prototype || !Number.isSafeInteger(length) ||
          length < 0 || length > 8 || Reflect.ownKeys(value).length !== length + 1) throw new TypeError();
      const array = [];
      for (let i = 0; i < length; i++) {
        const field = Object.getOwnPropertyDescriptor(value, String(i));
        if (!field?.enumerable || !Object.hasOwn(field, "value")) throw new TypeError();
        array.push(copy(field.value, depth - 1));
      }
      return array;
    }
    const row = record(value);
    if (!row) throw new TypeError();
    for (const key of Object.keys(row)) row[key] = copy(row[key], depth - 1);
    return row;
  }
  try {
    const row = copy(input, 9);
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError();
    return classify(channel, mode, row as Row, at);
  } catch {
    return { kind: "risk", risk: error };
  }
}

// 중단 뒤 같은 봉투에 남아 있는 경보의 내용 변경만 재분류한다.
// 별도 사건·승인을 발행하지 않고, 긍정 판정이나 사용량을 돌려주지 않는다.
export function retainedAlarmRisk(channel: ResearchRoute, input: unknown, at: number) {
  if (channel === "siwc" || !validTime(at)) return "schema";
  const event = readEvent(channel, "stream", input, at, new WeakSet<object>());
  return event.kind === "risk" ? event.risk : null;
}

function validTime(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 8_640_000_000_000_000;
}

// 시각은 시험이 주입한 UTC 밀리초만 사용한다. 결과에는 계정·본문·수치·실행 표식을 싣지 않는다.
export function createObservation(channel: ResearchRoute, attempt: number, generation: number, mode: Mode, start: number) {
  if (typeof channel !== "string" || !Object.hasOwn(formats, channel) || channel === "siwc" || !validTime(start) ||
      !Number.isSafeInteger(attempt) || attempt < 1 || !Number.isSafeInteger(generation) || generation < 1 ||
      (mode !== "stream" && !(mode === "query" && (channel === "codex-app-server" || channel === "claude-sdk")))) {
    throw new RangeError("허용되지 않은 합성 관측 범위입니다.");
  }
  const source = Object.freeze({ channel, format: formats[channel], version: routeInfo(channel).simulationVersion,
    attempt, generation, mode, instance: Symbol() });
  const expected = mode === "query" ? ["account", "limits"] : ["start", "answer", "terminal"];
  let issued = 0, consumed = 0, step = 0, last = start;
  let windows: Windows | undefined;
  let firstRisk: Risk | null = null;
  let exit: Check = "pending", cleanup: Check = "pending";
  let lateSuccess = false, reading = false;

  function reject(risk: Risk) { firstRisk ??= risk; }
  function advance(at: number) {
    if (!validTime(at) || at < last) reject("clock");
    else if (windows && (at >= windows.sessionEnd || at >= windows.weekEnd)) reject("expired");
    else last = at;
  }

  function issue(input: unknown, at: number): Frame {
    if (exit !== "pending") reject("order");
    const frame = Object.freeze({ ...source, seq: ++issued });
    if (reading) {
      reject("reentry");
      return frame;
    }
    reading = true;
    try {
      const event = validTime(at) ? readEvent(source.channel, mode, input, at) : { kind: "risk", risk: "schema" } as const;
      frames.set(frame, { event, at });
    } finally { reading = false; }
    return frame;
  }

  function receive(frame: Frame) {
    if (reading) return reject("reentry");
    const entry = frames.get(frame);
    frames.delete(frame);
    // 발행 당시 고정한 원본만 허용하므로 키를 위조한 복제본이나 이전 세대의 동일 번호도 실패한다.
    if (!entry || frame.instance !== source.instance || frame.attempt !== attempt ||
        frame.generation !== generation || frame.format !== source.format || frame.channel !== channel ||
        frame.version !== source.version || frame.mode !== mode) return reject("origin");
    if (frame.seq !== ++consumed) return reject("order");
    const { event, at } = entry;
    if (firstRisk || exit !== "pending") {
      if (event.kind === "answer" || event.kind === "terminal") lateSuccess = true;
      return reject("order");
    }
    advance(at);
    if (firstRisk) return;
    if (event.kind === "risk") return reject(event.risk);
    if (event.kind === "limits" && mode === "stream" && channel === "codex-app-server") {
      if (step >= expected.length) return reject("order");
      if (windows && (event.windows.session < windows.session || event.windows.week < windows.week ||
          event.windows.sessionEnd !== windows.sessionEnd || event.windows.weekEnd !== windows.weekEnd)) {
        return reject("inconsistent");
      }
      windows = event.windows;
      return;
    }
    if (expected[step] !== event.kind) return reject("order");
    if (event.kind === "limits") windows = event.windows;
    step++;
  }

  function snapshot() {
    const complete = step === expected.length;
    const state = firstRisk ? "blocked" : complete && exit === "ok" && cleanup === "ok" ? "observed" : "pending";
    return Object.freeze({
      channel: source.channel, mode, state, firstRisk, exit, cleanup, lateSuccess,
      accountObserved: mode === "query" && step >= 1, limitsObserved: !!windows,
      answerObserved: mode === "stream" && step >= 2, terminalObserved: mode === "stream" && complete,
    });
  }

  function finish(exitCode: number | null, cleaned: boolean | null, at: number) {
    if (reading || exit !== "pending") {
      reject(reading ? "reentry" : "order");
      return snapshot();
    }
    advance(at);
    exit = exitCode === 0 ? "ok" : Number.isSafeInteger(exitCode) ? "failed" : "unknown";
    cleanup = cleaned === true ? "ok" : cleaned === false ? "failed" : "unknown";
    if (exit !== "ok") reject("exit");
    if (cleanup !== "ok") reject("cleanup");
    if (step !== expected.length || consumed !== issued) reject("incomplete");
    return snapshot();
  }
  return Object.freeze({ issue, receive, finish, snapshot });
}
