import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { won } from "./budget.ts";
import { comparisonSource, describeComparison, isComparison } from "./comparison.ts";
import {
  assign, attemptLimit, canRetryReview, decide, evidenceFor, excerpt, hasBothProposals, plan, publicTurn, replyTarget, same, sameExchange,
  decisionQuestion, objectionSummary, reservationStage, reservationSummary, sources,
  hasRecordedScope, hasScope, remainingMs, validSharing, type Outcome, type Job, type Turn,
} from "./collaboration.ts";
import type { Provider, WorkEvent } from "./contracts.ts";
import type { Choice, CreateInput, Grant, Project, ProviderState, RoomTask, RunAttempt, StopIntent } from "./room.ts";

const names = { codex: "GPT", claude: "Claude" };
export const consent = "초안과 검토 요약을 공동조율에 표시하려면 이 작업의 승인이 필요합니다.";
export const sharingApproved = "이번 작업의 초안과 검토 요약만 공동조율에 표시하도록 승인했습니다.";
export const slotBusyMessage = "다른 작업에서 같은 제공자를 사용 중입니다. 예약하지 않았습니다. 종료 후 재개하세요.";
export const resumeMessage = "저장된 응답을 유지하고 남은 단계만 재개합니다.";
const other = (provider: Provider) => provider === "codex" ? "claude" : "codex";

export function failureMessage(provider: Provider, stage: string) {
  return names[provider] + " " + stage + ". 완료한 응답을 보존했습니다. 최종 검증은 미완료입니다.";
}

export function failureStage(attempt: Pick<RunAttempt, "role" | "phase">) {
  return attempt.phase === "revision" ? "수정 실패" : attempt.phase === "recheck" ? "재검토 실패"
    : attempt.role === "writer" ? "초안 작성 실패" : "검토 실패";
}

export function authMessage(reviewer: Provider) {
  return names[reviewer] + " 인증이 필요해 작업을 시작하지 않았습니다. 모의 상황이며 로그인은 실행하지 않습니다.";
}

export function retryMessage(reviewer: Provider) {
  return "완료한 초안을 유지하고 " + names[reviewer] + " 검토만 재시도합니다.";
}

export function completedStage(turn: Pick<Turn, "phase" | "role">) {
  return turn.phase === "revision" ? "수정 완료" : turn.phase === "recheck" ? "재검토 완료"
    : turn.role === "writer" ? "초안 작성 완료" : "검토 완료";
}

// 로컬 일관성 검사 전용이다. 이 지문 자체에는 실행 권한이 없다.
export function grantId(work: RoomTask, grant: Grant) {
  const inputs = isComparison(work.subject) ? [comparisonSource(work.subject)] : [];
  return createHash("sha256").update(JSON.stringify([work.requestId, work.scenario, work.task.request, grant, ...inputs])).digest("hex");
}

// 예약과 그에 대응하는 확정·실패는 같은 프로세스에서만 생성된다.
// 재시작으로 원점이 바뀌는 단조 시각은 복구 전후에 걸쳐 비교하지 않는다.
export function validResponseTime(work: RoomTask, reservation: RoomTask["events"][number],
  at: number, tick: number | undefined) {
  const issued = Date.parse(reservation.at);
  const left = (time: number) => Math.min(remainingMs(work, "codex", time), remainingMs(work, "claude", time));
  if (reservation.kind !== "status" || !(at >= issued) || left(at) <= 0) return false;
  if (reservation.tick === undefined || tick === undefined) return reservation.tick === tick;
  return Number.isFinite(reservation.tick) && Number.isFinite(tick) && reservation.tick >= 0 &&
    tick >= reservation.tick && tick <= Number.MAX_SAFE_INTEGER && tick - reservation.tick < left(issued);
}

export class ResponseClockError extends Error {
  readonly reversed: boolean;
  constructor(reversed: boolean) {
    super(reversed ? "승인 이후 시각 역전을 감지했습니다." : "응답 시각과 양방향 승인 기한을 확인하세요.");
    this.reversed = reversed;
  }
}

