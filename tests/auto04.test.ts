import assert from "node:assert/strict";
import { approvedSharing } from "./sharing-fixture.ts";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  completedRounds, effectiveNotice, evidenceFor, makeNotice, noticeDecision, type NoticeEvidence,
} from "../src/core/collaboration.ts";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import {
  accept, approveSharing, begin, choose, pauseWork, prepare, resumeWork, retryReview,
} from "../src/core/room-state.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";

function create(fields: Partial<CreateInput> = {}) {
  return begin({
    ...approvedSharing(fields),
    requestId: randomUUID(), request: "공유 금지 문구", assignment: "auto", writer: "claude",
    workflow: "cross", scenario: "normal", ...fields,
  }, "project-a");
}

const signal = new AbortController().signal;

async function settle(work: RoomTask) {
  const jobs = [];
  while (work.status === "running") {
    const batch = prepare(work);
    jobs.push(...batch);
    await Promise.all(batch.map(async job => accept(work, job, await mockAnswer(job, false, signal, 1))));
  }
  return jobs;
}

test("T04-A | 첫 두 모의 프로세스가 겹치며 각자 먼저 끝나도 두 응답 확정 후에만 전달한다", async t => {
  const run = MockProcess.prototype.run;
  const drivers = new Set<MockProcess>();
  let peak = 0;
  const calls = t.mock.method(MockProcess.prototype, "run", async function (
    this: MockProcess, ...args: Parameters<MockProcess["run"]>
  ) {
    drivers.add(this);
    const result = run.call(this, ...args);
    peak = Math.max(peak, [...drivers].reduce((sum, driver) => sum + driver.active, 0));
    return result;
  });
  for (const assignment of ["auto", "manual"] as const) {
    for (const workflow of ["parallel", "cross", "consensus"] as const) {
      for (const fast of ["writer", "reviewer"] as const) {
        const work = create({ workflow, assignment });
        const first = prepare(work);
        const start = calls.mock.callCount();
        peak = 0;
        assert.equal(first.length, 2);
        assert.equal(work.task.writer, assignment === "auto" ? "codex" : "claude");
        await Promise.all(first.map(async job => {
          const turn = await mockAnswer(job, false, signal, job.role === fast ? 1 : 16);
          accept(work, job, turn);
          if (work.turns.length === 1) {
            assert.equal(turn.role, fast);
            assert.throws(() => prepare(work));
            assert.equal(calls.mock.callCount() - start, 2);
          }
        }));
        assert.equal(peak, 2);
        const next = await settle(work);
        assert.equal(work.status, "completed");
        assert.equal(work.result?.amount, 18_000_000);
        const parallel = workflow === "parallel";
        assert.equal(work.calls, parallel ? 2 : 4);
        assert.equal(completedRounds(work), parallel ? 0 : 1);
        assert.deepEqual(next.map(j => [j.phase, j.role]), parallel ? [] : [["revision", "writer"], ["recheck", "reviewer"]]);
        assert.ok(first.every(job => !("replyTo" in job)));
        assert.deepEqual(next.map(job => job.replyTo), parallel ? [] : [first[1]!.attemptId, next[0]!.attemptId]);
        assert.match(work.verification!, /양쪽 합의/);
        const sent = calls.mock.calls.slice(start).map(c => c.arguments[0].input);
        const summary = { type: "budget", eligible: 9, amount: 18_000_000 };
        assert.deepEqual(sent.map(input => JSON.parse(input).peer),
          parallel ? [undefined, undefined] : [undefined, undefined, summary, summary]);
        assert.doesNotMatch(sent.join(""), /공유 금지 문구|taskId|projectId|attemptId|replyTo|summary/);
        assert.equal(new Set(work.attempts.map(a => a.attemptId)).size, work.calls);
        assert.ok(work.attempts.every(a => a.status === "succeeded" && a.revision === work.revision));
        for (const a of work.attempts) {
          const events = work.events.filter(event => event.attemptId === a.attemptId);
          assert.equal(events[0]!.kind, "status");
          assert.equal(events.length, 2);
          assert.ok(events.every(e => e.source === a.provider));
        }
      }
    }
  }
  assert.ok([...drivers].every(d => d.authChecks === 0 && d.modelCalls === 1 && d.active === 0));
});

