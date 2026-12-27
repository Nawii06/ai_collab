import { randomUUID } from "node:crypto";
import { readBudget, won } from "../core/budget.ts";
import type { Invocation, Runner, WorkEvent } from "../core/contracts.ts";

function reply(job: Invocation, kind: WorkEvent["kind"], summary: string): WorkEvent {
  return {
    taskId: job.taskId,
    attemptId: job.attemptId,
    eventId: randomUUID(),
    seq: 0, // 수신한 작업이 중복을 걸러낸 뒤 순번을 부여한다.
    at: new Date().toISOString(),
    source: job.provider,
    kind,
    summary,
  };
}

export const mockCodex: Runner = {
  async *run(job, signal) {
    if (signal.aborted) return;
    if (job.provider !== "codex" || job.role !== "writer") {
      throw new Error("모의 작성자 배정이 잘못됐습니다.");
    }
    const { applicants, cancelled, unitPrice } = readBudget(JSON.parse(job.input));
    const label = cancelled > 0 ? "초안(고의 오류)" : "초안";
    yield reply(job, "proposal", `${label} 신청 ${applicants}명 전원, ${won(applicants * unitPrice)}`);
  },
};

export const mockClaude: Runner = {
  async *run(job, signal) {
    if (signal.aborted) return;
    if (job.provider !== "claude" || job.role !== "reviewer") {
      throw new Error("모의 검토자 배정이 잘못됐습니다.");
    }
    const { cancelled } = readBudget(JSON.parse(job.input));
    if (cancelled > 0) {
      yield reply(job, "objection", `오류 원인 — 취소 ${cancelled}명이 초안에 포함됐습니다. 지급 대상에서 제외하세요.`);
    } else {
      yield reply(job, "evidence", "취소 인원이 없어 신청자 전원이 지급 대상입니다.");
    }
  },
};
