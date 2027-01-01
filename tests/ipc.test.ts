import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type { CreateInput, RoomBridge, Snapshot } from "../src/core/room.ts";
import { defaultSharing } from "../src/core/collaboration.ts";
import * as comparison from "../src/core/comparison.ts";
import { allowResource, commands, dispatchRoom } from "../src/main/ipc.ts";
import * as presentation from "../src/renderer/presentation.ts";

const page = "file:///C:/demo/dist/renderer/index.html";
const ref = {
  taskId: "11111111-1111-4111-8111-111111111111",
  attemptId: "22222222-2222-4222-8222-222222222222",
};
const input: CreateInput = {
  sharing: defaultSharing("budget"),
  requestId: "33333333-3333-4333-8333-333333333333",
  request: "합성 예산 검산", assignment: "auto", writer: "codex", workflow: "cross", scenario: "normal",
};

function harness() {
  const frame = { url: page, parent: null, detached: false };
  const owner = { mainFrame: frame, getURL: () => page, isDestroyed: () => false };
  const source = { sender: owner, senderFrame: frame };
  const snapshot: Snapshot = { revision: 0, current: null, projectId: "project-a", history: [] };
  const calls: string[] = [];
  const record = (method: string) => () => {
    calls.push(method);
    return snapshot;
  };
  const actions = {
    create: record("create"), pause: record("pause"), resume: record("resume"), cancel: record("cancel"),
    retry: record("retry"), resolve: record("resolve"), snapshot: record("snapshot"),
    choose: record("choose"), changeFormat: record("format"), selectProject: record("project"),
    prepareHandoff: record("prepare"), updateHandoff: record("update"), copyHandoff: record("copy"),
  };
  return { source, owner, frame, snapshot, calls, actions };
}

test("T03-C | 창, 최상위 프레임, 페이지 URL이 모두 일치해야 한다", () => {
  const { owner, frame, actions, calls } = harness();
  const invoke = (source: Parameters<typeof dispatchRoom>[3]) =>
    dispatchRoom(owner, page, actions, source, "room:getSnapshot", []);
  const source = { sender: owner, senderFrame: frame };
  assert.throws(() => invoke({ ...source, sender: { ...owner } }));
  assert.throws(() => invoke({ ...source, senderFrame: null }));
  assert.throws(() => invoke({ ...source, senderFrame: { ...frame } }));
  assert.throws(() => invoke({ ...source, senderFrame: { ...frame, parent: frame } }));
  frame.detached = true;
  assert.throws(() => invoke(source));
  frame.detached = false;
  frame.url = page + "?other";
  assert.throws(() => invoke(source));
  frame.url = page;
  owner.getURL = () => "https://example.invalid/";
  assert.throws(() => invoke(source));
  owner.getURL = () => page;
  owner.isDestroyed = () => true;
  assert.throws(() => invoke(source));
  assert.equal(calls.length, 0);
});

test("T03-C | 허용되지 않은 채널, 잘못된 형식과 초과 입력을 처리 전에 차단한다", () => {
  const { owner, actions, source, calls } = harness();
  const invoke = (channel: string, ...args: unknown[]) => dispatchRoom(owner, page, actions, source, channel, args);
  for (const invalid of [
    null, [], "실행", Object.create(input), { ...input, requestId: "../../경로" },
    Object.fromEntries(Object.entries(input).filter(([key]) => key !== "sharing")),
    { ...input, sharing: { codex: input.sharing!.codex } }, { ...input, workflow: "parallel" },
    { ...input, request: "   " }, { ...input, request: "가".repeat(2001) }, { ...input, request: "값\0" },
    { ...input, request: 1 }, { ...input, writer: "other" }, { ...input, assignment: "manual!" },
    { ...input, workflow: "agent" }, { ...input, scenario: "live" }, { ...input, mode: "live" },
    { ...input, path: "C:\\demo" }, { ...input, command: "실행" },
    { ...input, maxRounds: 3 }, { ...input, maxRounds: "1" },
    { ...input, workflow: "review" }, { ...input, workflow: "debate" },
    { ...input, subject: "budgetB", scenario: "wrong" }, { ...input, subject: "budgetB", scenario: "conflict" },
  ]) assert.throws(() => invoke("room:createTask", invalid));
  for (const method of ["room:exec", "room:event", "room:openFile", "toString"]) {
    assert.throws(() => invoke(method, ref));
  }
  assert.throws(() => invoke("room:createTask", input, ref));
  assert.throws(() => invoke("room:getSnapshot", undefined));
  assert.throws(() => invoke("room:cancelTask", { ...ref, attemptId: null }));
  assert.throws(() => invoke("room:retryTask", { ...ref, provider: "codex" }));
  assert.throws(() => invoke("room:resolveApproval", { ...ref, approved: "false" }));
  assert.throws(() => invoke("room:resolveApproval", ref));
  assert.throws(() => invoke("room:selectProject", "../project-b"));
  assert.throws(() => invoke("room:choose", { ...ref, choice: "approve" }));
  assert.throws(() => invoke("room:changeFormat", { ...ref, format: "send" }));
  assert.throws(() => invoke("room:createTask", { ...input, subject: "live" }));
  assert.throws(() => invoke("room:createTask", { ...input, projectId: "external" }));
  assert.equal(calls.length, 0);
  invoke("room:createTask", { ...input, request: "가".repeat(2000) });
  assert.deepEqual(calls, ["create"]);
});

