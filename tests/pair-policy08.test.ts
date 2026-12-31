import assert from "node:assert/strict";
import { test } from "node:test";
import {
  confirmedNoticeAnswer, confirmedPairAnswer, pairPolicy, sampleNoticeEvents, type PairRisk, type PairScope,
} from "../src/providers/pair-policy.ts";
import { sampleEvents } from "../src/providers/mock-protocol.ts";

const scope: PairScope = Object.freeze({
  projectId: "project-a", taskId: "task-1", revision: 1, subject: "budget", writer: "codex", reviewer: "claude",
  workflow: "cross", maxAttempts: 4, assignment: "auto", fields: "eligible,amount,basis",
});

for (const provider of ["codex", "claude"] as const) {
  test(`08-1 · ${provider} 합성 업무·수신자·권한·회차 결속과 재사용 거절`, () => {
    for (const subject of ["budget", "budgetB", "notice", "uncertain"]) {
      for (const workflow of ["parallel", "cross", "consensus"]) {
        const fields = subject.startsWith("budget") ? scope.fields : "priority,deadline,basis";
        const task = { ...scope, subject, workflow, fields, maxAttempts: workflow === "parallel" ? 2 : 6 };
        const policy = pairPolicy(provider, task);
        assert.equal(policy.check({ ...task }, 0.25), true);
        assert.equal(policy.check({ ...task }, 299_999.75), true);
        assert.equal(policy.check({ ...task }, 300_000.25), false);
        assert.equal(policy.check(task, 1), false);
      }
    }
    for (const change of [
      { projectId: "project-b" }, { taskId: "task-2" }, { revision: 2 }, { subject: "budgetB" },
      { writer: "claude", reviewer: "codex" }, { workflow: "consensus" }, { maxAttempts: 6 },
      { assignment: "manual" }, { fields: scope.fields + ",path" }, { live: true },
    ] as const) {
      const task = { ...scope };
      const grant = pairPolicy(provider, task);
      assert.ok(grant.check(task, 5));
      Object.assign(task, change);
      assert.equal(grant.check(task, 6), false);
      assert.equal(grant.check(scope, 7), false);
    }
    for (const malformed of [
      { fields: "raw" }, { subject: "notice" }, { taskId: "../folder" }, { subject: "unknown" },
      { revision: 0 }, { maxAttempts: 1 }, { assignment: "live" }, { workflow: "parallel" },
      { writer: "claude" as const }, { projectId: "unknown" }, { extra: "unapproved" },
    ]) {
      const task = { ...scope, ...malformed };
      assert.equal(pairPolicy(provider, task).check(task, 1), false);
    }
  });

  test(`08-1 · ${provider} 한도·비용·인증·격리·승인·미확인 신호·시계 역전 뒤 자동 부활 금지`, () => {
    for (const risk of ["expired", "quota", "cost", "identity", "isolation", "approval", "unregistered", "toString"]) {
      const policy = pairPolicy(provider, scope);
      assert.ok(policy.check(scope, 8));
      assert.equal(policy.check(scope, 10, risk as PairRisk), false);
      assert.equal(policy.check(scope, 12), false);
    }
    for (const time of [9.8, NaN, Infinity, Number.MAX_VALUE, -1]) {
      const grant = pairPolicy(provider, scope);
      assert.ok(grant.check(scope, 9.9));
      assert.equal(grant.check(scope, time), false);
    }
  });

  test(`08-1 · ${provider} 수치·취소와 07 대역의 제공자·시도·응답·성공 말단을 함께 대조`, () => {
    const answer = { people: 5, amount: 1_500_000, cancelled: 2 };
    const events = sampleEvents(provider, 2, answer);
    const other = provider === "codex" ? "claude" : "codex";
    assert.equal(confirmedPairAnswer(provider, 2, answer, undefined), false);
    assert.ok(confirmedPairAnswer(provider, 2, answer, events));
    const fail = { provider, attempt: 2, seq: 3, type: provider === "codex" ? "turn.failed" : "credits_required" };
    for (const forged of [
      [], events.slice(0, 2), [events[0], events[1], fail, events[2]], [...events, events[2]],
      sampleEvents(other, 2, answer), sampleEvents(provider, 1, answer),
      sampleEvents(provider, 2, { ...answer, cancelled: 0 }), sampleEvents(provider, 2, { ...answer, amount: 3 }),
    ]) assert.equal(confirmedPairAnswer(provider, 2, answer, forged), false);
    let reads = 0;
    assert.equal(confirmedPairAnswer(provider, 2, { ...answer, get people() { reads++; return 5; } }, events), false);
    const altered = [...events];
    Object.defineProperty(altered, 1, { get() { reads++; return events[1]; } });
    assert.equal(confirmedPairAnswer(provider, 2, answer, altered), false);
    assert.equal(confirmedPairAnswer(provider, 2, answer, Object.assign([...events], { tool: "outside" })), false);
    assert.equal(reads, 0);
    const fraction = { ...answer, amount: 0.1 };
    assert.equal(confirmedPairAnswer(provider, 2, fraction, sampleEvents(provider, 2, fraction)), false);
    assert.equal(confirmedPairAnswer(provider, 0, answer, sampleEvents(provider, 0, answer)), false);
  });

  test(`08-1 · ${provider} 공지 근거·기한과 07 제공사 사건 계약을 함께 검증`, () => {
    const original = { priority: "original", deadline: "3월 12일", basis: "최초 모집안 N-01 · 참여기업 · 3월 12일" } as const;
    const answer = {
      priority: "extension", deadline: "3월 19일", basis: "승인된 변경 공지 N-02 · 참여기업 · N-01 대체 · 3월 19일",
    } as const;
    const uncertain = { ...answer, basis: "변경 공지 N-02 · 참여기업 · 대체 효력 미확인 · 3월 19일" };
    const events = sampleNoticeEvents(provider, 3, answer);
    const other = provider === "codex" ? "claude" : "codex";
    const budget = { people: 5, amount: 1_500_000, cancelled: 2 };
    const bad = { provider, attempt: 3, seq: 3, type: provider === "codex" ? "turn.failed" : "credits_required" };
    for (const notice of [original, answer, uncertain]) {
      assert.ok(confirmedNoticeAnswer(provider, 3, notice, sampleNoticeEvents(provider, 3, notice)));
    }
    assert.equal(confirmedPairAnswer(provider, 3, budget, events), false);
    for (const forged of [
      sampleEvents(provider, 3, budget), sampleNoticeEvents(other, 3, answer), sampleNoticeEvents(provider, 2, answer),
      events.slice(1), events.slice(0, 2), [events[0], events[2], events[1]], [...events, events[2]],
      [events[0], events[1], bad, events[2]], sampleNoticeEvents(provider, 3, original),
      sampleNoticeEvents(provider, 3, uncertain), [events[0], { ...events[1] as object, tool: true }, events[2]],
      [events[0], { ...events[1] as object, answer: { ...answer, body: "원문" } }, events[2]],
    ]) assert.equal(confirmedNoticeAnswer(provider, 3, answer, forged), false);
    let reads = 0;
    for (const invalid of [
      { ...answer, deadline: "3월 12일" }, { ...answer, priority: "original" as const }, { ...answer, basis: "근거 없음" },
      { ...answer, title: "추가 내용" }, { ...answer, get basis() { reads++; return answer.basis; } },
    ]) {
      assert.deepEqual(sampleNoticeEvents(provider, 3, invalid), []);
      assert.equal(confirmedNoticeAnswer(provider, 3, invalid, events), false);
    }
    assert.equal(reads, 0);
    if (provider === "claude") {
      const block = events[1] as object;
      const split = [events[0], { ...block, answer: { priority: answer.priority } },
        { ...block, seq: 3, block: 1, answer: { deadline: answer.deadline, basis: answer.basis } },
        { ...events[2] as object, seq: 4 }];
      assert.ok(confirmedNoticeAnswer(provider, 3, answer, split));
      split[3] = { ...events[2] as object, seq: 4, answer: uncertain };
      assert.equal(confirmedNoticeAnswer(provider, 3, answer, split), false);
    }
  });
}
