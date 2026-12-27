import { randomUUID } from "node:crypto";
import { won } from "./budget.ts";
import { assign, callLimit, decide, hasBothProposals, plan, type Outcome, type Job, type Turn } from "./collaboration.ts";
import type { Provider, WorkEvent } from "./contracts.ts";
import type { Choice, CreateInput, Project, ProviderState, RoomTask } from "./room.ts";

const names = { codex: "GPT", claude: "Claude" };
const sources = { budget: "합성 예산 A", notice: "합성 공지 A", uncertain: "합성 공지 B" };
const consent = "초안과 검토 요약을 공동조율에 표시하려면 이 작업의 승인이 필요합니다.";
const other = (provider: Provider) => provider === "codex" ? "claude" : "codex";

export function record(work: RoomTask, source: WorkEvent["source"], kind: WorkEvent["kind"], summary: string) {
  const attemptId = source === "system" || source === "user"
    ? work.attemptId : work.providers[source].attemptId;
  work.events = [...work.events, {
    taskId: work.taskId, attemptId, eventId: randomUUID(), seq: work.events.length + 1,
    at: new Date().toISOString(), source, kind, summary,
  }];
}

function providerState(stage: string): ProviderState {
  return { attemptId: randomUUID(), status: "running", stage };
}

function waitFor(work: RoomTask, kind: NonNullable<RoomTask["pending"]>, question: string) {
  work.status = "waiting_approval";
  work.pending = kind;
  work.question = question;
  for (const provider of Object.values(work.providers)) {
    if (provider.status !== "completed") {
      provider.status = "waiting_approval";
      provider.stage = kind === "share" ? "승인 대기" : "사용자 판단 대기";
    }
  }
  record(work, "system", kind === "share" ? "approval" : "decision", question);
}

function clearPending(work: RoomTask) {
  delete work.pending;
  delete work.question;
  delete work.recovery;
}

