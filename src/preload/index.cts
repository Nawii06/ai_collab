import type { CreateInput, RoomBridge, Snapshot, TaskRef } from "../core/room.ts";
import type { ManualAction, ManualStart } from "../core/manual.ts";
import type { ToolInputs, ToolView } from "../core/tools.ts";

// 샌드박스 preload는 Electron 외의 런타임 모듈을 불러오지 않는다.
const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

if (window === window.top) {
  const subscriptions = new Set<() => void>();
  // 격리된 세계에서 실제 복사 버튼 조작 하나와 대상 시도 하나를 연결한다.
  let copyAttempt: string | undefined;
  let prepareTask: string | undefined;
  let saveOrder: string | undefined;
  // 승인 키는 격리된 preload에만 보관한다. 화면에는 만료 여부만 전달한다.
  let revision = -1;
  let renewal: string | undefined;
  // 주 프로세스에서 받은 최신 작업과 지금 처리 중인 입력만 허용한다.
  let active: { taskId: string; revision: number; attemptId?: string; manual: boolean;
    status: string; pending?: string } | undefined;
  let authority: { event: Event; id: string; scope: string; value?: string } | undefined;
  // 체크박스의 change는 합성 click에서도 발생할 수 있어 click 자체의 신뢰 여부를 사용한다.
  const targets = new Map<string, { scope: string; issued: boolean; checks: string[] }>();
  const confirmations = new Map<string, HTMLInputElement>();
  function consume(id: string, scope: unknown[], value?: string) {
    const permit = authority;
    authority = undefined;
    if (!permit || permit.event.eventPhase === Event.NONE || permit.id !== id ||
        permit.value !== value || permit.scope !== JSON.stringify(scope)) {
      throw new Error("현재 작업의 승인 항목을 직접 선택하세요.");
    }
  }
  function authorize(id: string, taskId: string, version: number, details: (string | boolean)[] = [], value?: string) {
    consume(id, [taskId, version, ...details], value);
    if (!active || taskId !== active.taskId || version !== active.revision) {
      throw new Error("현재 작업의 승인 범위가 변경됐습니다.");
    }
  }
  function start(input: CreateInput | ManualStart) {
    const manual = "aliases" in input;
    const rules = !manual && input.sharing ? [input.sharing.codex, input.sharing.claude] : [];
    const subject = input.subject ?? "budget";
    consume("run", [manual ? "handoff" : "mock", input.projectId, subject, input.assignment, input.writer,
      input.workflow, input.maxRounds, input.scenario, ...(manual ? [input.aliases.codex, input.aliases.claude]
        : rules.map(rule => [rule.approved, rule.fields, rule.minutes])),
      ...(!manual && input.document ? [input.document] : []), input.requestId], input.request);
  }
  function approveText(event: Event, id: string, scope: string | undefined, source?: HTMLTextAreaElement) {
    const fieldId = id === "run" ? "request" : id.replace(/-paste$/, "-reply");
    const field = document.getElementById(fieldId);
    if (!event.isTrusted || !(field instanceof HTMLTextAreaElement) || field.disabled || !field.value.trim() ||
        !scope || field.dataset.authority !== scope || field.id !== fieldId || (source && field !== source)) return;
    // 원문은 속성에 넣지 않는다. 인계 답변은 공백까지 같은 입력 사건 안에서 대조한다.
    authority = { event, id, scope, value: id === "run" ? field.value.trim() : field.value };
    setTimeout(() => { if (authority?.event === event) authority = undefined; }, 0);
  }
  function confirmHandoff(input: Extract<ManualAction, { action: "issue" | "fail" }>) {
    const { provider, taskId, revision, action } = input;
    const id = input.action === "issue" ? input.previewId : input.attemptId;
    authorize(provider + "-" + action, taskId, revision, [id]);
    const target = targets.get(provider);
    const scope = JSON.stringify([taskId, revision, id]);
    if (target?.scope !== scope || target.issued !== (action === "fail")) throw new Error("인계 대상을 다시 확인하세요.");
    const checks = target.checks.map(name => {
      const id = provider + "-" + name;
      const field = confirmations.get(id);
      confirmations.delete(id);
      return field?.isConnected && field.type === "checkbox" && !field.disabled && field.checked &&
        field.dataset.testid === id && field.dataset.authority === scope;
    });
    if (!checks.every(Boolean) || (input.action === "issue" && (input.reviewed !== true || input.subscriptionOnly !== true ||
        (target.checks.includes("reshare") ? input.reshare !== true : !!input.reshare)))) {
      throw new Error("이번 인계문의 확인 항목을 각각 직접 선택하세요.");
    }
  }
  function decide(ref: TaskRef, choice: string) {
    const approval = choice === "approve";
    const pending = approval ? "share" : choice === "reassign" ? "role" : "decision";
    authorize(approval ? "approve" : "decision-" + choice, ref.taskId, active?.revision ?? -1, [ref.attemptId]);
    if (!active || active.manual || ref.attemptId !== active.attemptId || active.pending !== pending ||
        active.status !== (approval ? "waiting_approval" : "waiting_decision")) {
      throw new Error("현재 작업의 승인 상태가 변경됐습니다.");
    }
  }
  function publicSnapshot(snapshot: Snapshot): Snapshot {
    const { reapproval, ...view } = snapshot;
    const work = view.current;
    if (view.revision > revision) {
      revision = view.revision;
      authority = undefined;
      const task = view.handoff ?? work;
      if (task?.taskId !== active?.taskId || task?.revision !== active?.revision) confirmations.clear();
      targets.clear();
      const handoff = view.handoff;
      if (handoff && ["waiting_approval", "waiting_handoff"].includes(handoff.status)) {
        for (const provider of ["codex", "claude"] as const) {
          const card = handoff.cards[provider];
          if (!card || card.failed || card.answer !== undefined) continue;
          const ticket = card.confirmAgain ? undefined : card.ticket;
          targets.set(provider, {
            issued: !!ticket,
            scope: JSON.stringify([handoff.taskId, handoff.revision,
              ticket ? ticket.attemptId : card.preview.previewId]),
            checks: ticket ? ["empty"] : ["review", "confirm", ...(card.preview.replyTo ? ["reshare"] : [])],
          });
        }
      }
      active = task ? { taskId: task.taskId, revision: task.revision, status: task.status, manual: !!view.handoff,
        ...(task.pending && { pending: task.pending }), ...(work && { attemptId: work.attemptId }) } : undefined;
      renewal = work && !handoff && (work.status === "paused" || work.status === "failed") ? reapproval : undefined;
    }
    return reapproval ? { ...view, needsReapproval: true } : snapshot;
  }
  window.addEventListener("click", event => {
    const field = event.target;
    const button = event.isTrusted && field instanceof Element ? field.closest("button") : null;
    // 같은 위치에서 버튼이 바뀌어도 연속 클릭으로 다음 동작을 승인할 수 없다.
    // 키보드로 한 번 활성화한 버튼(detail 0)은 아래의 반복 키 검사와 함께 허용한다.
    if (event.detail > 1 && button instanceof HTMLButtonElement &&
        (button.dataset.authority || button.dataset.copyAttempt || button.dataset.prepareFiles || button.dataset.saveCopy)) {
      authority = copyAttempt = prepareTask = saveOrder = undefined;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (targets.size && field instanceof HTMLInputElement && field.type === "checkbox") {
      const id = field.dataset.testid ?? "";
      const match = /^(codex|claude)-(review|confirm|reshare|empty)$/.exec(id);
      if (match?.[1]) {
        confirmations.delete(id);
        const target = targets.get(match[1]);
        if (event.isTrusted && field.checked && !field.disabled && target && target.scope === field.dataset.authority) {
          confirmations.set(id, field);
        }
      }
    }
    copyAttempt = event.isTrusted && event.target instanceof Element
      ? event.target.closest("button[data-copy-attempt]")?.getAttribute("data-copy-attempt") ?? undefined
      : undefined;
    authority = button instanceof HTMLButtonElement && !button.disabled && button.dataset.authority
      ? { event, id: button.dataset.testid ?? "", scope: button.dataset.authority } : undefined;
    if (authority && ["run", "codex-paste", "claude-paste"].includes(authority.id)) {
      const { id, scope } = authority;
      authority = undefined;
      approveText(event, id, scope);
    }
    prepareTask = button?.getAttribute("data-prepare-files") ?? undefined;
    saveOrder = button?.getAttribute("data-save-copy") ?? undefined;
    if (copyAttempt || prepareTask || saveOrder) setTimeout(() => {
      copyAttempt = prepareTask = saveOrder = undefined;
    }, 0);
  }, true);
  // Enter는 keypress, Space는 keyup에서 별도 click이 만들어질 수 있다.
  function repeatButton(event: KeyboardEvent) {
    if (!event.isTrusted || !event.repeat || event.key !== "Enter" && event.key !== " " ||
        !(event.target instanceof HTMLButtonElement)) return;
    authority = copyAttempt = prepareTask = saveOrder = undefined;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  window.addEventListener("keydown", repeatButton, true);
  window.addEventListener("keypress", repeatButton, true);
  window.addEventListener("keyup", repeatButton, true);
  window.addEventListener("keydown", event => {
    const field = event.target;
    authority = undefined;
    if (!event.repeat && !event.shiftKey && !event.isComposing && event.keyCode !== 229 &&
        event.key === "Enter" && field instanceof HTMLTextAreaElement) {
      if (field.id === "request") approveText(event, "run", field.dataset.authority, field);
      else if (/^(codex|claude)-reply$/.test(field.id)) {
        approveText(event, field.id.replace("-reply", "-paste"), field.dataset.authority, field);
      }
    }
  }, true);
  window.addEventListener("change", event => {
    const field = event.target;
    authority = event.isTrusted && field instanceof HTMLSelectElement && !field.disabled &&
      field.dataset.testid?.startsWith("permission-") && field.dataset.authority
      ? { event, id: field.dataset.testid, scope: field.dataset.authority, value: field.value } : undefined;
  }, true);
  async function invoke(channel: string, ...args: unknown[]): Promise<Snapshot> {
    const response: Snapshot | null = await ipcRenderer.invoke(channel, ...args);
    if (!response) throw new Error("허용되지 않은 요청이거나 작업 상태가 변경됐습니다.");
    return publicSnapshot(response);
  }
  async function continueTask(action: "resume" | "retry", ref: TaskRef) {
    // 복구 여부와 관계없이 현재 작업의 해당 버튼을 처리하는 동안 한 번만 허용한다.
    authorize(action === "resume" ? "pause" : "retry", ref?.taskId, active?.revision ?? -1,
      [ref?.attemptId, action, !!renewal]);
    if (!active || active.manual || ref.attemptId !== active.attemptId ||
        active.status !== (action === "resume" ? "paused" : "failed") ||
        Object.keys(ref).some(key => key !== "taskId" && key !== "attemptId")) {
      throw new Error("현재 작업의 재개 또는 재시도 버튼을 직접 선택하세요.");
    }
    const input = renewal ? { taskId: ref.taskId, attemptId: ref.attemptId, reapproval: renewal } : ref;
    return invoke(action === "resume" ? "room:resumeTask" : "room:retryTask", input);
  }
  async function tool<K extends keyof ToolInputs>(name: K, input: ToolInputs[K]): Promise<ToolView> {
    const view: ToolView | null = await ipcRenderer.invoke("tool:" + name, input);
    if (!view) throw new Error("도구 요청이 거부되었습니다.");
    return view;
  }
  const room: RoomBridge = {
    tools: {
      status: input => tool("status", input),
      prepareFiles(input) {
        const task = prepareTask;
        prepareTask = undefined;
        if (!task || input?.taskId !== task) return Promise.reject(new Error("합성 폴더 준비 버튼을 직접 선택하세요."));
        return tool("prepareFiles", input);
      },
      readSource: input => tool("readSource", input),
      previewCopy: input => tool("previewCopy", input),
      decideCopy(input) {
        const order = saveOrder;
        saveOrder = undefined;
        if (input?.choice === "save" && (!order || order !== input.id)) {
          return Promise.reject(new Error("이번 사본의 승인 버튼을 직접 선택하세요."));
        }
        return tool("decideCopy", input);
      },
      readCopy: input => tool("readCopy", input),
      async setConnector(input) {
        if (input.permission !== "off") {
          authorize("permission-" + input.service, input.taskId, input.revision, [], input.permission);
          if (active?.status !== "completed") throw new Error("완료된 작업에서만 권한을 변경할 수 있습니다.");
        }
        return tool("setConnector", input);
      },
      runConnector: input => tool("runConnector", input),
    },
    async createTask(input) {
      start(input);
      return invoke("room:createTask", input);
    },
    pauseTask: ref => invoke("room:pauseTask", ref),
    resumeTask: ref => continueTask("resume", ref),
    cancelTask: ref => invoke("room:cancelTask", ref),
    retryTask: ref => continueTask("retry", ref),
    async resolveApproval(input) {
      if (input.approved !== false) decide(input, "approve");
      return invoke("room:resolveApproval", input);
    },
    async choose(input) {
      if (input.choice !== "cancel") decide(input, input.choice);
      return invoke("room:choose", input);
    },
    changeFormat: input => invoke("room:changeFormat", input),
    selectProject: projectId => invoke("room:selectProject", projectId),
    getSnapshot: () => invoke("room:getSnapshot"),
    async prepareHandoff(input) {
      start(input);
      return invoke("room:prepareHandoff", input);
    },
    async updateHandoff(input) {
      if (input.action === "resume") {
        authorize("pause", input.taskId, input.revision, ["manual-resume"]);
        if (!active?.manual || active.status !== "paused") throw new Error("현재 인계의 일시정지 상태를 확인하세요.");
      }
      if (input.action === "choose" || input.action === "revise" || input.action === "issue" ||
          input.action === "fail" || input.action === "retry") {
        if (input.action === "choose") authorize("manual-" + input.choice, input.taskId, input.revision);
        else if (input.action === "issue" || input.action === "fail") confirmHandoff(input);
        else if (input.action === "retry") {
          authorize(input.provider + "-retry", input.taskId, input.revision);
          if (active?.status !== "waiting_decision" || active.pending !== "retry") {
            throw new Error("현재 재시도 대상을 확인하세요.");
          }
        } else authorize("apply-settings", input.taskId, input.revision,
          [input.assignment, input.writer, input.aliases.codex, input.aliases.claude]);
        if (!active?.manual) throw new Error("현재 인계 작업을 확인하세요.");
      }
      return invoke("room:updateHandoff", input);
    },
    async importReply(input) {
      const { provider, taskId, revision, attemptId, text } = input;
      authorize(provider + "-paste", taskId, revision, [attemptId], text);
      const target = targets.get(provider);
      if (!active?.manual || !target?.issued || target.scope !== JSON.stringify([taskId, revision, attemptId])) {
        throw new Error("현재 발행한 인계문의 답변을 직접 반입하세요.");
      }
      return invoke("room:importReply", input);
    },
    copyHandoff(input) {
      const attempt = copyAttempt;
      copyAttempt = undefined;
      if (!attempt || input?.attemptId !== attempt) return Promise.reject(new Error("복사 버튼을 직접 선택하세요."));
      return invoke("room:copyHandoff", input);
    },
    onEvent(listener) {
      if (typeof listener !== "function") throw new TypeError("화면 갱신 함수를 지정하세요.");
      const receive = (_event: Electron.IpcRendererEvent, snapshot: Snapshot) => listener(publicSnapshot(snapshot));
      const unsubscribe = () => {
        ipcRenderer.off("room:event", receive);
        subscriptions.delete(unsubscribe);
      };
      ipcRenderer.on("room:event", receive);
      subscriptions.add(unsubscribe);
      return unsubscribe;
    },
  };
  window.addEventListener("pagehide", () => {
    renewal = undefined;
    authority = undefined;
    active = undefined;
    confirmations.clear();
    targets.clear();
    for (const unsubscribe of subscriptions) unsubscribe();
  }, { once: true });
  contextBridge.exposeInMainWorld("room", room);
}
