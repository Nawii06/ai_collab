import assert from "node:assert/strict";
import { approvedSharing } from "./sharing-fixture.ts";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

function input(fields: Partial<CreateInput>): CreateInput {
  return {
    ...approvedSharing(fields),
    requestId: randomUUID(), request: "합성 자료 점검", assignment: "auto", writer: "codex",
    workflow: "cross", scenario: "normal", projectId: "project-a", ...fields,
  };
}

// 메모리 DB 연결만 시험 종료까지 유지한다. 재시작마다 세션과 저장소를 모두 새로 만든다.
function setup(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  function open() {
    const store = new SqliteStore(db);
    t.mock.method(store, "close", () => {});
    return new Session(() => {}, 2, store);
  }
  let room = open();
  t.after(() => {
    room.dispose();
    if (db.isOpen) db.close();
  });
  return {
    db, get room() { return room; },
    restart() {
      room.dispose();
      room = open();
      return room.snapshot().current!;
    },
  };
}

async function until(room: Session, done: (work: RoomTask) => boolean) {
  for (let i = 0; i < 100; i++) {
    const work = room.snapshot().current;
    if (work && done(work)) return work;
    await delay(2);
  }
  assert.fail("예상한 모의 복구 상태에 이르지 못했습니다.");
}

test("T04-C | 판단 대기를 복원하고 새 선택과 추가 지시에 기존 응답만 사용한다", async t => {
  const app = setup(t);
  const calls = t.mock.method(MockProcess.prototype, "run");
  const request = input({ subject: "uncertain" });
  app.room.create(request);
  const before = await until(app.room, w => w.status === "waiting_decision");
  assert.equal(before.pending, "decision");
  assert.equal(before.calls, 2);
  const paused = app.restart();
  assert.equal(paused.status, "paused");
  assert.notEqual(paused.attemptId, before.attemptId);
  assert.throws(() => app.room.resume(before));
  const waiting = app.room.resume(paused).current!;
  assert.equal(waiting.pending, "decision");
  assert.throws(() => app.room.resolve({ ...waiting, approved: true }));
  assert.throws(() => app.room.choose({ ...before, choice: "original" }));
  assert.throws(() => app.room.choose({ ...waiting, choice: "verified" }));
  assert.deepEqual(app.room.snapshot().current, waiting);
  const done = app.room.choose({ ...waiting, choice: "extension" }).current!;
  assert.equal(done.status, "completed");
  assert.match(done.notice!.title, /3월 19일/);
  assert.match(done.notice!.body, /3월 19일/);
  const short = app.room.changeFormat({ ...done, format: "summary" });
  assert.equal(short.current?.format, "summary");
  assert.deepEqual(short.current?.notice, done.notice);
  assert.deepEqual(short.current?.turns, before.turns);
  assert.deepEqual(app.room.changeFormat({ ...done, format: "summary" }), short);
  assert.deepEqual(app.restart(), short.current);
  const restored = app.room.snapshot();
  assert.deepEqual(app.room.create(request), { ...restored,
    receipt: { taskId: done.taskId, requestId: request.requestId, duplicate: true, mode: "mock" } });
  assert.equal(restored.history.length, 1);
  assert.equal(calls.mock.callCount(), 2);
});