// 실시간 자격 판정의 마지막 표본도 사건 확정 시점까지 유효하다. 복원 시에는
// 다른 프로세스의 단조 시각을 직접 비교하지 않고 기한에서 소비한 시간만 이어 받는다.
export type ApprovalClock = (at: number, tick: number, minimum?: number) => number;
type Stamp = "provider" | "renew" | "pause" | "recover" | "final" | "control" | "stop";
const paused = "다음 단계 진행을 일시정지했습니다.";
const recovered = "작업이 중단되어 자동 실행을 멈췄습니다.";

function stamp(e: Pick<WorkEvent, "source" | "kind" | "summary" | "renewal" | "stopIntent">): Stamp {
  if (e.source === "codex" || e.source === "claude") return "provider";
  // 재개 가능한 일시정지 요청은 시각 역전 중단 기록의 예외를 적용하지 않는다.
  if (e.stopIntent === "pause" && e.kind === "status") return "control";
  if (e.stopIntent) return "stop";
  if (e.renewal !== undefined && e.renewal !== "expired") return "renew";
  if (e.kind === "status" && e.summary.startsWith(paused)) return "pause";
  if (e.kind === "status" && e.summary.startsWith(recovered)) return "recover";
  if (e.kind === "result" || e.kind === "decision" && !e.summary.startsWith("추가 지시")) return "final";
  return "control";
}

function checkpoint(kind: Stamp) {
  return kind === "renew" || kind === "pause" || kind === "recover";
}

export function approvalTimeline(work: RoomTask) {
  const issued = work.grant!.issued;
  const limit = Math.min(remainingMs(work, "codex", issued), remainingMs(work, "claude", issued));
  let wall = issued;
  let elapsed = 0;
  let sampledAt = issued;
  let prior = work.grant!.issuedTick;
  let timed = prior !== undefined && work.scenario !== "auth";

  function advance(at: number, tick: number | undefined, kind: Stamp, observed = 0, clock?: ApprovalClock) {
    // 시각 역전으로 중단된 경우 그 중단 자체는 반드시 기록한다.
    if (!Number.isSafeInteger(at) || kind !== "stop" && at < wall) throw new ResponseClockError(true);
    wall = Math.max(wall, at);
    if (kind === "stop" || kind === "control") return elapsed;
    if (kind === "renew" || kind === "recover") {
      elapsed += at - sampledAt;
      prior = undefined;
    }
    if (tick !== undefined) {
      if (!Number.isFinite(tick) || tick < (prior ?? 0) || tick > Number.MAX_SAFE_INTEGER) throw new ResponseClockError(true);
      if (prior !== undefined) elapsed += tick - prior;
      timed = true;
      prior = tick;
    } else if (kind === "provider" && timed) throw new ResponseClockError(true);
    if (tick !== undefined || checkpoint(kind)) {
      sampledAt = at;
      elapsed = Math.max(elapsed, wall - issued, observed);
      // 재승인까지의 UTC 간격이 단조 대기보다 긴 경우 실행 직전 검사에도 그 하한을 넘긴다.
      if (clock && tick !== undefined) elapsed = clock(at, tick, elapsed);
    }
    const spent = Math.max(elapsed, wall - issued, observed);
    if (kind !== "pause" && kind !== "recover" && spent >= limit) throw new ResponseClockError(false);
    return spent;
  }

  for (const e of work.events) {
    const kind = stamp(e);
    const hasCheckpoint = checkpoint(kind) && work.grant!.clockVersion === 2;
    if (hasCheckpoint !== (e.elapsedMs !== undefined) || hasCheckpoint &&
        (!Number.isFinite(e.elapsedMs) || e.elapsedMs! < 0 || e.elapsedMs! > Number.MAX_SAFE_INTEGER || e.tick === undefined) ||
        !hasCheckpoint && kind !== "provider" && kind !== "renew" && e.tick !== undefined) {
      throw new ResponseClockError(true);
    }
    const used = advance(Date.parse(e.at), e.tick, kind, e.elapsedMs);
    if (hasCheckpoint && used !== e.elapsedMs) throw new ResponseClockError(true);
  }
  return { wall, sampledAt, elapsed, advance };
}

function checkTime(work: RoomTask, at: number, tick: number, clock?: ApprovalClock, kind: Stamp = "provider") {
  if (!work.grant) throw new ResponseClockError(false);
  return approvalTimeline(work).advance(at, tick, kind, 0, clock);
}

