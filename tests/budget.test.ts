import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyBudget } from "../src/core/budget.ts";
import { formatDemo, runDemo } from "../src/demo.ts";
import { budgetA, budgetB, invalidBudgets } from "./fixtures/budgets.ts";

test("T01-B | 기본 예산 A의 고의 오류와 수정액을 구분한다", async () => {
  const work = await runDemo();
  assert.equal(work.status, "completed");
  assert.deepEqual(work.result, { eligible: 9, amount: 18_000_000, reduction: 2_000_000 });
  assert.deepEqual(work.result, verifyBudget(budgetA));
  const output = formatDemo(work);
  assert.match(output, /\[모의 실행\]/);
  assert.match(output, /Codex 작성자.*초안\(고의 오류\).*10명.*20,000,000원/);
  assert.match(output, /Claude Code 검토자.*오류 원인.*취소 1명/);
  assert.match(output, /코드 검산.*9명.*18,000,000원.*2,000,000원 감소/);
  assert.match(output, /\[완료\]/);
});

test("T01-B | 예산 B에서는 인원과 단가를 다시 계산한다", async () => {
  const work = await runDemo(budgetB);
  assert.equal(work.status, "completed");
  assert.deepEqual(work.result, { eligible: 5, amount: 1_500_000, reduction: 600_000 });
  assert.match(formatDemo(work), /초안 지급 대상 5명.*1,500,000원[\s\S]*신청 7명.*취소 2명.*5명.*1,500,000원/);
  assert.doesNotMatch(formatDemo(work), /고의 오류|오류 원인|초안 대비/);
});

test("T01-B | 작업별로 두 실행기의 시도를 구분하고 사건 순번을 부여한다", async () => {
  const [a, b] = await Promise.all([runDemo(budgetA), runDemo(budgetB)]);
  assert.notEqual(a.task.taskId, b.task.taskId);
  const attempts = new Set<string>();
  for (const work of [a, b]) {
    const events = work.events;
    assert.equal(events.length, 2);
    assert.deepEqual(events.map(e => e.seq), [1, 2]);
    assert.equal(new Set(events.map(e => e.eventId)).size, 2);
    for (const event of events) {
      assert.equal(event.projectId, work.task.projectId);
      assert.equal(event.taskId, work.task.taskId);
      assert.equal(event.revision, work.task.revision);
      assert.equal(event.inputVersion, work.task.inputVersion);
      assert.equal(event.stepId, work.steps[event.source]);
      assert.equal(event.origin, "synthetic");
      assert.equal(event.sourceSeq, 1);
      assert.equal(new Date(event.at).toISOString(), event.at);
      assert.ok(event.source === "codex" || event.source === "claude");
      assert.equal(event.attemptId, work.attempts[event.source]);
      assert.equal(event.kind, event.source === "codex" ? "proposal" : work === a ? "objection" : "evidence");
      attempts.add(event.attemptId);
    }
  }
  assert.equal(attempts.size, 4);
});

test("T01-B | 전원 취소 시 0원, 취소가 없으면 고의 오류를 표시하지 않는다", async () => {
  const all = await runDemo({ ...budgetB, cancelled: 7 });
  assert.deepEqual(all.result, { eligible: 0, amount: 0, reduction: 2_100_000 });
  assert.doesNotMatch(formatDemo(all), /고의 오류|오류 원인/);
  const none = await runDemo({ ...budgetB, cancelled: 0 });
  assert.deepEqual(none.result, { eligible: 7, amount: 2_100_000, reduction: 0 });
  assert.match(formatDemo(none), /초안과 금액 동일/);
  assert.doesNotMatch(formatDemo(none), /고의 오류|오류 원인/);
  assert.equal(none.events.find(e => e.source === "claude")?.kind, "evidence");
});

test("T01-B | 합성 A의 한 필드만 바뀌어도 정상 초안과 독립 검산을 출력한다", async () => {
  for (const input of [{ ...budgetA, applicants: 9 }, { ...budgetA, unitPrice: 1 },
    { ...budgetA, cancelled: 2 }, { applicants: 0, cancelled: 0, unitPrice: 1 }]) {
    const work = await runDemo(input);
    assert.equal(work.status, "completed");
    assert.deepEqual(work.result, verifyBudget(input));
    assert.doesNotMatch(formatDemo(work), /고의 오류|오류 원인|초안 대비/);
    assert.equal(work.events.find(e => e.source === "claude")?.kind, "evidence");
  }
});

for (const [label, input, reason] of invalidBudgets) {
  test(`T01-B | ${label} 입력은 실행 전에 거부하고 결과를 만들지 않는다`, async () => {
    assert.throws(() => verifyBudget(input), reason);
    const work = await runDemo(input);
    assert.equal(work.status, "failed");
    assert.match(formatDemo(work), reason);
    assert.doesNotMatch(formatDemo(work), /\[완료\]|지급 예정액/);
    assert.deepEqual(work.events, []);
    assert.equal(work.result, undefined);
  });
}
