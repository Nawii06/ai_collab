import { setTimeout as delay } from "node:timers/promises";
import type { Provider, Status } from "../core/contracts.ts";
import type { ApprovalInput, CreateInput, DecisionInput, FormatInput, Project, RoomStore, RoomTask, Snapshot, TaskRef } from "../core/room.ts";
import {
  accept, approveSharing, begin, choose, pauseWork, prepare, record, resumeWork, retryReview, stop,
} from "../core/room-state.ts";
import { mockAnswer } from "../providers/room-mock.ts";
import { SqliteStore } from "../storage/sqlite.ts";
import { creation, project } from "./ipc.ts";

const names = { codex: "GPT", claude: "Claude" };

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

  constructor(onUpdate: (snapshot: Snapshot) => void, delayMs = 700, store: RoomStore = new SqliteStore(":memory:")) {
    this.#onUpdate = onUpdate;
    this.#delayMs = delayMs;
    this.#store = store;
    const id = store.selected();
    if (!project(id)) throw new Error("저장된 프로젝트를 확인하세요.");
    this.#project = id;
    this.#current = this.#load(id);
  }

  #load(id: Project) {
    const work = this.#store.latest(id);
    if (work && (["queued", "running", "waiting_approval"].includes(work.status) ||
        (work.status === "paused" && (!work.recovery || work.scenario === "approval" && work.pending !== "share")))) {
      pauseWork(work, true);
      this.#store.save(work);
    }
    return work;
  }

  snapshot(): Snapshot {
    return {
      revision: this.#revision, projectId: this.#project, current: structuredClone(this.#current),
      history: this.#storageError ? [] : this.#store.history(this.#project),
      ...(this.#storageError && { storageError: this.#storageError }),
    };
  }

  #publish() {
    this.#revision++;
    const snapshot = this.snapshot();
    this.#onUpdate(snapshot);
    return snapshot;
  }

  // 커밋에 성공한 상태만 UI에 보낸다. 저장에 실패하면 다음 요청을 내보내지 않는다.
  #save(work: RoomTask) {
    try {
      this.#store.save(work);
      this.#current = work;
      return this.#publish();
    } catch {
      throw this.#halt();
    }
  }

  #halt() {
    this.#controller.abort();
    const message = "작업을 안전하게 저장하거나 진행할 수 없어 중단했습니다. 앱을 닫고 저장소를 확인하세요.";
    this.#storageError = message;
    // 쓰기 오류가 난 DB에 성공이나 실패를 임의로 다시 기록하지 않는다.
    if (this.#current && !["completed", "cancelled", "failed"].includes(this.#current.status)) {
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
    if (this.#disposed || this.#storageError || !work || work.taskId !== ref.taskId ||
        work.attemptId !== ref.attemptId || work.task.projectId !== this.#project ||
        !allowed.includes(work.status)) throw new Error("현재 작업에서 사용할 수 없는 요청입니다.");
    return structuredClone(work);
  }

  create(input: CreateInput): Snapshot {
    if (this.#disposed || this.#storageError || !creation(input) || (input.projectId ?? "project-a") !== this.#project) {
      throw new Error("프로젝트 또는 모의 요청을 확인하세요.");
    }
    if (this.#store.hasRequest(this.#project, input.requestId)) return this.snapshot();
    if (this.#current && !["completed", "cancelled", "failed"].includes(this.#current.status)) {
      throw new Error("먼저 진행 중인 작업을 마치거나 취소하세요.");
    }
    return this.#run(begin(input, this.#project));
  }

  #run(work: RoomTask) {
    this.#controller.abort();
    const snapshot = this.#save(work);
    if (work.status === "running") {
      this.#controller = new AbortController();
      const { signal } = this.#controller;
      void this.#play(signal).catch(() => {
        if (!signal.aborted) this.#halt();
      });
    }
    return snapshot;
  }

  async #play(signal: AbortSignal) {
    while (!signal.aborted && this.#current?.status === "running") {
      try {
        await delay(this.#delayMs, undefined, { signal });
      } catch (error) {
        if (signal.aborted) return;
        throw error;
      }
      if (signal.aborted) return;
      const work = structuredClone(this.#current);
      const jobs = prepare(work);
      this.#save(work);
      if (!jobs.length || signal.aborted) return;
      const failures = new Set<Provider>();
      await Promise.all(jobs.map(async job => {
        const fail = work.scenario === "failure" && job.role === "reviewer" &&
          !work.events.some(event => event.kind === "error");
        const reply = await mockAnswer(job, fail, signal).catch(() => null);
        if (signal.aborted || !this.#current || work.attemptId !== this.#current.attemptId) return;
        if (!reply) {
          failures.add(job.provider);
          return;
        }
        const next = structuredClone(this.#current);
        accept(next, job, reply);
        this.#save(next);
      }));
      if (signal.aborted) return;
      if (failures.size) {
        const failed = structuredClone(this.#current);
        failed.status = "failed";
        for (const provider of failures) {
          const stage = provider === failed.task.writer ? "초안 작성 실패" : "검토 실패";
          failed.error = names[provider] + " " + stage + ". 완료한 응답을 보존했습니다. 최종 검증은 미완료입니다.";
          Object.assign(failed.providers[provider], { status: "failed", stage, error: failed.error });
          record(failed, provider, "error", failed.error);
        }
        this.#save(failed);
        return;
      }
    }
  }

  selectProject(id: Project): Snapshot {
    if (this.#disposed || this.#storageError || !project(id)) throw new Error("프로젝트를 확인하세요.");
    if (id === this.#project) return this.snapshot();
    this.#controller.abort();
    try {
      if (this.#current && ["running", "waiting_approval", "paused"].includes(this.#current.status)) {
        const work = structuredClone(this.#current);
        pauseWork(work, true);
        this.#store.save(work);
        this.#current = work;
      }
      const next = this.#load(id);
      this.#store.select(id);
      this.#project = id;
      this.#current = next;
      return this.#publish();
    } catch {
      throw this.#halt();
    }
  }

  pause(ref: TaskRef): Snapshot {
    const work = this.#require(ref, "running");
    pauseWork(work, false);
    return this.#run(work);
  }

  resume(ref: TaskRef): Snapshot {
    const work = this.#require(ref, "paused");
    resumeWork(work);
    return this.#run(work);
  }

  cancel(ref: TaskRef): Snapshot {
    const work = this.#require(ref, "running", "paused", "waiting_approval");
    stop(work, "모의 작업을 취소했습니다. 이전 응답은 보존됩니다.");
    return this.#run(work);
  }

  retry(ref: TaskRef): Snapshot {
    const work = this.#require(ref, "failed");
    retryReview(work);
    return this.#run(work);
  }

  resolve(input: ApprovalInput): Snapshot {
    const work = this.#require(input, "waiting_approval");
    approveSharing(work, input.approved);
    return this.#run(work);
  }

  choose(input: DecisionInput): Snapshot {
    const work = this.#require(input, "waiting_approval");
    choose(work, input.choice);
    return this.#run(work);
  }

  changeFormat(input: FormatInput): Snapshot {
    const work = this.#require(input, "completed");
    if (input.format !== "detail" && input.format !== "summary") throw new Error("표시 범위를 확인하세요.");
    if ((work.format ?? "detail") === input.format) return this.snapshot();
    work.format = input.format;
    record(work, "user", "decision", "추가 지시 · " + (input.format === "summary" ? "최종 결과만 요약" : "검증 상세 포함") +
      ". 기존 결과를 사용해 다시 구성했습니다. 추가 전달 없음.");
    return this.#save(work);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#controller.abort();
    this.#disposed = true;
    this.#store.close();
  }
}