export function record(work: RoomTask, source: WorkEvent["source"], kind: WorkEvent["kind"], summary: string,
  bind = work.events.length === 0, renewal?: string, clock?: ApprovalClock) {
  if (work.automation && work.events.length === 0) summary = "모의 자동 조율 · " + summary;
  const attemptId = source === "system" || source === "user"
    ? work.attemptId : work.providers[source].attemptId;
  const timed = work.grant && (source === "codex" || source === "claude") &&
    work.attempts.some(a => a.attemptId === attemptId);
  const at = !work.events.length && work.grant ? work.grant.issued : Date.now();
  const event = { source, kind, summary, ...(renewal && { renewal }), ...(work.stopIntent && { stopIntent: work.stopIntent }) };
  const mode = stamp(event);
  const saveElapsed = work.grant?.clockVersion === 2 && checkpoint(mode);
  const tick = timed || mode === "renew" || saveElapsed ? performance.now() : undefined;
  const elapsed = tick === undefined ? undefined : checkTime(work, at, tick, clock, mode);
  if (mode === "final" && work.grant && work.events.length) {
    approvalTimeline(work).advance(at, undefined, mode, clock?.(at, performance.now()));
  }
  if (mode === "control" && clock) clock(at, performance.now());
  if (timed && kind !== "status") {
    const reservation = work.events.findLast(e => e.source === source && e.attemptId === attemptId);
    if (!reservation || !validResponseTime(work, reservation, at, tick)) {
      throw new ResponseClockError(false);
    }
  }
  work.events = [...work.events, {
    taskId: work.taskId, attemptId, eventId: randomUUID(), seq: work.events.length + 1,
    at: new Date(at).toISOString(), ...event,
    ...(tick !== undefined && { tick }),
    ...(saveElapsed && elapsed !== undefined && { elapsedMs: elapsed }),
    ...(bind && work.grant && { grantId: grantId(work, work.grant) }),
  }];
}

function providerState(stage: string): ProviderState {
  return { attemptId: randomUUID(), status: "running", stage };
}

function waitFor(work: RoomTask, kind: NonNullable<RoomTask["pending"]>, question: string, clock?: ApprovalClock) {
  work.status = kind === "share" ? "waiting_approval" : "waiting_decision";
  work.pending = kind;
  work.question = question;
  for (const provider of Object.values(work.providers)) {
    if (provider.status !== "completed") {
      provider.status = work.status;
      provider.stage = kind === "share" ? "승인 대기" : "사용자 판단 대기";
    }
  }
  record(work, "system", kind === "share" ? "approval" : "decision", question, undefined, undefined, clock);
}

function clearPending(work: RoomTask) {
  delete work.pending;
  delete work.question;
  delete work.recovery;
}

export function begin(input: CreateInput, projectId: Project): RoomTask {
  if (isComparison(input.subject) ? input.document !== comparisonSource(input.subject).binding :
      Object.hasOwn(input, "document")) throw new Error("승인한 문서 판본과 비교 범위를 확인하세요.");
  const maxRounds = input.maxRounds === undefined ? 2 : input.maxRounds;
  const maxAttempts = attemptLimit(input.workflow, maxRounds);
  const selection = assign(input);
  const taskId = randomUUID();
  const writer = selection.writer;
  const reviewer = other(writer);
  if (input.workflow === "parallel" ? Object.hasOwn(input, "sharing") : !validSharing(input.sharing, input.subject ?? "budget")) {
    throw new Error("양방향 공유 승인과 필드·기한을 확인하세요.");
  }
  const work: RoomTask = {
    automation: { version: 1 },
    requestId: input.requestId, taskId, attemptId: randomUUID(), status: "running", events: [],
    reason: selection.reason, subject: input.subject ?? "budget", scenario: input.scenario,
    revision: 1, maxAttempts, attempts: [], calls: 0, rounds: 0, turns: [],
    task: {
      taskId, projectId, mode: "mock", assignment: input.assignment, workflow: input.workflow,
      writer, reviewer, request: input.request, maxRounds,
    },
    providers: { codex: providerState("자료 확인 중"), claude: providerState("자료 확인 중") },
  };
  work.grant = {
    issued: Date.now(), issuedTick: performance.now(), clockVersion: 2, projectId, taskId, revision: work.revision, subject: work.subject,
    writer, reviewer, workflow: input.workflow, assignment: input.assignment, maxAttempts,
    ...(input.document && { document: input.document }),
    ...(input.sharing && { directions: structuredClone(input.sharing) }),
  };
  if (selection.blocked) {
    waitFor(work, "role", selection.reason);
  } else if (input.scenario === "auth") {
    work.status = "failed";
    work.error = authMessage(reviewer);
    Object.assign(work.providers[reviewer], { status: "failed", stage: "인증 필요", error: work.error });
    Object.assign(work.providers[writer], { status: "cancelled", stage: "시작 전 중단" });
    record(work, reviewer, "error", work.error);
  } else if (input.scenario === "approval") {
    waitFor(work, "share", consent);
  } else {
    record(work, "system", "status", sources[work.subject] + " · " + work.reason);
  }
  return work;
}

