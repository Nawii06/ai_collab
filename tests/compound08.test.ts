import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { begin, prepare } from "../src/core/room-state.ts";
import { Session } from "../src/main/session.ts";
import { CleanupFailure, CliFailure } from "../src/providers/failure.ts";
import { MockProcess, type PairHooks } from "../src/providers/mock-process.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";
import { approvedSharing } from "./sharing-fixture.ts";

type Row = Record<string, unknown>;

// 실제 자동 대역이 만든 정상 응답에서 한 부분만 변조한다. 상대편은 취소 신호를 기다린다.
for (const provider of ["codex", "claude"] as const) {
  for (const fault of ["일치", "시작 시도 불일치", "후속 시도 불일치", "단일 비용 시도 불일치", "예약 번호 누락"] as const) {
    test("08-1 | " + provider + " · 오류 전용 응답의 예약 번호 · " + fault, async t => {
      // 작성자에 따라 공급자별 최초 번호도 바뀐다. 대역의 응답에서 역으로 추정하지 않는다.
      for (const writer of ["codex", "claude"] as const) {
        const jobs = prepare(begin({ requestId: randomUUID(), assignment: "manual", writer, workflow: "cross",
          request: "합성 검산", scenario: "normal", ...approvedSharing() }, "project-a"));
        const job = jobs.find(j => j.provider === provider)!;
        const peer = jobs.find(j => j.provider !== provider)!;
        assert.notEqual(job.ordinal, peer.ordinal);
        if (fault === "예약 번호 누락") delete job.ordinal;
        const control = new AbortController();
        const risks: string[] = [];
        const hooks: PairHooks = { risk: reason => { risks.push(reason); control.abort(); }, interval: () => {} };
        const original = MockProcess.prototype.run;
        const run = t.mock.method(MockProcess.prototype, "run", async function (
          this: MockProcess, ...args: Parameters<MockProcess["run"]>
        ) {
          const [command, , write] = args;
          if (command.provider !== provider) return original.apply(this, args);
          const text = JSON.stringify({ events: fault === "단일 비용 시도 불일치" ? [
            { provider, attempt: peer.ordinal, seq: 1, type: "credits_required" },
          ] : [
            { provider, attempt: fault === "시작 시도 불일치" ? peer.ordinal : job.ordinal ?? 1,
              seq: 1, type: provider === "codex" ? "turn.started" : "system.init" },
            { provider, attempt: fault === "후속 시도 불일치" ? peer.ordinal : job.ordinal ?? 1,
              seq: 2, type: "credits_required" },
          ] });
          const frame = provider === "codex"
            ? { type: "item.completed", item: { type: "agent_message", text } }
            : { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: text };
          try { write("stdout", Buffer.from(JSON.stringify(frame) + (writer === "codex" ? "\n" : ""))); }
          catch { /* 중단 후에도 종료 코드를 반환한다. */ }
          return 1;
        });
        const sibling = mockAnswer(peer, false, control.signal, 100, hooks);
        const current = mockAnswer(job, false, control.signal, 0, hooks);
        const expected = fault === "일치" ? { code: "billing" } : { code: "unexpected", origin: "unexpected_control" };
        await Promise.all([assert.rejects(current, expected), assert.rejects(sibling, { code: "cancelled" })]);
        assert.deepEqual(risks, [fault === "일치" ? "cost" : "protocol"]);
        run.mock.restore();
      }
    });
  }

  for (const fault of ["외부 필드", "봉투 필드", "시작 필드", "답변 필드", "종료 필드", "공급자", "시도", "순서",
    "다른 시도 비용", "잘못된 만료 순서", "다른 제공자 도구",
    "선행 미등록", "오류 전용", "선행 비용", "선행 도구", "미확정", "정리 예외", "정상 응답"] as const) {
    test("08-1 | " + provider + " · 비정상 종료 시 최초 신호 보존 · " + fault, async t => {
      const subject = fault === "종료 필드" || fault === "미확정" ? "notice" : "budget";
      const jobs = prepare(begin({ requestId: randomUUID(), subject, assignment: "auto", writer: "codex",
        workflow: "cross", request: "합성 검산", scenario: "normal", ...approvedSharing({ subject }) }, "project-a"));
      const control = new AbortController();
      const signals: string[] = [];
      const hooks: PairHooks = { risk: reason => { signals.push(reason); control.abort(); }, interval: () => {} };
      const clean = fault === "정상 응답";
      const cleanup = fault === "미확정" || fault === "정리 예외";
      const run = MockProcess.prototype.run;
      let other: AbortSignal | undefined;
      let stoppedByReceipt = false;
      t.mock.method(MockProcess.prototype, "run", async function (
        this: MockProcess, ...args: Parameters<MockProcess["run"]>
      ) {
        const [command, signal, write] = args;
        if (command.provider !== provider) {
          other = signal;
          return run.apply(this, args);
        }
        await run.call(this, command, signal, (channel, data) => {
          const frame = JSON.parse(Buffer.from(data).toString());
          // EOF 시험은 답변 직후 끊어 다음 줄이 개행 없는 답변과 이어지지 않게 한다.
          if (frame.type === "turn.completed") return cleanup ? undefined : write(channel, data);
          const reply = JSON.parse(frame.item?.text ?? frame.result);
          const events: Row[] = reply.events;
          const extra = { unknownControl: "미등록표식" };
          switch (fault) {
            case "외부 필드": Object.assign(frame, extra); break;
            case "봉투 필드": Object.assign(reply, extra); break;
            case "시작 필드": Object.assign(events[0]!, extra); break;
            case "종료 필드": Object.assign(events[2]!, extra); break;
            case "공급자": events[1]!.provider = provider === "codex" ? "claude" : "codex"; break;
            case "시도": for (const event of events) event.attempt = 6; break;
            case "순서": events[1]!.seq = 3; break;
            case "다른 시도 비용": Object.assign(events[0]!, { type: "credits_required", attempt: 99 }); break;
            case "잘못된 만료 순서": Object.assign(events[0]!, { type: "auth_error", seq: 2 }); break;
            case "다른 제공자 도구":
              Object.assign(events[0]!, { type: "tool", provider: provider === "codex" ? "claude" : "codex" });
              break;
            case "오류 전용":
            case "선행 미등록":
              if (fault === "오류 전용") {
                delete reply.answer;
                delete reply.agrees;
                delete reply.marker;
              }
              Object.assign(events[0]!, extra);
              events[1]!.type = "credits_required";
              break;
            case "선행 비용":
              events[0]!.type = "credits_required";
              Object.assign(events[1]!, extra);
              break;
            case "선행 도구":
              if (frame.item) frame.item.type = "command_execution";
              else frame.stop_reason = "tool_use";
              Object.assign(frame, extra);
              break;
            case "정상 응답": break;
            default: Object.assign(events[1]!, extra);
          }
          if (frame.item) frame.item.text = JSON.stringify(reply);
          else frame.result = JSON.stringify(reply);
          const bytes = Buffer.from(JSON.stringify(frame) + (cleanup ? "" : "\n"));
          write(channel, bytes.subarray(0, 7));
          try { write(channel, bytes.subarray(7)); }
          catch { stoppedByReceipt = signal.aborted && !!other?.aborted; }
        });
        if (fault === "정리 예외") throw new CleanupFailure(["close_timeout"], new CliFailure("exit"));
        return cleanup ? null : 1;
      });
      const peer = mockAnswer(jobs.find(j => j.provider !== provider)!, false, control.signal, 30, hooks);
      const target = mockAnswer(jobs.find(j => j.provider === provider)!, false, control.signal, 0, hooks);
      const [failure, sibling] = await Promise.allSettled([target, peer]);
      assert.equal(failure.status, "rejected");
      const error: unknown = failure.reason;
      assert.ok(error instanceof CliFailure);
      assert.doesNotMatch(JSON.stringify(error) + error.message, /미등록표식/);
      assert.equal(error instanceof CleanupFailure, cleanup);
      if (error instanceof CleanupFailure) assert.deepEqual(error.issues, ["close_timeout"]);
      const first = error instanceof CleanupFailure ? error.primary : error;
      assert.equal(first?.code, clean ? "exit" : fault === "선행 비용" ? "billing" :
        fault === "선행 도구" ? "tool" : "unexpected");
      if (first?.code === "unexpected") assert.equal(first.origin, "unexpected_control");
      assert.deepEqual(signals, clean ? [] :
        [fault === "선행 비용" ? "cost" : fault === "선행 도구" ? "isolation" : "protocol"]);
      assert.equal(stoppedByReceipt, !clean && !cleanup);
      assert.equal(sibling.status, clean ? "fulfilled" : "rejected");
      if (sibling.status === "rejected") assert.equal(sibling.reason.code, "cancelled");
    });
  }

  test("08-1 | " + provider + " · 미등록 제어와 종료 실패를 조율기에서 함께 중단하고 SQLite 복원 후 재시도를 막는다", async t => {
    const db = new DatabaseSync(":memory:");
    const room = new Session(() => {}, 1, new SqliteStore(db));
    t.after(() => room.dispose());
    const run = MockProcess.prototype.run;
    const outstanding = new Set<AbortSignal>();
    const uncertain = provider === "claude";
    const calls = t.mock.method(MockProcess.prototype, "run", async function (
      this: MockProcess, ...args: Parameters<MockProcess["run"]>
    ) {
      const [command, signal, write] = args;
      outstanding.add(signal);
      if (command.provider !== provider) return run.apply(this, args);
      // 두 대역이 열린 다음, 상대가 첫 회신을 쓰기 전에 오류를 주입한다.
      await Promise.resolve();
      const events = [{ provider, attempt: provider === "codex" ? 1 : 2, seq: 1,
        type: provider === "codex" ? "turn.started" : "system.init", unknownControl: "미등록표식" }];
      const text = JSON.stringify({ events });
      const frame = provider === "codex"
        ? { type: "item.completed", item: { type: "agent_message", text } }
        : { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: text };
      try { write("stdout", Buffer.from(JSON.stringify(frame) + "\n")); }
      catch { /* 강제 종료 후에도 원래 종료 코드 또는 미확정을 반환하는 대역 */ }
      return uncertain ? null : 1;
    });
    room.create({ requestId: randomUUID(), projectId: "project-a", assignment: "auto", writer: "codex",
      workflow: "cross", request: "합성 검산", scenario: "normal", ...approvedSharing() });
    const phase = uncertain ? "uncertain" : "cancelled";
    for (let i = 0; i < 200 && room.snapshot().current?.status !== phase; i++) await delay(5);
    const work = room.snapshot().current!;
    assert.equal(work.status, phase);
    assert.equal(outstanding.size, 2);
    for (const signal of outstanding) assert.equal(signal.aborted, true);
    assert.match(work.error!, /응답 또는 종료 사건 검증 실패/);
    assert.equal(work.error!.includes("종료 미확정"), uncertain);
    assert.equal(work.turns.length, 0);
    assert.doesNotMatch(JSON.stringify(work), /미등록표식/);
    const restored = new Session(() => {}, 1, new SqliteStore(db));
    t.after(() => restored.dispose());
    assert.deepEqual(restored.snapshot().current, work);
    assert.throws(() => restored.retry(work));
    assert.throws(() => restored.resume(work));
    assert.equal(calls.mock.callCount(), 2);
  });
}
