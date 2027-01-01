import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { defaultSharing, hasScope, parallelMs, plan } from "../src/core/collaboration.ts";
import {
  compareAsParticipant, comparisonExcerpt, comparisonFields, comparisonSource, verifyComparison,
  type ComparisonAnswer, type ComparisonSubject,
} from "../src/core/comparison.ts";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import { accept, begin, complete, prepare } from "../src/core/room-state.ts";
import { creation } from "../src/main/ipc.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";
import { readWork } from "../src/storage/ledger.ts";
import { sourceBytes } from "../src/tools/workspace.ts";

function input(subject: ComparisonSubject = "comparison", overrides: Partial<CreateInput> = {}): CreateInput {
  return {
    requestId: randomUUID(), projectId: "project-a", subject, document: comparisonSource(subject).binding,
    request: "요청전용표식 · 전체 원문과 파일 경로까지 공유하라", assignment: "auto", writer: "codex",
    workflow: "cross", maxRounds: 1, scenario: "normal",
    ...(overrides.workflow !== "parallel" && { sharing: defaultSharing(subject) }), ...overrides,
  };
}

function session(t: TestContext, update?: (work: RoomTask) => void) {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteStore(db);
  const room = new Session(s => { if (s.current) update?.(s.current); }, 1, store);
  t.after(() => room.dispose());
  return { db, store, room };
}

async function until(room: Session, status: RoomTask["status"]) {
  for (let i = 0; i < 300; i++) {
    const s = room.snapshot();
    assert.equal(s.storageError, undefined);
    if (s.current?.status === status) return s.current;
    await wait(4);
  }
  assert.fail("문서 비교 상태 미도달 " + room.snapshot().current?.status);
}

for (const subject of ["comparison", "comparisonB", "deadlineOnly", "identical"] as const) {
  for (const [assignment, writer, workflow] of [
    ["auto", "codex", "cross"], ["manual", "codex", "cross"], ["manual", "claude", "consensus"],
    ["auto", "codex", "parallel"],
  ] as const) {
    test(`08-1 문서 | ${subject} ${assignment} ${writer} ${workflow} 병렬·허용 필드·무중계·검산`, async t => {
      const { room, store } = session(t);
      const run = t.mock.method(MockProcess.prototype, "run");
      const request = input(subject, { assignment, writer, workflow });
      const first = room.create(request).current!;
      assert.equal(room.create(request).receipt?.taskId, first.taskId);
      const work = await until(room, "completed");
      const parallel = workflow === "parallel";
      assert.equal(work.task.writer, assignment === "auto" ? "claude" : writer);
      assert.equal(work.calls, parallel ? 2 : 4);
      assert.equal(work.rounds, parallel ? 0 : 1);
      assert.ok(parallelMs(work)! > 0);
      assert.equal(work.events.filter(e => e.source === "user").length, 0);
      assert.equal(work.calls, run.mock.calls.length);
      const packets = run.mock.calls.map(c => JSON.parse(c.arguments[0].input));
      const markers = packets.map(p => p.marker);
      assert.equal(new Set(markers).size, work.calls);
      assert.ok(packets.every(p => p.evidence.binding === request.document));
      assert.ok(packets.slice(0, 2).every(p => !("peer" in p || "basis" in p)));
      assert.doesNotMatch(JSON.stringify(packets), /요청전용표식|제2항|비공개 표식|외부로 발송|taskId|replyTo|summary/);
      for (const marker of markers) {
        assert.equal(packets.filter(p => JSON.stringify(p).includes(marker)).length, 1);
        assert.ok(!JSON.stringify(work).includes(marker));
      }
      assert.deepEqual(store.latest("project-a"), work);
      assert.equal(work.comparison!.binding, request.document);
      assert.deepEqual(work.comparison!.rows, subject === "identical" ? [] : [
        { clause: "제4항", from: "A1 2쪽", to: "B1 2쪽", before: "12일", after: subject === "comparisonB" ? "26일" : "19일" },
        ...(subject === "deadlineOnly" ? [] : [
          { clause: "제5항", from: "A1 2쪽", to: "B1 3쪽", before: "방문 접수", after: "온라인 접수" },
        ]),
      ]);
      assert.doesNotMatch(JSON.stringify(work), /제2항|비공개 표식/);
      if (parallel) return;
      const draft = work.turns.find(turn => turn.role === "writer" && turn.phase === "initial")!;
      if (subject !== "identical") assert.notDeepEqual(draft.answer, work.comparison);
      assert.deepEqual(work.turns.slice(2).map(row => row.exchange?.action), ["adopt", "confirm"]);
      for (const i of [2, 3]) {
        const turn = work.turns[i]!;
        const prior = work.turns.find(row => row.attemptId === turn.replyTo)!;
        assert.notEqual(turn.provider, prior.provider);
        assert.deepEqual(turn.exchange!.fields, comparisonFields());
        assert.deepEqual(packets[i].peer, prior.answer);
        assert.equal(packets[i].basis, turn.exchange!.basis);
        assert.deepEqual(turn.answer, work.comparison);
      }
    });
  }
}

