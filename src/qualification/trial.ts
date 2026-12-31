import { sampleA, verifyBudget, type BudgetInput } from "../core/budget.ts";
import { baseline, reconcile, type Meter } from "./billing.ts";
import { assess, targetFor, type Reason, type Target } from "./policy.ts";
import { data, matches } from "./records.ts";
import { createProtocol } from "./protocol.ts";

export type Checkpoint = "prepare" | "reserve" | "submit" | "receive" | "finish" | "close" | "immediate" | "settled";
type Mark = "NOT_RUN" | "PASS" | "BLOCKED" | "FAIL";
export interface MemoryPort {
  readonly kind: "memory";
  readonly target: Target;
  now(): number;
  observe(stage: Checkpoint): unknown;
  meter(stage: "before" | "immediate" | "final"): unknown;
  open(signal: AbortSignal): {
    send(input: BudgetInput): Iterable<unknown>;
    close(): { exitCode: number | null; cleaned: boolean | null };
  };
}

// 한 공급사, 한 승인, 한 시도. 설정·프로필·실행 명령이나 실제 실행기 팩토리를 받지 않는다.
export function prepareSimulation(provider: Target["provider"], attempt: number) {
  const target = targetFor(provider, attempt);
  let used = false;
  return (port: MemoryPort) => {
    if (used) throw new Error("이미 사용 또는 폐기한 합성 승인입니다.");
    used = true;
    return simulate(target, port);
  };
}

function simulate(target: Target, port: MemoryPort) {
  const controller = new AbortController();
  const protocol = createProtocol(target.provider, target.attempt);
  const reasons: Reason[] = [];
  let firstStop: string | null = null;
  let failed = false;
  let created = 0, sent = 0, received = 0;
  let exit: Mark = "NOT_RUN", cleanup: Mark = "NOT_RUN", verification: Mark = "NOT_RUN";
  let usage: ReturnType<typeof reconcile> | null = null;
  let clock = -1;
  let pinned: readonly number[] | undefined;
  let before: Meter | null = null;
  let runner: ReturnType<MemoryPort["open"]> | undefined;

  function stop(code: string, violation = false) {
    firstStop ??= code;
    failed ||= violation;
    controller.abort();
  }

  function check(stage: Checkpoint) {
    if (!samePort()) {
      reasons.push({ field: "port", state: "fail", label: "대역 또는 제공자 불일치" });
      stop(stage);
      return false;
    }
    const observation = port.observe(stage);
    const now = port.now();
    const { reasons: issues, times } = assess(target, observation, now, pinned);
    if (!samePort()) issues.push({ field: "port", state: "fail", label: "관측 중 대상 변경" });
    pinned ??= times;
    if (!Number.isSafeInteger(now) || now < clock) issues.push({ field: "clock", state: "fail", label: "시계 역전·오류" });
    clock = now;
    for (const issue of issues) {
      if (!reasons.some(r => r.field === issue.field && r.state === issue.state)) reasons.push(issue);
    }
    if (issues.length) stop(stage);
    return !controller.signal.aborted;
  }

  function samePort() {
    return port.kind === "memory" && matches(port.target, target);
  }

  function readAfter(stage: "immediate" | "final") {
    // 다음 관측이나 예외가 앞서 발견한 차감 근거를 덮지 않도록 즉시 복사한다.
    const earliest = clock;
    let sample;
    try {
      if (!samePort()) return null;
      sample = data(port.meter(stage));
    } catch { stop("billing"); return null; }
    if (!matches(sample.target, target)) return null;
    sample.target = target;
    try { check(stage === "immediate" ? "immediate" : "settled"); } catch { stop("settled"); }
    if (typeof sample.at !== "number" || sample.at < earliest || sample.at > clock) return null;
    return sample;
  }

  try {
    if (check("prepare")) {
      before = baseline(target, port.meter("before"), clock);
      if (!before) {
        reasons.push({ field: "baseline", state: "unknown", label: "청구 기준값 미확인" });
        stop("baseline");
      }
    }
    if (before && check("reserve")) {
      runner = port.open(controller.signal);
      created++;
      if (check("submit")) {
        sent++;
        // 입력은 불변의 승인된 세 숫자뿐이다. 관측 자료·메타데이터를 직렬화하지 않는다.
        for (const event of runner.send(sampleA)) {
          if (!check("receive")) break;
          if (++received > 64) {
            stop("overflow", true);
            break;
          }
          protocol.push(event);
          const current = protocol.snapshot();
          if (current.stop !== null) {
            stop(current.stop, current.terminal === "FAIL" || current.response === "FAIL");
            break;
          }
        }
        if (check("finish") && protocol.snapshot().terminal !== "PASS") stop("incomplete");
      }
    }
  } catch {
    stop("interrupted");
  } finally {
    if (runner) {
      try {
        const closed = data(runner.close());
        const { exitCode, cleaned } = closed;
        exit = exitCode === 0 ? "PASS" : Number.isSafeInteger(exitCode) ? "FAIL" : "BLOCKED";
        cleanup = cleaned === true ? "PASS" : cleaned === false ? "FAIL" : "BLOCKED";
        if (Object.keys(closed).some(k => k !== "exitCode" && k !== "cleaned")) stop("unexpected_close");
      } catch {
        exit = cleanup = "BLOCKED";
      }
      if (exit !== "PASS") stop("exit", exit === "FAIL");
      if (cleanup !== "PASS") stop("cleanup", cleanup === "FAIL");
      try { check("close"); } catch { stop("close"); }
    }
  }

  const { response, terminal, answer } = protocol.snapshot();
  if (answer && response === "PASS" && terminal === "PASS") {
    const expected = verifyBudget(sampleA);
    verification = answer.people === expected.eligible && answer.amount === expected.amount &&
      answer.cancelled === sampleA.cancelled ? "PASS" : "FAIL";
    if (verification === "FAIL") stop("verification", true);
  }

  // 실패·취소된 시도에도 비용 관측이 필요하다. 추가 전송이나 자동 재시도는 없다.
  if (before && sent) {
    usage = reconcile(before, readAfter("immediate"), readAfter("final"));
    if (usage.status !== "PASS") stop("billing", usage.status === "FAIL");
  }
  const billing = usage?.status ?? "NOT_RUN";
  const passed = !firstStop && [response, terminal, exit, cleanup, verification, billing].every(v => v === "PASS");
  return {
    source: "synthetic", provider: target.provider, attempt: target.attempt,
    status: passed ? "PASS" : failed ? "FAIL" : "BLOCKED",
    created, sent, received, firstStop, reasons, response, terminal, exit, cleanup, verification, billing, usage,
    result: passed && answer ? { ...answer } : null,
  } as const;
}
