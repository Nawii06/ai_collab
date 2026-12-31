import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { defaultSharing } from "../src/core/collaboration.ts";
import { clockRisk } from "../src/core/room-state.ts";
import type { CreateInput, Project } from "../src/core/room.ts";
import { Session } from "../src/main/session.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { CleanupFailure, CliFailure } from "../src/providers/failure.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";

const a = "project-a", b = "project-b";
function input(projectId: Project, scenario: CreateInput["scenario"] = "normal"): CreateInput {
  return { projectId, scenario, requestId: randomUUID(), request: "합성 검산", assignment: "auto",
    writer: "codex", workflow: "cross", sharing: defaultSharing("budget") };
}
function setup(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  function open() {
    const store = new SqliteStore(db);
    t.mock.method(store, "close", () => {});
    return new Session(() => {}, 3, store);
  }
  const room = open();
  t.after(() => { room.dispose(); if (db.isOpen) db.close(); });
  room.create(input(a, "approval"));
  room.selectProject(b);
  return { room, db, open };
}
async function until(test: () => boolean) {
  for (let i = 0; i < 120 && !test(); i++) await delay(5);
  assert.ok(test(), "중단 지점 미도달");
}

for (const provider of ["codex", "claude"] as const) {
  for (const [fault, label] of [
    ["credits_required", /비용 차단/], ["auth_error", /인증 만료/],
    ["allowed_warning", /한도 경고/], ["tool", /도구 개입/],
    ["account_changed", /신원 변경/], ["network/request", /도구 개입/],
  ] as const) {
    test("BUG-079 " + provider + " · 같은 수신 조각의 형식 오류 뒤 공통 신호 " + fault, async t => {
      const { room, open } = setup(t);
      const calls = t.mock.method(MockProcess.prototype, "run", async (...[command, signal, output]: Parameters<MockProcess["run"]>) => {
        if (command.provider === provider) {
          await Promise.resolve();
          output("stdout", Buffer.from("깨진"));
          const end = fault === "credits_required" ? "" : "\n";
          assert.throws(() => output("stdout", Buffer.from(" 줄\r\n다음 오류\n" + JSON.stringify({ type: fault }) + end)),
            { code: "malformed" });
          assert.ok(signal.aborted);
        } else {
          await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
        }
        return 1;
      });
      room.create(input(b));
      await until(() => room.snapshot().current?.status === "cancelled");
      const after = open();
      assert.equal(after.snapshot().current?.turns.length, 0);
      assert.match(after.snapshot().current!.error!, /검증 실패/);
      assert.match(after.selectProject(a).current!.error ?? "", label);
      assert.equal(calls.mock.callCount(), 2);
      after.dispose();
    });
  }
}

test("BUG-079 잘못된 UTF-8 뒤 완성된 비용 사건은 폐기한 본문과 분리한다", async () => {
  const signals: string[] = [];
  const driver = new MockProcess(() => ({
    chunks: [{ channel: "stdout", data: Buffer.concat([Buffer.from([0xff, 0x0a]), Buffer.from('{"type":"billing"}\n')]) }],
    exitCode: 1,
  }), { memoryControls: true, hooks: { risk: reason => signals.push(reason), interval: () => {} } });
  await assert.rejects(driver.readModel("codex", "", new AbortController().signal), { code: "malformed" });
  assert.deepEqual(signals, ["protocol", "cost"]);
});

test("BUG-079 같은 실행기에서 형식 오류 직후 정리 중 전달한 완성된 제어 사건도 한 번만 처리한다", async t => {
  const control = new AbortController();
  const signals: string[] = [];
  const driver = new MockProcess(() => assert.fail(), { memoryControls: true, hooks: {
    risk: reason => { signals.push(reason); control.abort(); }, interval: () => {},
  } });
  t.mock.method(driver, "run", async (...[, signal, output]: Parameters<MockProcess["run"]>) => {
    assert.throws(() => output("stdout", Buffer.from("오류\n")));
    assert.ok(signal.aborted);
    assert.throws(() => output("stdout", Buffer.from('{"type":"credits_required"}\n')));
    assert.throws(() => output("stdout", Buffer.from('{"type":"auth_error"}\n')));
    return 1;
  });
  await assert.rejects(driver.readModel("claude", "", control.signal), { code: "malformed" });
  assert.deepEqual(signals, ["protocol", "cost"]);
});

