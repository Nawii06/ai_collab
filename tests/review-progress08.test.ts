import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { defaultSharing, plan, publicTurn, type Job } from "../src/core/collaboration.ts";
import { comparisonSource, isComparison, verifyComparison, type ComparisonAnswer } from "../src/core/comparison.ts";
import { reviewProgress } from "../src/core/review-progress.ts";
import type { CreateInput, RoomTask, Subject } from "../src/core/room.ts";
import { accept, begin, choose, expiredApproval, pauseWork, prepare, resumeWork, stop } from "../src/core/room-state.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

function start(subject: Subject, options: Partial<CreateInput> = {}) {
  return begin({
    requestId: randomUUID(), request: "비공개 요청 · 상대에게 전송 금지", subject,
    assignment: "auto", writer: "claude", workflow: "cross", scenario: "normal", maxRounds: 2,
    ...(isComparison(subject) && { document: comparisonSource(subject).binding }),
    ...(options.workflow !== "parallel" && { sharing: defaultSharing(subject) }), ...options,
  }, "project-a");
}

function inspect(work: RoomTask) {
  const before = structuredClone(work);
  const report = reviewProgress(work);
  assert.deepEqual(work, before);
  assert.deepEqual(reviewProgress(work), report);
  for (const item of report) {
    for (const [key, value] of Object.entries(item)) assert.equal(typeof value, key === "round" ? "number" : "boolean");
    assert.equal(item.progressed, item.corrected || item.newEvidence);
  }
  return report;
}

async function step(work: RoomTask, store?: SqliteStore) {
  const jobs = prepare(work);
  store?.save(work);
  if (!jobs.length) return;
  store?.arm(work);
  const results = await Promise.all(jobs.map(job => mockAnswer(job, false, new AbortController().signal, 1, {
    beforeStart: () => store?.checkStart(work, job.attemptId!),
    entered: () => store?.checkStart(work, job.attemptId!, true),
    interval: (start, end) => assert.ok(end >= start),
    risk: reason => assert.fail(reason),
  })));
  // 최초 두 응답은 예약 순서와 반대로 확정해도 진단이 같아야 한다.
  for (const [i, job] of [...jobs.entries()].reverse()) {
    accept(work, job, results[i]!);
    store?.save(work);
  }
}

async function finish(work: RoomTask) {
  for (let i = 0; i < 6 && work.status === "running"; i++) {
    await step(work);
    inspect(work);
  }
  assert.notEqual(work.status, "running");
  assert.equal(work.events.filter(e => e.source === "user").length, 0);
  assert.equal(work.attempts.length, work.calls);
  return work;
}

for (const subject of ["budget", "notice", "comparison", "comparisonB", "deadlineOnly", "identical", "budgetB"] as const) {
  for (const assignment of ["auto", "manual"] as const) {
    test("19-4 | " + subject + " " + assignment + " · 수정과 기존 정답 재확인 구분", async () => {
      const work = await finish(start(subject, { assignment, writer: "codex", maxRounds: 1 }));
      assert.equal(work.status, "completed");
      assert.equal(work.calls, 4);
      const corrected = subject !== "identical" && subject !== "budgetB";
      assert.deepEqual(inspect(work), [{ round: 1, corrected, progressed: corrected, newEvidence: false,
        reworded: false, repeatedOmission: false, unresolved: false, disagreement: false }]);
    });
  }
  test("19-4 | " + subject + " · 병렬 2건은 재검토로 계수하지 않음", async () => {
    const work = await finish(start(subject, { workflow: "parallel" }));
    assert.equal(work.calls, 2);
    assert.deepEqual(inspect(work), []);
  });
}

