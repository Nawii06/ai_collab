import { sampleA, type BudgetInput } from "../core/budget.ts";
import type { Provider } from "../core/contracts.ts";
import { memoryEvidence } from "../providers/mock-policy.ts";
import { assertUnusedSignal, openMemory } from "../providers/mock-protocol.ts";
import type { FollowUp, Meter, Stage, Ticket } from "./billing.ts";
import { stageSettlement, type Schedule, type SettlementFixture } from "./settlement.ts";
import { targetFor, type Target } from "./policy.ts";
import { bindExecution, claimPacketIssuer, requestFor, sampleEvents, type Execution } from "./protocol.ts";
import { syntheticResearch } from "./research.ts";
import { syntheticRuntime } from "./runtime.ts";
import type { ResearchRoute } from "./routes.ts";
import { takeOpenGrant, type MemoryPort } from "./trial.ts";

export { memoryCounts } from "../providers/mock-protocol.ts";

// 시각과 근거는 한 모의 시나리오 안에서만 유효하다. 인증·파일·환경 입력이 없다.
export function syntheticObservation(target: Target) {
  return {
    request: { target, input: sampleA },
    research: syntheticResearch(target),
    runtime: syntheticRuntime(target),
    evidence: memoryEvidence(target, 1, 100),
  };
}

// 합성 자료와 오류만 주입한다. 등록된 생성·송신·종료·측정 함수는 교체하지 않는다.
interface Scenario {
  settlement?: SettlementFixture;
  cancel?: AbortSignal;
  includedDelta?: 0 | 1;
  onOpen?(signal: AbortSignal): void;
  onSend?(input: BudgetInput): void;
  events?(events: readonly unknown[], wrap: (event: unknown) => unknown): Iterable<unknown>;
  close?(signal: AbortSignal): { exitCode: number | null; cleaned: boolean | null };
  measure?(stage: Stage, sample: Meter): unknown;
}
type Runner = ReturnType<MemoryPort["open"]>;
const ports = new WeakMap<Execution, MemoryPort>();
const cancellations = new WeakMap<Execution, AbortSignal>();
// 내부 신호에 외부 리스너를 선점 등록하거나 전파를 가로막을 수 없게 매번 독립 파생한다.
export function cancellationFor(binding: Execution) {
  const signal = cancellations.get(binding);
  return signal && AbortSignal.any([signal]);
}
const receipts = new WeakMap<Runner, symbol>();
const readings = new WeakMap<Ticket, { original: Meter; snapshot: Readonly<Meter> }>();
const schedules = new WeakMap<Execution, Schedule>();

// 후속 표본은 동일 실행이 실제 송신·종료하고 두 계량 원본이 대조된 때에만 발급한다.
// 사후 표본을 복사하거나 타 실행의 영수증을 섞은 경우 정상 정정 경로를 만들지 않는다.
export function issuedSettlement(before: Meter, immediate: FollowUp, final: FollowUp, receipt?: symbol) {
  const { binding, request } = before.ticket;
  const schedule = schedules.get(binding);
  if (!schedule || !receipt || before.ticket.stage !== "before" || immediate.ticket.stage !== "immediate" ||
      final.ticket.stage !== "final" || !readings.has(before.ticket)) return;
  for (const point of [immediate, final]) {
    const row = readings.get(point.ticket)?.snapshot;
    if (!row || row !== point.sample || row.receipt !== receipt ||
        row.ticket.binding !== binding || row.ticket.request !== request ||
        row.ticket.target !== before.ticket.target || row.at <= point.after || row.at > point.observed) return;
  }
  // 단순 조회는 후속 대조를 소모하지 않는다. 일회성 확정은 원래의 lease만 담당한다.
  return schedule;
}

// 발행자만 원본과 발행 순간의 전체 수치를 등록한다. 대조표와 영수증을 다시 붙인 사본은 제외한다.
export function issuedReading(ticket: Ticket, value: unknown) {
  const reading = readings.get(ticket);
  return reading && reading.original === value ? reading.snapshot : undefined;
}
export function registeredPort(binding: Execution) { return ports.get(binding); }
export function closedReceipt(runner: Runner) { return receipts.get(runner); }