for (const end of ["줄 끝", "실행기 종료", "잘못된 꼬리", "종료 예외"] as const) {
  test("BUG-079 중단 직후 여러 조각으로 분할한 제어 사건 · " + end, async t => {
    const control = new AbortController();
    const signals: string[] = [];
    const driver = new MockProcess(() => assert.fail(), { memoryControls: true, hooks: {
      risk: reason => { signals.push(reason); control.abort(); }, interval: () => {},
    } });
    t.mock.method(driver, "run", async (...[, signal, output]: Parameters<MockProcess["run"]>) => {
      const frame = Buffer.from('오류\n{"type":"billing","note":"가"}');
      // 한글 바이트 경계와 JSON 완성 뒤의 조각 경계는 모두 줄 끝이 아니다.
      for (const data of end === "잘못된 꼬리" ? [frame] : [frame.subarray(0, -3), frame.subarray(-3)]) {
        assert.throws(() => output("stdout", data));
        assert.ok(signal.aborted);
        assert.deepEqual(signals, ["protocol"]);
      }
      if (end === "줄 끝" || end === "잘못된 꼬리") {
        assert.throws(() => output("stdout", Buffer.from(end === "줄 끝" ? "\n" : "잘못된 꼬리\n")));
      }
      if (end === "종료 예외") throw new Error("합성 예외");
      return 1;
    });
    await assert.rejects(driver.readModel("codex", "", control.signal), { code: end === "종료 예외" ? "cleanup" : "malformed" });
    assert.deepEqual(signals, end === "잘못된 꼬리" ? ["protocol"] : ["protocol", "cost"]);
  });
}

for (const code of ["timeout", "provider_error", "unexpected"] as const) {
  test("BUG-084 취소 뒤 별도로 발생한 " + code + " 예외는 종료 확인이 아니다", async t => {
    const control = new AbortController();
    const driver = new MockProcess(() => assert.fail(), { memoryControls: true, hooks: undefined });
    t.mock.method(driver, "run", async () => {
      control.abort();
      throw new CliFailure(code);
    });
    await assert.rejects(driver.readModel("claude", "", control.signal), (error: unknown) => {
      assert.ok(error instanceof CleanupFailure);
      assert.equal(error.primary?.code, "cancelled");
      return true;
    });
  });
}

test("BUG-079 본문 속 위험 단어·중복 키·손상된 사건을 공통 철회 근거로 사용하지 않는다", async () => {
  const signals: string[] = [];
  const data = [
    "일반 오류",
    JSON.stringify({ type: "turn.completed", text: '{"type":"billing"}' }),
    JSON.stringify({ type: "billing", provider: "claude" }),
    JSON.stringify({ type: "auth_error", attempt: 93 }),
    JSON.stringify({ type: "billing", seq: -2 }),
    '{"type":"auth_error","type":"billing"}',
    '{"type":"billing"',
  ].join("\n");
  const driver = new MockProcess(() => ({ chunks: [{ channel: "stdout", data }], exitCode: 0 }),
    { memoryControls: true, hooks: { risk: reason => signals.push(reason), interval: () => {} } });
  await assert.rejects(driver.readModel("codex", "", new AbortController().signal), { code: "malformed" });
  assert.deepEqual(signals, ["protocol"]);
});

