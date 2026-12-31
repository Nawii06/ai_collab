import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import type { Provider } from "../src/core/contracts.ts";
import type { ManualCopy, ManualStart, ManualView } from "../src/core/manual.ts";
import type { CreateInput } from "../src/core/room.ts";
import { dispatchRoom } from "../src/main/ipc.ts";
import { Session } from "../src/main/session.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

const page = "file:///C:/demo/dist/renderer/index.html";
const fields = { assignment: "auto", writer: "codex", subject: "budget", projectId: "project-a" } as const;

function manual(): ManualStart {
  return { ...fields, requestId: randomUUID(), request: "인계원문표식", aliases: { codex: "A", claude: "B" } };
}

function mock(): CreateInput {
  return { ...fields, requestId: randomUUID(), request: "합성 예산", workflow: "parallel", scenario: "normal" };
}

function setup(t: TestContext) {
  const frame = { url: page, parent: null, detached: false };
  const owner = { mainFrame: frame, getURL: () => page, isDestroyed: () => false };
  const source = { sender: owner, senderFrame: frame };
  const db = new SqliteStore(":memory:");
  const save = t.mock.method(db, "save");
  const copies: string[] = [];
  const room = new Session(() => {}, 1000, db, text => { copies.push(text); });
  t.after(() => room.dispose());
  const invoke = (channel: string, ...args: unknown[]) => dispatchRoom(owner, page, room, source, channel, args);
  const start = (input = manual()) => invoke("room:prepareHandoff", input).handoff!;
  const act = (input: unknown) => invoke("room:updateHandoff", input).handoff!;
  return { db, save, room, owner, frame, source, copies, invoke, start, act };
}

function ref({ taskId, revision }: ManualView) {
  return { taskId, revision };
}

function issue(view: ManualView, provider: Provider) {
  return { ...ref(view), action: "issue", provider, previewId: view.cards[provider].preview.previewId,
    reviewed: true, subscriptionOnly: true } as const;
}

function copy(view: ManualView, provider: Provider): ManualCopy {
  return { ...ref(view), provider, attemptId: view.cards[provider].ticket!.attemptId };
}

test("T03-B · D09 | 인계·모의 작업은 명시적으로 전환하고 같은 요청과 동시 실행을 차단한다", t => {
  const { room, invoke, start, act, copies, db } = setup(t);
  const request = manual();
  const preview = start(request);
  const initial = room.snapshot();
  assert.equal(preview.mode, "handoff");
  assert.equal(initial.current, null);
  assert.deepEqual(start(request), preview);
  assert.throws(() => start());
  assert.throws(() => invoke("room:createTask", mock()));
  assert.throws(() => invoke("room:selectProject", "project-b"));
  assert.deepEqual(room.snapshot(), initial);
  act({ ...ref(preview), action: "cancel" });
  assert.throws(() => invoke("room:createTask", { ...mock(), requestId: request.requestId }));
  const input = mock();
  const pending = invoke("room:createTask", input);
  assert.equal(pending.current?.task.mode, "mock");
  assert.equal(pending.handoff, undefined);
  assert.equal(pending.handoffHistory?.[0]?.status, "cancelled");
  assert.deepEqual(invoke("room:createTask", input), { ...pending,
    receipt: { duplicate: true, taskId: pending.current!.taskId, requestId: input.requestId, mode: "mock" } });
  assert.deepEqual(invoke("room:prepareHandoff", request), { ...pending,
    receipt: { duplicate: true, taskId: preview.taskId, requestId: request.requestId, mode: "handoff" } });
  assert.throws(() => start());
  const { taskId, attemptId } = pending.current!;
  invoke("room:pauseTask", { taskId, attemptId });
  assert.throws(() => start());
  invoke("room:cancelTask", { taskId, attemptId });
  assert.throws(() => start({ ...manual(), requestId: input.requestId }));
  const fresh = start();
  assert.notEqual(fresh.taskId, preview.taskId);
  assert.throws(() => invoke("room:resumeTask", { taskId, attemptId }));
  assert.throws(() => act({ ...ref(preview), action: "cancel" }));
  assert.deepEqual(room.snapshot().handoff, fresh);
  assert.deepEqual(db.history("project-a").map(work => work.task.mode), ["mock"]);
  assert.equal(copies.length, 0);
});

