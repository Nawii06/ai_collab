import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import type { Provider, Status } from "../core/contracts.ts";
import { canStartNewTask } from "../core/room.ts";
import { isComparison, comparisonFields } from "../core/comparison.ts";
import { canRetryReview, formatSummary, hasScope, remainingMs, revocable } from "../core/collaboration.ts";
import type { ApprovalInput, ContinueInput, CreateInput, DecisionInput, FormatInput, Project, RoomStore, RoomTask, Snapshot, TaskRef, WaitClock } from "../core/room.ts";
import {
  accept, approvalTimeline, approveSharing, begin, cancelled, choose, markUncertain, pauseWork, prepare, record, resumeWork,
  clockRisk, expireApproval, expiredApproval, failureMessage, failureStage, lostExecution, ResponseClockError,
  retryReview, riskMessage, risks,
  slotBusyMessage, startStopping, stop, unconfirmed, type RiskDetail,
} from "../core/room-state.ts";
import { mockAnswer } from "../providers/room-mock.ts";
import { CliFailure } from "../providers/failure.ts";
import { durationMs, pairPolicy, type PairRisk, type PairScope } from "../providers/pair-policy.ts";
import { SlotBusyError, SqliteStore } from "../storage/sqlite.ts";
import { creation, project } from "./ipc.ts";
import type { ManualAction, ManualCopy, ManualStart } from "../core/manual.ts";
import { ManualDesk } from "./manual.ts";

type StopAction = "pause" | "cancel" | "risk";

function scopeOf(work: RoomTask): PairScope {
  const { projectId, writer, reviewer, workflow, assignment } = work.task;
  const { taskId, revision, subject, maxAttempts } = work;
  if (isComparison(subject)) return {
    projectId, taskId, revision, subject, writer, reviewer, workflow, assignment, maxAttempts,
    document: work.grant?.document ?? "", fields: comparisonFields().join(","),
  };
  const fields = subject === "budget" || subject === "budgetB" ? "eligible,amount,basis" : "priority,deadline,basis";
  return { projectId, taskId, revision, subject, writer, reviewer, workflow, assignment, maxAttempts, fields };
}

// 프로젝트당 미결 작업 하나. 일시정지·역할 교체·화면 전환으로 단조 시계의 기준을 다시 잡지 않는다.
class ApprovalWindow {
  readonly taskId: string;
  readonly parked = new Set<string>();
  parkedAs?: string;
  reapproval?: string;
  #wall: number;
  #mono: number | undefined;
  #elapsed: number;
  readonly #issued: number;

  constructor(work: RoomTask, fresh = false, wait?: WaitClock) {
    this.taskId = work.taskId;
    this.#issued = work.grant!.issued;
    const prior = approvalTimeline(work);
    this.#wall = wait?.wall ?? prior.wall;
    // 대기 표본에는 같은 프로세스에서 만료 사건까지 흐른 단조 시간도 포함된다.
    // 이 구간에 밀리초 단위 UTC 차이를 더해 단조 시간과 중복 계산하지 않는다.
    if (wait && (wait.wall < prior.wall || wait.elapsed < prior.elapsed)) throw new Error("승인 대기 표본이 일치하지 않습니다.");
    this.#elapsed = wait?.elapsed ?? prior.elapsed + (prior.wall - prior.sampledAt);
    this.#mono = fresh ? work.grant!.issuedTick : undefined;
  }

  // 재기동 시에는 마지막 영속 표본 이후 UTC 간격을 한 번만 합산한다.
  // 이후 단조 시각으로 대기·저장 시간까지 포함하고 자격 판정 직전보다 이른 사건도 거부한다.
  #advance(wall: number, now: number) {
    if (!Number.isSafeInteger(wall) || !Number.isFinite(now) || now < (this.#mono ?? 0) ||
        now > Number.MAX_SAFE_INTEGER || wall < this.#wall) {
      this.#elapsed = NaN;
    }
    const gap = this.#mono === undefined ? wall - this.#wall : now - this.#mono;
    this.#elapsed = Math.max(wall - this.#issued, this.#elapsed + gap);
    this.#wall = wall;
    this.#mono = now;
    return this.#elapsed;
  }

  time(now: number) {
    return this.#issued + Math.floor(this.#advance(Date.now(), now));
  }