for (const provider of ["codex", "claude"] as const) {
  test("BUG-079 " + provider + " · 잘못된 줄 뒤 합성 답변 속의 예약에 묶인 위험만 전파", async () => {
    const ordinal = provider === "codex" ? 1 : 2;
    const frame = (attempt: number, seq: number, type: string) => {
      const text = JSON.stringify({ events: [{ provider, attempt, seq, type }] });
      return JSON.stringify(provider === "codex"
        ? { type: "item.completed", item: { type: "agent_message", text } }
        : { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: text });
    };
    const data = ["문법 오류", frame(99, 1, "tool"), frame(ordinal, 2, "credits_required"),
      frame(ordinal, 1, "auth_error"), frame(ordinal, 1, "tool")].join("\n");
    const signals: string[] = [];
    const control = new AbortController();
    const driver = new MockProcess(() => ({ chunks: [{ channel: "stdout", data }], exitCode: 0 }),
      { memoryControls: true, hooks: { risk: reason => { signals.push(reason); control.abort(); }, interval: () => {} },
        contract: { ordinal, inspectReply(envelope, inspect) {
          assert.ok(control.signal.aborted);
          assert.ok(Array.isArray(envelope.events));
          envelope.events.forEach(inspect);
        } } });
    await assert.rejects(driver.readModel(provider, "", control.signal), { code: "malformed" });
    assert.deepEqual(signals, ["protocol", "expired"]);
  });
}

for (const action of ["pause", "cancel", "protocol"] as const) {
  for (const failure of ["일반 예외", "실행 오류", "취소 이름 위장"] as const) {
    test("BUG-084 " + action + " 이후 " + failure + " · 재시작 후에도 종료 미확정", async t => {
      const { room, open } = setup(t);
      const calls = t.mock.method(MockProcess.prototype, "run", async (...[command, signal, output]: Parameters<MockProcess["run"]>) => {
        if (command.provider === "claude" && action === "protocol") {
          await Promise.resolve();
          assert.throws(() => output("stdout", Buffer.from("오류\n")));
          return 1;
        }
        await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
        if (command.provider === "claude") return 1;
        if (failure === "실행 오류") throw new CliFailure("process");
        const error = new Error("비저장 시험 표식");
        if (failure === "취소 이름 위장") error.name = "AbortError";
        throw error;
      });
      const work = room.create(input(b)).current!;
      await until(() => calls.mock.callCount() === 2);
      if (action !== "protocol") room[action](work);
      await until(() => !["running", "stopping"].includes(room.snapshot().current!.status));
      assert.equal(room.snapshot().current?.status, "uncertain");
      const after = open();
      assert.equal(after.snapshot().current?.stopIntent, action === "protocol" ? "risk" : action);
      assert.match(after.selectProject(a).executionBlocked ?? "", /종료 미확정/);
      assert.doesNotMatch(JSON.stringify(after.snapshot()), /비저장 시험 표식/);
      assert.equal(calls.mock.callCount(), 2);
      after.dispose();
    });
  }
}

test("BUG-086 실행기 진입 직전 자격 철회는 호출 수와 실행 구간을 늘리지 않는다", async () => {
  const control = new AbortController();
  const calls: string[] = [];
  const hooks = {
    risk: (reason: string) => calls.push(reason), interval: () => calls.push("실행 구간"),
    beforeStart: () => { calls.push("자격 검사"); control.abort(); },
  };
  const driver = new MockProcess(() => {
    calls.push("대역 진입");
    return { chunks: [], exitCode: 1 };
  }, { memoryControls: true, hooks });
  await assert.rejects(driver.readModel("claude", "", control.signal), { code: "cancelled" });
  assert.equal(driver.active, 0);
  assert.equal(driver.modelCalls, 0);
  assert.deepEqual(calls, ["자격 검사"]);
});

test("BUG-086 실행기 진입 기록 직후 철회되면 본문 생성 전 멈춘다", async () => {
  const control = new AbortController();
  const calls: string[] = [];
  const driver = new MockProcess(() => {
    calls.push("본문 생성");
    return { chunks: [], exitCode: 1 };
  }, { memoryControls: true, hooks: {
    risk: reason => calls.push(reason), interval: () => calls.push("구간 종료"),
    beforeStart: () => calls.push("검사"),
    entered: () => { calls.push("진입 " + driver.modelCalls); control.abort(); },
  } });
  await assert.rejects(driver.readModel("claude", "", control.signal), { code: "cancelled" });
  assert.equal(driver.active, 0);
  assert.deepEqual(calls, ["검사", "진입 1", "구간 종료"]);
});