export function memoryPort(provider: Provider, attempt = 1, channel?: ResearchRoute, scenario: Scenario = {}): MemoryPort {
  if (channel === "siwc") throw new RangeError("SIWC는 실행 대역 없이 검토만 합니다.");
  const target = targetFor(provider, attempt, channel);
  let now = 10;
  const binding = bindExecution(target);
  const schedule = scenario.settlement === undefined ? undefined : stageSettlement(target, scenario.settlement);
  if (schedule) schedules.set(binding, schedule);
  if (scenario.cancel) cancellations.set(binding, AbortSignal.any([scenario.cancel]));
  const issue = claimPacketIssuer(binding);
  const { onOpen, onSend, events, close, measure, includedDelta = 1 } = scenario;
  if (includedDelta !== 0 && includedDelta !== 1) throw new RangeError("합성 포함량 오류");
  let reading = 0;
  let active: Ticket | undefined;
  let current: Runner | undefined;
  const start: Omit<Meter, "ticket" | "reading" | "receipt"> = {
    target, at: 10, attributable: true, settled: true, included: 1, debit: 0, purchase: 0, reload: 0,
    overage: 0, paidFeature: 0, organization: 0, other: 0,
  };
  const port: MemoryPort = {
    kind: "memory", target, binding,
    now: () => now,
    observe: () => syntheticObservation(target),
    meter(stage, ticket) {
      if (ticket.binding !== binding || ticket.stage !== stage || readings.has(ticket)) throw new Error("측정 대상 불일치");
      if (stage === "before") {
        if (active) throw new Error("이전 시험이 끝나지 않았습니다.");
        active = ticket;
      } else {
        if (active?.request !== ticket.request) throw new Error("미실행 또는 다른 시도의 측정");
        now++;
      }
      const sample: Meter = { ...start, at: now, ticket, reading: ++reading,
        receipt: current ? receipts.get(current) ?? null : null,
        included: stage === "before" || (schedule && (stage === "immediate" || schedule.pending)) ? 1 : 1 + includedDelta,
        settled: stage !== "immediate" && !(stage === "final" && schedule?.pending) };
      readings.set(ticket, { original: sample, snapshot: Object.freeze({ ...sample }) });
      return measure ? measure(stage, sample) : sample;
    },
    open(signal) {
      assertUnusedSignal(signal);
      const request = requestFor(signal);
      function revoke() { ports.delete(binding); }
      if (signal.aborted || active?.request !== request || current || !ports.has(binding) ||
          !takeOpenGrant(binding, signal)) {
        revoke();
        throw new Error("허용되지 않은 대역 생성");
      }
      let receipt: symbol | undefined;
      let closed = false;
      const wrap = (event: unknown) => issue(request, event);
      const runner = openMemory(signal, (input: BudgetInput) => {
        if (input !== sampleA) throw new Error("승인된 합성 입력만 허용합니다.");
        onSend?.(input);
        const people = input.applicants - input.cancelled;
        const replies = sampleEvents(provider, attempt, {
          people, amount: people * input.unitPrice, cancelled: input.cancelled,
        }).map(wrap);
        receipt = Symbol();
        return replies;
      }, {
        prepare() {
          onOpen?.(signal);
          if (!ports.has(binding)) throw new Error("생성 중 승인 폐기");
        },
        revoke,
      });
      const instance: Runner = Object.freeze({
        binding, request,
        send(input: BudgetInput) {
          const replies = runner.send(input);
          return events && replies.length ? events(replies, wrap) : replies;
        },
        close() {
          if (closed) throw new Error("이미 종료한 대역입니다.");
          closed = true;
          const result = runner.close();
          // 실행과 종료를 확인한 이 인스턴스에서만 정산 영수증을 발행한다.
          if (receipt) receipts.set(instance, receipt);
          return close ? close(signal) : result;
        },
      });
      current = instance;
      return instance;
    },
  };
  ports.set(binding, Object.freeze(port));
  return port;
}