async function recoverInterruptedProject(t: TestContext, workflow: "parallel" | "cross") {
  const app = setup(t);
  const request = input({ scenario: "approval", workflow });
  const run = MockProcess.prototype.run;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  t.after(release);
  const calls = t.mock.method(MockProcess.prototype, "run", async function (
    this: MockProcess, ...[command, signal, output]: Parameters<MockProcess["run"]>
  ) {
    if (command.provider === "claude") {
      await held;
      return run.call(this, command, new AbortController().signal, output);
    }
    return run.call(this, command, signal, output);
  });
  const approved = app.room.create(request).current!;
  app.room.resolve({ ...approved, approved: true });
  const partial = await until(app.room, w => w.turns.length === 1);
  assert.equal(partial.calls, 2);
  assert.equal(partial.providers.codex.status, "completed");
  assert.throws(() => app.room.selectProject("project-b"));
  assert.equal(app.room.pause(partial).current?.status, "stopping");
  release();
  const stopped = await until(app.room, w => w.status === "paused");
  assert.deepEqual(stopped.turns, partial.turns);
  assert.equal(stopped.attempts[1]?.status, "interrupted");
  const empty = app.room.selectProject("project-b");
  assert.deepEqual(empty.history, []);
  assert.equal(empty.current, null);
  assert.throws(() => app.room.create(request));
  const b = app.room.create({ ...request, projectId: "project-b" });
  await delay(10);
  assert.deepEqual(app.room.snapshot(), b);
  assert.equal(app.restart().taskId, b.current?.taskId);
  assert.equal(app.room.snapshot().projectId, "project-b");
  const back = app.room.selectProject("project-a");
  const paused = back.current!;
  assert.equal(paused.status, "paused");
  assert.equal(paused.pending, "share");
  assert.match(paused.recovery!, /만료/);
  assert.equal(paused.calls, 2);
  assert.deepEqual(paused.turns, partial.turns);
  assert.deepEqual(back.history, [paused]);
  assert.deepEqual(app.room.create(request), { ...back,
    receipt: { taskId: paused.taskId, requestId: request.requestId, duplicate: true, mode: "mock" } });
  assert.throws(() => app.room.resume(partial));
  assert.throws(() => app.room.resume(paused), /재승인/);
  const fresh = app.room.resume({ ...paused, reapproval: back.reapproval! }).current!;
  assert.equal(fresh.status, "waiting_approval");
  assert.throws(() => app.room.resolve({ ...approved, approved: true }));
  assert.throws(() => app.room.resolve({ ...b.current!, approved: true }));
  assert.equal(calls.mock.callCount(), 2);
  app.room.resolve({ ...fresh, approved: true });
  if (workflow === "parallel") {
    const exhausted = await until(app.room, w => w.status === "failed");
    assert.equal(exhausted.calls, 2);
    assert.match(exhausted.error!, /상한 2건/);
    assert.equal(exhausted.result, undefined);
    assert.deepEqual(exhausted.providers.codex, partial.providers.codex);
    assert.deepEqual(exhausted.turns, partial.turns);
    assert.equal(exhausted.providers.claude.status, "failed");
    assert.throws(() => app.room.retry(exhausted));
    assert.deepEqual(app.restart(), exhausted);
    assert.equal(calls.mock.callCount(), 2);
    return;
  }
  const done = await until(app.room, w => w.status === "completed");
  assert.equal(done.calls, 5);
  assert.deepEqual(done.turns[0], partial.turns[0]);
  assert.equal(done.turns[0]!.attemptId, partial.providers.codex.attemptId);
  assert.equal(done.result?.amount, 18_000_000);
  assert.deepEqual(calls.mock.calls.map(c => [c.arguments[0].provider, JSON.parse(c.arguments[0].input).phase]), [
    ["codex", "initial"], ["claude", "initial"], ["claude", "initial"], ["codex", "revision"], ["claude", "recheck"],
  ]);
}

for (const workflow of ["parallel", "cross"] as const) {
  test(`T04-C | ${workflow} 프로젝트 전환 중 늦은 응답은 폐기하고 재승인 뒤에도 잔여 시도만 허용한다`,
    t => recoverInterruptedProject(t, workflow));
}

test("T04-C | 조율 상한에 도달한 이견은 재시작 후에도 자동으로 재요청하지 않는다", async t => {
  const app = setup(t);
  const calls = t.mock.method(MockProcess.prototype, "run");
  app.room.create(input({ workflow: "consensus", scenario: "conflict" }));
  const pending = await until(app.room, w => w.status === "waiting_decision");
  assert.equal(pending.rounds, 2);
  assert.equal(pending.calls, 6);
  const paused = app.restart();
  const choice = app.room.resume(paused).current!;
  assert.equal(choice.rounds, 2);
  assert.equal(choice.calls, 6);
  assert.throws(() => app.room.choose({ ...choice, choice: "extension" }));
  const done = app.room.choose({ ...choice, choice: "verified" }).current!;
  assert.equal(done.status, "completed");
  assert.deepEqual(done.turns, pending.turns);
  assert.equal(calls.mock.callCount(), 6);
});

