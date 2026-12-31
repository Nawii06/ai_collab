import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { defaultSharing, hasScope, remainingMs } from "../src/core/collaboration.ts";
import type { CreateInput, RoomTask } from "../src/core/room.ts";
import { begin, markUncertain, prepare, record, resumeWork, startStopping } from "../src/core/room-state.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { CleanupFailure, CliFailure } from "../src/providers/failure.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

const project = "project-a";
function input(options: Partial<CreateInput> = {}): CreateInput {
  return { requestId: randomUUID(), request: "합성 작업 원문 표식", projectId: project, workflow: "cross",
    ...(options.workflow !== "parallel" && { sharing: defaultSharing(options.subject ?? "budget") }),
    assignment: "auto", writer: "codex", scenario: "normal", ...options };
}

async function until(room: Session, phase: RoomTask["status"]) {
  for (let i = 0; i < 200; i++) {
    const { current, storageError } = room.snapshot();
    assert.equal(storageError, undefined);
    if (current?.status === phase) return current;
    await delay(5);
  }
  assert.fail("미도달 · " + phase + " · 현재 " + room.snapshot().current?.status);
}

function corrupt(db: DatabaseSync, work: RoomTask, alter: (copy: RoomTask) => void) {
  const copy = structuredClone(work);
  alter(copy);
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE tasks SET snapshot = ? WHERE task_id = ?").run(JSON.stringify(copy), work.taskId);
    assert.throws(() => new SqliteStore(db));
  } finally {
    db.exec("ROLLBACK");
  }
}

test("08-1 | 일시정지·승인·역할 대기·실패한 검토에서 양쪽 철회를 보존하고 재개와 재시도를 차단한다", async t => {
  const driver = t.mock.method(MockProcess.prototype, "run");
  for (const scenario of ["normal", "approval", "permission", "failure"] as const) {
    for (const provider of ["codex", "claude"] as const) {
      const db = new DatabaseSync(":memory:");
      const room = new Session(() => {}, 1, new SqliteStore(db));
      t.after(() => room.dispose());
      const created = room.create(input({ scenario, assignment: "manual" })).current!;
      if (scenario === "normal") room.pause(created);
      const work = await until(room, scenario === "normal" ? "paused" : scenario === "approval" ? "waiting_approval"
        : scenario === "permission" ? "waiting_decision" : "failed");
      const before = driver.mock.callCount();
      room.reportRisk(provider, "identity", work);
      room.reportRisk(provider, "cost");
      const after = await until(room, "cancelled");
      assert.equal(after.stopIntent, "risk");
      assert.ok(after.error!.startsWith(provider === "codex" ? "GPT" : "Claude"));
      assert.match(after.error!, /신원 변경/);
      assert.equal(after.calls, work.calls);
      const reopened = new Session(() => {}, 1, new SqliteStore(db));
      assert.deepEqual(reopened.snapshot().current, after);
      assert.throws(() => reopened.resume(work));
      assert.throws(() => reopened.resolve({ ...work, approved: true }));
      assert.throws(() => reopened.choose({ ...work, choice: "reassign" }));
      assert.throws(() => reopened.retry(work));
      assert.equal(driver.mock.callCount(), before);
    }
  }
});

test("08-1 | 두 방향별 승인·필드·기한은 별도 검사하고 한쪽 부족 시 실행기 생성 전에 거절한다", t => {
  const room = new Session(() => {}, 1);
  t.after(() => room.dispose());
  const driver = t.mock.method(MockProcess.prototype, "run");
  for (const sender of ["codex", "claude"] as const) {
    for (const invalid of [
      { approved: false }, { fields: ["인원"] }, { fields: ["인원", "금액", "취소 근거", "원문"] },
      { fields: ["인원", "인원", "취소 근거"] }, { minutes: 0 }, { minutes: 6 }, { minutes: 2.1 }, { extra: true },
    ]) {
      const sharing = defaultSharing("budget");
      Object.assign(sharing[sender], invalid);
      assert.throws(() => room.create(input({ sharing })));
    }
  }
  const missing = input();
  delete missing.sharing;
  assert.throws(() => room.create(missing));
  assert.throws(() => begin(missing, project));
  assert.throws(() => room.create(input({ sharing: defaultSharing("notice") })));
  assert.throws(() => room.create(input({ sharing: defaultSharing("budget"), workflow: "parallel" })));
  assert.equal(room.snapshot().current, null);
  assert.equal(driver.mock.callCount(), 0);
});