function interruptPending(work: RoomTask) {
  for (const attempt of work.attempts) {
    if (attempt.status === "reserved") attempt.status = "interrupted";
  }
}

export const cancelled = "모의 작업을 취소했습니다. 이전 응답은 보존됩니다.";
export const declined = "공동조율 표시를 거절해 추가 실행을 취소했습니다.";
export const deferred = "사용자가 결정을 보류하고 작업을 취소했습니다.";
export const clockRisk = "공통 승인 시각 이상 · 양쪽 중단";
export const lostExecution = "실행 중 종료 확인 불가 · 양쪽 중단";
export const risks = {
  auth: "인증 필요", quotaWarning: "한도 경고",
  expired: "인증 만료", identity: "신원 변경", isolation: "격리 이상", quota: "한도 소진",
  cost: "비용 차단 미확인", approval: "승인 범위 변경", deadline: "유효 시간 또는 승인 범위 이탈",
  protocol: "응답 또는 종료 사건 검증 실패", tool: "도구 개입 · 격리 이상",
} as const;
export type RiskDetail = typeof risks[keyof typeof risks];
export function riskMessage(provider: Provider | "clock", detail: RiskDetail) {
  return provider === "clock" ? clockRisk : names[provider] + " 모의 자격 상실 · " + detail + " · 양쪽 중단";
}
const riskMessages = new Set([clockRisk, lostExecution, ...Object.values(risks).flatMap(detail =>
  [riskMessage("codex", detail), riskMessage("claude", detail)])]);
export function knownRisk(message: string) { return riskMessages.has(message); }
export const approvalEnded = "복구 후 기존 전달 승인 만료 · 자동 재전송 차단";
export const priorRenewal = "복구 후 전달 범위 재승인 · 기존 필드와 최초 기한 유지";
export const approvalRenewed = priorRenewal + " · 경과 시간 합산";

// SQLite에는 만료와 사용자 확인의 연결만 보존한다. 창의 일회용 확인값은 기록하지 않는다.
export function expiredApproval(work: RoomTask) {
  const last = work.events.findLast(e => e.renewal !== undefined);
  return last?.renewal === "expired" ? last.eventId : undefined;
}

export function expireApproval(work: RoomTask, clock?: ApprovalClock) {
  if (!hasScope(work) || work.pending === "decision" ||
      (work.status !== "paused" && !canRetryReview(work)) || expiredApproval(work)) return false;
  record(work, "system", "status", approvalEnded, false, "expired", clock);
  return true;
}

function verifyRenewal(work: RoomTask, confirmation?: string, clock?: ApprovalClock) {
  if (expiredApproval(work) !== confirmation) throw new Error("전달 범위 재승인이 필요합니다.");
  if (!confirmation) return;
  checkTime(work, Date.now(), performance.now(), clock, "renew");
}
export const unconfirmed = "모의 실행기 종료 미확정 · 후속 실행이 차단되었습니다.";
export function stoppingSummary(intent: StopIntent, reason?: string) {
  const label = intent === "risk" ? reason : intent === "cancel" ? "사용자 취소" : "사용자 일시정지";
  return label + " · 예약을 중지했습니다. 모의 실행기 종료 확인 중입니다.";
}

export function startStopping(work: RoomTask, intent: StopIntent, clock?: ApprovalClock) {
  if (work.stopIntent === "risk" || (intent === "risk" && !work.error)) throw new Error("중단 사유를 확인하세요.");
  work.status = "stopping";
  work.stopIntent = intent;
  record(work, "system", "status", stoppingSummary(intent, work.error), false, undefined, clock);
}

