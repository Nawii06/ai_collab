import type { SQLOutputValue } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { isComparison, issuedComparison } from "../core/comparison.ts";
import {
  assign, attemptLimit, callLimit, completedRounds, decide, decisionQuestion, evidenceFor, excerpt, formatSummary,
  hasBothProposals, hasRecordedScope, objectionSummary, parallelEvidence, plan, publicTurn, reservationStage, reservationSummary, sources,
  type Job, type Turn,
} from "../core/collaboration.ts";
import type { ManualView } from "../core/manual.ts";
import type { Project, RoomTask, RunAttempt } from "../core/room.ts";
import { approvalEnded, approvalRenewed, approvalTimeline, authMessage, cancelled, choiceSummary, completedStage, consent, declined, deferred, failureMessage, failureStage,
  grantId, knownRisk, pauseMessage, priorRenewal, resultSummary, resumeMessage, retryMessage, sharingApproved, slotBusyMessage, stoppingSummary,
  unconfirmed, validResponseTime, validRoles } from "../core/room-state.ts";
import { validatedManual } from "../main/manual.ts";

export type Row = Record<string, SQLOutputValue>;
export type Work = RoomTask | ManualView;
const statuses = new Set(["queued", "running", "waiting_approval", "waiting_decision", "stopping", "uncertain",
  "paused", "completed", "failed", "cancelled"]);
const providers = new Set(["codex", "claude"]);
const workflows = new Set(["parallel", "cross", "consensus"]);
const outcomes = new Set(["reserved", "succeeded", "failed", "interrupted", "uncertain"]);
const kinds = new Set(["status", "proposal", "evidence", "objection", "decision", "approval", "artifact", "error", "result"]);

export function project(value: unknown): Project {
  if (value !== "project-a" && value !== "project-b") throw new Error("프로젝트를 확인하세요.");
  return value;
}

export function ledger(work: Work) {
  const manual = "mode" in work;
  const { workflow, maxRounds } = manual ? work : work.task;
  return {
    task_id: work.taskId,
    mode: manual ? "handoff" : work.legacy ? "legacy" : "mock",
    workflow, revision: work.revision, max_rounds: maxRounds, max_attempts: work.maxAttempts,
    used: manual ? work.used : work.calls, status: work.status,
  };
}