for (const provider of ["codex", "claude"] as const) {
  for (const [fault, label] of [
    ["credits_required", /비용 차단/], ["auth_error", /인증 만료/],
    ["allowed_warning", /한도 경고/], ["tool", /도구 개입/],
  ] as const) {
    test("BUG-060 " + provider + " · 잘못된 답과 같은 예약의 공통 위험 " + fault, async t => {
      const { room, open } = setup(t);
      const run = MockProcess.prototype.run;
      const calls = t.mock.method(MockProcess.prototype, "run", async function(this: MockProcess, ...args: Parameters<typeof run>) {
        if (args[0].provider !== provider) return run.apply(this, args);
        await Promise.resolve();
        const attempt = provider === "codex" ? 1 : 2;
        const text = JSON.stringify({ answer: null, events: [
          { provider, attempt, seq: 1, type: provider === "codex" ? "turn.started" : "system.init" },
          { provider, attempt, seq: 2, type: fault },
        ] });
        const row = provider === "codex" ? { type: "item.completed", item: { type: "agent_message", text } }
          : { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: text };
        try { args[2]("stdout", Buffer.from(JSON.stringify(row) + "\n")); } catch { assert.ok(args[1].aborted); }
        return 1;
      });
      room.create(input(b));
      await until(() => room.snapshot().current?.status === "cancelled");
      const stopped = room.snapshot().current!;
      assert.equal(stopped.turns.length, 0);
      assert.match(stopped.error!, label);
      const after = open();
      assert.equal(after.selectProject(a).current!.error, stopped.error);
      assert.equal(calls.mock.callCount(), 2);
      after.dispose();
    });
  }
}

test("BUG-060 먼저 발생한 작업별 중단 뒤 상대의 정리 중 공통 비용 위험도 전파", async t => {
  const { room, open } = setup(t);
  t.mock.method(MockProcess.prototype, "run", async (...[command, signal, output]: Parameters<MockProcess["run"]>) => {
    if (command.provider === "codex") {
      await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
      throw new CleanupFailure(["close_timeout"], new CliFailure("billing"));
    }
    await Promise.resolve();
    try { output("stdout", Buffer.from('{"type":"unknown"}\n')); } catch { assert.ok(signal.aborted); }
    return 1;
  });
  room.create(input(b));
  await until(() => room.snapshot().current?.status === "uncertain");
  assert.match(room.snapshot().current!.error!, /검증 실패.*종료 미확정/);
  const after = open();
  assert.match(after.selectProject(a).current!.error!, /GPT.*비용 차단/);
  after.dispose();
});

for (const [code, label] of [
  ["billing", /비용 차단/], ["expired", /인증 만료/], ["account_changed", /신원 변경/],
  ["tool", /도구 개입/], ["limit", /한도 소진/],
] as const) {
  for (const source of ["자체", "상대"] as const) {
    test("BUG-068 " + source + " 형식 오류로 취소된 실행기의 후발 공통 위험 " + code, async t => {
      const { room, open } = setup(t);
      const calls = t.mock.method(MockProcess.prototype, "run", async (...[command, signal, output]: Parameters<MockProcess["run"]>) => {
        if (command.provider === "claude") {
          await Promise.resolve();
          assert.throws(() => output("stdout", Buffer.from("잘못된 형식\n")));
        } else {
          await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
        }
        assert.ok(signal.aborted);
        if ((command.provider === "claude") === (source === "자체")) throw new CliFailure(code);
        return 1;
      });
      room.create(input(b));
      await until(() => room.snapshot().current?.status === "cancelled");
      assert.match(room.snapshot().current!.error!, /검증 실패/);
      const after = open();
      assert.match(after.selectProject(a).current!.error ?? "", label);
      assert.equal(calls.mock.callCount(), 2);
      after.dispose();
    });
  }
}