test("T03-C | 지정된 로컬 문서, 스크립트, 스타일만 용도에 맞게 허용한다", () => {
  const check = (url: string, resourceType: string, method = "GET") =>
    allowResource(page, { url, resourceType, method });
  assert.ok(check(page, "mainFrame"));
  assert.ok(check(new URL("app.js", page).href, "script"));
  assert.ok(check(new URL("style.css", page).href, "stylesheet"));
  assert.equal(check(page, "mainFrame", "POST"), false);
  assert.equal(check(page, "subFrame"), false);
  assert.equal(check(page, "xhr"), false);
  for (const target of ["../main/index.js", "app.js?x", "app.js#x", "style.css",
    "https://example.invalid/app.js", "data:text/javascript,alert(1)", "file://remote/app.js"]) {
    assert.equal(check(new URL(target, page).href, "script"), false);
  }
});

test("T03-C | preload는 목적별 함수만 노출하고 이벤트 객체를 숨기며 구독을 정리한다", async () => {
  const { owner, source, actions, snapshot, calls } = harness();
  const sent: string[] = [];
  const ipcRenderer = Object.assign(new EventEmitter(), {
    async invoke(channel: string, ...args: unknown[]) {
      sent.push(channel);
      return dispatchRoom(owner, page, actions, source, channel, args);
    },
  });
  const exposed = new Map<string, RoomBridge>();
  const contextBridge = { exposeInMainWorld: (key: string, api: RoomBridge) => exposed.set(key, api) };
  const document = new EventEmitter();
  const window = { get top() { return this; }, addEventListener: document.on.bind(document) };
  const request = new RequestField();
  function run(scope: unknown[], testid = "run") {
    const target = new ConfirmationElement();
    target.dataset = { testid, authority: JSON.stringify(scope) };
    request.dataset.authority = JSON.stringify(scope);
    document.emit("click", { isTrusted: true, target, eventPhase: 1 });
  }
  // 이 프로젝트의 preload만 별도 문맥에 로드한다. 실제 Electron과 시스템 API는 제공하지 않는다.
  const preload = readFileSync(new URL("../src/preload/index.cts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(preload, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  });
  runInNewContext(outputText, {
    exports: {}, window, Event, Element: ConfirmationElement, HTMLButtonElement: ConfirmationElement,
    HTMLTextAreaElement: RequestField, HTMLInputElement: Check, document: { getElementById: () => request }, setTimeout,
    require(name: string) {
      assert.equal(name, "electron");
      return { contextBridge, ipcRenderer };
    },
  });
  assert.deepEqual([...exposed.keys()], ["room"]);
  const room = exposed.get("room");
  assert.ok(room);
  const methods = commands.map(channel => channel.slice(5));
  assert.deepEqual(Object.keys(room).sort(), [...methods, "onEvent", "tools"].sort());
  assert.deepEqual(Object.keys(room.tools).sort(), [
    "decideCopy", "prepareFiles", "previewCopy", "readCopy", "readSource", "runConnector", "setConnector", "status",
  ]);
  await assert.rejects(room.tools.prepareFiles({ ...ref } as never));
  await assert.rejects(room.tools.decideCopy({ ...ref, choice: "save" } as never));
  run(["mock", input.projectId, "budget", input.assignment, input.writer, input.workflow, input.maxRounds, input.scenario,
    ...[input.sharing!.codex, input.sharing!.claude].map(g => [g.approved, g.fields, g.minutes]), input.requestId]);
  await room.createTask(input);
  const unsubscribe = room.onEvent(() => {});
  await room.pauseTask(ref);
  ipcRenderer.emit("room:event", {}, { revision: 1, current: { ...ref, revision: 1, status: "paused" } });
  run([ref.taskId, 1, ref.attemptId, "resume", false], "pause");
  await room.resumeTask(ref);
  await room.cancelTask(ref);
  ipcRenderer.emit("room:event", {}, { revision: 2, current: { ...ref, revision: 1, status: "failed" } });
  run([ref.taskId, 1, ref.attemptId, "retry", false], "retry");
  await room.retryTask(ref);
  await room.resolveApproval({ ...ref, approved: false });
  await assert.rejects(room.choose({ ...ref, choice: "verified" }));
  await room.choose({ ...ref, choice: "cancel" });
  await room.changeFormat({ ...ref, format: "detail" });
  await room.selectProject("project-b");
  assert.equal(await room.getSnapshot(), snapshot);
  request.value = "합성 검산";
  run(["handoff", "project-a", "budget", "auto", "codex", undefined, undefined, undefined, "A", "B", input.requestId]);
  await room.prepareHandoff({ projectId: "project-a", subject: "budget", requestId: input.requestId,
    request: "합성 검산", writer: "codex", assignment: "auto", aliases: { codex: "A", claude: "B" } });
  await room.updateHandoff({ taskId: ref.taskId, revision: 1, action: "pause" });
  const copy = { ...ref, provider: "codex", revision: 1 } as const;
  ipcRenderer.emit("room:event", {}, { revision: 3, handoff: { revision: 1, taskId: ref.taskId, status: "waiting_handoff",
    cards: { codex: { ticket: { attemptId: ref.attemptId }, preview: {} } } } });
  unsubscribe();
  request.id = "codex-reply";
  request.value = "합성";
  run([ref.taskId, 1, ref.attemptId], "codex-paste");
  await room.importReply({ ...copy, action: "paste", text: "합성" });
  await assert.rejects(room.copyHandoff(copy));
  assert.deepEqual(sent, commands.filter(name => name !== "room:copyHandoff"));
  assert.deepEqual(calls, ["create", "pause", "resume", "cancel", "retry", "resolve", "choose", "format",
    "project", "snapshot", "prepare", "update", "update"]);

  const delivered: unknown[][] = [];
  const stop = room.onEvent((...args) => delivered.push(args));
  ipcRenderer.emit("room:event", { sender: ipcRenderer }, snapshot);
  assert.deepEqual(delivered, [[snapshot]]);
  stop();
  stop();
  assert.equal(ipcRenderer.listenerCount("room:event"), 0);
  room.onEvent((...args) => delivered.push(args));
  document.emit("pagehide");
  assert.equal(ipcRenderer.listenerCount("room:event"), 0);
  ipcRenderer.emit("room:event", {}, snapshot);
  assert.equal(delivered.length, 1);
});

class ConfirmationElement {
  isConnected = true;
  dataset: Record<string, string> = {};
  disabled = false;
  closest() { return this; }
  getAttribute() { return null; }
}
class RequestField extends ConfirmationElement { id = "request"; value = input.request; }
class Check extends ConfirmationElement { type = "checkbox"; checked = true; }

function consentHarness(current: object | null, handoff: object | null = null) {
  const events = new EventEmitter();
  const window = { get top() { return this; }, addEventListener: events.on.bind(events) };
  const raw = { revision: 1, current, handoff };
  const forwarded: unknown[] = [];
  const ipcRenderer = Object.assign(new EventEmitter(), {
    async invoke(channel: string, payload: unknown) {
      if (channel !== "room:getSnapshot") forwarded.push(structuredClone(payload));
      return raw;
    },
  });
  let room!: RoomBridge;
  const contextBridge = { exposeInMainWorld(_key: string, value: RoomBridge) { room = value; } };
  class Button extends ConfirmationElement {}
  class Select extends Button { value = "draft"; }
  const field = new RequestField();
  const preload = readFileSync(new URL("../src/preload/index.cts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(preload, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  });
  runInNewContext(outputText, { exports: {}, window, Event, Element: ConfirmationElement, HTMLButtonElement: Button,
    HTMLTextAreaElement: RequestField, HTMLInputElement: Check, document: { getElementById: () => field },
    HTMLSelectElement: Select, setTimeout, require() { return { contextBridge, ipcRenderer }; } });
  room.onEvent(() => {});
  const refresh = () => ipcRenderer.emit("room:event", {}, { ...raw, revision: ++raw.revision });
  refresh();
  function press(testid: string, scope: unknown[], isTrusted = true, selectValue?: string, detail = 1) {
    const select = testid.startsWith("permission-") || selectValue !== undefined;
    const target = select ? Object.assign(new Select(), { value: selectValue ?? "draft" }) : new Button();
    target.dataset = { testid, authority: JSON.stringify(scope) };
    const event = { isTrusted, target, eventPhase: 1, detail, prevented: false, stopped: false,
      preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
    events.emit(select ? "change" : "click", event);
    return event;
  }
  function edit(id: string, value = "auto") {
    const target = Object.assign(new Select(), { id, value });
    events.emit("change", { isTrusted: false, target });
  }
  function check(testid: string, scope: unknown[], isTrusted = true, checked = true) {
    const target = Object.assign(new Check(), { dataset: { testid, authority: JSON.stringify(scope) }, checked });
    events.emit("click", { isTrusted, target, eventPhase: 1 });
    return target;
  }
  function enter(scope: unknown[], isTrusted = true, options: Record<string, unknown> = {}) {
    field.dataset = { authority: JSON.stringify(scope) };
    events.emit("keydown", { isTrusted, target: field, key: "Enter", eventPhase: 1, ...options });
  }
  function key(phase: string, value: string, repeat: boolean) {
    let prevented = false, stopped = false;
    events.emit(phase, { isTrusted: true, target: new Button(), key: value, repeat,
      preventDefault: () => { prevented = true; }, stopImmediatePropagation: () => { stopped = true; } });
    return [prevented, stopped];
  }
  return { room, press, refresh, forwarded, edit, check, field, enter, key };
}

for (const action of ["resume", "retry", "manual-resume"] as const) {
  test("BUG-078 | " + action + " 연속 클릭 거부 후 별도 키보드 입력만 승인", async () => {
    const manual = action === "manual-resume";
    const basic = { taskId: ref.taskId, revision: 3 };
    const { room, press, forwarded } = manual
      ? consentHarness(null, { ...basic, cards: {}, status: "paused" })
      : consentHarness({ ...ref, ...basic, status: action === "resume" ? "paused" : "failed" });
    const id = action === "retry" ? "retry" : "pause";
    const scope = [basic.taskId, basic.revision, ...(manual ? ["manual-resume"] : [ref.attemptId, action, false])];
    const send = () => manual ? room.updateHandoff({ ...basic, action: "resume" }) :
      action === "resume" ? room.resumeTask(ref) : room.retryTask(ref);
    for (const detail of [2, 3]) {
      const click = press(id, scope, true, undefined, detail);
      assert.ok(click.prevented && click.stopped);
      await assert.rejects(send());
    }
    assert.equal(forwarded.length, 0);
    press(id, scope, true, undefined, 0);
    await send();
    assert.equal(forwarded.length, 1);
  });
}

for (const value of ["Enter", " "]) {
  test("BUG-078 | " + (value === " " ? "Space" : value) + " 버튼 자동 반복만 차단", () => {
    const { key } = consentHarness(null);
    for (const phase of ["keydown", "keypress", "keyup"]) {
      assert.deepEqual(key(phase, value, true), [true, true]);
      assert.deepEqual(key(phase, value, false), [false, false]);
      assert.deepEqual(key(phase, "ArrowDown", true), [false, false]);
    }
  });
}

for (const n of [0, 1, 2, undefined] as const) {
  test("BUG-088 | 예약 2건 중 실행 확인 " + (n ?? "자료 없음"), () => {
    const attempts = (["codex", "claude"] as const).map((provider, i) => ({
      provider, attemptId: [ref.attemptId, input.requestId][i]!, revision: 1, stepId: "initial-" + provider,
      role: i ? "reviewer" as const : "writer" as const, phase: "initial" as const, round: 0,
      status: "interrupted" as const,
    }));
    const ids = n === undefined ? undefined : attempts.slice(0, n).map(a => a.attemptId);
    const work = { calls: 2, attempts };
    const expected = "예약 포함 시도 2건 · 실행 확인 ";
    assert.equal(presentation.attemptSummary(work, ids), expected + (n === undefined ? "자료 없음" : n + "건"));
    assert.equal(presentation.attemptSummary(work, [ref.taskId]), expected + "자료 없음");
    assert.equal(presentation.attemptSummary(work, [ref.attemptId, ref.attemptId]), expected + "자료 없음");
  });
}

for (const action of ["resume", "retry", "manual-resume"] as const) {
  test("BUG-067 같은 세션 | " + action + " · 단일 직접 입력과 작업·버전·시도·동작 일치", async () => {
    const manual = action === "manual-resume";
    const basic = { taskId: ref.taskId, revision: 3 };
    const { room, press, refresh, forwarded } = manual
      ? consentHarness(null, { ...basic, cards: {}, status: "paused" })
      : consentHarness({ ...ref, ...basic, status: action === "resume" ? "paused" : "failed" });
    const id = action === "retry" ? "retry" : "pause";
    const scope = [basic.taskId, basic.revision, ...(manual ? ["manual-resume"] : [ref.attemptId, action, false])];
    const send = () => manual ? room.updateHandoff({ ...basic, action: "resume" }) :
      action === "resume" ? room.resumeTask(ref) : room.retryTask(ref);
    await assert.rejects(send());
    press(id, scope, false);
    await assert.rejects(send());
    press(id, scope).eventPhase = 0;
    await assert.rejects(send());
    press(id, scope);
    refresh();
    await assert.rejects(send());
    for (const index of scope.keys()) {
      press(id, scope.with(index, index === 1 ? 2 : input.requestId));
      await assert.rejects(send());
    }
    press(id === "pause" ? "retry" : "pause", scope);
    await assert.rejects(send());
    assert.equal(forwarded.length, 0);
    press(id, scope);
    await send();
    await assert.rejects(send());
    assert.deepEqual(forwarded, [manual ? { ...basic, action: "resume" } : ref]);
  });
}

for (const provider of ["codex", "claude"] as const) {
  test("BUG-073 인계 반입 | " + provider + " · 입력 본문·시도·대상과 직접 클릭 또는 Enter를 일치시킨다", async () => {
    const reply = { ...ref, provider, revision: 3, action: "paste" as const, text: "9명, 18000000원 " };
    const card = { preview: { previewId: input.requestId }, ticket: { attemptId: ref.attemptId } };
    const view = { taskId: ref.taskId, revision: reply.revision, cards: { [provider]: card }, status: "waiting_handoff" };
    const { room, press, field, enter, refresh, forwarded } = consentHarness(null, view);
    const send = () => room.importReply(reply);
    const scope = [ref.taskId, reply.revision, ref.attemptId];
    const id = provider + "-paste";
    field.value = reply.text;
    field.id = provider + "-reply";
    field.dataset.authority = JSON.stringify(scope);
    await assert.rejects(send());
    press(id, scope, false);
    await assert.rejects(send());
    enter(scope, false);
    await assert.rejects(send());
    press(id, scope, true, reply.text);
    await assert.rejects(send(), "선택 상자 변경을 답변 반입으로 사용");
    for (const options of [{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }, { repeat: true }]) {
      enter(scope, true, options);
      await assert.rejects(send());
    }
    press(id, scope).eventPhase = 0;
    await assert.rejects(send());
    press(id, scope);
    refresh();
    await assert.rejects(send());
    for (const change of [{ taskId: input.requestId }, { revision: 1 }, { attemptId: input.requestId },
      { text: reply.text.trim() }, { provider: provider === "codex" ? "claude" as const : "codex" as const }]) {
      press(id, scope);
      await assert.rejects(room.importReply({ ...reply, ...change }));
      await assert.rejects(send());
    }
    enter([ref.taskId, reply.revision, input.requestId]);
    await assert.rejects(room.importReply({ ...reply, attemptId: input.requestId }));
    for (const state of [{ confirmAgain: true }, { answer: "이미 반입한 답변" }, { failed: true }]) {
      const blocked = consentHarness(null, { ...view, cards: { [provider]: { ...card, ...state } } });
      blocked.field.value = reply.text;
      blocked.field.id = provider + "-reply";
      blocked.enter(scope);
      await assert.rejects(blocked.room.importReply(reply));
      assert.equal(blocked.forwarded.length, 0);
    }
    assert.equal(forwarded.length, 0);
    enter(scope);
    await send();
    await assert.rejects(send());
    press(id, scope);
    await send();
    await assert.rejects(send());
    assert.deepEqual(forwarded, [reply, reply]);
  });
}

test("BUG-076 제공자 영역 | 미실행·재예약 대기 식별자를 실제 시도로 표시하지 않는다", () => {
  // JSX 대역은 자식 텍스트만 이어 붙인다. 실제 창의 표시와 조작은 별도 Windows 시험에서 확인한다.
  const source = readFileSync(new URL("../src/renderer/Panels.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023, jsx: ts.JsxEmit.ReactJSX },
  });
  const panels = {} as { ProviderPanel(props: object): string };
  const jsx = (_type: unknown, props: { children?: unknown }) => [props.children].flat(Infinity).join("");
  runInNewContext(outputText, { exports: panels, require(name: string) {
    if (name === "react/jsx-runtime") return { jsx, jsxs: jsx };
    if (name === "./presentation.ts") return presentation;
    if (name === "../core/comparison.ts") return comparison;
    return {};
  } });
  const render = (attempts: object[]) => panels.ProviderPanel({ provider: "codex", writer: "codex", subject: "budget",
    work: { providers: { codex: { ...ref, status: "queued" } }, attempts, events: [], calls: attempts.length } });
  const expected = "시도 " + ref.attemptId.slice(0, 8);
  assert.ok(!render([]).includes(expected));
  assert.ok(!render([{ provider: "claude", attemptId: ref.attemptId }]).includes(expected));
  assert.ok(!render([{ provider: "codex", attemptId: input.requestId }]).includes(expected));
  assert.ok(render([{ provider: "codex", attemptId: ref.attemptId }]).includes(expected));
});

test("08-1 문서 | 최초 조작에 연결한 판본·방향별 기한을 바꾸거나 승인을 재사용할 수 없다", async () => {
  const { room, press, forwarded, field } = consentHarness(null);
  const sharing = defaultSharing("comparison");
  const draft = { ...input, projectId: "project-a", subject: "comparison", maxRounds: 1, sharing,
    document: comparison.comparisonSource("comparison").binding } as const;
  const scope = ["mock", "project-a", "comparison", "auto", "codex", "cross", 1, "normal",
    ...[sharing.codex, sharing.claude].map(g => [g.approved, g.fields, g.minutes]), draft.document, input.requestId];
  field.dataset.authority = JSON.stringify(scope);
  press("run", scope, false);
  await assert.rejects(room.createTask(draft));
  press("run", scope);
  await assert.rejects(room.createTask({ ...draft, document: comparison.comparisonSource("comparisonB").binding }));
  press("run", scope);
  await assert.rejects(room.createTask({ ...draft, sharing: { ...sharing, claude: { ...sharing.claude, minutes: 1 } } }));
  assert.equal(forwarded.length, 0);
  press("run", scope);
  await room.createTask(draft);
  await assert.rejects(room.createTask(draft));
  assert.equal(forwarded.length, 1);
});

for (const mode of ["mock", "handoff"] as const) {
  test("BUG-059 기본 최초 지시 | " + mode + " · 직접 호출·합성·원문/식별자 교체·재사용 거부", async () => {
    const { room, press, forwarded, field, enter, refresh } = consentHarness(null);
    const draft = { ...input, projectId: "project-a", subject: "budget", maxRounds: 2 } as const;
    const { sharing, ...common } = draft;
    const send = (patch: Partial<Pick<CreateInput, "request" | "requestId">> = {}) => mode === "mock"
      ? room.createTask({ ...draft, ...patch })
      : room.prepareHandoff({ ...common, scenario: "normal", aliases: { codex: "A", claude: "B" }, ...patch });
    const scope = [mode, "project-a", "budget", "auto", "codex", "cross", 2, "normal",
      ...(mode === "mock" ? [sharing!.codex, sharing!.claude].map(g => [g.approved, g.fields, g.minutes]) : ["A", "B"]),
      input.requestId];
    field.dataset.authority = JSON.stringify(scope);
    await assert.rejects(send());
    press("run", scope, false);
    await assert.rejects(send());
    enter(scope, false);
    await assert.rejects(send());
    press("run", scope).eventPhase = 0;
    await assert.rejects(send());
    press("run", scope);
    refresh();
    await assert.rejects(send());
    press("run", scope);
    await assert.rejects(send({ requestId: ref.attemptId }));
    press("run", scope);
    field.value = "바꾼 요청";
    await assert.rejects(send({ request: field.value }));
    await assert.rejects(send());
    assert.equal(forwarded.length, 0);
    field.value = input.request;
    enter(scope);
    await send();
    await assert.rejects(send());
    assert.equal(forwarded.length, 1);
  });
}

for (const omitted of ["review", "confirm", "reshare"]) {
  test("BUG-059 개별 인계 | " + omitted + " · 합성·취소·다른 제공자·다른 발췌·재사용 차단", async () => {
    const basic = { taskId: ref.taskId, revision: 1 };
    const preview = { previewId: input.requestId, replyTo: ref.attemptId };
    const view = { ...basic, status: "waiting_approval", cards: { codex: { preview } } };
    const { room, press, check, forwarded } = consentHarness(null, view);
    const scope = [ref.taskId, 1, preview.previewId];
    const id = "codex-" + omitted;
    const issue = () => {
      press("codex-issue", scope);
      return room.updateHandoff({ ...basic, action: "issue", provider: "codex", previewId: preview.previewId,
        reviewed: true, subscriptionOnly: true, reshare: true });
    };
    function otherChecks() {
      for (const name of ["review", "confirm", "reshare"]) if (name !== omitted) check("codex-" + name, scope);
    }
    otherChecks();
    check(id, scope, false);
    await assert.rejects(issue());
    otherChecks();
    check(id, scope);
    check(id, scope, true, false);
    await assert.rejects(issue());
    otherChecks();
    check("claude-" + omitted, scope);
    check(id, [ref.taskId, 1, ref.attemptId]);
    await assert.rejects(issue());
    assert.equal(forwarded.length, 0);
    otherChecks();
    check(id, scope);
    await issue();
    await assert.rejects(issue());
    assert.equal(forwarded.length, 1);
  });
}

for (const action of ["fail", "retry"] as const) {
  test("BUG-059 수동 인계 | " + action + " · 결과 없음 확인과 새 시도 준비의 합성 조작 차단", async () => {
    const card = { ticket: { attemptId: ref.attemptId }, preview: { previewId: input.requestId } };
    const basic = { taskId: ref.taskId, revision: 1 };
    const view = action === "fail"
      ? { ...basic, status: "waiting_handoff", cards: { claude: card } }
      : { ...basic, status: "waiting_decision", pending: "retry", cards: { claude: { ...card, failed: true } } };
    const { room, press, check, forwarded } = consentHarness(null, view);
    const scope = [ref.taskId, 1, ...(action === "fail" ? [ref.attemptId] : [])];
    const id = "claude-" + action;
    const send = () => room.updateHandoff(action === "fail"
      ? { ...basic, action, provider: "claude", attemptId: ref.attemptId }
      : { ...basic, action, provider: "claude" });
    press(id, scope, false);
    await assert.rejects(send());
    if (action === "fail") {
      check("claude-empty", scope, false);
      press(id, scope);
      await assert.rejects(send());
      check("claude-empty", scope);
    }
    assert.equal(forwarded.length, 0);
    press(id, scope);
    await send();
    await assert.rejects(send());
    assert.equal(forwarded.length, 1);
  });
}

for (const change of ["role", "window", "restore-fields", "restore-direction", "manual"] as const) {
  test("08-1 초안 승인 | " + change + " · 편집 뒤 동일 범위의 실행 입력 1회만 승인", async () => {
    const { room, press, forwarded, edit, field } = consentHarness(null);
    const draft: CreateInput = { ...input, projectId: "project-a", subject: "budget", maxRounds: 2, sharing: defaultSharing("budget") };
    if (change === "role") {
      draft.writer = "claude";
      draft.assignment = "manual";
    } else if (change === "window") draft.sharing!.codex.minutes = 4;
    else if (change === "restore-fields") edit("share-exclude-codex-1");
    else if (change === "restore-direction") edit("share-deny-claude");
    const manual = { request: input.request, requestId: input.requestId, workflow: "cross", maxRounds: 2,
      projectId: "project-a", subject: "budget", scenario: "normal",
      assignment: "manual", writer: "claude", aliases: { codex: "A", claude: "B" } } as const;
    const send = () => change === "manual" ? room.prepareHandoff(manual) : room.createTask(draft);
    const scope = change === "manual"
      ? ["handoff", "project-a", "budget", "manual", "claude", "cross", 2, "normal", "A", "B"]
      : ["mock", "project-a", "budget", draft.assignment, draft.writer, "cross", 2, "normal",
          ...[draft.sharing!.codex, draft.sharing!.claude].map(g => [g.approved, g.fields, g.minutes])];
    scope.push(input.requestId);
    field.dataset.authority = JSON.stringify(scope);
    if (change === "role") {
      const restored = consentHarness(null);
      restored.edit("assignment", "auto");
      await assert.rejects(restored.room.createTask(input), "직접 지정에서 자동 배정으로 변경");
    }
    press("run", scope, false);
    await assert.rejects(send());
    press("run", [...scope, "위조"]);
    await assert.rejects(send());
    assert.equal(forwarded.length, 0);
    press("run", scope);
    await send();
    await assert.rejects(send());
    assert.equal(forwarded.length, 1);
  });
}

for (const action of ["reassign", "approve", "verified", "original", "extension"] as const) {
  test("08-1 승인 범위 | " + action + " · 합성 클릭, 만료, 다른 대상, 재사용 차단", async () => {
    const current = { ...ref, revision: 1, status: action === "approve" ? "waiting_approval" : "waiting_decision",
      pending: action === "approve" ? "share" : action === "reassign" ? "role" : "decision",
      subject: action === "original" || action === "extension" ? "uncertain" : "budget" };
    const { room, press, refresh, forwarded } = consentHarness(current);
    const send = () => action === "approve" ? room.resolveApproval({ ...ref, approved: true }) : room.choose({ ...ref, choice: action });
    const id = action === "approve" ? action : "decision-" + action;
    const scope = [ref.taskId, 1, ref.attemptId];
    press(id, scope, false);
    await assert.rejects(send());
    await assert.rejects(send());
    for (const invalid of [[input.requestId, 1, ref.attemptId], [ref.taskId, 2, ref.attemptId], [ref.taskId, 1, input.requestId]]) {
      press(id, invalid);
      await assert.rejects(send());
    }
    press("decision-cancel", scope);
    await assert.rejects(send());
    press(id, scope).eventPhase = 0;
    await assert.rejects(send());
    press(id, scope);
    refresh();
    await assert.rejects(send());
    press(id, scope);
    await assert.rejects(room.choose({ ...ref, choice: action === "original" ? "extension" : "original" }));
    await assert.rejects(send());
    assert.equal(forwarded.length, 0);
    press(id, scope);
    await send();
    await assert.rejects(send());
    assert.equal(forwarded.length, 1);
  });
}

for (const manual of ["choose", "issue", "revise"] as const) {
  test("08-1 인계 권한 | " + manual + " · 합성 조작 및 다른 버전 차단", async () => {
    const basic = { taskId: ref.taskId, revision: 1 };
    const previewId = input.requestId;
    const view = { ...basic, status: manual === "choose" ? "waiting_decision" : manual === "revise" ? "paused" : "waiting_approval",
      pending: manual === "choose" ? "role" : undefined, cards: { claude: { preview: { previewId, replyTo: ref.attemptId } } } };
    const { room, press, forwarded, check } = consentHarness(null, view);
    const action = manual === "choose" ? { ...basic, action: manual, choice: "reassign" } as const :
      manual === "issue" ? { ...basic, action: manual, previewId, provider: "claude", reviewed: true, subscriptionOnly: true, reshare: true } as const :
      { ...basic, action: manual, assignment: "manual", writer: "claude", aliases: { codex: "A", claude: "B" } } as const;
    const id = manual === "choose" ? "manual-reassign" : manual === "issue" ? "claude-issue" : "apply-settings";
    const scope = [basic.taskId, 1, ...(manual === "issue" ? [previewId] : manual === "revise" ? ["manual", "claude", "A", "B"] : [])];
    press(id, scope, false);
    await assert.rejects(room.updateHandoff(action));
    press(id, scope);
    await assert.rejects(room.updateHandoff({ ...action, revision: 2 }));
    assert.equal(forwarded.length, 0);
    if (manual === "issue") for (const name of ["review", "confirm", "reshare"]) check("claude-" + name, scope);
    press(id, scope);
    await room.updateHandoff(action);
    await assert.rejects(room.updateHandoff(action));
    assert.equal(forwarded.length, 1);
  });
}

test("08-1 도구 권한 | 허용은 해당 작업의 서비스·권한 직접 선택, 해제는 즉시", async () => {
  const current = { ...ref, revision: 1, status: "completed" };
  const { room, press, forwarded } = consentHarness(current);
  const request = { taskId: ref.taskId, revision: 1, projectId: "project-a", mode: "mock", subject: "budget",
    writer: "codex", service: "slack", permission: "draft" } as const;
  const id = "permission-slack", scope = [ref.taskId, 1];
  press(id, scope, false);
  await assert.rejects(room.tools.setConnector(request));
  press(id, scope);
  await assert.rejects(room.tools.setConnector({ ...request, permission: "read" }));
  press("permission-other", scope);
  await assert.rejects(room.tools.setConnector(request));
  assert.equal(forwarded.length, 0);
  press(id, scope);
  await room.tools.setConnector(request);
  await assert.rejects(room.tools.setConnector(request));
  await room.tools.setConnector({ ...request, permission: "off" });
  assert.equal(forwarded.length, 2);
});

for (const action of ["resume", "retry"] as const) {
  test("08-1 재승인 | " + action + " 응답·구독에서 확인값 숨김, 입력과 묶인 시도에 한 번만 사용", async () => {
    const current = { ...ref, revision: 2, status: action === "resume" ? "paused" : "failed" };
    const raw = { revision: 4, current, reapproval: input.requestId };
    const forwarded: unknown[] = [];
    const ipcRenderer = Object.assign(new EventEmitter(), {
      async invoke(channel: string, payload: unknown) {
        if (channel !== "room:getSnapshot") forwarded.push(structuredClone(payload));
        return raw;
      },
    });
    const scope = (id: string) => JSON.stringify([id, current.revision, ref.attemptId, action, true]);
    class Button {
      disabled = false;
      dataset = { testid: action === "resume" ? "pause" : "retry", authority: scope(ref.taskId) };
      closest() { return this; }
      getAttribute() { return null; }
    }
    const events = new EventEmitter();
    const window = { get top() { return this; }, addEventListener: events.on.bind(events) };
    let room!: RoomBridge;
    const contextBridge = { exposeInMainWorld(_key: string, value: RoomBridge) { room = value; } };
    const preload = readFileSync(new URL("../src/preload/index.cts", import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(preload, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
    });
    runInNewContext(outputText, { exports: {}, window, Event, Element: Button, HTMLButtonElement: Button,
      setTimeout, require() { return { contextBridge, ipcRenderer }; } });
    const check = (view: Snapshot) => {
      assert.ok(view.needsReapproval);
      assert.ok(!("reapproval" in view));
      assert.ok(!JSON.stringify(view).includes(input.requestId));
    };
    check(await room.getSnapshot());
    room.onEvent(check);
    ipcRenderer.emit("room:event", {}, raw);
    const send = room[action === "resume" ? "resumeTask" : "retryTask"];
    const wrong = room[action === "resume" ? "retryTask" : "resumeTask"];
    const target = new Button();
    const click = { isTrusted: true, target, eventPhase: 1 };
    await assert.rejects(send({ ...ref, reapproval: raw.reapproval } as typeof ref));
    events.emit("click", { ...click, isTrusted: false });
    await assert.rejects(send(ref));
    events.emit("click", click);
    await assert.rejects(wrong(ref));
    events.emit("click", click);
    await assert.rejects(send({ ...ref, attemptId: input.requestId }));
    events.emit("click", click);
    click.eventPhase = 0;
    await assert.rejects(send(ref));
    click.eventPhase = 1;
    events.emit("click", click);
    ipcRenderer.emit("room:event", {}, { ...raw, revision: 5 });
    await assert.rejects(send(ref));
    target.dataset.authority = scope(input.requestId);
    events.emit("click", click);
    await assert.rejects(send(ref));
    assert.equal(forwarded.length, 0);
    target.dataset.authority = scope(ref.taskId);
    events.emit("click", click);
    check(await send(ref));
    await assert.rejects(send(ref));
    assert.deepEqual(forwarded, [{ ...ref, reapproval: raw.reapproval }]);
  });
}