export function markUncertain(work: RoomTask) {
  if (work.status !== "stopping" || !work.stopIntent) throw new Error("중단 요청이 없습니다.");
  work.status = "uncertain";
  work.error = (work.stopIntent === "risk" ? work.error + " · " : "") + unconfirmed;
  for (const attempt of work.attempts) if (attempt.status === "reserved") {
    attempt.status = "uncertain";
    Object.assign(work.providers[attempt.provider], { status: "uncertain", stage: "종료 미확정" });
  }
  record(work, "system", "error", work.error);
}

export function stop(work: RoomTask, reason: string, source: "user" | "system" = "user") {
  interruptPending(work);
  clearPending(work);
  work.status = "cancelled";
  if (work.grant) work.stopIntent = source === "system" ? "risk" : "cancel";
  for (const state of Object.values(work.providers)) {
    if (state.status !== "completed") {
      state.status = "cancelled";
      state.stage = source === "system" ? "자격 상실 · 중단" : "취소됨";
    }
  }
  if (source === "system") work.error = reason;
  const summary = source === "system" || reason === declined || reason === deferred ? reason : cancelled;
  record(work, source, source === "system" ? "error" : "status", summary);
}

export function pauseWork(work: RoomTask, interrupted: boolean, clock?: ApprovalClock) {
  // 정리 확인 중 종료된 자격 중단은 재개 가능한 사용자 일시정지와 구분한다.
  if (work.status === "stopping") {
    if (work.stopIntent === "risk" || work.error) {
      if (!work.error) throw new Error("자격 상실 사유가 없습니다.");
      return stop(work, work.error, "system");
    }
    if (work.stopIntent === "cancel") return stop(work, cancelled);
  }
  delete work.stopIntent;
  interruptPending(work);
  if (interrupted) {
    // IPC의 시도 키와 승인 유효 범위를 함께 교체한다. 이미 수신한 응답은 유지한다.
    work.attemptId = randomUUID();
    if (work.scenario === "approval") {
      work.pending = "share";
      work.question = consent;
    }
  }
  work.status = "paused";
  for (const state of Object.values(work.providers)) {
    if (state.status !== "completed") state.status = "paused";
  }
  const pause = pauseMessage(work, interrupted);
  work.recovery = pause.recovery;
  record(work, interrupted ? "system" : "user", "status", pause.summary, false, undefined, clock);
  if (interrupted) expireApproval(work, clock);
}

// 저장 시점과 복원 시점 모두 그때까지 확정된 응답과 대기 사유만으로 재개 안내를 계산한다.
export function pauseMessage(work: RoomTask, interrupted: boolean) {
  const message = interrupted ? recovered : paused;
  let recovery: string;
  if (!hasRecordedScope(work) || work.attempts.some(a => a.status === "uncertain")) {
    recovery = "구버전 기록이나 미확정 시도는 재전송할 수 없습니다.";
  } else if (work.pending) {
    recovery = work.pending === "share" ? "이전 승인은 만료됐습니다. 재개 후 다시 승인하세요." : "재개 후 선택 사항을 다시 확인하세요.";
  } else {
    const next = plan(work);
    recovery = next.kind === "send" ? next.jobs.map(job =>
      names[job.provider] + "에게 " + (job.shared || sources[work.subject]) + " 전달 예정").join(" · ")
      : next.kind === "decide" ? next.reason : "추가 요청 없이 검증 단계로 이동합니다.";
  }
  return { recovery, summary: message + " " + recovery };
}

function continueWork(work: RoomTask) {
  clearPending(work);
  work.status = "running";
  for (const state of Object.values(work.providers)) {
    if (state.status !== "completed") {
      state.status = "running";
      state.stage = "자료 확인 중";
    }
  }
}

function reassigned(writer: Provider) {
  return "작성 권한을 확인한 뒤 사용자가 " + names[writer] + " 작성으로 변경했습니다.";
}

