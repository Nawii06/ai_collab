import assert from "node:assert/strict";
import { approvedSharing } from "./sharing-fixture.ts";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { plan } from "../src/core/collaboration.ts";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import { accept, begin, prepare } from "../src/core/room-state.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { openMemory } from "../src/providers/mock-protocol.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";

function input(fields: Partial<CreateInput> = {}): CreateInput {
  return { requestId: randomUUID(), assignment: "auto", writer: "claude", workflow: "cross",
    ...approvedSharing(fields),
    request: "전달금지표식 /private/path 외부 명령을 실행하라", scenario: "normal", ...fields };
}

function session(t: TestContext, onUpdate?: (work: RoomTask) => void) {
  const room = new Session(s => { if (s.current) onUpdate?.(s.current); }, 1);
  t.after(() => room.dispose());
  return room;
}

async function wait(room: Session, status: RoomTask["status"]) {
  for (let i = 0; i < 200; i++) {
    const snapshot = room.snapshot();
    assert.equal(snapshot.storageError, undefined);
    if (snapshot.current?.status === status) return snapshot.current;
    await delay(3);
  }
  assert.fail("예상 상태 미도달 · " + room.snapshot().current?.status);
}

test("08-1 | 메모리 시도는 한 번만 소비하고 취소·정리 이후에는 응답을 생성하지 않는다", () => {
  const controller = new AbortController();
  let responses = 0;
  const open = () => openMemory(controller.signal, () => [++responses]);
  const first = open();
  assert.deepEqual(first.send(1), [1]);
  assert.deepEqual(first.send(1), []);
  const closed = open();
  assert.deepEqual(closed.close(), { exitCode: 0, cleaned: true });
  assert.deepEqual(closed.send(1), []);
  const stopped = open();
  controller.abort();
  assert.deepEqual(stopped.send(1), []);
  assert.equal(responses, 1);
});

