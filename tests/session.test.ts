import assert from "node:assert/strict";
import { approvedSharing } from "./sharing-fixture.ts";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { Status } from "../src/core/contracts.ts";
import type { CreateInput, Snapshot } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";

function input(fields: Partial<CreateInput> = {}): CreateInput {
  return {
    ...approvedSharing(fields),
    requestId: randomUUID(), request: "합성 예산 A를 검산해 주세요.", assignment: "auto",
    workflow: "cross", writer: "codex", scenario: "normal", ...fields,
  };
}

function setup(t: TestContext) {
  const updates: Snapshot[] = [];
  const room = new Session(snapshot => updates.push(snapshot), 2);
  t.after(() => room.dispose());
  return { room, updates };
}

async function until(room: Session, status: Status) {
  for (let i = 0; i < 100; i++) {
    const work = room.snapshot().current;
    if (work?.status === status) return work;
    await delay(2);
  }
  assert.fail(`${status} 상태에 이르지 못했습니다.`);
}

test("T04-A | 작성 권한이 없으면 동의 전 0건이고 재배정 동의를 한 번만 소비한다", async t => {
  const { room } = setup(t);
  const calls = t.mock.method(MockProcess.prototype, "run");
  for (const assignment of ["auto", "manual"] as const) {
    const startCount = calls.mock.callCount();
    const blocked = room.create(input({ assignment, scenario: "permission", writer: "claude" })).current!;
    assert.equal(blocked.pending, "role");
    assert.equal(blocked.task.writer, assignment === "auto" ? "codex" : "claude");
    assert.throws(() => room.resolve({ ...blocked, approved: true }));
    await delay(10);
    assert.equal(calls.mock.callCount(), startCount);
    const choice = { ...blocked, choice: "reassign" } as const;
    const active = room.choose(choice).current!;
    assert.equal(active.task.writer, blocked.task.reviewer);
    assert.throws(() => room.choose(choice));
    const completed = await until(room, "completed");
    assert.equal(completed.task.writer, active.task.writer);
    assert.equal(calls.mock.callCount(), startCount + 4);
  }
});

test("T03-A | 모의 두 실행기의 단계와 공동조율에서 합성 예산 A의 검산 결과를 확인한다", async t => {
  const { room, updates } = setup(t);
  const request = input({ writer: "claude", request: "이 문구와 수치 333은 공유하지 않음" });
  const first = room.create(request).current!;
  assert.equal(first.task.mode, "mock");
  assert.equal(first.task.writer, "codex");
  assert.equal(first.task.request, request.request);
  assert.notEqual(first.providers.codex.attemptId, first.providers.claude.attemptId);
  assert.equal(first.result, undefined);
  const work = await until(room, "completed");
  assert.equal(work.taskId, first.taskId);
  assert.equal(work.attemptId, first.attemptId);
  assert.deepEqual(work.result, { eligible: 9, amount: 18_000_000, reduction: 2_000_000 });
  assert.equal(work.providers.codex.status, "completed");
  assert.equal(work.providers.claude.status, "completed");
  assert.ok(updates.some(({ current }) =>
    current?.providers.codex.status === "completed" && current.providers.claude.status === "running"));
  assert.deepEqual(work.events.map(e => e.kind), [
    "status", "status", "status", "evidence", "proposal", "evidence",
    "objection", "status", "proposal", "status", "evidence", "decision", "result",
  ]);
  assert.deepEqual(work.turns.map(t => [t.provider, t.phase]), [
    ["codex", "initial"], ["claude", "initial"], ["codex", "revision"], ["claude", "recheck"],
  ]);
  assert.equal(work.calls, 4);
  assert.equal(work.rounds, 1);
  assert.match(work.events.find(e => e.kind === "proposal")!.summary, /10명.*20,000,000원/);
  assert.match(work.events.at(-1)!.summary, /지급 대상 9명, 지급 예정액 18,000,000원/);
  assert.ok(work.events.every(e => !e.summary.includes(request.request)));
  assert.equal(new Set(work.events.map(e => e.eventId)).size, work.events.length);
  work.events.forEach((event, index) => {
    assert.equal(event.seq, index + 1);
    assert.equal(event.taskId, work.taskId);
    assert.equal(event.at, new Date(event.at).toISOString());
    if (event.source === "codex" || event.source === "claude") {
      assert.equal(work.attempts.find(a => a.attemptId === event.attemptId)?.provider, event.source);
    }
  });
  assert.deepEqual(updates.map(s => s.revision), updates.map((_, i) => i + 1));
});