// 대기 필드가 유실되어도 최초 권한 판정은 사라지지 않는다.
export function validRoles(work: RoomTask) {
  if ((work.pending === undefined) !== (work.question === undefined)) return false;
  if (work.scenario !== "permission") return work.pending !== "role";
  const { task, events, revision } = work;
  const writer = revision === 1 ? task.writer : task.reviewer;
  const first = assign({ requestId: work.requestId, subject: work.subject, scenario: work.scenario, writer,
    workflow: task.workflow, assignment: task.assignment, request: task.request });
  if (!first.blocked || first.writer !== writer || events[0]?.source !== "system" ||
      events[0].kind !== "decision" || events[0].summary !== "모의 자동 조율 · " + first.reason) return false;
  const change = events.find(e => e.source === "user" && e.kind === "decision" && e.grantId);
  for (const e of events.slice(1, change ? change.seq - 1 : undefined)) {
    if (e.kind === "decision" && (e.source !== "system" || e.summary !== first.reason)) return false;
    if (e.source !== "system" && e.source !== "user") return false;
  }
  if (revision === 1) {
    if (change || work.calls || work.attempts.length || work.reason !== first.reason) return false;
    if (work.status === "cancelled") return !work.pending;
    return (work.status === "paused" || work.status === "waiting_decision") &&
      work.pending === "role" && work.question === first.reason;
  }
  const prior = change && events[change.seq - 2];
  return revision === 2 && !!change && prior?.kind === "decision" && prior.source === "system" &&
    prior.attemptId !== change.attemptId && work.pending !== "role" && work.reason === reassigned(task.writer) &&
    change.summary === work.reason && !!work.grant && change.grantId === grantId(work, work.grant);
}

export function resumeWork(work: RoomTask, confirmation?: string, clock?: ApprovalClock) {
  if (work.status !== "paused" || !hasScope(work) || !validRoles(work) || work.stopIntent || work.attempts.some(a => a.status === "uncertain")) {
    throw new Error("재개할 수 있는 작업이 아닙니다.");
  }
  verifyRenewal(work, confirmation, clock);
  if (confirmation) record(work, "user", "status", approvalRenewed, false, confirmation, clock);
  if (work.pending && work.question) {
    delete work.recovery;
    return waitFor(work, work.pending, work.question, clock);
  }
  continueWork(work);
  record(work, "user", "status", resumeMessage, false, undefined, clock);
}

export function approveSharing(work: RoomTask, approved: boolean, clock?: ApprovalClock) {
  if (!hasScope(work) || work.status !== "waiting_approval" || work.pending !== "share" || typeof approved !== "boolean") {
    throw new Error("공유 승인이 필요하지 않습니다.");
  }
  if (!approved) return stop(work, declined);
  continueWork(work);
  record(work, "user", "approval", sharingApproved, false, undefined, clock);
}

export function complete(work: RoomTask, outcome: Outcome, clock?: ApprovalClock) {
  if (isComparison(work.subject) || outcome.comparison) {
    const expected = plan(work);
    if (!isComparison(work.subject) || !hasScope(work) || expected.kind !== "finish" ||
        !isDeepStrictEqual(outcome, expected.outcome)) throw new Error("비교 증거가 완료 조건과 일치하지 않습니다.");
  } else if (!outcome.result && !outcome.notice) throw new Error("검증된 결과가 없습니다.");
  clearPending(work);
  Object.assign(work, outcome);
  work.status = "completed";
  record(work, "system", "decision", outcome.verification, false, undefined, clock);
  record(work, "system", "result", resultSummary(outcome), false, undefined, clock);
}

export function resultSummary(outcome: Outcome) {
  if (outcome.comparison) return "문서 비교 · " + describeComparison(outcome.comparison);
  const result = outcome.result;
  return result
    ? "지급 대상 " + result.eligible + "명, 지급 예정액 " + won(result.amount) + ". 실제 지급은 하지 않았습니다."
    : outcome.notice!.title + "\n" + outcome.notice!.body + "\n초안만 작성하고 발송하지 않았습니다.";
}

export function choiceSummary(choice: "verified" | "original" | "extension") {
  const label = { verified: "로컬 검증 결과", original: "모집안 3월 12일", extension: "변경 공지 3월 19일" };
  return "사용자 선택 · " + label[choice];
}