test("T04-C | 실패한 검토를 여러 차례 복원해도 이전 시도까지 합쳐 6건에서 멈춘다", async t => {
  const app = setup(t);
  const run = MockProcess.prototype.run;
  const calls = t.mock.method(MockProcess.prototype, "run", async function (
    this: MockProcess, ...args: Parameters<MockProcess["run"]>
  ) {
    return args[0].provider === "claude" ? 1 : run.apply(this, args);
  });
  app.room.create(input({ scenario: "failure" }));
  for (let count = 2; count <= 6; count++) {
    const failed = await until(app.room, w => w.status === "failed");
    assert.equal(failed.calls, count);
    assert.equal(failed.turns.length, 1);
    const recovered = app.restart();
    if (count < 6) {
      assert.equal(recovered.events.at(-1)?.renewal, "expired");
      assert.deepEqual({ ...recovered, events: recovered.events.slice(0, -1) }, failed);
      assert.throws(() => app.room.retry(failed), /재승인/);
      app.room.retry({ ...failed, reapproval: app.room.snapshot().reapproval! });
      assert.throws(() => app.room.cancel(failed));
    } else {
      assert.deepEqual(recovered, failed);
      assert.throws(() => app.room.retry(failed));
    }
  }
  assert.equal(calls.mock.callCount(), 6);
  assert.equal(calls.mock.calls.filter(c => c.arguments[0].provider === "codex").length, 1);
});