for (const point of ["취소 전 버퍼", "취소 후 수신", "취소 후 예외"] as const) {
  test("BUG-068 " + point + " 비용 사건은 답변 채택 없이 철회", async t => {
    const { room, open } = setup(t);
    const calls = t.mock.method(MockProcess.prototype, "run", async (...[command, signal, output]: Parameters<MockProcess["run"]>) => {
      if (command.provider === "claude") {
        await Promise.resolve();
        assert.throws(() => output("stdout", Buffer.from("잘못된 형식\n")));
        return 1;
      }
      const row = Buffer.from('{"type":"credits_required"}');
      if (point !== "취소 후 수신") output("stdout", row);
      await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
      if (point === "취소 후 수신") output("stdout", Buffer.concat([row, Buffer.from("\n")]));
      if (point === "취소 후 예외") throw new CliFailure("cancelled");
      return 1;
    });
    room.create(input(b));
    await until(() => room.snapshot().current?.status === "cancelled");
    assert.match(room.snapshot().current!.error!, /검증 실패/);
    assert.equal(room.snapshot().current?.turns.length, 0);
    const after = open();
    assert.match(after.selectProject(a).current!.error ?? "", /비용 차단/);
    assert.equal(calls.mock.callCount(), 2);
    after.dispose();
  });
}

for (const fault of ["형식 오류", "취소", "일시정지"] as const) {
  test("BUG-068 " + fault + " 신호 뒤 상대 null 종료는 취소 확인과 별개로 동결", async t => {
    const { room, open } = setup(t);
    const calls = t.mock.method(MockProcess.prototype, "run", async (...[command, signal, output]: Parameters<MockProcess["run"]>) => {
      if (command.provider === "claude" && fault === "형식 오류") {
        await Promise.resolve();
        assert.throws(() => output("stdout", Buffer.from("잘못된 형식\n")));
        return 1;
      }
      await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
      return command.provider === "codex" ? null : 1;
    });
    const work = room.create(input(b)).current!;
    await until(() => calls.mock.callCount() === 2);
    if (fault === "취소") room.cancel(work);
    if (fault === "일시정지") room.pause(work);
    await until(() => !["running", "stopping"].includes(room.snapshot().current!.status));
    assert.equal(room.snapshot().current!.status, "uncertain");
    if (fault === "형식 오류") assert.match(room.snapshot().current!.error!, /검증 실패.*종료 미확정/);
    const after = open();
    assert.match(after.selectProject(a).executionBlocked!, /종료 미확정/);
    assert.equal(calls.mock.callCount(), 2);
    after.dispose();
  });
}

for (const [code, label] of [
  ["billing", /비용 차단/], ["expired", /인증 만료/], ["account_changed", /신원 변경/],
  ["tool", /도구 개입/], ["limit", /한도 소진/],
] as const) {
  test("BUG-060 한 실행기의 형식 오류 뒤 정리 중 드러난 공통 신호 " + code, async t => {
    const { room, open } = setup(t);
    const run = MockProcess.prototype.run;
    t.mock.method(MockProcess.prototype, "run", async function(this: MockProcess, ...args: Parameters<typeof run>) {
      if (args[0].provider !== "claude") return run.apply(this, args);
      await Promise.resolve();
      assert.throws(() => args[2]("stdout", Buffer.from("잘못된 형식\n")));
      assert.ok(args[1].aborted);
      throw new CleanupFailure(["close_timeout"], new CliFailure(code));
    });
    room.create(input(b));
    await until(() => room.snapshot().current?.status === "uncertain");
    const after = open();
    assert.match(after.snapshot().current!.error!, /검증 실패.*종료 미확정/);
    assert.match(after.selectProject(a).current!.error!, label);
    after.dispose();
  });
}

test("BUG-062 재승인 확정 순간 역전은 재승인 권한을 회수하고 양쪽에서 복구할 수 없다", t => {
  const { room, open } = setup(t);
  room.create(input(b, "approval"));
  room.dispose();
  const restored = open();
  const { current, reapproval } = restored.snapshot();
  assert.ok(current && reapproval);
  const now = Date.now();
  let count = 0;
  t.mock.method(Date, "now", () => ++count === 2 ? now - 10000 : now);
  assert.equal(restored.resume({ ...current, reapproval }).current?.error, clockRisk);
  restored.dispose();
  const after = open();
  for (const id of [a, b] as const) {
    const state = after.selectProject(id);
    assert.equal(state.current?.error, clockRisk);
    assert.equal(state.reapproval, undefined);
    assert.equal(state.current?.calls, 0);
  }
  after.dispose();
});