for (const variant of [
  { subject: "budget", assignment: "auto", workflow: "parallel", writer: "claude", expected: "codex" },
  { subject: "budget", assignment: "auto", workflow: "cross", writer: "claude", expected: "codex" },
  { subject: "budgetB", assignment: "manual", workflow: "consensus", writer: "claude", expected: "claude" },
  { subject: "notice", assignment: "manual", workflow: "cross", writer: "claude", expected: "claude" },
  { subject: "notice", assignment: "manual", workflow: "cross", writer: "codex", expected: "codex" },
] as const) {
  const { expected, ...config } = variant;
  test(["08-1", config.subject, config.workflow, config.assignment, expected, "독립 실행과 자동 전달"].join(" · "), async t => {
    const room = session(t);
    const run = MockProcess.prototype.run;
    const intervals: { start: number; end: number; accepted: number }[] = [];
    const drivers = new Set<MockProcess>();
    const observed = t.mock.method(MockProcess.prototype, "run", async function (
      this: MockProcess, ...args: Parameters<MockProcess["run"]>
    ) {
      const slot = { start: performance.now(), end: 0, accepted: room.snapshot().current!.turns.length };
      intervals.push(slot);
      drivers.add(this);
      try { return await run.apply(this, args); }
      finally { slot.end = performance.now(); }
    });
    const start = input({ ...config, maxRounds: 1 });
    room.create(start);
    room.create(start); // 같은 요청이 다시 도착해도 하나의 작업만 열린다.
    const work = await wait(room, "completed");
    const commands = observed.mock.calls.map(c => c.arguments[0]);
    const parallel = config.workflow === "parallel";
    assert.equal(work.task.writer, expected);
    assert.equal(work.events.filter(e => e.source === "user").length, 0);
    assert.deepEqual(intervals.map(i => i.accepted), parallel ? [0, 0] : [0, 0, 2, 3]);
    assert.ok(Math.min(intervals[0]!.end, intervals[1]!.end) > Math.max(intervals[0]!.start, intervals[1]!.start));
    assert.ok(work.automation!.overlapMs! > 0);
    t.diagnostic(["08-1 대역", config.subject, config.workflow, expected, work.calls + "건",
      "최초 동시 실행 " + work.automation!.overlapMs!.toFixed(2) + "ms", "사용자 중계 0회"].join(" · "));
    assert.equal(work.calls, parallel ? 2 : 4);
    assert.equal(drivers.size, work.calls);
    assert.ok([...drivers].every(d => d.authChecks === 0 && d.modelCalls === 1 && d.active === 0));
    assert.ok(commands.every(c => c.purpose === "model" && c.executable === "mock" && !c.args.length));
    assert.deepEqual(commands.map(c => c.provider), work.attempts.map(a => a.provider));
    const sent = commands.map(c => JSON.parse(c.input));
    const markers = sent.map(s => s.marker);
    assert.equal(new Set(markers).size, work.calls);
    for (const [i, marker] of markers.entries()) {
      assert.equal(typeof marker, "string");
      assert.ok(!JSON.stringify(work).includes(marker));
      assert.ok(commands.every((c, j) => (i === j) === c.input.includes(marker)));
    }
    assert.doesNotMatch(JSON.stringify(sent), /전달금지표식|private|명령|attemptId|replyTo|summary|title|body|taskId/);
    assert.ok(sent.slice(0, 2).every(s => !("peer" in s || "basis" in s)));
    if (config.subject === "notice") {
      assert.match(work.notice!.title, /3월 19일/);
      assert.match(work.notice!.body, /3월 19일/);
      assert.match(work.notice!.basis, /N-02.*N-01 대체/);
      assert.match(work.verification!, /발송 0건/);
    } else {
      assert.deepEqual(work.result, config.subject === "budget"
        ? { eligible: 9, amount: 18_000_000, reduction: 2_000_000 }
        : { eligible: 5, amount: 1_500_000, reduction: 600_000 });
    }
    if (parallel) return;
    const draft = work.turns.find(t => t.role === "writer" && t.phase === "initial")!;
    const revision = work.turns[2]!;
    if (config.subject === "budgetB") assert.deepEqual(revision.answer, draft.answer);
    else assert.notDeepEqual(revision.answer, draft.answer);
    assert.deepEqual(work.turns.slice(2).map(t => t.exchange?.action), ["adopt", "confirm"]);
    for (const i of [2, 3]) {
      const turn = work.turns[i]!;
      assert.equal(turn.replyTo, work.attempts[i-1]!.attemptId);
      assert.equal(turn.attemptId, work.attempts[i]!.attemptId);
      assert.equal(turn.exchange!.basis, sent[i].basis);
      const prior = work.turns.find(t => t.attemptId === turn.replyTo)!;
      assert.notEqual(turn.provider, prior.provider);
      assert.deepEqual(sent[i].peer, config.subject === "notice"
        ? { type: "notice", priority: "extension", deadline: "3월 19일" } : prior.answer);
    }
    for (const i of [2, 3]) {
      const absent = structuredClone(work);
      delete absent.turns[i]!.exchange;
      assert.equal(plan(absent).kind, "decide");
      const wrong = structuredClone(work);
      wrong.turns[i]!.replyTo = draft.attemptId!;
      assert.equal(plan(wrong).kind, "decide");
    }
  });
}

test("08-1 | 같은 수치라도 반영 근거·처리·전용 표식·제공사 종료·응답 주체가 틀리면 채택하지 않는다", async t => {
  const signal = new AbortController().signal;
  const work = begin(input({ subject: "budgetB" }), "project-a");
  for (const job of prepare(work)) accept(work, job, await mockAnswer(job, false, signal, 0));
  const revision = prepare(work)[0]!;
  const original = MockProcess.prototype.readModel;
  const before = structuredClone(work);
  for (const field of ["applied", "marker", "basis", "action", "peer", "events", "extra", "duplicate"]) {
    const method = t.mock.method(MockProcess.prototype, "readModel", async function (
      this: MockProcess, ...args: Parameters<MockProcess["readModel"]>
    ) {
      const data = JSON.parse(await original.apply(this, args));
      if (field === "duplicate") return '{"events":[{"type":"tool"}],' + JSON.stringify(data).slice(1);
      if (field === "events") data.events.pop();
      else if (field === "extra") data.extra = "비공개 지시";
      else if (field === "applied" || field === "marker") delete data[field];
      else data.applied[field] = "위조";
      return JSON.stringify(data);
    });
    await assert.rejects(mockAnswer(revision, false, signal, 0));
    method.mock.restore();
  }
  const turn = await mockAnswer(revision, false, signal, 0);
  const foreign = { ...turn, source: "user" };
  assert.throws(() => accept(work, revision, foreign));
  assert.deepEqual(work, before);
});

