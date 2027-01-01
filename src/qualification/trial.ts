import { sampleA, verifyBudget, type BudgetInput } from "../core/budget.ts";
import { baseline, captureCharges, captureMeter, chargeEvidence, reconcile, type FollowUp, type Meter, type Stage, type Ticket } from "./billing.ts";
import { assess, targetFor, type Reason, type Target } from "./policy.ts";
import { data, matches, record, type Row } from "./records.ts";
import { createExecutionProtocol, isExecution, requestFor, type Execution } from "./protocol.ts";
import { assertObservationSafe, issueForTrial, ResearchJournal, type Lease, type Marks, type Phase } from "./journal.ts";
import { cancellationFor, registeredPort, closedReceipt, issuedSettlement } from "./memory.ts";
import type { Schedule } from "./settlement.ts";
import { routeInfo, type ResearchRoute } from "./routes.ts";

export type Checkpoint = "prepare" | "reserve" | "enter" | "submit" | "receive" | "finish" | "close" | "immediate" | "settled";
type Mark = "NOT_RUN" | "PASS" | "BLOCKED" | "FAIL";
type Outcome = Exclude<Mark, "NOT_RUN">;
// 생성 권한은 진입 직전 한 번만 부여한다. 조회표와 신호를 복사해도 권한은 생기지 않는다.
const openings = new WeakMap<AbortSignal, Execution>();
export function takeOpenGrant(binding: Execution, signal: AbortSignal) {
  const allowed = openings.get(signal) === binding;
  openings.delete(signal);
  return allowed;
}

// 실패와 중단도 실제 시도의 판정 원본·단계·소유자에 결속한다.
const completions = new WeakMap<Lease, {
  outcome: Outcome; marks: Marks; finalCheck: () => boolean; binding: Execution; request: symbol; phase: Phase;
  signal: AbortSignal; schedule: Schedule | undefined;
}>();
export function authorizedOutcome(lease: Lease, outcome: Outcome, evidence: Marks, check: unknown,
  binding: unknown, request: symbol) {
  const grant = completions.get(lease);
  completions.delete(lease);
  if (!grant || grant.outcome !== outcome || grant.marks !== evidence || grant.finalCheck !== check ||
      grant.binding !== binding || grant.request !== request) return;
  return { phase: grant.phase, signal: grant.signal, schedule: grant.schedule };
}

export interface MemoryPort {
  readonly kind: "memory";
  readonly target: Target;
  readonly binding: Execution;
  now(): number;
  observe(stage: Checkpoint): unknown;
  meter(stage: Stage, ticket: Ticket): unknown;
  open(signal: AbortSignal): {
    readonly binding: Execution;
    readonly request: symbol;
    send(input: BudgetInput): Iterable<unknown>;
    close(): { exitCode: number | null; cleaned: boolean | null };
  };
}

// 한 공급사, 한 승인, 한 시도. 설정·프로필·실행 명령이나 실제 실행기 팩토리를 받지 않는다.
export function prepareSimulation(provider: Target["provider"], attempt: number, channel?: ResearchRoute) {
  return once(targetFor(provider, attempt, channel));
}

// 재시작 검증 전용. 원장이 없는 단발성 메모리 대역으로 대체하지 않는다.
export function prepareRecordedSimulation(channel: ResearchRoute, attempt: number, journal: ResearchJournal) {
  if (!(journal instanceof ResearchJournal)) throw new Error("합성 시험 원장이 필요합니다.");
  return once(targetFor(routeInfo(channel).provider, attempt, channel), journal);
}

type Claim = (binding: unknown, request: symbol) => Lease;

// 자격 자료는 최대 6단계의 단순 레코드다. 접근자와 숨은 속성을 실행하지 않고
// 별도 시계 콜백이 최초 거절 근거를 제자리에서 바꾸기 전에 값을 보존한다.
// 사본의 출처만 대조한다. 판정값은 복제 후 원본을 다시 읽어 가져오지 않는다.
const originals = new WeakMap<object, object>();
function snapshotEvidence(input: unknown) {
  const known = new WeakMap<object, Row>();
  let remaining = 80;
  function copy(value: unknown, depth: number): unknown {
    if (typeof value !== "object" || !value) return value;
    if (known.has(value)) return known.get(value);
    if (!depth || --remaining < 0) return null;
    const row = record(value);
    if (!row) return null;
    known.set(value, row);
    originals.set(row, value);
    for (const key of Object.keys(row)) row[key] = copy(row[key], depth - 1);
    return row;
  }
  return copy(input, 6);
}

