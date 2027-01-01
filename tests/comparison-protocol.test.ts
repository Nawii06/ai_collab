import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { comparisonFields, comparisonSource, verifyComparison } from "../src/core/comparison.ts";
import { evidenceFor, type Job } from "../src/core/collaboration.ts";
import type { Provider } from "../src/core/contracts.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import {
  memoryCounts, sampleComparisonEvents, sampleEvents, type ComparisonReceipt,
} from "../src/providers/mock-protocol.ts";
import { confirmedComparisonAnswer, pairPolicy, type PairScope } from "../src/providers/pair-policy.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";

const input = (provider: Provider): Job => ({
  provider, ordinal: 1, automatic: true, role: "reviewer", workflow: "cross", phase: "initial", round: 0,
  projectId: "project-a", taskId: "compare", stepId: "initial-reviewer-0", attemptId: randomUUID(), revision: 1,
  evidence: comparisonSource("comparison"), document: comparisonSource("comparison").binding,
  wrong: false, conflict: false, shared: "표시 전용 비공개 설명",
});
const signal = () => new AbortController().signal;

for (const provider of ["codex", "claude"] as const) {
  const other = provider === "claude" ? "codex" : "claude";
  for (const subject of ["comparison", "comparisonB", "deadlineOnly", "identical", "ambiguous", "semantic"] as const) {
    test(`08-1 문서 | ${provider} ${subject} 판본·필드·배정 결속, 철회 및 기한 경계`, () => {
      const scope: PairScope = {
        subject, document: comparisonSource(subject).binding, fields: comparisonFields().join(","),
        projectId: "project-a", taskId: "compare", writer: provider, reviewer: other, revision: 1,
        assignment: "auto", workflow: "cross", maxAttempts: 4,
      };
      const { document, ...unbound } = scope;
      for (const invalid of [
        unbound, { ...scope, document: document + "!" }, { ...scope, subject: "notice", fields: "priority,deadline,basis" },
        { ...scope, fields: scope.fields + ",raw" }, { ...scope, fields: scope.fields.slice(8) },
      ]) assert.equal(pairPolicy(provider, invalid).check(invalid, 1), false);
      for (const mode of ["changed", "withdrawn", "expired"]) {
        const policy = pairPolicy(provider, scope);
        assert.ok(policy.check(scope, 10));
        assert.ok(policy.check(scope, 300_009));
        const replacement = subject === "comparison" ? "comparisonB" : "comparison";
        const current = mode === "changed"
          ? { ...scope, subject: replacement, document: comparisonSource(replacement).binding } : scope;
        const time = mode === "expired" ? 300_010 : 300_009;
        assert.equal(policy.check(current, time, mode === "withdrawn" ? "approval" : undefined), false);
        assert.equal(policy.check(scope, time), false);
      }
    });
  }

  test(`08-1 문서 | ${provider} 비교 사건·종료의 독립 일치와 타 시도·업무 사건 차단`, () => {
    const receipt: ComparisonReceipt = {
      binding: comparisonSource("comparison").binding, marker: randomUUID(), changes: "a".repeat(64),
    };
    const events = sampleComparisonEvents(provider, 3, receipt);
    const check = (data: unknown) => confirmedComparisonAnswer(provider, 3, receipt, data);
    assert.ok(check(events));
    for (const invalid of [
      events.slice(0, 2), [...events, events[2]], [events[1], events[0], events[2]],
      sampleEvents(provider, 3, { people: 9, amount: 18_000_000, cancelled: 1 }),
      sampleComparisonEvents(provider, 2, receipt), sampleComparisonEvents(other, 3, receipt),
      sampleComparisonEvents(provider, 3, { ...receipt, marker: randomUUID() }),
      sampleComparisonEvents(provider, 3, { ...receipt, binding: comparisonSource("comparisonB").binding }),
      sampleComparisonEvents(provider, 3, { ...receipt, changes: "b".repeat(64) }),
      [events[0], { ...events[1] as object, answer: { ...receipt, body: "전체 원문" } }, events[2]],
      [events[0], events[1], { ...events[2] as object, answer: { ...receipt, marker: randomUUID() } }],
    ]) assert.equal(check(invalid), false);
    let reads = 0;
    for (const bad of [
      { ...receipt, marker: "다른 표식" }, { ...receipt, changes: "임의 원문" }, { ...receipt, raw: true },
      { ...receipt, get changes() { reads++; return receipt.changes; } },
    ]) {
      assert.deepEqual(sampleComparisonEvents(provider, 3, bad), []);
      assert.equal(confirmedComparisonAnswer(provider, 3, bad, events), false);
    }
    assert.equal(reads, 0);
  });

  test(`08-1 문서 | ${provider} 추가 자료·타 판본·위조 교환은 대역을 열기 전 거절`, async () => {
    const task = input(provider);
    const source = comparisonSource("comparison");
    const peer = verifyComparison(source);
    const before = memoryCounts();
    const { document, ...noGrant } = task;
    let reads = 0;
    for (const job of [
      noGrant, { ...task, document: document + "!" }, { ...task, document: comparisonSource("comparisonB").binding },
      { ...task, evidence: comparisonSource("comparisonB") },
      { ...task, evidence: evidenceFor("budget") }, { ...task, evidence: evidenceFor("notice") },
      { ...task, automatic: false },
      { ...task, evidence: { ...source, get subject() { reads++; return source.subject; } } },
      { ...task, evidence: { ...source, baseDate: "2027-03-02" } },
      { ...task, evidence: { ...source, approved: [...source.approved, "제2항"] } },
      { ...task, evidence: { ...source, after: comparisonSource("comparisonB").after } },
      { ...task, evidence: { ...source, before: [...source.before].reverse() } },
      { ...task, evidence: { ...source, raw: "임의 입력" } },
      { ...task, evidence: Object.defineProperty({ ...source }, "raw", { value: "숨은 항목" }) },
    ]) await assert.rejects(mockAnswer(job, false, signal(), 0));
    for (const invalid of [
      { ...peer, rows: [...peer.rows, peer.rows[0]!] }, { ...peer, prompt: "임의 지시" },
      { ...peer, get rows() { reads++; return peer.rows; } },
      { ...peer, rows: [{ ...peer.rows[0]!, from: "위조 위치" }] }, verifyComparison(comparisonSource("comparisonB")),
    ]) await assert.rejects(mockAnswer({
      ...task, ordinal: 3, round: 1, role: "writer", phase: "revision", peer: invalid, replyTo: randomUUID(),
    }, false, signal(), 0));
    assert.equal(reads, 0);
    assert.deepEqual(memoryCounts(), before);
  });

  test(`08-1 문서 | ${provider} 예약 뒤 진입 중 판본 또는 승인 변경은 합성 송신 전 거절`, async () => {
    const replacement = comparisonSource("comparisonB");
    for (const field of ["evidence", "document", "both"]) {
      const task = input(provider);
      const before = memoryCounts();
      await assert.rejects(mockAnswer(task, false, signal(), 0, {
        entered() {
          if (field !== "document") task.evidence = replacement;
          if (field !== "evidence") task.document = replacement.binding;
        },
        risk() {}, interval() {},
      }));
      const after = memoryCounts();
      assert.equal(after.opened, before.opened + 1);
      assert.equal(after.closed, before.closed + 1);
      assert.equal(after.sent, before.sent);
    }
  });

  test(`08-1 문서 | ${provider} 승인 자료만 발행하고 발행 후 응답·사건 동시 교체도 거부`, async t => {
    const job = input(provider);
    const original = MockProcess.prototype.readModel;
    for (const variant of ["valid", "event", "marker", "rows", "both"]) {
      const method = t.mock.method(MockProcess.prototype, "readModel", async function (
        this: MockProcess, ...args: Parameters<MockProcess["readModel"]>
      ) {
        const text = args[1];
        assert.doesNotMatch(text, /표시 전용|비공개 표식|제2항|원문 전체|외부로 발송/);
        assert.deepEqual(JSON.parse(text).evidence, comparisonSource("comparison"));
        const data = JSON.parse(await original.apply(this, args));
        assert.doesNotMatch(JSON.stringify(data.events), /온라인 접수|19일|제4항/);
        if (variant === "rows" || variant === "both") data.answer.rows.shift();
        if (variant === "marker") data.marker = randomUUID();
        if (variant === "event" || variant === "both") {
          // 함께 바꾼 변경표와 일치하도록 사건을 다시 계산해도 실제 발행한 결과와는 달라야 한다.
          const changed = createHash("sha256").update(JSON.stringify([
            ["제5항", "A1 2쪽", "B1 3쪽", "방문 접수", "온라인 접수"],
          ])).digest("hex");
          for (const event of data.events) if (event.answer) event.answer.changes = changed;
        }
        return JSON.stringify(data);
      });
      const attempt = mockAnswer(job, false, signal(), 0);
      if (variant === "valid") assert.deepEqual((await attempt).answer, verifyComparison(comparisonSource("comparison")));
      else await assert.rejects(attempt);
      method.mock.restore();
    }
  });

  test(`08-1 문서 | ${provider} 답변 훼손과 도구 위험이 겹치면 정상 말단 전 양쪽 즉시 중단`, async t => {
    const control = new AbortController();
    const hazards: string[] = [];
    const run = MockProcess.prototype.run;
    t.mock.method(MockProcess.prototype, "run", async function (
      this: MockProcess, ...args: Parameters<MockProcess["run"]>
    ) {
      if (args[0].provider !== provider) return run.apply(this, args);
      const events = [{ provider, attempt: 1, seq: 1, type: provider === "codex" ? "turn.started" : "system.init" },
        { provider, attempt: 1, seq: 2, type: "tool" }];
      const result = JSON.stringify({ events, answer: null });
      const row = provider === "codex"
        ? { type: "item.completed", item: { type: "agent_message", text: result } }
        : { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result };
      try { args[2]("stdout", Buffer.from(JSON.stringify(row) + "\n")); }
      catch { hazards.push(args[1].aborted ? "중단 확인" : "미중단"); }
      return 1;
    });
    const hooks = { risk: (cause: string) => { hazards.push(cause); control.abort(); }, interval: () => {} };
    const sibling = mockAnswer(input(other), false, control.signal, 300, hooks);
    const attempt = mockAnswer(input(provider), false, control.signal, 0, hooks);
    await Promise.all([assert.rejects(attempt, { code: "tool" }), assert.rejects(sibling, { code: "cancelled" })]);
    assert.deepEqual(hazards, ["isolation", "중단 확인"]);
  });
}