export function choose(work: RoomTask, choice: Choice, clock?: ApprovalClock) {
  if (!hasScope(work) || !validRoles(work) || work.status !== "waiting_decision" || (work.pending !== "role" && work.pending !== "decision")) {
    throw new Error("사용자 판단 단계가 아닙니다.");
  }
  if (choice === "cancel") return stop(work, deferred);
  if (work.pending === "role") {
    if (choice !== "reassign" || work.calls || work.scenario !== "permission") throw new Error("역할 변경만 가능합니다.");
    work.revision++;
    work.attemptId = randomUUID();
    work.task = { ...work.task, writer: work.task.reviewer, reviewer: work.task.writer };
    work.grant = { ...work.grant!, revision: work.revision, writer: work.task.writer, reviewer: work.task.reviewer };
    work.reason = reassigned(work.task.writer);
    continueWork(work);
    record(work, "user", "decision", work.reason, true, undefined, clock);
    return;
  }
  if (choice === "reassign" || (work.subject === "uncertain" ? choice === "verified" : choice !== "verified")) {
    throw new Error("제시된 선택지를 확인하세요.");
  }
  const outcome = decide(work, choice);
  record(work, "user", "decision", choiceSummary(choice), false, undefined, clock);
  complete(work, outcome, clock);
}

export function retryReview(work: RoomTask, confirmation?: string, clock?: ApprovalClock) {
  if (!canRetryReview(work)) throw new Error("재시도 가능한 검토가 없습니다.");
  verifyRenewal(work, confirmation, clock);
  const { reviewer } = work.task;
  work.status = "running";
  work.attemptId = randomUUID();
  work.providers[reviewer] = providerState("검토 재시도 중");
  if (confirmation) record(work, "user", "status", approvalRenewed, false, confirmation, clock);
  delete work.error;
  record(work, "user", "status", retryMessage(reviewer), false, undefined, clock);
}

function confirmedPeer(work: RoomTask, job: Job, clock?: ApprovalClock) {
  if (job.phase === "initial") {
    if (job.peer || job.replyTo !== undefined) throw new Error("독립 제안에는 상대 의견을 포함할 수 없습니다.");
    return;
  }
  const prior = replyTarget(work, job.phase, job.round);
  const confirmed = prior && work.attempts.find(a => a.attemptId === prior.attemptId);
  if (!prior || !confirmed || confirmed.status !== "succeeded" || confirmed.revision !== work.revision ||
      confirmed.provider !== prior.provider || confirmed.phase !== prior.phase || confirmed.round !== prior.round ||
      prior.revision !== work.revision || prior.projectId !== work.task.projectId || prior.taskId !== work.taskId ||
      job.replyTo !== confirmed.attemptId) throw new Error("직전 단계의 확정된 응답과 연결되지 않았습니다.");
  const peer = excerpt(evidenceFor(work.subject), prior.answer);
  checkTime(work, Date.now(), performance.now(), clock);
  if (prior.provider === job.provider || !work.grant?.directions) {
    throw new Error("이 방향의 공유 승인이 없거나 만료됐습니다.");
  }
  if (!job.peer || !peer || !same(peer, job.peer)) throw new Error("확정된 상대 근거와 일치하지 않습니다.");
  return peer;
}

export function prepare(work: RoomTask, clock?: ApprovalClock): Job[] {
  if (!hasScope(work) || work.stopIntent || expiredApproval(work)) {
    throw new Error("새 승인 범위가 필요합니다.");
  }
  checkTime(work, Date.now(), performance.now(), clock);
  if (work.status !== "running" || !validRoles(work) || work.pending || work.calls !== work.attempts.length ||
      work.attempts.some(a => a.status === "reserved" || a.status === "uncertain")) {
    throw new Error("미결 시도가 없는 진행 중인 작업만 예약할 수 있습니다.");
  }
  const next = plan(work);
  if (next.kind === "finish") {
    complete(work, next.outcome, clock);
    return [];
  }
  if (next.kind === "decide") {
    const question = next.reason;
    if (!hasBothProposals(work)) {
      // 예산이 소진되어 독립 답변을 모두 받지 못했다. 선택으로 확정할 수도 없다.
      work.status = "failed";
      work.error = question;
      for (const state of Object.values(work.providers)) {
        if (state.status !== "completed") Object.assign(state, { status: "failed", stage: "응답 누락", error: question });
      }
      record(work, "system", "error", question, false, undefined, clock);
      return [];
    }
    waitFor(work, "decision", decisionQuestion(work, question), clock);
    return [];
  }
  const limit = work.maxAttempts;
  if (!next.jobs.length || work.calls + next.jobs.length > limit || next.jobs.some(job => job.round > work.task.maxRounds)) {
    throw new Error("작업 요청 상한을 초과합니다.");
  }
  for (const job of next.jobs) {
    confirmedPeer(work, job, clock);
    const provider = work.providers[job.provider];
    const { phase, role, round, replyTo } = job;
    const stepId = `${phase}-${role}-${round}`;
    const attemptId = randomUUID();
    const revision = work.revision;
    if (job.automatic) job.ordinal = work.attempts.length + 1;
    Object.assign(job, { projectId: work.task.projectId, taskId: work.taskId, revision, stepId, attemptId });
    work.attempts.push({
      attemptId, revision, stepId, role, phase, round, provider: job.provider, status: "reserved",
      ...(replyTo && { replyTo }),
    });
    provider.attemptId = attemptId;
    provider.status = "running";
    provider.stage = reservationStage(job);
    const objection = objectionSummary(work, job);
    if (objection) record(work, "system", "objection", objection, false, undefined, clock);
    record(work, job.provider, "status", reservationSummary(job, work.attempts.length, limit), false, undefined, clock);
  }
  if (!work.calls) record(work, "system", "evidence", "독립 확인 자료 · " + sources[work.subject], false, undefined, clock);
  // 실패와 비정상 종료도 상한에 포함되도록 전송 전에 요청 수를 영속화한다.
  work.calls = work.attempts.length;
  return next.jobs;
}