test("T03-B · D02 | 미승인 인계는 복사하지 않고 동일 발행을 다시 복사해도 시도는 한 건이다", t => {
  const { room, start, act, invoke, copies, save } = setup(t);
  const initial = start();
  const old = issue(initial, "codex");
  const changed = act({ ...ref(initial), action: "fields", provider: "codex", previewId: old.previewId, fields: ["cancelled"] });
  const approve = issue(changed, "codex");
  for (const input of [old, { ...approve, reviewed: false }, { ...approve, subscriptionOnly: false },
    { ...approve, provider: "claude" }]) assert.throws(() => act(input));
  assert.throws(() => invoke("room:copyHandoff", { ...ref(changed), provider: "codex", attemptId: randomUUID() }));
  assert.deepEqual(room.snapshot().handoff, changed);
  assert.equal(changed.used, 0);
  const issued = act(approve);
  assert.deepEqual(act(approve), issued);
  assert.equal(issued.used, 1);
  const selected = copy(issued, "codex");
  assert.equal(copies.length, 0);
  const snapshot = room.snapshot();
  for (let i = 0; i < 2; i++) assert.deepEqual(invoke("room:copyHandoff", selected), snapshot);
  assert.deepEqual(copies, ["취소 1명", "취소 1명"]);
  assert.equal(save.mock.callCount(), 0);
});

test("T03-C · D01 | 인계 IPC는 동일 창의 최상위 프레임과 목적별 입력만 받아 복사·반입한다", t => {
  const { room, owner, frame, source, start, invoke, act, copies } = setup(t);
  const input = manual();
  for (const change of [{ mode: "live" }, { projectId: "project-b" }, { aliases: { codex: "A", claude: "C" } },
    { aliases: { ...input.aliases, account: "합성" } }, { request: "가".repeat(2001) }]) {
    assert.throws(() => invoke("room:prepareHandoff", { ...input, ...change }));
  }
  const card = act(issue(start(input), "claude"));
  const selected = copy(card, "claude");
  const paste = { ...selected, action: "paste", text: "합성" };
  const before = room.snapshot();
  for (const other of [{ ...source, sender: { ...owner } }, { ...source, senderFrame: null },
    { ...source, senderFrame: { ...frame, parent: frame } }]) {
    assert.throws(() => dispatchRoom(owner, page, room, other, "room:copyHandoff", [selected]));
    assert.throws(() => dispatchRoom(owner, page, room, other, "room:importReply", [paste]));
  }
  assert.throws(() => invoke("room:copyHandoff", selected, "합성"));
  assert.throws(() => invoke("room:copyHandoff", { ...selected, text: "임의 본문" }));
  assert.throws(() => invoke("room:readClipboard", selected));
  assert.throws(() => invoke("room:openLive", input));
  assert.throws(() => act(paste));
  assert.throws(() => invoke("room:importReply", issue(card, "codex")));
  for (const change of [{ alias: "A" }, { provider: "codex" }, { attemptId: randomUUID() },
    { taskId: randomUUID() }, { revision: 0 }, { revision: card.revision + 1 }]) {
    assert.throws(() => invoke("room:copyHandoff", { ...selected, ...change }));
    assert.throws(() => invoke("room:importReply", { ...paste, ...change }));
  }
  assert.deepEqual(room.snapshot(), before);
  assert.equal(copies.length, 0);
});

test("T03-B · D09 | 재개 직전 역할과 별칭 변경은 이전 동의를 폐기하고 일시정지·취소 뒤 지연 반입을 차단한다", t => {
  const { room, start, act, invoke, copies } = setup(t);
  const first = start();
  const change = { action: "revise", assignment: "manual", writer: "claude", aliases: { codex: "B", claude: "A" } };
  const paused = act({ ...ref(first), action: "pause" });
  const edited = act({ ...ref(paused), ...change });
  assert.throws(() => act({ ...ref(paused), action: "resume" }));
  const ready = act({ ...ref(edited), action: "resume" });
  assert.equal(ready.cards.codex.preview.alias, "B");
  assert.equal(ready.cards.claude.preview.role, "writer");
  assert.throws(() => act({ ...issue(first, "codex"), ...ref(ready) }));
  const issued = act(issue(ready, "codex"));
  const selected = copy(issued, "codex");
  const again = act({ ...ref(issued), action: "pause" });
  assert.throws(() => act({ ...ref(again), ...change }));
  assert.throws(() => invoke("room:copyHandoff", { ...selected, ...ref(again) }));
  const resumed = act({ ...ref(again), action: "resume" });
  assert.equal(resumed.used, 1);
  const delayed = { ...selected, action: "paste", text: "지연표식" };
  assert.throws(() => invoke("room:importReply", delayed));
  assert.throws(() => invoke("room:copyHandoff", selected));
  const cancelled = act({ ...ref(resumed), action: "cancel" });
  assert.throws(() => invoke("room:importReply", { ...delayed, ...ref(cancelled) }));
  assert.throws(() => invoke("room:copyHandoff", copy(resumed, "codex")));
  assert.deepEqual(room.snapshot().handoff, cancelled);
  assert.equal(copies.length, 0);
});

