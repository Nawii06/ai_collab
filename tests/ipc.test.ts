import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type { CreateInput, RoomBridge, Snapshot } from "../src/core/room.ts";
import { allowResource, commands, dispatchRoom } from "../src/main/ipc.ts";

const page = "file:///C:/demo/dist/renderer/index.html";
const ref = {
  taskId: "11111111-1111-4111-8111-111111111111",
  attemptId: "22222222-2222-4222-8222-222222222222",
};
const input: CreateInput = {
  requestId: "33333333-3333-4333-8333-333333333333",
  request: "합성 예산 검산", assignment: "auto", writer: "codex", workflow: "review", scenario: "normal",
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
    { ...input, request: "   " }, { ...input, request: "가".repeat(2001) }, { ...input, request: "값\0" },
    { ...input, request: 1 }, { ...input, writer: "other" }, { ...input, assignment: "manual!" },
    { ...input, workflow: "agent" }, { ...input, scenario: "live" }, { ...input, mode: "live" },
    { ...input, path: "C:\\demo" }, { ...input, command: "실행" },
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
  // 이 프로젝트의 preload만 별도 문맥에 로드한다. 실제 Electron과 시스템 API는 제공하지 않는다.
  const preload = readFileSync(new URL("../src/preload/index.cts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(preload, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  });
  runInNewContext(outputText, {
    exports: {}, window,
    require(name: string) {
      assert.equal(name, "electron");
      return { contextBridge, ipcRenderer };
    },
  });
  assert.deepEqual([...exposed.keys()], ["room"]);
  const room = exposed.get("room");
  assert.ok(room);
  const methods = commands.map(channel => channel.slice(5));
  assert.deepEqual(Object.keys(room).sort(), [...methods, "onEvent"].sort());
  await room.createTask(input);
  await room.pauseTask(ref);
  await room.resumeTask(ref);
  await room.cancelTask(ref);
  await room.retryTask(ref);
  await room.resolveApproval({ ...ref, approved: false });
  await room.choose({ ...ref, choice: "verified" });
  await room.changeFormat({ ...ref, format: "detail" });
  await room.selectProject("project-b");
  assert.equal(await room.getSnapshot(), snapshot);
  assert.deepEqual(sent, commands);
  assert.deepEqual(calls, ["create", "pause", "resume", "cancel", "retry", "resolve", "choose", "format", "project", "snapshot"]);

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