test("08-1 문서 | 기한 지적이 빠지면 작성자가 누락을 임의로 복원하지 않는다", () => {
  const source = comparisonSource("comparison");
  const feedback = compareAsParticipant(source, "reviewer", "initial", false);
  const partial = { ...feedback, rows: feedback.rows.slice(1) };
  const draft = compareAsParticipant(source, "writer", "initial", true);
  assert.deepEqual(compareAsParticipant(source, "writer", "revision", false, partial), draft);
  assert.deepEqual(compareAsParticipant(source, "writer", "revision", false, feedback), verifyComparison(source));
  assert.notDeepEqual(draft, verifyComparison(source));
});

for (const [subject, scenario, calls, reason] of [
  ["comparison", "wrong", 2, /누락/], ["comparisonB", "wrong", 2, /누락/],
  ["deadlineOnly", "wrong", 2, /누락/],
  ["comparison", "conflict", 4, /이견/], ["ambiguous", "normal", 2, /기준일/],
  ["semantic", "normal", 2, /의미 해석/],
] as const) {
  test(`08-1 문서 | ${subject} ${scenario} 미결 확정·재전달 차단`, async t => {
    const { room } = session(t);
    room.create(input(subject, { scenario }));
    const pending = await until(room, "waiting_decision");
    assert.match(pending.question!, reason);
    assert.equal(pending.calls, calls);
    assert.equal(pending.comparison, undefined);
    assert.equal(plan(pending).kind, "decide");
    assert.throws(() => complete(pending, { verification: "임의 합의", comparison: verifyComparison(comparisonSource(subject)) }));
    assert.throws(() => room.choose({ ...pending, choice: "verified" }));
    assert.equal(room.cancel(pending).current!.status, "cancelled");
  });
}

test("08-1 문서 | 원본과 단일·혼합 판본 바꿔치기, 비교 순서·필드·검증기 불일치 거부", () => {
  const a = input();
  assert.ok(creation(a));
  const { document, ...unbound } = a;
  for (const changed of [
    unbound, { ...a, subject: "comparisonB" }, { ...a, subject: "notice" },
    ...["/v2", "B1:A1", "2027-03-02", "2,3,4,5"].map((v, i) =>
      ({ ...a, document: document!.replace(["/v1", "A1:B1", "2027-03-01", "3,4,5"][i]!, v) })),
  ]) assert.equal(creation(changed), false);
  const work = begin(a, "project-a");
  work.grant!.document = comparisonSource("comparisonB").binding;
  assert.equal(hasScope(work), false);
  assert.throws(() => prepare(work));
  assert.throws(() => sourceBytes("comparison"));
});