test("T04-A | 권한 판단과 자료 공유 승인은 별개이며 역할 결정으로 버전만 변경한다", async () => {
  for (const assignment of ["auto", "manual"] as const) {
    const work = create({ scenario: "permission", assignment });
    const before = structuredClone(work);
    assert.equal(work.status, "waiting_decision");
    assert.equal(work.pending, "role");
    assert.throws(() => approveSharing(work, true));
    assert.throws(() => prepare(work));
    assert.equal(work.calls, 0);
    choose(work, "reassign");
    assert.equal(work.task.writer, before.task.reviewer);
    assert.equal(work.task.reviewer, before.task.writer);
    assert.equal(work.revision, before.revision + 1);
    assert.notEqual(work.attemptId, before.attemptId);
    assert.equal(work.maxAttempts, before.maxAttempts);
    await settle(work);
    assert.ok(work.attempts.every(a => a.revision === work.revision));
    assert.equal(work.result?.eligible, 9);
  }
  const approval = create({ scenario: "approval" });
  assert.equal(approval.status, "waiting_approval");
  assert.throws(() => choose(approval, "reassign"));
  assert.throws(() => prepare(approval));
  approveSharing(approval, false);
  assert.equal(approval.status, "cancelled");
  assert.equal(approval.calls, 0);
});

test("T04-B | 합성 A 동일 오답은 두 응답만 받고 보류하며 B는 고의 오류 없이 새 자료로 계산한다", async () => {
  for (const workflow of ["parallel", "cross", "consensus"] as const) {
    const work = create({ scenario: "wrong", workflow });
    await settle(work);
    assert.equal(work.status, "waiting_decision");
    assert.match(work.question!, /원자료 검증에 실패/);
    assert.equal(work.calls, 2);
    assert.ok(work.turns.every(t => t.answer.type === "budget" && t.answer.amount === 20_000_000));
    assert.equal(work.result, undefined);
    choose(work, "verified");
    assert.match(work.verification!, /미합의.*협업 검증 미통과.*사용자 선택/);
    const b = create({ subject: "budgetB", workflow });
    await settle(b);
    assert.equal(b.status, "completed");
    assert.equal(b.task.writer, "codex");
    assert.ok(b.turns.every(t => t.answer.type === "budget" && t.answer.eligible === 5 && t.answer.amount === 1_500_000));
    assert.deepEqual(b.result, { eligible: 5, amount: 1_500_000, reduction: 600_000 });
    assert.match(b.verification!, /신청 7명.*취소 2명.*5명 × 300,000원 = 1,500,000원/);
  }
});

test("T04-B | 공지의 승인·문서·대상·대체 관계 중 하나라도 어긋나면 최신 날짜의 효력을 인정하지 않는다", async () => {
  const source = evidenceFor("notice");
  assert.equal(source.type, "notice");
  assert.ok(effectiveNotice(source));
  assert.equal(noticeDecision(source), null);
  for (const invalid of [
    { approved: false }, { originalId: "" }, { extensionId: "N-01" }, { extensionScope: "별도 대상" },
    { originalScope: "" }, { replaces: "" }, { replaces: "N-03" },
  ]) {
    const changed: NoticeEvidence = { ...source, ...invalid };
    assert.equal(effectiveNotice(changed), false);
    assert.equal(noticeDecision(changed)?.kind, "decide");
    assert.match(makeNotice(changed, "extension").basis, /효력 미확인/);
  }
  const a = create({ subject: "notice" });
  const jobs = await settle(a);
  assert.equal(a.task.writer, "claude");
  assert.match(a.notice!.basis, /승인된 변경 공지 N-02.*참여기업.*N-01 대체/);
  assert.match(a.notice!.title, /3월 19일/);
  assert.match(a.notice!.body, /3월 19일/);
  assert.match(a.verification!, /양쪽 합의/);
  assert.deepEqual(jobs[3]!.peer, { type: "notice", priority: "extension", deadline: "3월 19일" });
  const b = create({ subject: "uncertain" });
  await settle(b);
  assert.equal(b.status, "waiting_decision");
  assert.equal(b.notice, undefined);
  assert.equal(b.calls, 2);
  assert.throws(() => choose(b, "verified"));
  choose(b, "extension");
  assert.match(b.verification!, /미합의.*효력 미확인.*사용자.*사본 저장·발송 0건/);
  assert.equal(b.events.some(e => e.kind === "approval"), false);
});