function once(target: Target, journal?: ResearchJournal) {
  let claim: Claim | undefined;
  if (journal && target.channel !== "siwc") {
    try { claim = issueForTrial(journal, target.channel, target.attempt); }
    catch { /* 발급 실패는 영구 거절로 반환하고 실행 시점에 재시도하지 않는다. */ }
  }
  let used = false;
  return (port: MemoryPort) => {
    if (used) throw new Error("이미 사용 또는 폐기한 합성 승인입니다.");
    used = true;
    return simulate(target, port, journal, claim);
  };
}

function simulate(target: Target, port: MemoryPort, journal?: ResearchJournal, claim?: Claim) {
  const controller = new AbortController();
  const source = data(port);
  const binding = source.binding as Execution;
  const fixed = registeredPort(binding);
  const observe = source.observe as MemoryPort["observe"];
  const nowForTrial = source.now as MemoryPort["now"];
  const request = requestFor(controller.signal);
  const protocol = createExecutionProtocol(target, binding, request);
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
  let lease: Lease | undefined;
  let reserved = false;

  function journalStop() {
    if (!reasons.some(r => r.field === "journal")) {
      let label = "원장 저장·무결성 또는 소유권 확인 실패";
      try {
        const freeze = journal?.audit().freeze;
        if (freeze) label = "원장 동결 · " + ({
          ISSUED: "승인 발급 후 사용 기록 미확정",
          CHECKING: "사전 검사 미확정",
          IN_FLIGHT: "예약 후 종료 미확정",
          BLOCKED: "이전 시도 보류",
          FAIL: "이전 시도 실패",
        } as const)[freeze];
      } catch { /* 복구할 수 없는 원장의 내용을 추정하지 않는다. */ }
      reasons.push({ field: "journal", state: "fail", label });
    }
    if (journal && !reasons.some(r => r.field === "journal.cleanup")) {
      let cleanupState: Reason["state"] | undefined;
      try { if (journal.cleanup() !== "PASS") cleanupState = "fail"; }
      catch { cleanupState = "unknown"; }
      if (cleanupState) reasons.push({
        field: "journal.cleanup", state: cleanupState, label: "원장 거래 또는 읽기 전용 설정의 정리 실패·미확인",
      });
    }
    stop("journal");
  }

  function stop(code: string, violation = false) {
    firstStop ??= code;
    failed ||= violation;
    controller.abort();
  }

  // 연결된 대역은 취소만 전파한다. 각 실행의 발급권·신호·정산·확정 권한은 독립이다.
  const cancel = cancellationFor(binding);
  const halt = () => stop("pair");
  if (cancel?.aborted) halt();
  else cancel?.addEventListener("abort", halt, { once: true });

  function recordIssues(stage: Checkpoint, issues: Reason[]) {
    for (const issue of issues) {
      if (!reasons.some(r => r.field === issue.field && r.state === issue.state)) reasons.push(issue);
    }
    if (issues.length) stop(stage);
  }

  function evaluate(observation: unknown, now: number) {
    // 승인 대상과 값이 같아도 다른 대역의 선택 표본은 사용할 수 없다.
    const checked = assess(target, observation, now, pinned, { target: binding.target, originals });
    if (sent) captureCharges(binding, observation, checked.reasons, originals);
    return checked;
  }

  function time(stage: Checkpoint) {
    try { return nowForTrial(); }
    catch {
      recordIssues(stage, [{ field: "clock", state: "unknown", label: "승인 시각 조회 실패" }]);
      return NaN;
    }
  }

  function advance(stage: Checkpoint) {
    const now = time(stage);
    if (!Number.isSafeInteger(now) || now < clock || !pinned?.length ||
        pinned.some((time, index) => index % 2 === 0 ? now < time : now >= time)) {
      recordIssues(stage, [{ field: "clock", state: "fail", label: "최종 검사 중 역전·기한 만료" }]);
    } else clock = now;
    if (!samePort()) {
      recordIssues(stage, [{ field: "port", state: "fail", label: "최종 시각 확인 중 실행 경로 변경" }]);
    }
  }

  // 시각 조회 전 사본, 제자리 변경된 원본, 교체된 최신 근거에 같은 대상과 승인 기간을 적용한다.
  function confirm(stage: Checkpoint, seal: boolean) {
    if (controller.signal.aborted) return;
    const raw = observe(stage);
    const current = snapshotEvidence(raw);
    const { reasons: issues } = evaluate(current, clock);
    if (!samePort()) issues.push({ field: "port", state: "fail", label: "마지막 관측 중 실행 경로 변경" });
    recordIssues(stage, issues);
    if (!seal || controller.signal.aborted) return;
    advance(stage);
    if (!controller.signal.aborted) {
      recordIssues(stage, evaluate(raw, clock).reasons);
      // 등록된 메모리 시계는 내부 숫자만 반환한다. 주입한 시계는 관측 함수의
      // 참조를 유지한 채 근거 전체를 바꿀 수 있어 반환 직후의 발행본도 필요하다.
      if (!controller.signal.aborted && nowForTrial !== fixed?.now) {
        const latest = snapshotEvidence(observe(stage));
        recordIssues(stage, evaluate(latest, clock).reasons);
      }
      if (!samePort()) recordIssues(stage, [{ field: "port", state: "fail", label: "확정 중 실행 경로 변경" }]);
    }
  }

  function check(stage: Checkpoint, inside = false) {
    if (!samePort()) {
      reasons.push({ field: "port", state: "fail", label: "대역 또는 제공자 불일치" });
      stop(stage);
      return false;
    }
    const observation = snapshotEvidence(observe(stage));
    const now = time(stage);
    const { reasons: issues, times } = evaluate(observation, now);
    if (!samePort()) issues.push({ field: "port", state: "fail", label: "관측 중 대상 변경" });
    pinned ??= times;
    if (!Number.isSafeInteger(now) || now < clock) issues.push({ field: "clock", state: "fail", label: "시계 역전·오류" });
    clock = now;
    recordIssues(stage, issues);
    confirm(stage, !journal && (stage === "enter" || stage === "submit" || stage === "settled"));
    if (!inside && lease && reserved) {
      try { lease.assertReserved(); } catch { journalStop(); }
      if (!controller.signal.aborted) fresh(stage);
    }
    return !controller.signal.aborted;
  }

  function samePort() {
    const row = data(port);
    return !!fixed && registeredPort(binding) === fixed &&
      row.kind === "memory" && row.target === fixed.target && matches(row.target, target) &&
      row.binding === binding && isExecution(binding, target) && row.open === fixed.open && row.meter === fixed.meter &&
      typeof observe === "function" && row.observe === observe && typeof nowForTrial === "function" && row.now === nowForTrial &&
      (!runner || (Object.isFrozen(runner) && runner.binding === binding && runner.request === request));
  }

  function fresh(stage: Checkpoint) {
    advance(stage);
    confirm(stage, stage === "enter" || stage === "submit" || stage === "settled");
    return !controller.signal.aborted;
  }

  // 원장 검사 뒤의 자격과 시각으로 판단하고, 실제 동기 진입까지 다른 연결의 쓰기를 막는다.
  function boundary(stage: "enter" | "submit", action: () => void) {
    if (!check(stage)) return;
    function perform() {
      try { action(); } catch { stop(stage === "enter" ? "open" : "send"); }
    }
    if (!journal) return perform();
    if (!lease) return journalStop();
    try {
      lease.withReservation(perform, () => {
        try { return check(stage, true) && fresh(stage); }
        catch { stop(stage); return false; }
      });
    } catch { journalStop(); }
  }

  function readAfter(stage: "immediate" | "final"): FollowUp {
    // 다음 관측이나 예외가 앞서 발견한 차감 근거를 덮지 않도록 즉시 복사한다.
    const after = clock;
    const ticket = Object.freeze({ target, stage, binding, request });
    let sample: unknown = null;
    try {
      if (fixed) {
        sample = captureMeter(fixed.meter(stage, ticket), ticket);
      }
    } catch { stop("billing"); }
    try { check(stage === "immediate" ? "immediate" : "settled"); } catch { stop("settled"); }
    return { ticket, after, observed: clock, sample };
  }

  function run(active: ReturnType<MemoryPort["open"]>) {
    const stream: { iter?: Iterator<unknown>; next?: IteratorResult<unknown> } = {};
    try {
      boundary("submit", () => {
        sent++;
        // 지연 생성기 역시 첫 next까지 같은 예약 안에서 시작한다.
        stream.iter = active.send(sampleA)[Symbol.iterator]();
        try { stream.next = stream.iter.next(); } catch { stop("receive"); }
      });
      if (controller.signal.aborted || !stream.iter) return;
      while (stream.next && !stream.next.done) {
        if (!check("receive")) return;
        if (++received > 64) return stop("overflow", true);
        protocol.push(stream.next.value);
        const current = protocol.snapshot();
        if (current.stop !== null) return stop(current.stop, current.terminal === "FAIL" || current.response === "FAIL");
        try { stream.next = stream.iter.next(); } catch { return stop("receive"); }
      }
      if (check("finish") && protocol.snapshot().terminal !== "PASS") stop("incomplete");
    } finally {
      if (!stream.next?.done) stream.iter?.return?.();
    }
  }

  try {
    if (target.channel === "siwc") {
      reasons.push({ field: "research.excluded", state: "fail", label: "SIWC는 정책 검토 전용" });
      stop("prepare");
    } else if (journal && !claim) {
      journalStop();
    } else if (claim) {
      try {
        lease = claim(binding, request);
      } catch { journalStop(); }
    }
    if (!controller.signal.aborted && check("prepare") && fixed) {
      const ticket = Object.freeze({ target, stage: "before", binding, request } as const);
      before = baseline(target, fixed.meter("before", ticket), clock, ticket);
      if (!before) {
        reasons.push({ field: "baseline", state: "unknown", label: "청구 기준값 미확인" });
        stop("baseline");
      }
    }
    const eligible = before && check("reserve");
    if (eligible && lease) {
      try {
        lease.reserve();
        reserved = true;
      } catch { journalStop(); }
    }
    // 동기 쓰기 중에도 신원과 한도가 바뀔 수 있어 원장 예약 뒤 생성 직전에 다시 확인한다.
    if (eligible && fixed && (!journal || reserved)) {
      boundary("enter", () => {
        openings.set(controller.signal, binding);
        try {
          runner = fixed.open(controller.signal);
          created++;
        } finally { openings.delete(controller.signal); }
      });
      if (runner && !controller.signal.aborted) run(runner);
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
  function includeCharges() {
    if (!usage) return;
    const { charges, unknown } = chargeEvidence(binding);
    if (charges.length) {
      usage = { ...usage, status: "FAIL", violations: [...new Set([...usage.violations, ...charges])] };
      stop("billing", true);
    } else if (unknown && usage.status !== "FAIL") {
      usage = { ...usage, status: "BLOCKED", included: null };
      stop("billing");
    }
  }
  let schedule: Schedule | undefined;
  if (before && sent) {
    const immediate = readAfter("immediate"), final = readAfter("final");
    const receipt = runner && closedReceipt(runner);
    usage = reconcile(before, immediate, final, receipt);
    schedule = issuedSettlement(before, immediate, final, receipt);
    includeCharges();
    if (schedule && chargeEvidence(binding).unknown) schedule = Object.freeze({ ...schedule, uncertain: true });
    if (usage.status !== "PASS") stop("billing", usage.status === "FAIL");
  }
  const billing = usage?.status ?? "NOT_RUN";
  let passed = !firstStop && [response, terminal, exit, cleanup, verification, billing].every(v => v === "PASS");
  if (lease) {
    const marks = Object.freeze({ response, terminal, exit, cleanup, verification, billing });
    const outcome = passed ? "PASS" : failed ? "FAIL" : "BLOCKED";
    const finalCheck = () => {
      const accepted = check("settled", true) && fresh("settled");
      assertObservationSafe();
      return accepted;
    };
    try {
      const phase = Object.freeze({ created, sent, received, stopped: !!firstStop });
      completions.set(lease, { outcome, marks, finalCheck, binding, request, phase, signal: controller.signal, schedule });
      lease.finish(outcome, marks, finalCheck);
      if (completions.has(lease)) journalStop();
      if (controller.signal.aborted) passed = false;
    }
    catch {
      // 마지막 SQLite 검사 중 뒤늦게 포착된 차감도 즉시 실패로 보고한다. 원장에는
      // 검사 전의 정상 표본을 확정하지 않고 미완료 예약만 남긴다.
      includeCharges();
      journalStop();
      passed = false;
    } finally { completions.delete(lease); }
  }
  cancel?.removeEventListener("abort", halt);
  return {
    source: "synthetic", provider: target.provider, channel: target.channel, attempt: target.attempt,
    status: passed ? "PASS" : failed ? "FAIL" : "BLOCKED",
    created, sent, received, firstStop, reasons, response, terminal, exit, cleanup, verification,
    billing: usage?.status ?? "NOT_RUN", usage,
    result: passed && answer ? { ...answer } : null,
  } as const;
}