test("T03-A | 직접 지정 시 두 창의 역할을 교체하고 진행 방식별로 다른 모의 순서를 표시한다", async t => {
  const { room } = setup(t);
  const orders = new Set<string>();
  for (const workflow of ["parallel", "consensus", "cross"] as const) {
    room.create(input({ assignment: "manual", writer: "claude", workflow }));
    const work = await until(room, "completed");
    assert.equal(work.task.writer, "claude");
    assert.equal(work.task.reviewer, "codex");
    assert.equal(work.events.find(e => e.kind === "proposal")!.source, "claude");
    assert.equal(work.result?.amount, 18_000_000);
    orders.add(work.events.map(e => e.kind).join("/"));
  }
  assert.equal(orders.size, 3);
});

test("T03-B | 같은 요청을 한 번만 수락하고 대기 중이거나 종료된 작업의 잘못된 조작을 거부한다", async t => {
  const { room, updates } = setup(t);
  const request = input();
  const start = room.create(request);
  const work = start.current!;
  const receipt = { taskId: work.taskId, requestId: request.requestId, duplicate: true, mode: "mock" };
  assert.deepEqual(room.create(request), { ...start, receipt });
  assert.equal(updates.length, 1);
  assert.throws(() => room.create(input()));
  assert.throws(() => room.pause({ ...work, attemptId: randomUUID() }));
  const paused = room.pause(work);
  assert.equal(paused.current?.status, "paused");
  await delay(20);
  assert.deepEqual(room.snapshot(), paused);
  assert.throws(() => room.pause(work));
  room.resume(work);
  const done = await until(room, "completed");
  assert.throws(() => room.cancel(done));
  assert.throws(() => room.retry(done));
  const next = room.create(input());
  assert.deepEqual(room.create(request), { ...next, receipt });
  assert.throws(() => room.cancel(done));
});

test("T03-B | 취소한 작업의 지연 응답이 새 작업이나 승인 대기를 바꾸지 않는다", async t => {
  const { room } = setup(t);
  const run = MockProcess.prototype.run;
  let release!: () => void;
  let notify!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { notify = resolve; });
  t.mock.method(MockProcess.prototype, "run", async function (
    this: MockProcess, ...[command, , output]: Parameters<MockProcess["run"]>
  ) {
    notify();
    await held;
    // 취소를 지키지 않고 늦게 응답하는 실행기를 재현한다.
    return run.call(this, command, new AbortController().signal, output);
  });
  const first = room.create(input()).current!;
  await started;
  const stopping = room.cancel(first).current!;
  assert.equal(stopping.status, "stopping");
  assert.throws(() => room.create(input()));
  assert.throws(() => room.resume(first));
  release();
  const cancelled = await until(room, "cancelled");
  assert.equal(cancelled.calls, 2);
  assert.ok(cancelled.attempts.every(a => a.status === "interrupted"));
  assert.equal(cancelled.turns.length, 0);
  assert.equal(cancelled.status, "cancelled");
  assert.ok(cancelled.events.some(e => e.kind === "evidence"));
  assert.equal(cancelled.result, undefined);
  const next = room.create(input({ scenario: "approval" }));
  await delay(20);
  assert.deepEqual(room.snapshot(), next);
  assert.throws(() => room.resolve({ ...first, approved: true }));
});