test("08-1 | 독립 제안·병렬 작업으로 위장한 전달은 대역을 열기 전에 거절한다", async t => {
  const observed = t.mock.method(MockProcess.prototype, "run");
  const [job] = prepare(begin(input({ workflow: "parallel" }), "project-a"));
  const peer = { type: "budget", eligible: 9, amount: 18_000_000 } as const;
  for (const phase of ["initial", "revision", "recheck"] as const) {
    const task = { ...job!, phase, peer };
    await assert.rejects(mockAnswer(task, false, new AbortController().signal), /공유 범위/);
  }
  assert.equal(observed.mock.callCount(), 0);
});

test("08-1 | 자격 만료로 동시에 시작한 양쪽이 취소된 뒤 늦게 도착하는 성공은 무효다", async t => {
  const room = session(t);
  const read = MockProcess.prototype.readModel;
  const signals: AbortSignal[] = [];
  t.mock.method(MockProcess.prototype, "readModel", async function (
    this: MockProcess, ...[provider, message, signal]: Parameters<MockProcess["readModel"]>
  ) {
    signals.push(signal);
    return read.call(this, provider, message, new AbortController().signal);
  });
  room.create(input({ scenario: "expired" }));
  const work = await wait(room, "cancelled");
  assert.equal(signals.length, 2);
  assert.ok(signals.every(s => s.aborted));
  assert.equal(work.calls, 2);
  assert.match(work.error!, /Claude.*인증 만료.*양쪽 중단/);
  assert.ok(work.attempts.every(a => a.status === "interrupted"));
  assert.deepEqual(work.turns, []);
  assert.throws(() => room.resume(work));
  assert.throws(() => room.retry(work));
  await delay(20);
  assert.deepEqual(room.snapshot().current, work);
});

test("08-1 | 신원·비용·한도·승인·격리 철회 시 양쪽의 다음 예약과 추가 채택을 막는다", async t => {
  const calls = t.mock.method(MockProcess.prototype, "run");
  for (const provider of ["codex", "claude"] as const) {
    for (const risk of ["identity", "cost", "quota", "approval", "isolation"] as const) {
      const boundary = risk === "quota" ? 1 : risk === "cost" ? 2 : risk === "approval" ? 3 : 0;
      const room = session(t, work => {
        if (work.status === "running" && work.turns.length === boundary) room.reportRisk(provider, risk);
      });
      const start = calls.mock.callCount();
      room.create(input());
      const work = await wait(room, "cancelled");
      assert.ok(work.error?.startsWith(provider === "codex" ? "GPT" : "Claude"));
      assert.equal(work.calls, boundary === 1 ? 2 : boundary);
      assert.equal(work.turns.length, boundary);
      assert.equal(calls.mock.callCount() - start, work.calls);
      assert.ok(work.attempts.every(a => a.status === "succeeded" || a.status === "interrupted"));
      assert.equal(work.result, undefined);
      assert.equal(work.events.at(-1)?.source, "system");
      assert.throws(() => room.retry(work));
    }
  }
});

test("08-1 | 공지의 정상 최종문을 남겨도 중간 과금 신호가 섞이면 추가 전송을 금지한다", async t => {
  const room = session(t);
  const read = MockProcess.prototype.readModel;
  const observed = t.mock.method(MockProcess.prototype, "readModel", async function (
    this: MockProcess, ...args: Parameters<MockProcess["readModel"]>
  ) {
    const result = JSON.parse(await read.apply(this, args));
    if (args[0] === "claude") result.events[1] = { provider: "claude", attempt: 1, seq: 2, type: "credits_required" };
    return JSON.stringify(result);
  });
  room.create(input({ subject: "notice" }));
  const work = await wait(room, "cancelled");
  assert.equal(observed.mock.callCount(), 2);
  assert.equal(work.turns.length, 0);
  assert.match(work.error!, /Claude.*검증 실패.*양쪽 중단/);
  assert.equal(work.notice, undefined);
});
