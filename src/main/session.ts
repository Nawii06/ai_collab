import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { verifyBudget, won } from "../core/budget.ts";
import type { Provider, Status, WorkEvent } from "../core/contracts.ts";
import type { ApprovalInput, CreateInput, ProviderState, RoomTask, Snapshot, TaskRef } from "../core/room.ts";
import { mockAnswer, sample } from "../providers/room-mock.ts";
import { creation } from "./ipc.ts";

const names = { codex: "GPT", claude: "Claude" };
const consent = "초안과 검토 요약을 공동조율에 표시";
const phases = ["basis", "draft", "review", "decision", "result"] as const;
type Phase = typeof phases[number];

function providerState(stage: string): ProviderState {
  return { attemptId: randomUUID(), status: "running", stage };
}

function record(work: RoomTask, source: WorkEvent["source"], kind: WorkEvent["kind"], summary: string) {
  const attemptId = source === "system" || source === "user"
    ? work.attemptId : work.providers[source].attemptId;
  work.events = [...work.events, {
    taskId: work.taskId, attemptId, eventId: randomUUID(), seq: work.events.length + 1,
    at: new Date().toISOString(), source, kind, summary,
  }];
}

function stop(work: RoomTask, reason: string) {
  work.status = "cancelled";
  for (const state of Object.values(work.providers)) {
    if (state.status !== "completed") {
      state.status = "cancelled";
      state.stage = "취소됨";
    }
  }
  record(work, "user", "status", reason);
}

function fail(work: RoomTask, provider: Provider, stage: string, reason: string) {
  const state = work.providers[provider];
  state.status = work.status = "failed";
  state.stage = stage;
  state.error = work.error = reason;
  for (const other of Object.values(work.providers)) {
    if (other.status === "running") {
      other.status = "cancelled";
      other.stage = "진행 중단";
    }
  }
  record(work, provider, "error", reason);
}

// 두 응답 중 한쪽이 실패해도 먼저 완료한 쪽의 응답과 시도 ID를 보존한다.
async function collect(work: RoomTask, targets: Provider[], retry: boolean, signal: AbortSignal) {
  const { writer, reviewer, workflow } = work.task;
  const results = await Promise.allSettled(targets.map(provider => mockAnswer(
    provider, provider === writer ? "writer" : "reviewer", workflow,
    work.scenario === "failure" && !retry && provider === reviewer, signal,
  )));
  targets.forEach((provider, index) => {
    const reply = results[index];
    const writing = provider === writer;
    if (reply?.status !== "fulfilled") {
      const stage = writing ? "초안 작성 실패" : "검토 실패";
      fail(work, provider, stage, `${names[provider]} ${stage}. 취소 인원 반영을 확인하지 못했습니다.`);
      return;
    }
    const state = work.providers[provider];
    state.status = "completed";
    state.stage = writing ? "초안 작성 완료" : "검토 완료";
    const kind = workflow === "review" ? "objection" : workflow === "parallel" ? "evidence" : "proposal";
    record(work, provider, writing ? "proposal" : kind, reply.value);
  });
}

async function advance(work: RoomTask, phase: Phase, retry: boolean, signal: AbortSignal) {
  const { writer, reviewer, workflow } = work.task;
  switch (phase) {
    case "basis":
      work.providers[writer].stage = "초안 작성 중";
      work.providers[reviewer].stage = "취소 내역 대조 중";
      record(work, reviewer, "evidence", `신청 ${sample.applicants}명 중 취소 ${sample.cancelled}명을 확인했습니다.`);
      break;
    case "draft":
      await collect(work, workflow === "review" ? [writer] : [writer, reviewer], retry, signal);
      break;
    case "review":
      if (work.providers[reviewer].status !== "completed") {
        await collect(work, [reviewer], retry, signal);
      }
      if (work.status !== "failed" && workflow !== "review") {
        record(work, workflow === "parallel" ? "system" : reviewer, "objection",
          "초안과 검산액이 다릅니다. 초안에 포함된 취소 인원을 제외해야 합니다.");
      }
      break;
    case "decision":
      record(work, "system", "decision", "취소 인원을 제외한 지급 대상과 총액을 정수로 검산합니다.");
      break;
    case "result": {
      if (Object.values(work.providers).some(state => state.status !== "completed")) {
        throw new Error("모의 검산에 필요한 응답이 없습니다.");
      }
      work.result = verifyBudget(sample);
      work.status = "completed";
      record(work, "system", "result",
        `지급 대상 ${work.result.eligible}명, 지급 예정액 ${won(work.result.amount)}. 실제 지급은 하지 않았습니다.`);
      break;
    }
  }
}

export class Session {
  readonly #onUpdate: (snapshot: Snapshot) => void;
  readonly #delayMs: number;
  readonly #requests = new Set<string>();
  #current: RoomTask | null = null;
  #revision = 0;
  #controller = new AbortController();
  #index = 0;
  #retry = false;
  #disposed = false;

  constructor(onUpdate: (snapshot: Snapshot) => void, delayMs = 1_000) {
    this.#onUpdate = onUpdate;
    this.#delayMs = delayMs;
  }

  snapshot(): Snapshot {
    return { revision: this.#revision, current: structuredClone(this.#current) };
  }

  #publish() {
    this.#revision++;
    const snapshot = this.snapshot();
    this.#onUpdate(snapshot);
    return snapshot;
  }