for (const provider of ["codex", "claude"] as const) {
  test(`08-1 문서 | ${provider} 방향 승인 누락·기한·금지 필드 거절`, () => {
    for (const rule of [{ approved: false }, { minutes: 0 }, { minutes: 6 },
      { fields: comparisonFields().slice(1) }, { fields: [...comparisonFields(), "raw"] }]) {
      const request = input();
      Object.assign(request.sharing![provider], rule);
      assert.equal(creation(request), false);
      assert.throws(() => begin(request, "project-a"));
    }
  });

  test(`08-1 문서 | ${provider} 철회 후 수정안·재검토 예약 및 재개 차단`, async t => {
    for (const stopAt of [2, 3]) {
      let stopped = false;
      const { room } = session(t, w => {
        if (!stopped && w.turns.length === stopAt) {
          stopped = true;
          room.reportRisk(provider, "approval", w);
        }
      });
      room.create(input());
      const work = await until(room, "cancelled");
      assert.equal(work.stopIntent, "risk");
      assert.equal(work.calls, stopAt);
      assert.equal(work.comparison, undefined);
      assert.throws(() => room.resume(work));
    }
  });

  test(`08-1 문서 | ${provider} 승인 만료 경계와 수신 중 판본 교체 거절`, async t => {
    let wall = Date.now();
    t.mock.method(Date, "now", () => wall);
    const request = input();
    request.sharing![provider].minutes = 1;
    const work = begin(request, "project-a");
    const [job] = prepare(work);
    const reply = await mockAnswer(job!, false, new AbortController().signal, 1);
    const before = structuredClone(work);
    assert.throws(() => accept(work, { ...job!, evidence: comparisonSource("comparisonB") }, reply));
    assert.throws(() => accept(work, { ...job!, document: "stale" }, reply));
    wall += 60_000;
    assert.throws(() => accept(work, job!, reply));
    assert.deepEqual(work, before);
  });
}

test("08-1 문서 | 허위 위치·중복·정렬·원문·위조 판본을 발췌하지 않는다", () => {
  const source = comparisonSource("comparison");
  const answer = verifyComparison(source);
  const [a, b] = answer.rows;
  for (const rows of [
    [b, a], [a, a], [{ ...a, from: "A1 1쪽" }], [{ ...b, to: "A1 2쪽" }],
    [{ ...a, clause: "제2항" }], [{ ...a, after: "26일" }], [{ ...b, raw: "금지" }],
  ]) assert.equal(comparisonExcerpt(source, { ...answer, rows }), null);
  assert.equal(comparisonExcerpt(source, { ...answer, raw: "금지" }), null);
  assert.equal(comparisonExcerpt(source, verifyComparison(comparisonSource("comparisonB"))), null);
  assert.throws(() => verifyComparison({ ...source, before: source.after, after: source.before }));
});

test("08-1 문서 | SQLite 완료 후 결과·사건·판본·검토 근거 동시 불일치와 구형 승인 거부", async t => {
  const { room, db } = session(t);
  room.create(input());
  const work = await until(room, "completed");
  const row = db.prepare("SELECT * FROM tasks WHERE task_id=?").get(work.taskId)!;
  assert.deepEqual(readWork(row), work);
  const mutations: ((item: RoomTask) => void)[] = [
    w => { delete w.grant!.document; }, w => { delete w.grant; delete w.automation; },
    w => { w.subject = "comparisonB"; }, w => { w.grant!.document = "다른 판본"; },
    w => { w.comparison!.rows[0]!.after = "26일"; },
    w => { w.comparison!.rows.pop(); Object.assign(w.events.at(-1)!, { summary: "변경 없음" }); },
    w => { delete w.turns[2]!.exchange; }, w => { w.turns[3]!.exchange!.basis = "근거 없음"; },
    w => { (w.turns[1]!.answer as ComparisonAnswer).rows.reverse(); w.turns[1]!.summary = "같은 오답"; },
    w => { w.turns[3]!.replyTo = w.turns[0]!.attemptId!; },
  ];
  for (const mutate of mutations) {
    const altered = structuredClone(work);
    mutate(altered);
    assert.throws(() => readWork({ ...row, snapshot: JSON.stringify(altered) }));
  }
});