export function attemptRow(taskId: string, a: RunAttempt, index: number) {
  return {
    task_id: taskId, ordinal: index + 1, attempt_id: a.attemptId, revision: a.revision,
    step_id: a.stepId, provider: a.provider, role: a.role, phase: a.phase, round: a.round, status: a.status,
    reply_to: a.replyTo ?? null,
  };
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function validAttempts(work: Work) {
  const { revision, max_rounds, max_attempts, workflow, used } = ledger(work);
  if (!Number.isSafeInteger(revision) || revision < 1 || max_attempts !== attemptLimit(workflow, max_rounds) ||
      !Array.isArray(work.attempts) || work.attempts.length !== used || used > max_attempts) return false;
  const ids = new Set<string>();
  const successful = new Map<string, RunAttempt>();
  let last = 0;
  for (const a of work.attempts) {
    if (!text(a.attemptId) || ids.has(a.attemptId) || !text(a.stepId) || !providers.has(a.provider) ||
        !Number.isInteger(a.revision) || a.revision < 1 || a.revision < last || a.revision > revision ||
        !["writer", "reviewer"].includes(a.role) || !["initial", "revision", "recheck"].includes(a.phase) ||
        !Number.isInteger(a.round) || a.round < 0 || a.round > max_rounds ||
        (a.phase === "initial") !== (a.round === 0) ||
        (a.phase === "revision" && a.role !== "writer") || (a.phase === "recheck" && a.role !== "reviewer") ||
        (workflow === "parallel" && a.phase !== "initial") || !outcomes.has(a.status)) return false;
    // 재시도하더라도 해당 회차에 확정된 상대 결과와 연결해야 한다.
    if (a.phase === "initial") {
      if (a.replyTo !== undefined) return false;
    } else {
      const prior = a.replyTo && successful.get(a.replyTo);
      const phase = a.phase === "recheck" ? "revision" : a.round === 1 ? "initial" : "recheck";
      if (!prior || prior.provider === a.provider || prior.role === a.role || prior.phase !== phase ||
          prior.round !== (a.phase === "revision" ? a.round - 1 : a.round) || prior.revision !== a.revision) return false;
    }
    if (a.status === "succeeded") successful.set(a.attemptId, a);
    ids.add(a.attemptId);
    last = a.revision;
  }
  return true;
}

// 복구 화면에도 현재 작업의 확정분에서 다시 검증할 수 있는 결과만 표시한다.
function validOutcome(work: RoomTask) {
  const results = work.events.filter(e => e.kind === "result");
  const selections = work.events.filter(e => e.kind === "decision" && e.source === "user" && e.summary.startsWith("사용자 선택"));
  if (work.status !== "completed") {
    return !results.length && !selections.length && work.format === undefined &&
      !work.events.some(e => e.summary.startsWith("추가 지시")) &&
      work.result === undefined && work.notice === undefined && work.comparison === undefined && work.verification === undefined;
  }
  const next = plan(work);
  const result = results[0];
  if (next.kind === "send" || work.pending || !result || results.length !== 1 ||
      result.source !== "system" || result.attemptId !== work.attemptId) return false;
  const decision = work.events[result.seq - 2];
  const choice = work.subject !== "uncertain" ? "verified"
    : selections[0]?.summary === choiceSummary("original") ? "original" : "extension";
  if (next.kind === "decide" ? selections.length !== 1 || selections[0] !== work.events[result.seq - 3] ||
      selections[0]?.attemptId !== work.attemptId || selections[0].summary !== choiceSummary(choice) : selections.length !== 0) return false;
  const expected = next.kind === "finish" ? next.outcome : decide(work, choice);
  // 결과 전에는 추가 표시 지시가 없고, 이후에는 직전 표시와 다른 형식만 선택할 수 있다.
  if (work.events.slice(0, result.seq).some(e => e.summary.startsWith("추가 지시"))) return false;
  let format: RoomTask["format"];
  for (const e of work.events.slice(result.seq)) {
    format = format === "summary" ? "detail" : "summary";
    if (e.source !== "user" || e.kind !== "decision" || e.attemptId !== work.attemptId ||
        e.summary !== formatSummary(format)) return false;
  }
  return decision?.source === "system" && decision.kind === "decision" && decision.attemptId === work.attemptId &&
    decision.summary === expected.verification && result.summary === resultSummary(expected) &&
    work.format === format &&
    isDeepStrictEqual(work.result, expected.result) && isDeepStrictEqual(work.notice, expected.notice) &&
    isDeepStrictEqual(work.comparison, expected.comparison) &&
    work.verification === expected.verification;
}

// 처리 가능한 현행 스냅숏에 임의의 프로필·과거 승인·실행 옵션을 덧붙여도 복원하지 않는다.
const mockFields = new Set<string>([
  "taskId", "attemptId", "requestId", "revision", "maxAttempts", "attempts", "task", "subject", "reason",
  "calls", "rounds", "turns", "pending", "question", "notice", "comparison", "verification", "format", "recovery",
  "scenario", "status", "providers", "events", "result", "error", "automation", "grant", "stopIntent",
] satisfies (keyof RoomTask)[]);
const taskFields = new Set<string>([
  "projectId", "taskId", "mode", "assignment", "workflow", "writer", "reviewer", "request", "maxRounds",
] satisfies (keyof RoomTask["task"])[]);
const attemptFields = new Set<string>([
  "attemptId", "replyTo", "revision", "stepId", "provider", "role", "phase", "round", "status",
] satisfies (keyof RunAttempt)[]);
const eventFields = new Set<string>([
  "taskId", "attemptId", "eventId", "seq", "at", "source", "kind", "summary", "grantId", "stopIntent", "renewal", "tick", "elapsedMs",
] satisfies (keyof RoomTask["events"][number])[]);
const providerFields = new Set<string>([
  "attemptId", "status", "stage", "error",
] satisfies (keyof RoomTask["providers"]["codex"])[]);

// 저장된 승인이나 계획을 실행 권한으로 취급하지 않는다. 그 시점까지 확정된 턴만으로
// 예약 순서와 전달 요약을 다시 계산한다. 첫 두 독립 응답의 도착 순서는 자유롭다.
function validGrant(work: RoomTask) {
  const { grant, events, revision } = work;
  const grants = events.filter(e => e.grantId !== undefined);
  if (!grant) return !Object.hasOwn(work, "grant") && !grants.length && work.stopIntent === undefined &&
    events.every(e => e.stopIntent === undefined && e.renewal === undefined);
  if (!hasRecordedScope(work) || !validRoles(work) || grants.length !== revision || grants[0] !== events[0] ||
      grants[0]?.at !== new Date(grant.issued).toISOString() || grants.at(-1)?.grantId !== grantId(work, grant)) return false;
  let expired: string | undefined;
  approvalTimeline(work);
  const starts = new Map<string, RoomTask["events"][number]>();
  for (const event of events) {
    const time = Date.parse(event.at);
    if (!Number.isSafeInteger(time) || new Date(time).toISOString() !== event.at) return false;
    // 정지·재승인 소비량과 마지막 판단·검산 순서는 실시간과 동일한 시간축으로 위에서 검사했다.
    const { tick } = event;
    const provider = event.source === "codex" || event.source === "claude";
    if (provider) {
      if (event.kind === "status") starts.set(event.attemptId, event);
      else if (work.scenario !== "auth") {
        const start = starts.get(event.attemptId);
        if (!start || !validResponseTime(work, start, time, tick)) return false;
      } else if (tick !== undefined) return false;
    }
    if (event.renewal !== undefined) {
      if (event.kind !== "status" || event.stopIntent || event.grantId) return false;
      if (event.renewal === "expired") {
        if (expired || event.source !== "system" || event.summary !== approvalEnded) return false;
        expired = event.eventId;
      } else {
        if (!expired || expired !== event.renewal || event.source !== "user" ||
            (tick === undefined && grant.issuedTick !== undefined) ||
            event.summary !== (tick === undefined ? priorRenewal : approvalRenewed)) return false;
        expired = undefined;
      }
    } else if (event.summary === approvalEnded || event.summary === approvalRenewed || event.summary === priorRenewal ||
        (expired && (event.source !== "system" && !event.stopIntent))) return false;
  }
  if (expired && !["paused", "failed", "cancelled"].includes(work.status)) return false;
  if (revision === 1) return true;
  const prior = { ...grant, revision: 1, writer: grant.reviewer, reviewer: grant.writer };
  return revision === 2 && work.scenario === "permission" && grants[0].grantId === grantId(work, prior) &&
    grants[1]?.source === "user" && grants[1].kind === "decision" && grants[1].summary === work.reason;
}

function validStop(work: RoomTask) {
  if (!work.grant) return true;
  const { status, error, stopIntent: intent } = work;
  const last = work.events.at(-1)!;
  const interrupted = work.events.filter(e => e.stopIntent !== undefined);
  const active = status === "stopping" || status === "uncertain" || status === "cancelled";
  if (active !== !!intent || work.events.some(e => !e.stopIntent && (e.summary.endsWith("모의 실행기 종료 확인 중입니다.") ||
      e.summary.endsWith(unconfirmed) || e.summary.endsWith(" · 양쪽 중단")))) return false;
  for (const e of interrupted) {
    if (!["pause", "cancel", "risk"].includes(e.stopIntent!)) return false;
    if (e === last) continue;
    if (e.source !== "system" || e.kind !== "status") return false;
    if (e.stopIntent === "risk") {
      if (intent !== "risk" || e.seq + 1 !== last.seq) return false;
    } else {
      if (e.summary !== stoppingSummary(e.stopIntent!)) return false;
      if (e.stopIntent === "cancel" && !["risk", "cancel"].includes(work.events[e.seq]?.stopIntent ?? "")) return false;
    }
  }
  if (!intent) return (status === "failed" || error === undefined) &&
    !work.events.some(e => e.source === "system" && e.kind === "error" && status !== "failed");
  if (last.stopIntent !== intent || last.attemptId !== work.attemptId || !text(last.summary)) return false;
  if (intent === "risk") {
    const message = status === "uncertain" ? error?.slice(0, -(" · " + unconfirmed).length) : error;
    // 기존 대역의 단일 표기만 호환한다. 오류와 사건을 함께 바꿔도 임의 문구는 복원하지 않는다.
    if (!message || (message !== "모의 자격 상실" && !knownRisk(message))) return false;
  }
  const risk = interrupted.find(e => e.stopIntent === "risk");
  if (risk && intent !== "risk") return false;
  if (status === "stopping") {
    return last.source === "system" && last.kind === "status" && (intent === "risk" ? text(error) : error === undefined) &&
      last.summary === stoppingSummary(intent, error);
  }
  const prior = work.events.at(-2);
  if (status === "uncertain") {
    if (!text(error) || last.source !== "system" || last.kind !== "error" || last.summary !== error ||
        !work.attempts.some(a => a.status === "uncertain") || prior?.stopIntent !== intent) return false;
    if (intent !== "risk") return error === unconfirmed && prior.summary === stoppingSummary(intent);
    const reason = error.slice(0, -(" · " + unconfirmed).length);
    return text(reason) && error === reason + " · " + unconfirmed && prior.summary === stoppingSummary(intent, reason);
  }
  if (intent === "cancel") return last.source === "user" && last.kind === "status" && error === undefined &&
    (last.summary === cancelled || (prior?.source === "system" && prior.attemptId === last.attemptId &&
      (prior.kind === "approval" && last.summary === declined || prior.kind === "decision" && last.summary === deferred)));
  return intent === "risk" && text(error) && last.source === "system" && last.kind === "error" &&
    last.summary === error && (risk === last || (risk === prior && prior?.summary === stoppingSummary(intent, error)));
}

// 일시정지는 마지막 화면 단계를 유지한다. 미실행·중단·재시도 직후에도
// 저장된 표시를 근거로 삼지 않고 예약과 사용자 제어 사건에서 다시 계산한다.
function idleDisplay(work: RoomTask, provider: RunAttempt["provider"], latest?: RunAttempt) {
  let stage = "자료 확인 중";
  let retry = false;
  for (const e of work.events) {
    if (e.source === provider && e.kind === "status" && latest?.attemptId === e.attemptId) {
      stage = reservationStage(latest);
      retry = false;
    } else if (e.source === "system") {
      if (e.kind === "approval") stage = "승인 대기";
      if (e.kind === "decision" && work.events[e.seq]?.kind !== "result") {
        stage = "사용자 판단 대기";
      }
    } else if (e.source === "user") {
      if (e.kind === "approval" || (e.kind === "decision" && e.grantId) || e.summary === resumeMessage) {
        stage = "자료 확인 중";
      } else if (e.summary === retryMessage(provider)) {
        stage = "검토 재시도 중";
        retry = true;
      }
    }
  }
  return { stage, retry };
}

function validLatestResponses(work: RoomTask) {
  const lastFailure = work.events.findLast(e => e.kind === "error");
  if (work.status === "failed" && work.scenario !== "auth" &&
      (!lastFailure || lastFailure.summary !== work.error)) return false;
  if (work.status !== "paused") {
    if ((work.status === "waiting_approval") !== (work.pending === "share") ||
        (work.status === "waiting_decision") !== (work.pending === "decision" || work.pending === "role")) return false;
  }
  for (const provider of ["codex", "claude"] as const) {
    const state = work.providers[provider];
    const latest = work.attempts.findLast(a => a.provider === provider);
    const { stage, retry } = idleDisplay(work, provider, latest);
    // 재시도 접수 직후에만 새 표시 ID가 있고 아직 새 예약이 없다.
    if (state.attemptId === work.attemptId ||
        work.events.some(e => (e.source === "user" || e.source === "system") && e.attemptId === state.attemptId) ||
        work.attempts.some(a => a.attemptId === state.attemptId && a !== latest)) return false;
    if (retry ? latest?.status !== "failed" || state.attemptId === latest.attemptId :
        latest && state.attemptId !== latest.attemptId) return false;
    if (state.error !== undefined) {
      const failure = work.events.findLast(e => e.kind === "error" && e.source === provider && e.attemptId === state.attemptId);
      if (work.scenario === "auth") {
        if (provider !== work.task.reviewer || state.error !== authMessage(provider)) return false;
      } else if (failure?.summary !== state.error &&
          !(lastFailure?.source === "system" && state.status === "failed" && state.error === work.error)) return false;
    }
    if (latest?.status === "succeeded") {
      if (state.status !== "completed" || state.attemptId !== latest.attemptId ||
          state.stage !== completedStage(latest) || state.error !== undefined) return false;
    } else if (latest?.status === "reserved") {
      if (state.status !== "running" || state.attemptId !== latest.attemptId ||
          state.stage !== reservationStage(latest) || state.error !== undefined) return false;
    } else if (work.scenario === "auth") {
      if (provider === work.task.writer &&
          (state.status !== "cancelled" || state.stage !== "시작 전 중단" || state.error !== undefined)) return false;
    } else if (work.status === "cancelled") {
      if (state.status !== "cancelled" || state.stage !== (work.stopIntent === "risk" ? "자격 상실 · 중단" : "취소됨")) return false;
    } else if (latest?.status === "uncertain") {
      if (state.status !== "uncertain" || state.stage !== "종료 미확정" ||
          state.attemptId !== latest.attemptId || state.error !== undefined) return false;
    } else if (latest?.status === "failed" && !retry) {
      if (work.status !== "failed" || state.status !== "failed" ||
          state.stage !== failureStage(latest) || state.error !== failureMessage(provider, state.stage)) return false;
    } else if (work.status === "failed") {
      if (lastFailure?.source !== "system" || state.status !== "failed" ||
          state.stage !== "응답 누락" || state.error !== work.error) return false;
    } else {
      const status = work.status === "completed" ? "waiting_decision" : work.status;
      if (!["paused", "running", "waiting_approval", "waiting_decision"].includes(status) ||
          state.status !== status || state.stage !== stage || state.error !== undefined) return false;
    }
  }
  return work.providers.codex.attemptId !== work.providers.claude.attemptId;
}

function validAutomation(work: RoomTask) {
  if (!validGrant(work) || !validStop(work)) return false;
  const first = work.events[0];
  const marker = "모의 자동 조율 · ";
  const marked = first?.summary.startsWith(marker) ?? false;
  if (work.automation === undefined) return !marked && work.scenario !== "expired";
  if (!first || (work.grant && !validLatestResponses(work))) return false;
  if (work.grant && work.scenario !== "permission") {
    const initial = assign({ ...work.task, projectId: project(work.task.projectId),
      requestId: work.requestId, subject: work.subject, scenario: work.scenario });
    if (work.reason !== initial.reason || work.task.writer !== initial.writer) return false;
    if (work.scenario === "approval") {
      if (first.kind !== "approval" || first.source !== "system") return false;
    } else if (work.scenario === "auth") {
      const reviewer = work.task.reviewer;
      const state = work.providers[reviewer];
      if (work.status !== "failed" || work.calls || first.kind !== "error" || first.source !== reviewer ||
          first.attemptId !== state.attemptId || state.status !== "failed" || state.stage !== "인증 필요" ||
          work.error !== authMessage(reviewer) || state.error !== work.error || first.summary !== marker + work.error) return false;
    } else if (first.kind !== "status" || first.source !== "system" ||
        first.summary !== marker + sources[work.subject] + " · " + initial.reason) return false;
  }
  if (work.pending === "share" && (work.scenario !== "approval" || work.question !== consent)) return false;
  const { overlapMs, intervals } = work.automation;
  if (!marked || !isDeepStrictEqual(work.automation, { version: 1, ...(overlapMs !== undefined && { overlapMs }),
        ...(intervals !== undefined && { intervals }) }) ||
      (intervals !== undefined && parallelEvidence(work) === undefined) ||
      (overlapMs !== undefined && (!Number.isFinite(overlapMs) || overlapMs <= 0 || work.calls < 2 ||
        work.attempts.slice(0, 2).some(a => a.phase !== "initial" ||
          (a.status !== "succeeded" && !(work.grant && a.status === "failed"))))) ||
      Object.keys(work.providers).some(k => !providers.has(k)) ||
      Object.values(work.providers).some(p => !text(p.stage) || !text(p.attemptId) ||
        (p.error !== undefined && !text(p.error)) || Object.keys(p).some(k => !providerFields.has(k))) ||
      work.attempts.some(a => Object.keys(a).some(k => !attemptFields.has(k)))) return false;
  const batch: Job[] = [];
  let issued = 0;
  let confirmed = 0;
  const prefix = (): RoomTask => ({
    ...work, calls: issued, attempts: work.attempts.slice(0, issued), turns: work.turns.slice(0, confirmed),
  });
  let controlId = first.attemptId;
  let evidenceSeen = false;
  let objection: string | undefined;
  let question: string | undefined;
  let ticket: string | undefined;
  let approved = work.scenario !== "approval";
  let recovery: string | undefined;
  let rolePending = work.scenario === "permission";
  for (const e of work.events) {
    if (Object.keys(e).some(k => !eventFields.has(k))) return false;
    const control = e.source === "system" || e.source === "user";
    if ((batch.length || objection !== undefined) && (control || e.kind !== "status")) return false;
    // 독립 확인 자료는 최초 두 예약 직후 한 번, 이견은 해당 수정 예약 바로 앞에만 기록한다.
    if (issued === 2 && !evidenceSeen) {
      if (e.source !== "system" || e.kind !== "evidence" || e.attemptId !== controlId ||
          e.summary !== "독립 확인 자료 · " + sources[work.subject]) return false;
      evidenceSeen = true;
      continue;
    }
    if (control && (e.kind === "evidence" || e.kind === "proposal")) return false;
    if (work.grant && e.kind === "artifact") return false;
    if (work.grant && e !== first && e.kind === "error" && !e.stopIntent) {
      if (e.source === "system") {
        const before = prefix();
        const next = plan(before);
        if (e.attemptId !== controlId || next.kind !== "decide" || hasBothProposals(before) ||
            e.summary !== next.reason || work.error !== e.summary) return false;
      } else {
        const attempt = work.attempts.find(a => a.provider === e.source && a.attemptId === e.attemptId);
        if (!attempt || e.summary !== failureMessage(attempt.provider, failureStage(attempt))) return false;
      }
    }
    // 승인·중단 전용 사건은 위에서 검증한다. 나머지 상태 안내는 이 시점의 확정분으로만 재구성한다.
    if (work.grant && control && e.kind === "status" && e !== first && !e.stopIntent && !e.renewal) {
      if (e.source === "user" && e.summary === resumeMessage) {
        if (!recovery || e.attemptId !== controlId || rolePending || question) return false;
        recovery = undefined;
      } else if (e.source === "user" && e.summary === retryMessage(work.task.reviewer)) {
        const previous = work.events[e.seq - 2];
        const failure = previous?.renewal ? work.events[e.seq - 4] : previous;
        if (work.scenario !== "failure" || failure?.kind !== "error" || failure.source !== work.task.reviewer ||
            !prefix().turns.some(t => t.role === "writer" && t.phase === "initial") || recovery) return false;
      } else if (e.source === "system" && e.summary === slotBusyMessage) {
        const previous = work.events[e.seq - 2];
        if (!recovery || e.attemptId !== controlId || previous?.source !== "user" || previous.kind !== "status") return false;
      } else {
        const interrupted = e.source === "system";
        if (interrupted === (e.attemptId === controlId) || (!interrupted && recovery)) return false;
        const before = prefix();
        delete before.pending;
        if (interrupted && work.scenario === "approval") before.pending = "share";
        else if (rolePending || question) before.pending = rolePending ? "role" : "decision";
        const expected = pauseMessage(before, interrupted);
        if (e.summary !== expected.summary) return false;
        recovery = expected.recovery;
      }
    }
    if (control && (e.kind === "decision" || e.kind === "approval")) {
      if (e.source === "user" && e.grantId) rolePending = false;
      recovery = undefined;
    }
    if (control && e.kind === "objection") {
      if (e.source !== "system" || e.attemptId !== controlId || !text(e.summary)) return false;
      objection = e.summary;
      continue;
    }
    if (control && e.kind === "decision" && (issued || work.scenario !== "permission")) {
      if (e.attemptId !== controlId) return false;
      if (e.source === "system" && work.events[e.seq]?.kind !== "result") {
        const before = prefix();
        const next = plan(before);
        if (next.kind !== "decide" || !hasBothProposals(before)) return false;
        question = decisionQuestion(before, next.reason);
        if (e.summary !== question) return false;
      }
      if (e.source === "user" && !e.summary.startsWith("추가 지시") &&
          (!question || !e.summary.startsWith("사용자 선택") || work.events[e.seq - 2]?.summary !== question)) return false;
    }
    if (e.kind === "approval") {
      if (work.scenario !== "approval") return false;
      if (e.source === "system") {
        if (e.summary !== (e === first ? marker : "") + consent) return false;
        ticket = e.attemptId;
        approved = false;
      } else {
        if (e.source !== "user" || e.summary !== sharingApproved || e.attemptId !== ticket || approved) return false;
        approved = true;
      }
    }
    if (control) {
      controlId = e.attemptId;
      continue;
    }
    if (e.kind === "status") {
      if (!approved || recovery) return false;
      if (!batch.length) {
        const before = prefix();
        if (before.attempts.some(a => a.status === "reserved" || a.status === "uncertain") ||
            before.attempts.filter(a => a.status === "succeeded").length !== confirmed) return false;
        const next = plan(before);
        if (next.kind !== "send") return false;
        if (objection !== objectionSummary(before, next.jobs[0]!)) return false;
        objection = undefined;
        batch.push(...next.jobs);
      }
      const job = batch.shift()!;
      const a = work.attempts[issued++];
      if (!a || a.attemptId !== e.attemptId || job.provider !== a.provider || job.role !== a.role ||
          job.phase !== a.phase || job.round !== a.round || job.replyTo !== a.replyTo ||
          e.summary !== reservationSummary(job, issued, work.maxAttempts)) return false;
    } else if (batch.length || (e.kind !== "error" && work.turns[confirmed++]?.attemptId !== e.attemptId)) {
      return false;
    }
  }
  return !batch.length && issued === work.calls && confirmed === work.turns.length &&
    (!work.grant || (work.scenario === "auth" || controlId === work.attemptId) &&
      (work.status === "paused" ? !!recovery && work.recovery === recovery :
        work.recovery === undefined && (!recovery || work.status === "cancelled"))) &&
    evidenceSeen === (issued > 0) && objection === undefined &&
    (work.pending !== "decision" || (!!question && work.question === question)) &&
    (work.status !== "running" || approved && (work.scenario !== "approval" || ticket === work.attemptId));
}

function validMock(work: RoomTask) {
  const { task } = work;
  if (isComparison(work.subject) ? work.legacy || !work.grant || !hasRecordedScope(work) :
      Object.hasOwn(work, "comparison")) return false;
  if (!work.legacy && (Object.keys(work).some(k => !mockFields.has(k)) ||
      Object.keys(task).some(k => !taskFields.has(k)))) return false;
  if (task.mode !== "mock" || work.taskId !== task.taskId || !text(work.attemptId) ||
      typeof task.request !== "string" || task.request.length > 2000 || !statuses.has(work.status) ||
      !(isComparison(work.subject) || ["budget", "budgetB", "notice", "uncertain"].includes(work.subject)) ||
      !["normal", "auth", "failure", "approval", "permission", "conflict", "wrong", "expired"].includes(work.scenario) ||
      !["auto", "manual"].includes(task.assignment) || !workflows.has(task.workflow) ||
      !providers.has(task.writer) || !providers.has(task.reviewer) || task.writer === task.reviewer ||
      (["waiting_approval", "waiting_decision"].includes(work.status) && (!work.pending || !work.question)) ||
      (work.pending !== undefined && !["share", "role", "decision"].includes(work.pending)) ||
      !statuses.has(work.providers.codex.status) || !statuses.has(work.providers.claude.status) ||
      !Number.isInteger(work.calls) || work.calls < 0 || work.calls > callLimit || ![1, 2].includes(task.maxRounds) ||
      !Number.isInteger(work.rounds) || work.rounds < 0 || work.rounds > task.maxRounds ||
      !Array.isArray(work.turns) || work.turns.length > work.calls ||
      work.turns.some(t => !providers.has(t.provider) || !["initial", "challenge", "revision", "recheck"].includes(t.phase) ||
        !Number.isInteger(t.round) || t.round < 0 || t.round > task.maxRounds || !t.answer) ||
      work.events.some(e => e.taskId !== work.taskId || !text(e.attemptId) || !kinds.has(e.kind))) return false;
  if (work.legacy) return work.legacy === true && work.automation === undefined && work.scenario !== "expired" &&
    work.revision === 0 && work.attempts.length === 0 &&
    work.maxAttempts === Math.max(work.calls, attemptLimit(task.workflow, task.maxRounds));
  if (!validAttempts(work) || !validAutomation(work)) return false;

  // 사건 번호만 교체한 늦은 응답도 거절한다. 각 공급사 사건은 예약 1건, 확정·오류 최대 1건이다.
  const issued = new Set<string>();
  const settled = new Set<string>();
  for (const event of work.events) {
    if (event.source === "user" || event.source === "system") continue;
    if (work.scenario === "auth" && !work.calls && event.kind === "error" && work.status === "failed") continue;
    const a = work.attempts.find(a => a.attemptId === event.attemptId);
    if (!a || a.provider !== event.source) return false;
    if (event.kind === "status") {
      if (issued.has(a.attemptId)) return false;
      issued.add(a.attemptId);
    } else {
      if (!issued.has(a.attemptId) || settled.has(a.attemptId)) return false;
      if (event.kind === "error" ? a.status !== "failed" : a.status !== "succeeded" ||
          !work.turns.some(t => t.attemptId === a.attemptId && t.kind === event.kind && t.summary === event.summary)) return false;
      settled.add(a.attemptId);
    }
  }
  const accepted = new Map<string, Turn>();
  const evidence = evidenceFor(work.subject);
  for (const t of work.turns) {
    const a = work.attempts.find(a => a.attemptId === t.attemptId);
    if (!a || !t.attemptId || accepted.has(t.attemptId) || a.status !== "succeeded" || a.provider !== t.provider ||
        a.phase !== t.phase || a.round !== t.round || a.role !== t.role || a.stepId !== t.stepId ||
        t.projectId !== task.projectId || t.taskId !== task.taskId || t.revision !== a.revision ||
        t.replyTo !== a.replyTo) return false;
    const peer = a.replyTo ? excerpt(evidence, accepted.get(a.replyTo)?.answer) : null;
    if (a.replyTo && !peer) return false;
    const job = {
      ...a, projectId: task.projectId, taskId: work.taskId, workflow: task.workflow, evidence, automatic: !!work.automation,
      wrong: work.scenario === "wrong", conflict: work.scenario === "conflict", shared: "", ...(peer && { peer }),
    };
    // 누락을 허용하는 초안도 해당 대역이 발행한 표와 동일해야 한다. 저장한 답을 다시 근거로 삼지 않는다.
    const answer = evidence.type === "comparison"
      ? issuedComparison(evidence, job, peer?.type === "comparison" ? peer : undefined) : t.answer;
    const canonical = publicTurn(job, answer);
    if (!isDeepStrictEqual(canonical, t)) return false;
    accepted.set(t.attemptId, t);
  }
  if (work.rounds !== completedRounds(work) || !validOutcome(work)) return false;
  return work.attempts.every(a => task[a.role] === a.provider && a.revision === work.revision &&
    issued.has(a.attemptId) && ((a.status === "succeeded" || a.status === "failed") === settled.has(a.attemptId)) &&
    a.stepId === `${a.phase}-${a.role}-${a.round}` &&
    (a.status !== "succeeded" || accepted.has(a.attemptId)) &&
    (a.status !== "reserved" || (["running", "stopping"].includes(work.status) &&
      work.providers[a.provider].attemptId === a.attemptId)) &&
    (a.status !== "uncertain" || work.status === "uncertain"));
}

// 행과 스냅숏의 소유권을 모두 검사한다. JSON 오류에 포함될 수 있는 원문은 전달하지 않는다.
export function readWork(row: Row, migrate = false): Work {
  try {
    if (typeof row.snapshot !== "string") throw new Error();
    const raw = JSON.parse(row.snapshot);
    if (!text(raw.taskId) || raw.taskId !== row.task_id || !text(raw.requestId) || raw.requestId !== row.request_id ||
        !Array.isArray(raw.events)) throw new Error();
    const projectId = project(row.project_id);
    let work: Work;
    if ("mode" in raw) {
      work = validatedManual(raw);
      if (migrate || work.projectId !== projectId || !validAttempts(work)) throw new Error();
    } else {
      if (raw.task.projectId !== projectId) throw new Error();
      if (migrate && (raw.revision === undefined || raw.attempts === undefined ||
          raw.task.workflow === "review" || raw.task.workflow === "debate")) {
        if (raw.task.workflow === "review") raw.task.workflow = "cross";
        if (raw.task.workflow === "debate") raw.task.workflow = "consensus";
        // 과거 시도 ID·승인·재검토를 만들어 내지 않는다. 0은 버전 미상의 읽기 전용 기록이다.
        raw.legacy = true;
        delete raw.automation;
        raw.revision = 0;
        raw.attempts = [];
        raw.maxAttempts = Math.max(raw.calls, attemptLimit(raw.task.workflow, raw.task.maxRounds));
      }
      if (!validMock(raw)) throw new Error();
      work = raw;
    }
    if (work.events.some((e, i) => e.seq !== i + 1 || !text(e.eventId) || !text(e.at) ||
        !["codex", "claude", "user", "system"].includes(e.source) || typeof e.summary !== "string")) throw new Error();
    return work;
  } catch {
    throw new Error("작업 기록의 형식 또는 소유권을 확인할 수 없습니다.");
  }
}

// 알려지지 않은 과거 실행 모드·협업 방식은 실행기와 화면에서 모두 분리한다.
// JSON 손상, 행 소유권 또는 사건 색인 불일치는 격리로 감추지 않고 이관을 취소한다.
export function unknownLegacy(row: Row) {
  try {
    const value = JSON.parse(String(row.snapshot));
    return value.taskId === row.task_id && value.task.taskId === row.task_id &&
      value.requestId === row.request_id && value.task.projectId === project(row.project_id) &&
      (value.task.mode !== "mock" ||
        (!workflows.has(value.task.workflow) && !["review", "debate"].includes(value.task.workflow)));
  } catch {
    return false;
  }
}

function retained(before: Work, next: Work) {
  if (before.requestId !== next.requestId || before.subject !== next.subject ||
      before.maxAttempts !== next.maxAttempts || before.revision > next.revision ||
      !isDeepStrictEqual(before.events, next.events.slice(0, before.events.length))) return false;
  if ("mode" in before) {
    return "mode" in next && before.projectId === next.projectId &&
      before.workflow === next.workflow && before.maxRounds === next.maxRounds &&
      ((before.revision < next.revision && !before.used && (before.status === "paused" || before.pending === "role")) ||
        (before.assignment === next.assignment && before.writer === next.writer &&
          isDeepStrictEqual(before.aliases, next.aliases)));
  }
  if ("mode" in next || before.legacy || before.scenario !== next.scenario ||
      next.events.slice(before.events.length).some(e =>
        (e.source === "system" || e.source === "user") && e.attemptId !== next.attemptId) ||
      next.rounds < before.rounds || !isDeepStrictEqual(before.turns, next.turns.slice(0, before.turns.length))) return false;
  if (!before.grant && (next.grant || before.calls !== next.calls ||
      !["paused", "cancelled", "completed", "uncertain"].includes(next.status) ||
      (next.status === "completed" && before.status !== "completed"))) return false;
  const grant = before.revision === next.revision || !before.grant ? before.grant :
    { ...before.grant, revision: next.revision, writer: before.task.reviewer, reviewer: before.task.writer };
  if (!isDeepStrictEqual(grant, next.grant)) return false;
  // 최초 두 구간이 끝났을 때만 측정값을 추가한다. 한쪽의 단독 실패와 업무 성공 판정은 별개다.
  if (!isDeepStrictEqual(before.automation, next.automation) &&
      (!before.automation || before.automation.overlapMs !== undefined || before.automation.intervals !== undefined ||
        next.automation?.intervals === undefined ||
        before.calls !== 2 || next.calls !== 2 || before.status !== "running" ||
        next.status !== (next.attempts.some(a => a.status === "failed") ? "failed" : "running") ||
        !before.attempts.some(a => a.status === "reserved") ||
        next.attempts.some(a => a.status !== "succeeded" && a.status !== "failed"))) return false;
  if (before.revision === next.revision) return isDeepStrictEqual(before.task, next.task);
  return before.pending === "role" && !before.calls && next.revision === before.revision + 1 &&
    isDeepStrictEqual({ ...before.task, writer: before.task.reviewer, reviewer: before.task.writer }, next.task);
}

// 소비한 시도와 확정 사건은 덧붙이기만 한다. 재시도·재개로 이전 시도 ID를 다시 열 수 없다.
export function verifyUpdate(before: Work, next: Work) {
  if (!retained(before, next)) throw new Error("기존 작업의 소유권이나 사건 이력을 바꿀 수 없습니다.");
  if (before.events.length === next.events.length) {
    if (isDeepStrictEqual(before, next)) return;
    throw new Error("사건 기록 없이 작업 상태를 변경할 수 없습니다.");
  }
  if (["completed", "cancelled", "uncertain"].includes(before.status)) {
    if (!("mode" in before) && !("mode" in next) && before.status === "completed" &&
        (next.format === "summary" || next.format === "detail") &&
        (before.format ?? "detail") !== next.format && next.events.length === before.events.length + 1) {
      const event = next.events.at(-1)!;
      if (event.source === "user" && event.kind === "decision" && event.attemptId === before.attemptId &&
          isDeepStrictEqual({ ...before, format: next.format, events: next.events }, next)) return;
    }
    throw new Error("종료 또는 미확정 상태의 기록입니다.");
  }
  if (before.status === "stopping" && !["paused", "cancelled", "uncertain", "stopping"].includes(next.status)) {
    throw new Error("중단 처리 중에는 실행할 수 없습니다.");
  }
  if (!("mode" in before) && !("mode" in next) && before.status === "stopping" && before.stopIntent === "cancel" &&
      next.stopIntent !== "cancel" && next.stopIntent !== "risk") throw new Error("사용자 취소 요청은 철회할 수 없습니다.");
  if (!("mode" in before) && before.automation && before.status === "stopping" && before.error) {
    const last = "mode" in next ? undefined : next.events.at(-1);
    if ("mode" in next || !["cancelled", "uncertain"].includes(next.status) ||
        !next.error?.startsWith(before.error) || last?.source !== "system" ||
        last.kind !== "error" || last.summary !== next.error) {
      throw new Error("자격 상실에 따른 중단 사유를 지우거나 일시정지로 바꿀 수 없습니다.");
    }
  }
  for (const [index, old] of before.attempts.entries()) {
    const a = next.attempts[index];
    if (!a || !isDeepStrictEqual({ ...a, status: old.status }, old) ||
        (a.status !== old.status && (old.status !== "reserved" ||
          (["stopping", "paused"].includes(before.status) && a.status === "succeeded")))) {
      throw new Error("저장된 시도와 일치하지 않습니다.");
    }
  }
  const fresh = next.attempts.slice(before.attempts.length);
  if (!fresh.length) return;
  const events = next.events.slice(before.events.length);
  if (before.revision !== next.revision ||
      fresh.some(a => a.status !== "reserved" || (!("mode" in next) && a.revision !== next.revision) ||
        !events.some(e => e.attemptId === a.attemptId))) {
    throw new Error("예약 시도와 사건이 일치하지 않습니다.");
  }
  if ("mode" in before) {
    if (!["waiting_handoff", "waiting_approval"].includes(before.status) || fresh.length !== 1) {
      throw new Error("이 단계에서는 인계문을 발행할 수 없습니다.");
    }
  } else {
    if (before.status !== "running" || next.status !== "running" || before.pending ||
        before.attempts.some(a => a.status === "reserved" || a.status === "uncertain")) {
      throw new Error("현재 상태에서 예약할 수 없습니다.");
    }
    const expected = plan(before);
    if (expected.kind !== "send" || expected.jobs.length !== fresh.length ||
        expected.jobs.some((job, i) => job.provider !== fresh[i]?.provider ||
          job.phase !== fresh[i]?.phase || job.role !== fresh[i]?.role || job.round !== fresh[i]?.round ||
          job.replyTo !== fresh[i]?.replyTo)) {
      throw new Error("예약 시도가 현재 협업 단계와 일치하지 않습니다.");
    }
  }
}