for (const subject of ["budget", "notice", "comparison", "deadlineOnly"] as const) {
  for (const maxRounds of [1, 2] as const) {
    test("19-4 | " + subject + " · 미해결 이견 " + maxRounds + "회 · 표현 변화로 중단하지 않음", async () => {
      const work = await finish(start(subject, { workflow: "consensus", scenario: "conflict", maxRounds }));
      assert.equal(work.calls, maxRounds === 1 ? 4 : 6);
      assert.equal(work.status, "waiting_decision");
      const history = inspect(work);
      assert.equal(history.length, maxRounds);
      for (const item of history) {
        assert.equal(item.reworded, item.round === 1);
        assert.equal(item.repeatedOmission, subject !== "notice");
        assert.ok(item.unresolved && item.disagreement && !item.progressed);
      }
      if (!isComparison(subject)) {
        choose(work, "verified");
        assert.equal(work.status, "completed");
        assert.deepEqual(inspect(work), history, "로컬 선택으로 이전 이견을 합의로 표시하지 않는다");
      }
    });
  }
  test("19-4 | " + subject + " · 동일 오답은 재검토가 아닌 독립 대조 실패", async () => {
    const work = await finish(start(subject, { scenario: "wrong" }));
    assert.equal(work.calls, 2);
    assert.equal(work.status, "waiting_decision");
    assert.deepEqual(inspect(work), [{ round: 0, corrected: false, progressed: false, newEvidence: false,
      reworded: false, repeatedOmission: subject !== "notice", unresolved: true, disagreement: false }]);
  });
}

// 승인한 두 판본에서 근거 일부가 뒤늦게 제시되는 합성 응답만 조율기에 주입한다.
// 기존 제공자 대역의 결정론적 발행 규칙과 SQLite의 발행 원본 검사는 변경하지 않는다.
function reply(work: RoomTask, job: Job, clauses: number[]) {
  const table = verifyComparison(comparisonSource("comparison"));
  const answer = { ...table, rows: table.rows.filter(row => clauses.includes(Number(row.clause[1]))) };
  accept(work, job, publicTurn(job, answer));
}

for (const firstDraft of [[], [5]]) {
  test("19-4 | 새 근거와 실제 수정 독립 판정 · 초기 행 " + firstDraft.length, () => {
    const work = start("comparison");
    const [draft, check] = prepare(work);
    reply(work, draft!, firstDraft);
    reply(work, check!, firstDraft.length ? [] : [5]);
    reply(work, prepare(work)[0]!, [5]);
    assert.deepEqual(inspect(work), []);
    reply(work, prepare(work)[0]!, [4, 5]);
    const first = inspect(work)[0]!;
    assert.ok(first.newEvidence && first.progressed && first.unresolved && !first.reworded);
    assert.equal(first.corrected, firstDraft.length === 0);
    assert.ok(first.repeatedOmission);
    reply(work, prepare(work)[0]!, [4, 5]);
    assert.deepEqual(inspect(work), [first]);
    reply(work, prepare(work)[0]!, [4, 5]);
    const second = inspect(work)[1]!;
    assert.ok(second.corrected && !second.newEvidence && !second.unresolved);
    assert.equal(work.calls, 6);
    assert.equal(plan(work).kind, "finish");
    assert.equal(work.events.filter(e => e.source === "user").length, 0);
  });
}

for (const repeated of [true, false]) {
  test("19-4 | 동일 누락을 역할별로 대조 · 검토자의 연속 누락 " + repeated, () => {
    const work = start("comparison");
    const [draft, check] = prepare(work);
    reply(work, draft!, [4, 5]);
    reply(work, check!, [5]);
    reply(work, prepare(work)[0]!, repeated ? [4, 5] : [5]);
    reply(work, prepare(work)[0]!, repeated ? [5] : [4, 5]);
    const [item] = inspect(work);
    assert.ok(item && item.unresolved && !item.progressed);
    assert.equal(item.repeatedOmission, repeated);
  });
}