export function begin(input: CreateInput, projectId: Project): RoomTask {
  const selection = assign(input);
  const taskId = randomUUID();
  const writer = selection.writer;
  const reviewer = other(writer);
  const work: RoomTask = {
    requestId: input.requestId, taskId, attemptId: randomUUID(), status: "running", events: [],
    reason: selection.reason, subject: input.subject ?? "budget", scenario: input.scenario,
    calls: 0, rounds: 0, turns: [],
    task: {
      taskId, projectId, mode: "mock", assignment: input.assignment, workflow: input.workflow,
      writer, reviewer, request: input.request, maxRounds: 2,
    },
    providers: { codex: providerState("자료 확인 중"), claude: providerState("자료 확인 중") },
  };
  if (selection.blocked) {
    waitFor(work, "role", selection.reason);
  } else if (input.scenario === "auth") {
    work.status = "failed";
    work.error = names[reviewer] + " 인증이 필요해 작업을 시작하지 않았습니다. 모의 상황이며 로그인은 실행하지 않습니다.";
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

export function stop(work: RoomTask, reason: string) {
  clearPending(work);
  work.status = "cancelled";
  for (const state of Object.values(work.providers)) {
    if (state.status !== "completed") {
      state.status = "cancelled";
      state.stage = "취소됨";
    }
  }
  record(work, "user", "status", reason);
}

export function pauseWork(work: RoomTask, interrupted: boolean) {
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
  const message = interrupted ? "작업이 중단되어 자동 실행을 멈췄습니다." : "다음 단계 진행을 일시정지했습니다.";
  if (work.pending) {
    work.recovery = work.pending === "share" ? "이전 승인은 만료됐습니다. 재개 후 다시 승인하세요." : "재개 후 선택 사항을 다시 확인하세요.";
  } else {
    const next = plan(work);
    work.recovery = next.kind === "send" ? next.jobs.map(job =>
      names[job.provider] + "에게 " + (job.shared || sources[work.subject]) + " 전달 예정").join(" · ")
      : "추가 요청 없이 검증 또는 사용자 판단 단계로 이동합니다.";
  }
  record(work, interrupted ? "system" : "user", "status", message + " " + work.recovery);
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

export function resumeWork(work: RoomTask) {
  if (work.pending && work.question) {
    delete work.recovery;
    return waitFor(work, work.pending, work.question);
  }
  continueWork(work);
  record(work, "user", "status", "저장된 응답을 유지하고 남은 단계만 재개합니다.");
}

export function approveSharing(work: RoomTask, approved: boolean) {
  if (work.pending !== "share" || typeof approved !== "boolean") throw new Error("공유 승인이 필요하지 않습니다.");
  if (!approved) return stop(work, "공동조율 표시를 거절해 추가 실행을 취소했습니다.");
  continueWork(work);
  record(work, "user", "approval", "이번 작업의 초안과 검토 요약만 공동조율에 표시하도록 승인했습니다.");
}

export function complete(work: RoomTask, outcome: Outcome) {
  if (!outcome.result && !outcome.notice) throw new Error("검증된 결과가 없습니다.");
  clearPending(work);
  Object.assign(work, outcome);
  work.status = "completed";
  record(work, "system", "decision", outcome.verification);
  const result = outcome.result;
  record(work, "system", "result", result
    ? "지급 대상 " + result.eligible + "명, 지급 예정액 " + won(result.amount) + ". 실제 지급은 하지 않았습니다."
    : outcome.notice!.title + "\n" + outcome.notice!.body + "\n초안만 작성하고 발송하지 않았습니다.");
}

export function choose(work: RoomTask, choice: Choice) {
  if (work.pending !== "role" && work.pending !== "decision") throw new Error("사용자 판단 단계가 아닙니다.");
  if (choice === "cancel") return stop(work, "사용자가 결정을 보류하고 작업을 취소했습니다.");
  if (work.pending === "role") {
    if (choice !== "reassign") throw new Error("역할 변경만 가능합니다.");
    work.task = { ...work.task, writer: work.task.reviewer, reviewer: work.task.writer };
    work.reason = "작성 권한을 확인한 뒤 사용자가 " + names[work.task.writer] + " 작성으로 변경했습니다.";
    continueWork(work);
    record(work, "user", "decision", work.reason);
    return;
  }
  if (choice === "reassign" || (work.subject === "uncertain" ? choice === "verified" : choice !== "verified")) {
    throw new Error("제시된 선택지를 확인하세요.");
  }
  const outcome = decide(work, choice);
  const label = { verified: "로컬 검증 결과", original: "모집안 3월 12일", extension: "변경 공지 3월 19일" };
  record(work, "user", "decision", "사용자 선택 · " + label[choice]);
  complete(work, outcome);
}

export function retryReview(work: RoomTask) {
  const { writer, reviewer } = work.task;
  if (work.scenario !== "failure" || work.providers[writer].status !== "completed" ||
      work.providers[reviewer].status !== "failed" || work.calls >= callLimit) throw new Error("재시도 가능한 검토가 없습니다.");
  work.status = "running";
  work.attemptId = randomUUID();
  work.providers[reviewer] = providerState("검토 재시도 중");
  delete work.error;
  record(work, "user", "status", "완료한 초안을 유지하고 " + names[reviewer] + " 검토만 재시도합니다.");
}

export function prepare(work: RoomTask): Job[] {
  const next = plan(work);
  if (next.kind === "finish") {
    complete(work, next.outcome);
    return [];
  }
  if (next.kind === "decide") {
    let question = next.reason;
    if (hasBothProposals(work) && work.subject !== "uncertain") {
      const { result, notice } = decide(work, "verified");
      const preview = result ? result.eligible + "명 · " + won(result.amount) : notice!.basis;
      question += " 로컬 검증 결과는 " + preview + "입니다.";
    }
    waitFor(work, "decision", question);
    return [];
  }
  if (!next.jobs.length || work.calls + next.jobs.length > callLimit || next.jobs.some(job => job.round > work.task.maxRounds)) {
    throw new Error("작업 요청 상한을 초과합니다.");
  }
  for (const job of next.jobs) {
    const provider = work.providers[job.provider];
    provider.status = "running";
    provider.stage = job.phase === "initial" ? (job.provider === work.task.writer ? "초안 작성 중" : "독립 검증 중")
      : job.phase === "challenge" ? "상대 제안 검토 중" : "검토 의견 반영 중";
    if (job.shared) record(work, "system", "status", names[job.provider] + "에게 전달 · " + job.shared);
  }
  if (!work.calls) record(work, "system", "evidence", "독립 확인 자료 · " + sources[work.subject]);
  // 실패와 비정상 종료도 상한에 포함되도록 전송 전에 요청 수를 영속화한다.
  work.calls += next.jobs.length;
  return next.jobs;
}

export function accept(work: RoomTask, job: Job, turn: Turn) {
  if (turn.provider !== job.provider || turn.phase !== job.phase || turn.round !== job.round ||
      work.turns.some(t => t.provider === turn.provider && t.phase === turn.phase && t.round === turn.round)) {
    throw new Error("호출과 일치하지 않는 응답입니다.");
  }
  work.turns.push(turn);
  if (turn.phase === "revision") work.rounds = turn.round;
  const state = work.providers[turn.provider];
  state.status = "completed";
  state.stage = turn.phase === "revision" ? "수정 완료" : turn.provider === work.task.writer ? "초안 작성 완료" : "검토 완료";
  record(work, turn.provider, turn.kind, turn.summary);
}