test("T03-B | 실패한 검토자만 새 시도로 재실행하고 초안과 오류 이력을 보존한다", async t => {
  const { room } = setup(t);
  const calls = t.mock.method(MockProcess.prototype, "run");
  room.create(input({ scenario: "failure", assignment: "manual", writer: "claude" }));
  const failed = await until(room, "failed");
  assert.ok(failed.error);
  assert.equal(failed.result, undefined);
  assert.equal(failed.providers.claude.status, "completed");
  assert.equal(failed.providers.codex.status, "failed");
  const retried = room.retry(failed).current!;
  assert.equal(retried.taskId, failed.taskId);
  assert.notEqual(retried.attemptId, failed.attemptId);
  assert.notEqual(retried.providers.codex.attemptId, failed.providers.codex.attemptId);
  assert.equal(retried.error, undefined);
  assert.throws(() => room.cancel(failed));
  const done = await until(room, "completed");
  assert.equal(done.providers.claude.stage, "수정 완료");
  assert.equal(done.providers.codex.stage, "재검토 완료");
  assert.deepEqual(done.attempts.slice(0, 2), failed.attempts);
  assert.deepEqual(done.turns[0], failed.turns[0]);
  assert.deepEqual(done.events.slice(0, failed.events.length), failed.events);
  assert.deepEqual(calls.mock.calls.map(c => [c.arguments[0].provider, JSON.parse(c.arguments[0].input).phase]), [
    ["claude", "initial"], ["codex", "initial"], ["codex", "initial"],
    ["claude", "revision"], ["codex", "recheck"],
  ]);
  assert.equal(done.calls, 5);
  assert.equal(done.events.find(e => e.kind === "error")!.attemptId, failed.providers.codex.attemptId);
  assert.equal(done.events.find(e => e.kind === "objection")!.source, "system");
  assert.equal(done.turns.at(-1)?.attemptId, done.providers.codex.attemptId);
});

test("T03-B | 인증 필요는 승인 대상이 아니며 거절·중복 승인으로 모의 요청이 실행되지 않는다", async t => {
  const { room } = setup(t);
  const calls = t.mock.method(MockProcess.prototype, "run");
  const auth = room.create(input({ scenario: "auth" })).current!;
  assert.equal(auth.status, "failed");
  assert.equal(auth.providers.claude.stage, "인증 필요");
  assert.throws(() => room.retry(auth));
  assert.throws(() => room.resolve({ ...auth, approved: true }));
  const pending = room.create(input({ scenario: "approval" })).current!;
  assert.equal(pending.status, "waiting_approval");
  assert.match(pending.events[0]!.summary, /초안.*검토.*공동조율/);
  assert.throws(() => room.resume(pending));
  const no = room.resolve({ ...pending, approved: false }).current!;
  assert.equal(no.status, "cancelled");
  assert.throws(() => room.resolve({ ...pending, approved: true }));
  const second = room.create(input({ scenario: "approval" })).current!;
  assert.equal(calls.mock.callCount(), 0);
  assert.throws(() => room.resolve({ ...second, approved: "yes" as unknown as boolean }));
  room.resolve({ ...second, approved: true });
  assert.throws(() => room.resolve({ ...second, approved: true }));
  await until(room, "completed");
  assert.equal(calls.mock.callCount(), 4);
  assert.equal(room.snapshot().current?.calls, 4);
});

test("T03-B | 잘못된 입력과 상태 변조를 거부하고 창을 닫으면 예약된 전환을 중지한다", async t => {
  const { room, updates } = setup(t);
  assert.throws(() => room.create(input({ request: "  " })));
  assert.throws(() => room.create(input({ requestId: "잘못된 값" })));
  assert.throws(() => room.create(input({ request: "가".repeat(2001) })));
  assert.deepEqual(room.snapshot(), { current: null, revision: 0, projectId: "project-a", history: [] });
  const first = room.create(input()).current!;
  first.providers.codex.status = "failed";
  assert.equal(room.snapshot().current?.providers.codex.status, "running");
  room.dispose();
  await delay(20);
  assert.equal(updates.length, 1);
  assert.throws(() => room.create(input()));
});