export function accept(work: RoomTask, job: Job, turn: Turn, clock?: ApprovalClock) {
  const attempt = work.attempts.find(a => a.attemptId === job.attemptId);
  if (!hasScope(work) || work.stopIntent || work.status !== "running" || work.pending || !attempt || attempt.status !== "reserved" ||
      work.task.mode !== "mock" || work.task.workflow !== job.workflow || work.providers[attempt.provider].status !== "running" ||
      work.task.projectId !== job.projectId || turn.projectId !== job.projectId ||
      work.taskId !== job.taskId || turn.taskId !== job.taskId || work.taskId !== work.task.taskId ||
      work.revision !== attempt.revision || job.revision !== attempt.revision || turn.revision !== attempt.revision ||
      job.stepId !== attempt.stepId || turn.stepId !== attempt.stepId || turn.attemptId !== attempt.attemptId ||
      job.replyTo !== attempt.replyTo || turn.replyTo !== attempt.replyTo ||
      job.role !== attempt.role || turn.role !== attempt.role || work.task[attempt.role] !== attempt.provider ||
      job.provider !== attempt.provider || turn.provider !== attempt.provider ||
      work.providers[attempt.provider].attemptId !== attempt.attemptId ||
      job.phase !== attempt.phase || turn.phase !== attempt.phase || job.round !== attempt.round || turn.round !== attempt.round ||
      work.turns.some(t => t.provider === turn.provider && t.phase === turn.phase && t.round === turn.round)) {
    throw new Error("호출과 일치하지 않는 응답입니다.");
  }
  // 원문·추가 필드 보관 없이 승인된 합성 근거에서 표시문을 다시 구성한다.
  const peer = confirmedPeer(work, job, clock);
  const canonical = { ...job, automatic: !!work.automation, evidence: evidenceFor(work.subject), ...(peer && { peer }) };
  if (isComparison(work.subject) && (job.document !== work.grant?.document || !isDeepStrictEqual(job.evidence, canonical.evidence))) {
    throw new Error("예약한 두 판본과 수신 근거가 다릅니다.");
  }
  const safe = publicTurn(canonical, turn.answer);
  if (!sameExchange(safe.exchange, turn.exchange)) throw new Error("검증된 전달·반영 근거가 없습니다.");
  if (safe.kind !== turn.kind || safe.summary !== turn.summary) throw new Error("검증되지 않은 응답 요약입니다.");
  if (work.automation && !isDeepStrictEqual(safe, turn)) throw new Error("자동 응답의 승인 범위를 벗어났습니다.");
  // 기한 경계를 넘어선 응답은 시도·화면·수정안 어느 곳에도 반영하지 않는다.
  record(work, turn.provider, turn.kind, turn.summary, false, undefined, clock);
  attempt.status = "succeeded";
  work.turns.push(safe);
  if (turn.phase === "recheck") work.rounds = turn.round;
  const state = work.providers[turn.provider];
  state.status = "completed";
  state.stage = completedStage(turn);
}