test("T03-B · D02 | 반입한 본문은 현재 카드에만 보이고 이력·다른 프로젝트·SQLite에는 원문이 없다", t => {
  const { db, save, room, start, act, invoke, copies } = setup(t);
  const first = act(issue(start(), "codex"));
  const both = act(issue(first, "claude"));
  assert.equal(both.status, "waiting_handoff");
  const reply = { ...copy(both, "codex"), action: "paste", text: "<script>반입원문표식</script>" };
  const partial = invoke("room:importReply", reply);
  assert.equal(partial.handoff?.cards.codex.answer, reply.text);
  assert.equal(partial.handoff?.cards.codex.label, "사용자 입력 · 출처 미검증");
  assert.equal(partial.handoff?.status, "waiting_handoff");
  assert.throws(() => invoke("room:importReply", { ...reply, text: "9명, 18000000원" }));
  assert.throws(() => invoke("room:copyHandoff", copy(both, "codex")));
  assert.deepEqual(room.snapshot(), partial);
  const done = invoke("room:importReply", { ...copy(both, "claude"), action: "paste", text: "9명, 18000000원" });
  assert.equal(done.handoff?.status, "uncertain");
  assert.equal(done.handoffHistory?.[0]?.imported, 2);
  assert.doesNotMatch(JSON.stringify([done.handoffHistory, done.handoff?.events, done.handoff?.cards.claude]), /원문표식/);
  const other = invoke("room:selectProject", "project-b");
  assert.equal(other.handoffHistory, undefined);
  assert.equal(other.handoff, undefined);
  assert.throws(() => invoke("room:importReply", reply));
  const back = invoke("room:selectProject", "project-a");
  assert.deepEqual(back.handoffHistory, done.handoffHistory);
  assert.doesNotMatch(JSON.stringify(back), /원문표식/);
  assert.equal(back.handoff?.status, "uncertain");
  assert.throws(() => invoke("room:importReply", reply));
  assert.notEqual(start().taskId, back.handoff?.taskId);
  assert.deepEqual(db.history("project-a"), []);
  assert.equal(save.mock.callCount(), 0);
  assert.equal(copies.length, 0);
});

test("T03-B · D02 | 서로 다른 발행의 두 답변이 검산에 맞을 때만 완료하고 창 종료 뒤 요청을 거부한다", t => {
  const { room, save, copies, start, act, invoke } = setup(t);
  const first = act(issue(start(), "codex"));
  const both = act(issue(first, "claude"));
  const a = copy(both, "codex");
  const b = copy(both, "claude");
  assert.notEqual(a.attemptId, b.attemptId);
  const reply = { ...a, action: "paste", text: "9명, 18,000,000원" };
  assert.throws(() => invoke("room:importReply", { ...reply, attemptId: b.attemptId }));
  invoke("room:importReply", reply);
  const completed = invoke("room:importReply", { ...b, action: "paste", text: "9명, 18000000원" });
  assert.ok(completed.handoff);
  assert.equal(completed.handoff.status, "completed");
  assert.match(completed.handoff.summary, /로컬 검산 완료.*9명.*18,000,000원/);
  const next = act(issue(start(), "claude"));
  const valid = copy(next, "claude");
  assert.throws(() => invoke("room:importReply", reply));
  room.dispose();
  assert.throws(() => invoke("room:copyHandoff", valid));
  assert.throws(() => invoke("room:importReply", { ...valid, action: "paste", text: "지연" }));
  assert.throws(() => start());
  assert.equal(save.mock.callCount(), 0);
  assert.equal(copies.length, 0);
});