test("19-4 | 빠졌던 근거의 재등장·기존 정답 손실을 진전으로 올리지 않는다", () => {
  const work = start("comparison");
  const [draft, check] = prepare(work);
  reply(work, draft!, [4]);
  reply(work, check!, [5]);
  reply(work, prepare(work)[0]!, [5]);
  reply(work, prepare(work)[0]!, []);
  reply(work, prepare(work)[0]!, [5]);
  reply(work, prepare(work)[0]!, [4, 5]);
  const rows = inspect(work);
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => !r.newEvidence && !r.progressed && r.unresolved));
});

for (const subject of ["uncertain", "semantic", "ambiguous"] as const) {
  test("19-4 | " + subject + " · 효력·의미를 임의로 해석하지 않음", async () => {
    const work = await finish(start(subject));
    assert.equal(work.status, "waiting_decision");
    assert.deepEqual(inspect(work), []);
  });
}

test("19-4 | 작업·판본·역할·응답 시도·필드·승인 기한 불일치 때 진전 표시 차단", async () => {
  const ok = await finish(start("comparison"));
  assert.equal(inspect(ok).length, 1);
  const mutations: ((work: RoomTask) => void)[] = [
    w => { w.revision++; }, w => { w.grant = { ...w.grant!, writer: w.task.reviewer }; },
    w => { w.grant!.document = comparisonSource("comparisonB").binding; },
    w => { w.turns[2]!.replyTo = w.turns[1]!.attemptId!; },
    w => { w.turns[2]!.stepId = "타 시도"; }, w => { w.turns[2]!.exchange!.basis = "외부 근거"; },
    w => { w.turns[2]!.exchange!.fields.pop(); }, w => { w.turns[2]!.projectId = "project-b"; },
    w => { w.grant!.directions!.codex.approved = false; },
    w => { w.grant!.directions!.claude.fields.push("미승인"); },
    w => { (w.turns[3]!.answer as ComparisonAnswer).rows[0]!.to = "잘못된 위치"; },
    w => { w.calls--; }, w => { w.attempts[2]!.status = "failed"; },
    w => { w.attempts[3]!.attemptId = w.attempts[1]!.attemptId; },
    w => { w.events = w.events.filter(e => e.attemptId !== w.turns[3]!.attemptId); },
    w => { Object.assign(w.events.findLast(e => e.attemptId === w.turns[3]!.attemptId)!, { elapsedMs: 300_000 }); },
    w => { Object.assign(w.events.findLast(e => e.attemptId === w.turns[3]!.attemptId)!, { tick: -1 }); },
    w => { w.stopIntent = "risk"; }, w => { w.status = "uncertain"; },
    w => { delete w.automation; }, w => { delete w.grant; },
    w => { w.grant!.directions!.claude.minutes = 1;
      Object.assign(w.events.findLast(e => e.attemptId === w.turns[3]!.attemptId)!,
        { at: new Date(w.grant!.issued + 60_000).toISOString() }); },
  ];
  for (const mutate of mutations) {
    const work = structuredClone(ok);
    mutate(work);
    assert.deepEqual(inspect(work), [], String(mutate));
  }
});

for (const subject of ["budget", "notice", "comparison"] as const) {
  test("19-4 | " + subject + " · SQLite 복구·재승인·철회와 미완료 쌍 분리", async t => {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const store = new SqliteStore(db);
    const work = start(subject, { scenario: "conflict" });
    store.save(work);
    for (let i = 0; i < 4; i++) await step(work, store);
    const history = inspect(work);
    assert.equal(work.calls, 5);
    assert.equal(history.length, 1);
    const restored = new SqliteStore(db).latest("project-a")!;
    assert.deepEqual(inspect(restored), history);
    pauseWork(restored, true);
    assert.throws(() => resumeWork(restored));
    assert.deepEqual(inspect(restored), history);
    resumeWork(restored, expiredApproval(restored)!);
    await step(restored);
    assert.equal(inspect(restored).length, 2);
    assert.equal(restored.calls, 6);
    stop(restored, "공유 승인 철회", "system");
    assert.deepEqual(inspect(restored), []);
    assert.throws(() => prepare(restored));
  });
}
