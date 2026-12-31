import { sampleA, type BudgetInput } from "../core/budget.ts";
import type { Provider } from "../core/contracts.ts";
import { memoryEvidence } from "../providers/mock-policy.ts";
import { openMemory } from "../providers/mock-protocol.ts";
import type { Meter } from "./billing.ts";
import { targetFor, type Target } from "./policy.ts";
import { sampleEvents } from "./protocol.ts";
import type { MemoryPort } from "./trial.ts";

// 시각과 근거는 한 모의 시나리오 안에서만 유효하다. 인증·파일·환경 입력이 없다.
export function syntheticObservation(target: Target) {
  return {
    request: { target, input: sampleA },
    evidence: memoryEvidence(target, 1, 100),
  };
}

export function memoryPort(provider: Provider, attempt = 1): MemoryPort {
  const target = targetFor(provider, attempt);
  let now = 10;
  const start: Meter = {
    target, at: 10, attributable: true, settled: true, included: 1, debit: 0, purchase: 0, reload: 0,
    overage: 0, paidFeature: 0, organization: 0, other: 0,
  };
  return {
    kind: "memory", target,
    now: () => now,
    observe: () => syntheticObservation(target),
    meter(stage) {
      if (stage === "before") return { ...start };
      now = stage === "final" ? 12 : 11;
      return { ...start, at: now, included: 2, settled: stage === "final" };
    },
    open(signal) {
      return openMemory(signal, (input: BudgetInput) => {
        const people = input.applicants - input.cancelled;
        return sampleEvents(provider, attempt, {
          people, amount: people * input.unitPrice, cancelled: input.cancelled,
        });
      });
    },
  };
}