test("T04-B | 2번 실패 후 3번 검토만 재시도, 4번 수정·5번 재검토 이견으로 1자리 남겨 정지", async () => {
  const work = create({ scenario: "failure" });
  const [draft, review] = prepare(work);
  accept(work, draft!, await mockAnswer(draft!, false, signal));
  const kept = structuredClone(work.turns[0]);
  await assert.rejects(mockAnswer(review!, true, signal));
  work.status = "failed";
  work.providers[review!.provider].status = "failed";
  work.attempts[1]!.status = "failed";
  retryReview(work);
  for (const phase of ["initial", "revision", "recheck"]) {
    const jobs = prepare(work);
    assert.equal(jobs.length, 1);
    const job = jobs[0]!;
    assert.equal(job.phase, phase);
    accept(work, job, await mockAnswer({ ...job, conflict: true }, false, signal));
  }
  assert.deepEqual(prepare(work), []);
  assert.deepEqual(work.turns[0], kept);
  assert.equal(work.attempts[1]!.stepId, work.attempts[2]!.stepId);
  assert.notEqual(work.attempts[1]!.attemptId, work.attempts[2]!.attemptId);
  assert.equal(work.attempts[3]!.replyTo, work.attempts[2]!.attemptId);
  assert.equal(work.attempts[4]!.replyTo, work.attempts[3]!.attemptId);
  assert.deepEqual(work.attempts.map(a => a.status), ["succeeded", "failed", "succeeded", "succeeded", "succeeded"]);
  assert.equal(work.calls, 5);
  assert.equal(work.rounds, 1);
  assert.equal(work.status, "waiting_decision");
  assert.match(work.question!, /남은 시도 1건/);
  assert.equal(work.result, undefined);
});

test("T04-C | 다른 소유권·역할·단계·시도·중복·재개 후 늦은 응답은 사건과 검산값을 바꾸지 않는다", async () => {
  const work = create();
  const [draft, review] = prepare(work);
  const turn = await mockAnswer(draft!, false, signal);
  const late = await mockAnswer(review!, false, signal);
  const before = structuredClone(work);
  for (const change of [
    { projectId: "project-b" }, { taskId: randomUUID() }, { stepId: randomUUID() }, { revision: work.revision + 1 },
    { attemptId: review!.attemptId! }, { role: "reviewer" as const }, { round: 1 }, { phase: "revision" as const },
    { summary: "원문 금지" }, { replyTo: randomUUID() },
  ]) assert.throws(() => accept(work, draft!, { ...turn, ...change }));
  assert.deepEqual(work, before);
  accept(work, draft!, turn);
  assert.throws(() => accept(work, draft!, turn));
  pauseWork(work, true);
  assert.deepEqual(work.attempts.map(a => a.status), ["succeeded", "interrupted"]);
  assert.throws(() => resumeWork(work), /재승인/);
  resumeWork(work, work.events.at(-1)!.eventId);
  const [replacement] = prepare(work);
  assert.equal(replacement!.stepId, review!.stepId);
  assert.notEqual(replacement!.attemptId, review!.attemptId);
  const pending = structuredClone(work);
  assert.throws(() => accept(work, review!, late));
  assert.throws(() => accept(work, replacement!, late));
  assert.deepEqual(work, pending);
  accept(work, replacement!, await mockAnswer(replacement!, false, signal));
  const [revision] = prepare(work);
  const forged = { ...revision!, peer: { type: "budget", eligible: 10, amount: 20_000_000 } as const };
  const altered = await mockAnswer(forged, false, signal);
  assert.throws(() => accept(work, forged, altered), /확정된 상대 근거/);
  accept(work, revision!, await mockAnswer(revision!, false, signal));
  await settle(work);
  assert.equal(work.calls, 5);
  assert.equal(work.result?.amount, 18_000_000);
});

test("T04-C | 새 회차는 직전 검토에만 연결하고 동일한 값의 과거 상대 시도 ID는 거부한다", async () => {
  const work = create({ scenario: "conflict" });
  const [writer, reviewer] = prepare(work);
  // 독립 검토가 먼저 끝나도 수정의 원천은 검토자다.
  for (const job of [reviewer!, writer!]) accept(work, job, await mockAnswer(job, false, signal));
  for (let i = 2; i < 6; i++) {
    const [job] = prepare(work);
    const replyTo = work.attempts[i - 1]!.attemptId;
    const turn = await mockAnswer(job!, false, signal);
    assert.equal(job!.replyTo, replyTo);
    assert.equal(work.attempts[i]!.replyTo, replyTo);
    assert.equal(turn.replyTo, replyTo);
    const stale = work.attempts[Math.max(0, i - 3)]!.attemptId;
    const before = structuredClone(work);
    assert.throws(() => accept(work, job!, { ...turn, replyTo: stale }));
    assert.throws(() => accept(work, { ...job!, replyTo: stale }, turn));
    assert.deepEqual(work, before);
    const altered = structuredClone(work);
    altered.attempts[i]!.replyTo = stale;
    assert.throws(() => accept(altered, { ...job!, replyTo: stale }, { ...turn, replyTo: stale }), /직전 단계/);
    accept(work, job!, turn);
  }
  assert.deepEqual(prepare(work), []);
  assert.equal(work.status, "waiting_decision");
  assert.equal(work.rounds, 2);
});