test("08-1 | 최초 승인과 방향별 만료는 정지·재시작·역할 교체에도 연장하지 않는다", t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const driver = t.mock.method(MockProcess.prototype, "run");
  for (const sender of ["codex", "claude"] as const) {
    const db = new DatabaseSync(":memory:");
    const room = new Session(() => {}, 1, new SqliteStore(db));
    t.after(() => room.dispose());
    const sharing = defaultSharing("budget");
    sharing[sender].minutes = 1;
    const created = room.create(input({ sharing, scenario: "permission", assignment: "manual" })).current!;
    const at = now;
    now += 1000;
    const work = room.choose({ ...created, choice: "reassign" }).current!;
    assert.equal(work.grant?.issued, at);
    assert.equal(work.grant?.revision, 2);
    assert.equal(work.grant?.writer, "claude");
    room.pause(work);
    sharing[sender].minutes = 5;
    const restarted = new Session(() => {}, 1, new SqliteStore(db));
    now = at + 60_000;
    const paused = restarted.snapshot().current!;
    assert.equal(remainingMs(paused, sender, now), 0);
    assert.equal(remainingMs(paused, sender === "codex" ? "claude" : "codex", now), 240_000);
    const denied = restarted.resume(paused).current!;
    assert.equal(denied.status, "cancelled");
    assert.match(denied.error!, /유효 시간/);
    assert.equal(denied.calls, 0);
    assert.equal(driver.mock.callCount(), 0);
    corrupt(db, denied, x => { x.grant!.directions![sender].minutes = 5; });
    corrupt(db, denied, x => { delete x.grant; });
  }
});

test("08-1 | 구형 미결 기록은 자동 검증을 생략할 수 없고 취소 후 별도 요청만 가능하다", t => {
  for (const automatic of [false, true]) {
    const db = new DatabaseSync(":memory:");
    const store = new SqliteStore(db);
    const old = begin(input(), project);
    delete old.grant;
    if (!automatic) delete old.automation;
    old.events = old.events.map(({ grantId, ...e }) => ({ ...e, summary: automatic ? e.summary :
      e.summary.replace(/^모의 자동 조율 · /, "") }));
    store.save(old);
    assert.throws(() => prepare(old));
    const room = new Session(() => {}, 100, new SqliteStore(db));
    t.after(() => room.dispose());
    const paused = room.snapshot().current!;
    assert.equal(paused.status, "paused");
    assert.equal(hasScope(paused), false);
    assert.throws(() => resumeWork(paused));
    assert.throws(() => room.resume(paused));
    const forged = structuredClone(paused);
    forged.status = "running";
    record(forged, "user", "status", "재개 시도");
    assert.throws(() => store.save(forged));
    assert.equal(room.cancel(paused).current?.status, "cancelled");
    assert.equal(room.create(input()).current?.calls, 0);
  }
});

test("08-1 | 정리 중 취소·일시정지·철회와 종료 미확정은 재시작 후 서로 바뀌지 않는다", t => {
  for (const intent of ["cancel", "pause", "risk"] as const) {
    for (const timeout of [true, false]) {
      const db = new DatabaseSync(":memory:");
      const store = new SqliteStore(db);
      const work = begin(input(), project);
      store.save(work);
      prepare(work);
      store.save(work);
      if (intent === "risk") work.error = "GPT 모의 자격 상실 · 신원 변경 · 양쪽 중단";
      startStopping(work, intent);
      store.save(work);
      if (timeout) {
        markUncertain(work);
        store.save(work);
      }
      corrupt(db, work, copy => { delete copy.stopIntent; });
      corrupt(db, work, copy => { Object.assign(copy.events.at(-1)!, { summary: "다른 중단 사유" }); });
      if (work.error) corrupt(db, work, copy => { delete copy.error; });
      const room = new Session(() => {}, 1, new SqliteStore(db));
      t.after(() => room.dispose());
      const after = room.snapshot().current!;
      assert.equal(after.status, timeout ? "uncertain" : intent === "pause" ? "paused" : "cancelled");
      assert.equal(after.calls, 2);
      if (intent === "risk") assert.match(after.error!, /신원 변경/);
      if (intent === "cancel") assert.ok(after.events.some(e => e.summary.includes("취소")));
      if (timeout || intent !== "pause") assert.throws(() => room.resume(after));
    }
  }
});

test("08-1 | 일시정지 정리 중 들어온 첫 철회로 중단하며 늦은 완료와 후속 위험은 덮어쓰지 못한다", async t => {
  const db = new DatabaseSync(":memory:");
  const room = new Session(() => {}, 1, new SqliteStore(db));
  t.after(() => room.dispose());
  const run = MockProcess.prototype.run;
  const driver = t.mock.method(MockProcess.prototype, "run", async function (
    this: MockProcess, ...args: Parameters<MockProcess["run"]>
  ) {
    await delay(20);
    return run.apply(this, args);
  });
  const work = room.create(input()).current!;
  for (let i = 0; i < 100 && driver.mock.callCount() < 2; i++) await delay(1);
  assert.equal(room.pause(work).current?.status, "stopping");
  room.reportRisk("claude", "quota", work);
  room.reportRisk("codex", "cost", work);
  const after = await until(room, "cancelled");
  assert.match(after.error!, /Claude.*한도 소진/);
  assert.equal(after.turns.length, 0);
  assert.deepEqual(new SqliteStore(db).latest(project), after);
});