test("T04-C | 호출 수 저장 실패 시 실행 전에 멈추고 복구 시 마지막 커밋만 불러온다", async t => {
  const app = setup(t);
  const calls = t.mock.method(MockProcess.prototype, "run");
  app.db.exec("CREATE TRIGGER fail_write BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
  const initial = app.room.create(input({})).current!;
  const failed = await until(app.room, w => w.status === "failed");
  assert.match(failed.error!, /저장/);
  assert.equal(failed.calls, 0);
  assert.throws(() => app.room.create(input({})));
  assert.throws(() => app.room.selectProject("project-b"));
  app.db.exec("DROP TRIGGER fail_write");
  const restored = app.restart();
  assert.equal(restored.taskId, initial.taskId);
  assert.equal(restored.status, "paused");
  assert.equal(restored.calls, 0);
  await delay(10);
  assert.equal(calls.mock.callCount(), 0);
});

test("T04-C | 새 요청 최초 저장 오류는 직전 완료 결과와 기록을 바꾸지 않는다", async t => {
  const app = setup(t);
  app.room.create(input({ workflow: "parallel" }));
  const completed = await until(app.room, w => w.status === "completed");
  app.db.exec("CREATE TRIGGER fail_new BEFORE INSERT ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
  assert.throws(() => app.room.create(input({})), /저장/);
  const stopped = app.room.snapshot();
  assert.deepEqual(stopped.current, completed);
  assert.match(stopped.storageError!, /저장/);
  assert.doesNotMatch(stopped.storageError!, /합성 오류/);
  assert.deepEqual(app.restart(), completed);
  assert.deepEqual(app.room.snapshot().history, [completed]);
});

test("T04-C | 재시작 시 원장과 시도 수가 같아도 변조한 최종액과 재검토 순서는 거부한다", async t => {
  const app = setup(t);
  app.room.create(input({}));
  const work = await until(app.room, w => w.status === "completed");
  const write = app.db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ?");
  for (const changed of [
    { ...work, result: { ...work.result, amount: 20_000_000 } },
    { ...work, turns: [...work.turns.slice(0, 2), ...work.turns.slice(2).reverse()] },
    { ...work, turns: work.turns.map((turn, i) => i === 2 ? { ...turn, answer: work.turns[0]!.answer } : turn) },
  ]) {
    write.run(JSON.stringify(changed), work.taskId);
    assert.throws(() => new SqliteStore(app.db));
  }
  write.run(JSON.stringify(work), work.taskId);
  assert.deepEqual(app.restart(), work);
});

test("T04-C | 프로젝트 선택 저장 실패 시 다른 프로젝트의 복구 인계를 노출하지 않는다", t => {
  const app = setup(t);
  app.room.selectProject("project-b");
  const view = app.room.prepareHandoff({ requestId: randomUUID(), projectId: "project-b", assignment: "auto",
    subject: "budget", request: "합성 예산", writer: "codex", aliases: { codex: "A", claude: "B" } }).handoff!;
  app.room.updateHandoff({ taskId: view.taskId, revision: view.revision, action: "cancel" });
  app.room.selectProject("project-a");
  app.db.exec("CREATE TRIGGER fail_selection BEFORE UPDATE ON selection BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
  assert.throws(() => app.room.selectProject("project-b"));
  const failed = app.room.snapshot();
  assert.equal(failed.projectId, "project-a");
  assert.equal(failed.handoff, undefined);
  assert.ok(!JSON.stringify(failed).includes(view.taskId));
});

test("T04-C | 중단 확인이 지연되면 미확정 슬롯을 보존하고 지연 종료·재시작으로 해제하지 않는다", async t => {
  const app = setup(t);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  t.after(release);
  const calls = t.mock.method(MockProcess.prototype, "run", async () => {
    await held;
    return 0;
  });
  const work = app.room.create(input({})).current!;
  await until(app.room, w => w.calls === 2);
  assert.equal(app.room.cancel(work).current?.status, "stopping");
  for (let i = 0; i < 60 && app.room.snapshot().current?.status === "stopping"; i++) await delay(40);
  const blocked = app.room.snapshot().current!;
  assert.equal(blocked.status, "uncertain");
  assert.equal(blocked.calls, 2);
  assert.ok(blocked.attempts.every(a => a.status === "uncertain"));
  release();
  await delay(20);
  assert.deepEqual(app.room.snapshot().current, blocked);
  assert.deepEqual(app.restart(), blocked);
  assert.throws(() => app.room.resume(blocked));
  assert.throws(() => app.room.create(input({})));
  app.room.selectProject("project-b");
  assert.throws(() => app.room.create(input({ projectId: "project-b" })), /종료 미확정/);
  assert.match(app.room.snapshot().executionBlocked!, /종료 미확정/);
  assert.equal(app.room.snapshot().current, null);
  assert.deepEqual(app.room.selectProject("project-a").current, blocked);
  assert.equal(calls.mock.callCount(), 2);
});

test("T04-A/C | 동일 공급사 경합과 발행 기록 실패 시 인계에 이전 화면만 표시하고 복사하지 않는다", t => {
  const db = new DatabaseSync(":memory:");
  const copies: string[] = [];
  const first = new SqliteStore(db);
  const a = new Session(() => {}, 1, first, text => copies.push(text));
  const b = new Session(() => {}, 1, new SqliteStore(db), text => copies.push(text));
  t.after(() => { a.dispose(); b.dispose(); });
  b.selectProject("project-b");
  function draft(room: Session, projectId: "project-a" | "project-b") {
    const view = room.prepareHandoff({ requestId: randomUUID(), projectId, assignment: "auto",
      subject: "budget", request: "합성 예산", writer: "codex", workflow: "cross",
      aliases: { codex: "A", claude: "B" } }).handoff!;
    return { taskId: view.taskId, revision: view.revision, action: "issue", provider: "codex",
      previewId: view.cards.codex.preview.previewId, reviewed: true, subscriptionOnly: true } as const;
  }
  const firstIssue = draft(a, "project-a");
  const secondIssue = draft(b, "project-b");
  const prior = b.snapshot();
  const issued = a.updateHandoff(firstIssue).handoff!;
  assert.throws(() => b.updateHandoff(secondIssue), /같은 제공자/);
  assert.deepEqual(b.snapshot(), prior);
  assert.equal(first.latestManual("project-b")?.used, 0);
  a.updateHandoff({ action: "cancel", taskId: issued.taskId, revision: issued.revision });
  db.exec("CREATE TRIGGER fail_issue BEFORE INSERT ON attempts BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
  assert.throws(() => b.updateHandoff(secondIssue), /저장/);
  assert.equal(b.snapshot().handoff?.used, 0);
  assert.equal(first.latestManual("project-b")?.cards.codex.ticket, undefined);
  assert.throws(() => b.copyHandoff({ taskId: secondIssue.taskId, revision: secondIssue.revision,
    provider: "codex", attemptId: issued.cards.codex.ticket!.attemptId }));
  assert.equal(copies.length, 0);
});

for (const action of ["취소", "일시정지", "프로젝트 전환"] as const) {
  test("T04-C | " + action + " 기록에 한 번만 실패해도 예약한 실행을 중지한다", async t => {
    const app = setup(t);
    const calls = t.mock.method(MockProcess.prototype, "run");
    const initial = app.room.create(input({})).current!;
    app.db.exec("CREATE TRIGGER fail_stop BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
    assert.throws(() => {
      if (action === "취소") return app.room.cancel(initial);
      if (action === "일시정지") return app.room.pause(initial);
      return app.room.selectProject("project-b");
    });
    app.db.exec("DROP TRIGGER fail_stop");
    await delay(20);
    assert.equal(calls.mock.callCount(), 0);
    assert.throws(() => app.room.create(input({})));
    const restored = app.restart();
    assert.equal(restored.status, action === "취소" ? "cancelled" : "paused");
    if (action === "취소") {
      assert.equal(restored.stopIntent, "cancel");
      assert.throws(() => app.room.resume(restored));
    } else {
      assert.equal(restored.events.at(-1)?.renewal, "expired");
      assert.throws(() => app.room.resume(restored), /재승인/);
    }
    assert.equal(calls.mock.callCount(), 0);
  });
}