  #require(ref: TaskRef, ...allowed: Status[]): RoomTask {
    const work = this.#current;
    if (this.#disposed || !work || work.taskId !== ref.taskId || work.attemptId !== ref.attemptId ||
        !allowed.includes(work.status)) throw new Error("현재 작업에서 사용할 수 없는 요청입니다.");
    return work;
  }

  create(input: CreateInput): Snapshot {
    if (this.#disposed || !creation(input)) throw new Error("모의 요청 형식이 잘못됐습니다.");
    if (this.#requests.has(input.requestId)) return this.snapshot();
    if (this.#current && !["completed", "cancelled", "failed"].includes(this.#current.status)) {
      throw new Error("먼저 진행 중인 작업을 마치거나 취소하세요.");
    }
    this.#requests.add(input.requestId);
    this.#index = 0;
    this.#retry = false;
    const taskId = randomUUID();
    const writer = input.assignment === "auto" ? "codex" : input.writer;
    const reviewer = writer === "codex" ? "claude" : "codex";
    const work: RoomTask = {
      taskId, attemptId: randomUUID(), status: "running", events: [], scenario: input.scenario,
      task: {
        taskId, projectId: "budget-demo", mode: "mock", assignment: input.assignment,
        writer, reviewer, request: input.request, workflow: input.workflow, maxRounds: 2,
      },
      providers: { codex: providerState("예산 확인 중"), claude: providerState("예산 확인 중") },
    };
    this.#current = work;
    if (input.scenario === "auth") {
      fail(work, reviewer, "인증 필요", `${names[reviewer]} 인증이 필요해 검토를 시작하지 않았습니다. 모의 상황이며 로그인은 실행하지 않습니다.`);
    } else if (input.scenario === "approval") {
      work.status = "waiting_approval";
      for (const state of Object.values(work.providers)) {
        state.status = "waiting_approval";
        state.stage = "승인 대기";
      }
      record(work, "system", "approval", `${consent}하려면 이번 작업의 승인이 필요합니다.`);
    } else {
      record(work, "system", "status", `합성 예산 A 검산을 시작합니다. 작성 담당은 ${names[writer]}, 검토 담당은 ${names[reviewer]}입니다.`);
      this.#start();
    }
    return this.#publish();
  }

  #start() {
    this.#controller.abort();
    this.#controller = new AbortController();
    void this.#play(this.#controller.signal);
  }

  async #play(signal: AbortSignal) {
    while (!signal.aborted && this.#current?.status === "running") {
      const current = this.#current;
      const phase = phases[this.#index];
      if (!phase) return;
      // 응답을 별도 사본에서 처리해 취소·일시정지·새 시도 이후에는 반영하지 않는다.
      const next = structuredClone(current);
      try {
        await delay(this.#delayMs, undefined, { signal });
        await advance(next, phase, this.#retry, signal);
      } catch {
        if (signal.aborted) return;
        next.status = "failed";
        next.error = "모의 검산을 완료하지 못했습니다.";
        record(next, "system", "error", next.error);
      }
      if (signal.aborted || this.#current !== current || current.attemptId !== next.attemptId) return;
      this.#current = next;
      this.#index++;
      this.#publish();
    }
  }

  pause(ref: TaskRef): Snapshot {
    const work = this.#require(ref, "running");
    this.#controller.abort();
    work.status = "paused";
    for (const state of Object.values(work.providers)) {
      if (state.status === "running") state.status = "paused";
    }
    record(work, "user", "status", "다음 단계 진행을 일시정지했습니다.");
    return this.#publish();
  }

  resume(ref: TaskRef): Snapshot {
    const work = this.#require(ref, "paused");
    work.status = "running";
    for (const state of Object.values(work.providers)) {
      if (state.status === "paused") state.status = "running";
    }
    record(work, "user", "status", "중단한 단계부터 재개했습니다.");
    this.#start();
    return this.#publish();
  }

  cancel(ref: TaskRef): Snapshot {
    const work = this.#require(ref, "running", "paused", "waiting_approval");
    this.#controller.abort();
    stop(work, "모의 작업을 취소했습니다. 이전 응답은 보존됩니다.");
    return this.#publish();
  }

  retry(ref: TaskRef): Snapshot {
    const work = this.#require(ref, "failed");
    const { writer, reviewer } = work.task;
    if (work.scenario !== "failure" || work.providers[writer].status !== "completed" ||
        work.providers[reviewer].status !== "failed") throw new Error("재시도 가능한 검토가 없습니다.");
    this.#retry = true;
    this.#index = phases.indexOf("review");
    work.status = "running";
    work.attemptId = randomUUID();
    work.providers[reviewer] = providerState("검토 재시도 중");
    delete work.error;
    record(work, "user", "status", `이전 초안을 유지하고 ${names[reviewer]} 검토만 재시도합니다.`);
    this.#start();
    return this.#publish();
  }

  resolve(input: ApprovalInput): Snapshot {
    const work = this.#require(input, "waiting_approval");
    if (typeof input.approved !== "boolean") throw new Error("승인 여부를 확인하세요.");
    if (!input.approved) {
      stop(work, "공동조율 표시를 거절해 작업을 시작하지 않았습니다.");
    } else {
      work.status = "running";
      for (const state of Object.values(work.providers)) {
        state.status = "running";
        state.stage = "예산 확인 중";
      }
      record(work, "user", "approval", `이번 작업에 한해 ${consent}하도록 승인했습니다.`);
      this.#start();
    }
    return this.#publish();
  }

  dispose(): void {
    this.#controller.abort();
    this.#disposed = true;
    this.#requests.clear();
  }
}