  checkpoint(work: RoomTask) {
    return { work, wall: this.#wall, elapsed: this.#elapsed };
  }

  readonly sample = (wall: number, tick: number, minimum = 0) => {
    this.#elapsed = Math.max(this.#advance(wall, tick), minimum);
    if (!Number.isFinite(this.#elapsed)) throw new ResponseClockError(true);
    return this.#elapsed;
  };
}

export class Session {
  readonly #onUpdate: (snapshot: Snapshot) => void;
  readonly #delayMs: number;
  readonly #store: RoomStore;
  #project: Project;
  #current: RoomTask | null;
  #revision = 0;
  #controller = new AbortController();
  #disposed = false;
  #storageError = "";
  #manual = new ManualDesk();
  #inFlight = 0;
  #cleanupFailed = false;
  #stopTimer?: ReturnType<typeof setTimeout>;
  #stopAction: StopAction | undefined;
  #guards: Record<Provider, ReturnType<typeof pairPolicy>> | undefined;
  readonly #windows = new Map<string, ApprovalWindow>();
  readonly #writeClipboard: (text: string) => void;

  constructor(onUpdate: (snapshot: Snapshot) => void, delayMs = 700, store: RoomStore = new SqliteStore(":memory:"),
    writeClipboard: (text: string) => void = () => { throw new Error("복사를 사용할 수 없습니다."); }) {
    this.#writeClipboard = writeClipboard;
    this.#onUpdate = onUpdate;
    this.#delayMs = delayMs;
    this.#store = store;
    const id = store.selected();
    if (!project(id)) throw new Error("저장된 프로젝트를 확인하세요.");
    this.#project = id;
    this.#checkRestoredClocks(false, true);
    this.#current = this.#load(id);
  }

  // 복구 사건이 마지막 정상 시각을 가리기 전에 검사한다. 다른 프로젝트도 시계 복원까지 기다리지 않는다.
  #checkRestoredClocks(reversed = false, starting = false) {
    const targets = [this.#store.latest("project-a"), this.#store.latest("project-b")]
      .filter((w): w is RoomTask => !!w && !w.legacy && revocable(w) && w.stopIntent !== "cancel");
    const states = targets.map(work => this.#window(work));
    const now = performance.now();
    const times = states.map(state => state.time(now));
    if (!reversed && times.every(Number.isSafeInteger)) {
      this.#rememberWaiting(targets);
      if (starting) {
        // 최초 기한을 이미 소진한 상태에서 재승인 키를 발급하지 않는다.
        const ended = targets.filter((work, i) => {
          const earlier = remainingMs(work, "claude", work.grant!.issued) < remainingMs(work, "codex", work.grant!.issued)
            ? "claude" : "codex";
          if (remainingMs(work, earlier, times[i]!) > 0) return false;
          stop(work, riskMessage(earlier, risks.deadline), "system");
          return true;
        });
        if (ended.length) this.#store.saveStops(ended);
      }
      return false;
    }
    for (const work of targets) stop(work, clockRisk, "system");
    // 어느 쪽도 개별 확정하지 않는다. 중간 종료 후에도 모든 대상의 철회가 함께 남는다.
    try { this.#store.stageStops(targets); }
    catch { this.#hold(clockRisk); }
    this.#store.saveStops(targets);
    this.#store.recoverHold();
    return true;
  }

  #rememberWaiting(works: RoomTask[]) {
    const samples = works.filter(work => work.status === "paused" || canRetryReview(work) ||
      work.status === "waiting_approval" || work.status === "waiting_decision")
      .map(work => this.#window(work).checkpoint(work));
    if (!samples.length) return;
    try { this.#store.saveWaitClocks(samples); }
    catch (error) {
      // UTC 하한이나 누적 경과를 입증하지 못하면 다음 실행 전에 양쪽을 철회한다.
      this.#hold(clockRisk);
      throw error;
    }
  }

  #load(id: Project) {
    try { return this.#restore(id); }
    catch (error) {
      if (!(error instanceof ResponseClockError && error.reversed)) throw error;
      this.#checkRestoredClocks(true);
      return this.#store.latest(id);
    }
  }

  #restore(id: Project) {
    const handoff = this.#store.latestManual(id);
    if (handoff) {
      this.#manual.restore(handoff);
      if (this.#manual.active) this.#store.saveManual(this.#manual.persist()!);
      return null;
    }
    const work = this.#store.latest(id);
    if (work && !work.legacy && (["queued", "running", "stopping", "waiting_approval", "waiting_decision"].includes(work.status) ||
        (work.status === "paused" && (!work.recovery || work.scenario === "approval" && work.pending !== "share")))) {
      pauseWork(work, true, hasScope(work) ? this.#window(work).sample : undefined);
      this.#store.save(work);
    }
    if (work && revocable(work)) {
      const state = this.#window(work);
      if (!Number.isFinite(state.time(performance.now()))) {
        this.#checkRestoredClocks();
        return this.#store.latest(id);
      } else {
        if (expireApproval(work, state.sample)) this.#store.save(work);
        this.#rememberWaiting([work]);
        if (expiredApproval(work)) state.reapproval = randomUUID();
      }
    }
    return work;
  }

  #window(work: RoomTask) {
    const key = work.task.projectId;
    let state = this.#windows.get(key);
    if (!state || state.taskId !== work.taskId) {
      state = new ApprovalWindow(work, false, this.#store.waitClock(work));
      this.#windows.set(key, state);
    }
    return state;
  }

  snapshot(): Snapshot {
    const desk = this.#manual.snapshot();
    const handoff = desk?.projectId === this.#project ? desk : null;
    const history = this.#storageError ? [] : this.#store.manualHistory(this.#project);
    const window = this.#windows.get(this.#project);
    const frozen = this.#current?.status === "uncertain" || !this.#storageError && this.#store.hasUnconfirmed();
    const reapproval = !frozen && !handoff && !this.#storageError && this.#current && revocable(this.#current) &&
      window?.taskId === this.#current.taskId && window.reapproval;
    const tasks = this.#storageError ? [] : this.#store.history(this.#project);
    return {
      ...(reapproval && { reapproval }),
      ...(tasks.length && { confirmed: this.#store.confirmed(tasks) }),
      ...(frozen && { executionBlocked: unconfirmed }),
      revision: this.#revision, projectId: this.#project, current: handoff ? null : structuredClone(this.#current),
      ...(handoff && { handoff }), ...(history.length && { handoffHistory: structuredClone(history) }),
      history: tasks,
      ...(this.#storageError && { storageError: this.#storageError }),
    };
  }

  // 원문·동의는 창에만 두고, 발행 예약이 확정된 사본에 한해 복사를 허용한다.
  #publishManual(next: ManualDesk) {
    try {
      this.#store.saveManual(next.persist()!);
    } catch (error) {
      if (error instanceof SlotBusyError) throw error;
      throw this.#halt();
    }
    this.#manual = next;
    this.#current = null;
    return this.#publish();
  }

  #writable() {
    if (this.#disposed || this.#storageError) throw new Error("진행할 수 없는 작업입니다.");
    if (this.#store.hasUnconfirmed()) throw new Error(unconfirmed);
  }

  #duplicate(requestId: string, mode: "mock" | "handoff" | "legacy"): Snapshot | undefined {
    const taskId = this.#store.receiptId(this.#project, requestId, mode);
    if (!taskId) return;
    return { ...this.snapshot(), receipt: { taskId, requestId, duplicate: true, mode } };
  }

  prepareHandoff(input: ManualStart): Snapshot {
    this.#writable();
    if (input.projectId !== this.#project) throw new Error("현재 프로젝트를 확인하세요.");
    const prior = this.#duplicate(input.requestId, "handoff");
    if (prior) return prior;
    if (this.#store.hasRequest(this.#project, input.requestId) || !canStartNewTask(this.#manual.snapshot()) ||
        !canStartNewTask(this.#current)) {
      throw new Error("현재 작업을 먼저 확인하세요.");
    }
    const next = new ManualDesk();
    next.start(input, this.#project);
    return this.#publishManual(next);
  }

  updateHandoff(input: ManualAction): Snapshot {
    this.#writable();
    const next = this.#manual.fork();
    next.act(input, this.#project);
    return this.#publishManual(next);
  }

  copyHandoff(input: ManualCopy): Snapshot {
    this.#writable();
    this.#writeClipboard(this.#manual.copy(input, this.#project));
    return this.snapshot();
  }

  #publish() {
    this.#revision++;
    const snapshot = this.snapshot();
    this.#onUpdate(snapshot);
    return snapshot;
  }

  #persist(work: RoomTask) {
    if (work.status === "uncertain") {
      try { this.#store.stageUncertain(work); } catch { /* 저장소가 본 기록으로 동결을 시도한다. */ }
    } else if (work.stopIntent === "risk" || work.stopIntent === "cancel") {
      try {
        this.#store.stageStop(work);
      } catch {
        // 본 기록까지 막히거나 그 도중 종료해도 취소·공유 철회를 잊지 않는다.
        const reason = work.stopIntent === "cancel" ? cancelled : work.error;
        if (reason) this.#hold(reason, work);
        this.#store.save(work);
        this.#store.recoverHold();
        return;
      }
    }
    this.#store.save(work);
  }

  // 커밋에 성공한 상태만 UI에 보낸다. 저장에 실패하면 다음 요청을 내보내지 않는다.
  #save(work: RoomTask): Snapshot {
    try {
      this.#persist(work);
      this.#current = work;
      return this.#publish();
    } catch (error) {
      if (error instanceof SlotBusyError && this.#current?.taskId === work.taskId && this.#current.status === "running") {
        this.#controller.abort();
        const paused = structuredClone(this.#current);
        pauseWork(paused, false);
        record(paused, "system", "status", slotBusyMessage);
        return this.#save(paused);
      }
      throw this.#halt(work);
    }
  }

  #halt(stopped?: RoomTask) {
    this.#controller.abort();
    const message = "작업을 안전하게 저장하거나 진행할 수 없어 중단했습니다. 앱을 닫고 저장소를 확인하세요.";
    this.#storageError = message;
    // 응답 저장 실패 때는 아직 확정되지 않은 응답을 버리고 마지막 커밋의 예약부터 동결한다.
    // 보조 원장까지 실패해도 실행 직전 확정한 표식은 재시작 시 남는다.
    if (this.#current?.status === "running" && this.#inFlight &&
        this.#current.attempts.some(a => a.status === "reserved") &&
        stopped?.status !== "stopping" && stopped?.status !== "uncertain") {
      stopped = structuredClone(this.#current);
      stopped.error = lostExecution;
      startStopping(stopped, "risk");
    }
    // 쓰기 오류가 난 DB에 성공이나 실패를 임의로 다시 기록하지 않는다.
    if (this.#current && stopped?.taskId === this.#current.taskId &&
        (stopped.status === "uncertain" || (stopped.status === "stopping" && stopped.attempts.some(a => a.status === "reserved")))) {
      try { this.#store.stageUncertain(stopped); } catch { /* 저장소 잠금 유지 */ }
      this.#current = structuredClone(stopped);
      if (this.#current.status === "stopping") markUncertain(this.#current);
    } else if (this.#current && stopped?.taskId === this.#current.taskId &&
        (stopped.stopIntent === "risk" || stopped.stopIntent === "cancel")) {
      this.#current = { ...this.#current, status: "failed", stopIntent: stopped.stopIntent,
        error: stopped.error ?? cancelled };
    } else if (this.#current && !["completed", "cancelled", "failed"].includes(this.#current.status)) {
      const failed = structuredClone(this.#current);
      failed.status = "failed";
      failed.error = message;
      this.#current = failed;
    }
    this.#publish();
    return new Error(message);
  }

  #require(ref: TaskRef, ...allowed: Status[]): RoomTask {
    const work = this.#current;
    if (this.#disposed || this.#storageError || this.#manual.snapshot() || !work || work.taskId !== ref.taskId ||
        work.attemptId !== ref.attemptId || work.task.projectId !== this.#project ||
        !allowed.includes(work.status)) throw new Error("현재 작업에서 사용할 수 없는 요청입니다.");
    return structuredClone(work);
  }

  create(input: CreateInput): Snapshot {
    if (this.#disposed || this.#storageError || !creation(input) ||
        (input.projectId ?? "project-a") !== this.#project) {
      throw new Error("프로젝트 또는 모의 요청을 확인하세요.");
    }
    if (this.#store.hasRequest(this.#project, input.requestId, "handoff")) throw new Error("이미 사용한 인계 요청입니다.");
    const prior = this.#duplicate(input.requestId, "mock") ?? this.#duplicate(input.requestId, "legacy");
    if (prior) return prior;
    if (this.#store.hasRequest(this.#project, input.requestId)) throw new Error("격리된 요청입니다. 새 요청 ID를 사용하세요.");
    if (!canStartNewTask(this.#current) || !canStartNewTask(this.#manual.snapshot())) {
      throw new Error("먼저 진행 중인 작업을 마치거나 취소하세요.");
    }
    const work = begin(input, this.#project);
    this.#windows.set(this.#project, new ApprovalWindow(work, true));
    this.#manual.clear();
    return this.#run(work);
  }

  #run(work: RoomTask) {
    this.#writable();
    this.#controller.abort();
    this.#guards = undefined;
    // 시작 전 인증 실패도 기존 프로젝트의 미결 승인과 같은 공급자에 영향을 준다.
    if (work.scenario === "auth" && work.status === "failed") this.#revoke(work.task.reviewer, risks.auth);
    if (["running", "waiting_approval", "waiting_decision"].includes(work.status)) {
      if (!hasScope(work) || work.stopIntent) throw new Error("신규 승인 범위가 필요합니다.");
      const scope = scopeOf(work);
      this.#guards = { codex: pairPolicy("codex", scope), claude: pairPolicy("claude", scope) };
      const blocked = this.#disqualified(work);
      if (blocked) {
        if (blocked === "clock") this.#revoke("clock", risks.deadline);
        stop(work, riskMessage(blocked, risks.deadline), "system");
      }
    }
    const snapshot = this.#save(work);
    if (work.status === "running" && this.#current === work && !this.#disposed) {
      this.#controller = new AbortController();
      const { signal } = this.#controller;
      const now = this.#window(work).time(performance.now());
      const codex = remainingMs(work, "codex", now);
      const claude = remainingMs(work, "claude", now);
      const deadline = setTimeout(() => {
        if (signal.aborted) return;
        try {
          this.reportRisk(codex <= claude ? "codex" : "claude", "approval", work);
        } catch {
          if (!this.#storageError) this.#halt();
        }
      }, Math.max(0, Math.min(durationMs, codex, claude)));
      void this.#play(signal).catch((error: unknown) => {
        if (signal.aborted) return;
        try { this.#rejectTime(error); }
        catch { if (!this.#storageError) this.#halt(); }
      }).finally(() => clearTimeout(deadline));
    }
    return snapshot;
  }

  // 모의 대역의 취소 신호 전용. IPC에는 노출하지 않으며 권한을 부여하거나 회복할 수 없다.
  reportRisk(provider: Provider, reason: PairRisk, ref?: TaskRef) {
    this.#revoke(provider, risks[reason], ref, reason);
  }

  #hold(reason: string, ref?: TaskRef) {
    // 프로젝트 전환 직전에 받은 승인 철회도 정상 조회 때와 동일한 소유권으로 묶는다.
    if (ref) {
      for (const state of this.#windows.values()) {
        if (state.taskId === ref.taskId && state.parked.has(ref.attemptId) && state.parkedAs) {
          ref = { taskId: ref.taskId, attemptId: state.parkedAs };
          break;
        }
      }
    }
    // 파일 자체가 쓰기 불능이어도 SQLite 일괄 기록은 끝까지 시도한다.
    try { this.#store.hold(reason, ref); } catch { /* 본 기록 실패 시 세션 잠금 */ }
  }

  #revoke(provider: Provider | "clock", detail: RiskDetail, ref?: TaskRef, signal?: PairRisk) {
    if (this.#disposed) return;
    const locked = !!this.#storageError;
    const targets: RoomTask[] = [];
    let active: RoomTask | undefined;
    let owner = ref;
    try {
      // 잠금이 풀린 직후 새 신호가 먼저 도착해도 최초의 공통 철회를 우선 확정한다.
      // 여전히 쓰기 불능이면 후발 사유로 교체하지 않고 같은 세션 잠금을 유지한다.
      if (locked) this.#store.recoverHold();
      // 잠긴 화면의 임시 failed 상태를 저장본으로 오인하지 않는다. 잠금 중에도 철회만 추가할 수 있다.
      const other = this.#project === "project-a" ? "project-b" : "project-a";
      const candidates = [locked ? this.#store.latest(this.#project) : this.#current, this.#store.latest(other)];
      // 참조는 신호의 출처를 검증한다. 공통 계정·비용·격리 위험의 전파 범위를 줄이지 않는다.
      const source = ref && candidates.find(w => w && w.taskId === ref.taskId &&
        (w.attemptId === ref.attemptId || this.#window(w).parked.has(ref.attemptId)));
      if (ref && !source) return;
      if (source) owner = source;
      const local = provider !== "clock" && (detail === risks.approval || detail === risks.deadline || detail === risks.protocol);
      for (const work of candidates) {
        if (!work || !revocable(work) || (local && source && source !== work)) continue;
        const current = work.task.projectId === this.#project;
        if (this.#store.pendingStop(work.taskId)?.intent === "risk") continue;
        const next = structuredClone(work);
        next.error = riskMessage(provider, detail);
        if (current) {
          active = next;
          if (signal && provider !== "clock") this.#guards?.[provider].check(scopeOf(work), performance.now(), signal);
          this.#controller.abort();
        }
        if (current && locked && this.#current?.status === "uncertain" && work.attempts.some(a => a.status === "reserved")) {
          // 취소를 철회로 승격해도 저장 실패 당시의 미확정 슬롯은 풀지 않는다.
          startStopping(next, "risk");
        } else if (current && this.#inFlight && !locked) {
          if (!this.#stopAction) this.#stopTimer = setTimeout(() => this.#finishStop(true), 1500);
          this.#stopAction = "risk";
          startStopping(next, "risk");
        } else stop(next, next.error, "system");
        targets.push(next);
      }
      if (!targets.length) return;
      // 첫 작업을 확정하거나 화면에 알리기 전에 공통 철회를 한 트랜잭션으로 고정한다.
      let staged = false;
      try {
        this.#store.stageStops(targets);
        staged = true;
      } catch {
        this.#hold(riskMessage(provider, detail), owner);
        // 보조 원장 장애 시에도 아래의 일괄 본 기록 한 번으로만 대체한다.
      }
      if (!locked || !staged) this.#store.saveStops(targets);
      if (!staged) this.#store.recoverHold();
      if (active) {
        if (locked && active.status === "stopping") markUncertain(active);
        this.#current = locked && active.status !== "uncertain" ? { ...active, status: "failed" } : active;
        this.#publish();
      }
    } catch {
      // 배타 잠금이면 첫 원장 조회부터 실패한다. 조회 전파가 막혀도 공통 신호를 잊지 않는다.
      this.#hold(riskMessage(provider, detail), owner);
      throw this.#halt(active);
    }
  }

  #disqualified(work: RoomTask): Provider | "clock" | undefined {
    const state = this.#window(work);
    const now = performance.now();
    const wall = state.time(now);
    if (!Number.isSafeInteger(wall)) return "clock";
    const scope = scopeOf(work);
    return (["codex", "claude"] as const).filter(provider =>
      !this.#guards?.[provider].check(scope, now) || remainingMs(work, provider, wall) <= 0)[0];
  }

  #checkPair(work: RoomTask): boolean {
    const blocked = this.#disqualified(work);
    if (!blocked) return true;
    this.#blockPair(work, blocked, risks.deadline);
    return false;
  }

  #blockPair(work: RoomTask, provider: Provider | "clock", reason: RiskDetail) {
    if (provider === "clock") return this.#revoke(provider, reason, work);
    const stopped = structuredClone(work);
    stopped.error = riskMessage(provider, reason);
    this.#requestStop(stopped, "risk");
  }

  #rejectTime(error: unknown) {
    const work = this.#current;
    if (!(error instanceof ResponseClockError) || !work) throw error;
    const limits = work.grant?.directions;
    const first = limits && limits.claude.minutes < limits.codex.minutes ? "claude" : "codex";
    this.#blockPair(work, error.reversed ? "clock" : first, risks.deadline);
  }

  async #play(signal: AbortSignal) {
    while (!signal.aborted && this.#current?.status === "running") {
      if (!this.#checkPair(this.#current)) return;
      try {
        await delay(this.#delayMs, undefined, { signal });
      } catch (error) {
        if (signal.aborted) return;
        throw error;
      }
      if (signal.aborted || !this.#checkPair(this.#current)) return;
      const work = structuredClone(this.#current);
      const clock = this.#window(work).sample;
      const jobs = prepare(work, clock);
      this.#save(work);
      if (!jobs.length || signal.aborted) return;
      this.#store.arm(work);
      const failures = new Set<Provider>();
      const windows = new Map<Provider, { start: number; end: number }>();
      const captureOverlap = (current: RoomTask) => {
        if (!current.automation || current.calls !== 2 || current.attempts.some(a => a.status === "reserved")) return;
        const a = windows.get("codex");
        const b = windows.get("claude");
        if (!a || !b) return;
        current.automation.intervals = {
          codex: { ...a, attemptId: current.providers.codex.attemptId },
          claude: { ...b, attemptId: current.providers.claude.attemptId },
        };
        const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
        if (overlap > 0) current.automation.overlapMs = overlap;
      };
      this.#cleanupFailed = false;
      this.#inFlight = jobs.length;
      const execute = async (job: typeof jobs[number]) => {
        if (signal.aborted || !this.#current || !this.#checkPair(this.#current)) return;
        const fail = work.scenario === "failure" && job.role === "reviewer" &&
          !work.events.some(event => event.kind === "error");
        const check = (entered: boolean) => {
          if (signal.aborted) throw new CliFailure("cancelled");
          const current = this.#current;
          if (!current || !job.attemptId || current.attemptId !== work.attemptId) throw this.#halt();
          try { this.#store.checkStart(current, job.attemptId, entered); }
          catch { throw this.#halt(); }
          // 원장 확인과 진입 기록에 걸린 시간도 최초 승인 한도에 포함한다.
          if (!this.#checkPair(current)) throw new CliFailure("cancelled");
          if (isComparison(current.subject) && (job.document !== current.grant?.document ||
              job.evidence.type !== "comparison" || job.evidence.binding !== current.grant?.document)) {
            this.#blockPair(current, job.provider, risks.approval);
            throw new CliFailure("cancelled");
          }
        };
        const reply = await mockAnswer(job, fail, signal, undefined, {
          beforeStart: () => check(false),
          entered: () => check(true),
          risk: reason => {
            // 최초 사유는 revocable에서 고정한다. 정리 중 새로 확인한 공통 위험은 다른 프로젝트에도 전파한다.
            if (!this.#current || this.#disposed || this.#controller.signal !== signal) return;
            const detail = reason === "isolation" ? risks.tool : risks[reason];
            this.#revoke(job.provider, detail, work);
          },
          interval: (start, end) => {
            if (Number.isFinite(start) && Number.isFinite(end) && end > start) windows.set(job.provider, { start, end });
          },
        }).catch((error: unknown) => {
          if (error instanceof CliFailure && error.code === "cleanup") this.#cleanupFailed = true;
          // 정상적인 단일 프로세스 종료 실패만 개별 실패로 남긴다. 미분류 신호는 양쪽을 멈춘다.
          if (!signal.aborted && this.#current && !(error instanceof CliFailure && error.code === "exit")) {
            this.#blockPair(this.#current, job.provider, risks.protocol);
          }
          return null;
        });
        if (signal.aborted || !this.#current || work.attemptId !== this.#current.attemptId ||
            !this.#checkPair(this.#current)) return;
        if (!reply) {
          failures.add(job.provider);
          return;
        }
        const next = structuredClone(this.#current);
        try { accept(next, job, reply, clock); }
        catch (error) { return this.#rejectTime(error); }
        captureOverlap(next);
        this.#save(next);
      };
      const pending = jobs.map(job => execute(job).finally(() => {
        this.#inFlight--;
        if (!this.#inFlight && this.#stopAction) this.#finishStop(this.#cleanupFailed);
      }));
      if (work.scenario === "expired" && !signal.aborted) this.reportRisk(work.task.reviewer, "expired", work);
      await Promise.all(pending);
      if (signal.aborted) return;
      if (failures.size) {
        if (!this.#current || !this.#checkPair(this.#current)) return;
        const failed = structuredClone(this.#current);
        failed.status = "failed";
        for (const provider of failures) {
          const attempt = failed.attempts.find(item => item.provider === provider && item.status === "reserved");
          if (!attempt) throw new Error("실패한 예약을 확인하세요.");
          attempt.status = "failed";
          const stage = failureStage(attempt);
          failed.error = failureMessage(provider, stage);
          Object.assign(failed.providers[provider], { status: "failed", stage, error: failed.error });
          record(failed, provider, "error", failed.error, false, undefined, clock);
        }
        captureOverlap(failed);
        this.#save(failed);
        return;
      }
    }
  }

  selectProject(id: Project): Snapshot {
    if (this.#disposed || this.#storageError || !project(id)) throw new Error("프로젝트를 확인하세요.");
    if (id === this.#project) return this.snapshot();
    if (this.#manual.active) throw new Error("인계를 마치거나 취소한 후 전환하세요.");
    if (this.#inFlight || this.#current?.status === "stopping") throw new Error("먼저 일시정지 후 종료를 확인하세요.");
    this.#manual.clear();
    this.#controller.abort();
    try {
      if (this.#current && revocable(this.#current)) {
        const state = this.#window(this.#current);
        state.parked.add(this.#current.attemptId);
      }
      if (this.#checkRestoredClocks()) this.#current = this.#store.latest(this.#project);
      if (this.#current && ["running", "waiting_approval", "waiting_decision", "paused"].includes(this.#current.status)) {
        const work = structuredClone(this.#current);
        try {
          pauseWork(work, true, hasScope(work) ? this.#window(work).sample : undefined);
          this.#store.save(work);
          if (revocable(work)) this.#window(work).parkedAs = work.attemptId;
          this.#current = work;
        } catch (error) {
          if (!(error instanceof ResponseClockError && error.reversed)) throw error;
          this.#checkRestoredClocks(true);
          this.#current = this.#store.latest(this.#project);
        }
      }
      const next = this.#load(id);
      this.#store.select(id);
      this.#guards = undefined;
      this.#project = id;
      this.#current = next;
      return this.#publish();
    } catch {
      throw this.#halt();
    }
  }

  pause(ref: TaskRef): Snapshot {
    const work = this.#require(ref, "running");
    if (!this.#checkPair(work)) return this.snapshot();
    return this.#requestStop(work, "pause");
  }

  #requestStop(work: RoomTask, action: StopAction) {
    if (!this.#inFlight) {
      this.#controller.abort();
      return this.#stopped(work, action);
    }
    try { startStopping(work, action, action === "pause" ? this.#window(work).sample : undefined); }
    catch (error) {
      this.#rejectTime(error);
      return this.snapshot();
    }
    if (!this.#stopAction) this.#stopTimer = setTimeout(() => this.#finishStop(true), 1500);
    this.#stopAction = action;
    this.#controller.abort();
    return this.#save(work);
  }

  #finishStop(timeout: boolean) {
    clearTimeout(this.#stopTimer);
    const action = this.#stopAction;
    this.#stopAction = undefined;
    if (!action || this.#disposed || this.#storageError || this.#current?.status !== "stopping") return;
    const work = structuredClone(this.#current);
    try {
      if (!timeout) return this.#stopped(work, action);
      markUncertain(work);
      this.#save(work);
    } catch {
      if (!this.#storageError) this.#halt();
    }
  }

  #stopped(work: RoomTask, action: StopAction) {
    if (action === "pause") {
      try { pauseWork(work, false, this.#window(work).sample); }
      catch (error) {
        this.#rejectTime(error);
        return this.snapshot();
      }
    }
    else if (action === "risk") stop(work, work.error!, "system");
    else stop(work, cancelled);
    return this.#save(work);
  }

  // 재개 동작 자체가 새 승인을 만들지 않는다. 재시작 후에도 최초 기한 안에서만 두 계약을 다시 평가한다.
  #continue(work: RoomTask, change: (eventId?: string) => void, confirmation?: ContinueInput) {
    this.#writable();
    if (!hasScope(work) || work.stopIntent) throw new Error("신규 승인 범위가 필요합니다.");
    const scope = scopeOf(work);
    this.#guards ??= { codex: pairPolicy("codex", scope), claude: pairPolicy("claude", scope) };
    const blocked = this.#disqualified(work);
    if (blocked === "clock") {
      this.#revoke(blocked, risks.deadline, work);
      return this.snapshot();
    }
    if (blocked) {
      stop(work, riskMessage(blocked, risks.deadline), "system");
      return this.#save(work);
    }
    const state = this.#window(work);
    const expired = expiredApproval(work);
    if (!!expired !== !!state.reapproval || confirmation?.reapproval !== state.reapproval) {
      throw new Error("현재 작업의 전달 범위 재승인이 필요합니다.");
    }
    const prior = work.attemptId;
    try { change(expired); }
    catch (error) {
      this.#rejectTime(error);
      return this.snapshot();
    }
    if (prior !== work.attemptId) state.parked.clear();
    delete state.reapproval;
    return this.#run(work);
  }

  resume(ref: ContinueInput): Snapshot {
    const work = this.#require(ref, "paused");
    return this.#continue(work, ticket => resumeWork(work, ticket, this.#window(work).sample), ref);
  }

  cancel(ref: TaskRef): Snapshot {
    return this.#requestStop(this.#require(ref, "running", "paused", "waiting_approval", "waiting_decision"), "cancel");
  }

  retry(ref: ContinueInput): Snapshot {
    const work = this.#require(ref, "failed");
    if (!canRetryReview(work)) throw new Error("재시도 가능한 검토가 없습니다.");
    return this.#continue(work, ticket => retryReview(work, ticket, this.#window(work).sample), ref);
  }

  resolve(input: ApprovalInput): Snapshot {
    const work = this.#require(input, "waiting_approval");
    return this.#continue(work, () => approveSharing(work, input.approved, this.#window(work).sample));
  }

  choose(input: DecisionInput): Snapshot {
    const work = this.#require(input, "waiting_decision");
    return this.#continue(work, () => choose(work, input.choice, this.#window(work).sample));
  }

  changeFormat(input: FormatInput): Snapshot {
    const work = this.#require(input, "completed");
    if (input.format !== "detail" && input.format !== "summary") throw new Error("표시 범위를 확인하세요.");
    if ((work.format ?? "detail") === input.format) return this.snapshot();
    work.format = input.format;
    record(work, "user", "decision", formatSummary(input.format));
    return this.#save(work);
  }

  dispose(): void {
    if (this.#disposed) return;
    if (!this.#storageError && !this.#inFlight) {
      try { this.#checkRestoredClocks(); }
      catch { this.#hold(clockRisk); }
    }
    this.#controller.abort();
    this.#disposed = true;
    this.#manual.dispose();
    clearTimeout(this.#stopTimer);
    try { this.#store.recoverHold(); }
    catch { /* 정리 중에도 잠금이 유지되면 다음 열기에서 먼저 복구한다. */ }
    this.#store.close();
  }
}