test("08-1 | 복합 오류에서 두 대역을 즉시 끊고 비용 위험과 미확정 정리를 함께 영속화한다", async t => {
  for (const cleanup of [true, false]) {
    const db = new DatabaseSync(":memory:");
    const room = new Session(() => {}, 1, new SqliteStore(db));
    t.after(() => room.dispose());
    const run = MockProcess.prototype.run;
    let other: AbortSignal | undefined;
    let aborted = false;
    const driver = t.mock.method(MockProcess.prototype, "run", async function (
      this: MockProcess, ...args: Parameters<MockProcess["run"]>
    ) {
      const [cmd, signal, write] = args;
      if (cmd.provider === "codex") {
        other = signal;
        return run.apply(this, args);
      }
      try { write("stdout", Buffer.from('{"type":"credits_required"}\n')); }
      catch { aborted = !!other?.aborted && signal.aborted; }
      if (cleanup) throw new CleanupFailure(["close_timeout"], new CliFailure("exit"));
      return 1;
    });
    room.create(input());
    const after = await until(room, cleanup ? "uncertain" : "cancelled");
    assert.equal(aborted, true);
    assert.match(after.error!, /Claude.*비용 차단/);
    assert.equal(after.error!.includes("종료 미확정"), cleanup);
    assert.equal(driver.mock.callCount(), 2);
    assert.equal(after.turns.length, 0);
    assert.deepEqual(new SqliteStore(db).latest(project), after);
    driver.mock.restore();
  }
});

test("08-1 | 검산 금액·공지 기한·사용자 선택·결정 사건 중 하나만 변조해도 DB 재개를 차단한다", async t => {
  const db = new DatabaseSync(":memory:");
  const room = new Session(() => {}, 1, new SqliteStore(db));
  t.after(() => room.dispose());
  for (const subject of ["budget", "notice", "uncertain"] as const) {
    room.create(input({ subject }));
    if (subject === "uncertain") {
      const pending = await until(room, "waiting_decision");
      room.choose({ ...pending, choice: "original" });
    }
    const work = await until(room, "completed");
    corrupt(db, work, copy => { Object.assign(copy.events.at(-1)!, { summary: "20,000,000원 · 3월 20일" }); });
    corrupt(db, work, copy => { Object.assign(copy.events.at(-2)!, { summary: "다른 근거" }); });
    corrupt(db, work, copy => { Object.assign(copy.events.at(-1)!, { attemptId: randomUUID() }); });
    if (subject === "uncertain") corrupt(db, work, copy => {
      Object.assign(copy.events.at(-3)!, { summary: "사용자 선택 · 변경 공지 3월 19일" });
    });
    assert.deepEqual(new SqliteStore(db).latest(project), work);
  }
});

test("08-1 | 실제 대역의 순차 처리로 검산은 완료해도 병렬 증거를 만들지 않는다", async t => {
  const room = new Session(() => {}, 1);
  t.after(() => room.dispose());
  const run = MockProcess.prototype.run;
  let firstDone!: () => void;
  const first = new Promise<void>(resolve => { firstDone = resolve; });
  t.mock.method(MockProcess.prototype, "run", async function (
    this: MockProcess, ...args: Parameters<MockProcess["run"]>
  ) {
    if (args[0].provider === "claude") await first;
    try { return await run.apply(this, args); }
    finally { firstDone(); }
  });
  room.create(input({ workflow: "parallel" }));
  const after = await until(room, "completed");
  assert.equal(after.calls, 2);
  assert.equal(after.result?.amount, 18_000_000);
  assert.equal(after.automation?.overlapMs, undefined);
});

test("08-1 | 동시 실행을 확인해도 단독 실패를 성공으로 처리하지 않고 재시도 중 한쪽 철회 시 후속 예약을 차단한다", async t => {
  const db = new DatabaseSync(":memory:");
  const room = new Session(() => {}, 1, new SqliteStore(db));
  t.after(() => room.dispose());
  const calls = t.mock.method(MockProcess.prototype, "run");
  room.create(input({ scenario: "failure" }));
  const failed = await until(room, "failed");
  assert.ok(failed.automation!.overlapMs! > 0);
  assert.equal(failed.result, undefined);
  const retry = room.retry(failed).current!;
  assert.notEqual(retry.attemptId, failed.attemptId);
  room.reportRisk("codex", "identity", failed);
  assert.equal(room.snapshot().current?.status, "running");
  room.reportRisk("codex", "cost", retry);
  const stopped = await until(room, "cancelled");
  assert.equal(stopped.calls, 2);
  assert.equal(calls.mock.callCount(), 2);
  assert.match(stopped.error!, /비용 차단/);
  assert.deepEqual(new SqliteStore(db).latest(project), stopped);
});

test("08-1 | 오래된 요청이 최근 20건 밖이어도 최초 작업 ID와 중복 판정을 돌려준다", t => {
  const room = new Session(() => {}, 1000);
  t.after(() => room.dispose());
  const request = input();
  const first = room.create(request).current!;
  room.cancel(first);
  for (let i = 0; i < 20; i++) room.cancel(room.create(input()).current!);
  const current = room.snapshot();
  assert.ok(current.history.every(w => w.taskId !== first.taskId));
  assert.deepEqual(room.create(request), { ...current, receipt: {
    requestId: first.requestId, taskId: first.taskId, duplicate: true, mode: "mock",
  } });
  assert.deepEqual(room.snapshot(), current);
});