for (const fault of ["응답 저장", "창 종료", "취소 중 창 종료", "실행 중 재기동"] as const) {
  test("BUG-061 " + fault + " · 중단 요청만으로 두 실행기의 종료를 확정하지 않는다", async t => {
    const { room, db, open } = setup(t);
    const run = MockProcess.prototype.run;
    const calls = t.mock.method(MockProcess.prototype, "run", async function(this: MockProcess, ...args: Parameters<typeof run>) {
      if (fault === "응답 저장" && args[0].provider === "codex") return run.apply(this, args);
      await new Promise(resolve => args[1].addEventListener("abort", resolve, { once: true }));
      throw new CleanupFailure(["close_timeout"], new CliFailure("cancelled"));
    });
    if (fault === "응답 저장") {
      db.exec("CREATE TRIGGER fault BEFORE UPDATE ON tasks WHEN json_array_length(NEW.snapshot,'$.turns')=1 BEGIN SELECT RAISE(IGNORE); END");
    }
    const work = room.create(input(b)).current!;
    await until(() => calls.mock.callCount() === 2);
    if (fault === "응답 저장") {
      await until(() => !!room.snapshot().storageError);
      db.exec("DROP TRIGGER fault");
      assert.equal(room.snapshot().current!.status, "uncertain");
    }
    if (fault === "취소 중 창 종료") room.cancel(work);
    if (fault !== "실행 중 재기동") room.dispose();
    const after = open();
    const frozen = after.snapshot().current!;
    assert.equal(frozen.status, "uncertain");
    assert.equal(frozen.turns.length, 0);
    assert.ok(frozen.attempts.length === 2 && frozen.attempts.every(item => item.status === "uncertain"));
    if (fault === "취소 중 창 종료") assert.equal(frozen.stopIntent, "cancel");
    assert.equal(after.selectProject(a).reapproval, undefined);
    assert.throws(() => after.resume(after.snapshot().current!), /종료 미확정/);
    assert.equal(calls.mock.callCount(), 2);
    after.dispose();
    const again = open();
    assert.match(again.snapshot().executionBlocked!, /종료 미확정/);
    again.dispose();
  });
}

for (const jump of ["역전", "만료"] as const) {
  test("BUG-062 최종 자격 검사 직후 응답 기록 시각 " + jump + " · 재시작 후 최초 사유 보존", async t => {
    const { room, open } = setup(t);
    const read = MockProcess.prototype.readModel;
    let armed = -1;
    const now = Date.now();
    t.mock.method(Date, "now", () => {
      if (armed > 0 && --armed === 0) return now + (jump === "역전" ? -1000 : 300000);
      return now;
    });
    t.mock.method(MockProcess.prototype, "readModel", async function(this: MockProcess, ...args: Parameters<typeof read>) {
      const reply = await read.apply(this, args);
      if (args[0] === "codex") armed = 2;
      return reply;
    });
    room.create(input(b));
    await until(() => !!room.snapshot().storageError || room.snapshot().current?.status === "cancelled");
    assert.equal(armed, 0);
    assert.equal(room.snapshot().storageError, undefined);
    const after = open();
    const active = after.snapshot().current!;
    assert.equal(active.turns.length, 0);
    assert.equal(active.stopIntent, "risk");
    const parked = after.selectProject(a).current!;
    if (jump === "역전") {
      assert.equal(active.error, clockRisk);
      assert.equal(parked.error, clockRisk);
      assert.throws(() => after.resume(parked));
    } else {
      assert.match(active.error!, /유효 시간/);
      assert.equal(parked.stopIntent, undefined);
    }
    after.dispose();
  });
}
