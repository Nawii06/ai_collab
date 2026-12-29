import assert from "node:assert/strict";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import test from "node:test";
import { CleanupFailure, CliFailure } from "../src/providers/failure.ts";
import { CliStream } from "../src/providers/stream.ts";
import { receiveEmptyRefresh } from "./fixtures/empty-refresh.ts";

const base = Date.parse("2032-02-29T01:02:03.456Z");
const notice = {
  type: "system", subtype: "ui_invalidate", event: "ui.render",
  uuid: "00000000-0000-4000-8000-000000000001", session_id: "00000000-0000-4000-8000-000000000009",
};
const row = (offset = 0) => JSON.stringify({ ...notice, written_at: new Date(base + offset).toISOString() });
const privateData = /2032-|00000000-|ui_invalidate|ui\.render|written_at|session_id|합성비공개/;

function probe(cleanupFailure: "none" | "exit" | "unknown" = "none") {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    exitCode: null as number | null, signalCode: null,
  });
  const stream = new CliStream("claude", true);
  let stops = 0;
  const result = receiveEmptyRefresh(child as unknown as ChildProcessWithoutNullStreams, stream, { CliFailure, CleanupFailure },
    async closed => {
      stops++;
      if (cleanupFailure === "exit") throw Object.assign(new CleanupFailure(["kill_exit"]), { message: "합성비공개" });
      if (cleanupFailure === "unknown") throw Error("합성비공개");
      await closed;
    });
  assert.equal(child.stdin.writableEnded, true);
  assert.equal(child.stdin.readableLength, 0);
  const send = (text: string, channel: "stderr" | "stdout" = "stdout") => {
    const bytes = Buffer.from(text);
    child[channel].write(bytes);
    assert.ok(bytes.every(byte => !byte));
  };
  async function close(code: number | null = 0) {
    child.emit("close", code);
    const report = await result;
    assert.doesNotMatch(JSON.stringify(report) + (report.failure?.message ?? ""), privateData);
    assert.throws(() => stream.finish(0), { code: "malformed" });
    return report;
  }
  return { child, stream, send, close, result, stops: () => stops };
}

test("T02-B | BUG-014 비로그인 빈 입력은 첫 줄을 모든 분할점에서 종료 전에 검사한다", async t => {
  t.mock.method(Date, "now", () => base);
  for (const end of ["\n", "\r\n"]) {
    const data = row() + end;
    for (let i = 0; i <= data.length; i++) {
      const p = probe();
      p.send(data.slice(0, i));
      p.send(data.slice(i));
      assert.equal(p.stream.claudeTrace.timedRefresh, true);
      assert.equal(p.stops(), 0);
      assert.deepEqual(await p.close(), { beforeExit: true, cleanup: [] });
    }
  }
  const after = probe();
  after.child.exitCode = 0;
  after.send(row() + "\n");
  assert.deepEqual(await after.close(), { beforeExit: false, cleanup: [] });
});

test("T02-B | BUG-014 빈 입력은 종료 때 정상 범위가 되는 미래 기록도 즉시 거부하고 최초 원인을 유지한다", async t => {
  let now = base;
  t.mock.method(Date, "now", () => now);
  for (const offset of [-1, 1]) for (const cleanup of ["none", "exit", "unknown"] as const) {
    now = base;
    const p = probe(cleanup);
    p.send(row(offset) + "\n합성비공개");
    assert.equal(p.stops(), 1);
    now += 10;
    p.send(row() + "\n");
    p.send("합성비공개", "stderr");
    assert.equal(p.stops(), 1);
    const report = await p.close();
    assert.deepEqual(report.cleanup, cleanup === "none" ? [] : [cleanup === "exit" ? "kill_exit" : "unknown"]);
    assert.equal(report.beforeExit, true);
    assert.equal(report.failure?.origin, "write_order");
    assert.deepEqual(report.failure.writeOrder, { event: "refresh", reason: offset > 0 ? "after_check" : "before_stream" });
    assert.equal(p.stream.claudeTrace.refresh, false);
  }
});

test("T02-B | BUG-014 빈 입력에서 추가 바이트·시각 누락·표준 오류·초기화·제어 신호를 즉시 중단한다", async t => {
  t.mock.method(Date, "now", () => base);
  for (const [chunks, origin] of [
    [[row() + "\n "], "stdout"], [[row() + "\n", "\n"], "stdout"], [["\n"], "stdout"],
    [[JSON.stringify(notice) + "\n"], "stdout"], [['{"type":"system","subtype":"init"}\n'], "stdout"],
    [['{"type":"system","subtype":"init","tools":["합성비공개"]}\n'], "stdout"],
    [[row() + "\n", "stderr"], "stderr"], [["stderr"], "stderr"],
  ] as const) {
    const p = probe();
    for (const chunk of chunks) {
      if (chunk === "stderr") p.send(" ", "stderr");
      else p.send(chunk);
    }
    assert.equal(p.stops(), 1);
    const report = await p.close(null);
    assert.equal(report.failure?.origin, origin);
    if (chunks[0].includes("tools")) assert.equal(report.failure.code, "tool");
  }
});

test("T02-B | BUG-014·BUG-015 빈 입력 정리 실패와 닫힘 미확인을 따로 남기고 늦은 출력으로 덮지 않는다", async t => {
  t.mock.method(Date, "now", () => base);
  const p = probe("exit");
  p.send(row(1) + "\n");
  assert.equal(p.stops(), 1);
  const report = await p.result;
  assert.deepEqual(report.cleanup, ["kill_exit", "close_timeout"]);
  assert.deepEqual(report.failure?.writeOrder, { event: "refresh", reason: "after_check" });
  p.send("합성비공개", "stderr");
  assert.equal(await p.close(null), report);
  assert.equal(p.stops(), 1);
});

test("T02-B | BUG-014 빈 입력은 개행 없는 출력·비정상 종료·시간 초과·출력 초과·파이프 오류를 거부한다", async t => {
  t.mock.method(Date, "now", () => base);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const data of ["", row()]) {
    const p = probe();
    p.send(data);
    assert.equal((await p.close()).failure?.code, "incomplete");
  }
  const badExit = probe();
  badExit.send(row() + "\n");
  assert.equal((await badExit.close(1)).failure?.code, "exit");
  const timeout = probe();
  t.mock.timers.tick(7999);
  assert.equal(timeout.stops(), 0);
  t.mock.timers.tick(1);
  assert.equal(timeout.stops(), 1);
  assert.equal((await timeout.close(null)).failure?.code, "timeout");
  const overflow = probe();
  overflow.send(" ".repeat(16384));
  assert.equal(overflow.stops(), 0);
  overflow.send(" ");
  assert.equal(overflow.stops(), 1);
  assert.equal((await overflow.close(null)).failure?.code, "overflow");
  for (const source of ["stdin", "stdout", "stderr"] as const) {
    const p = probe();
    p.child[source].emit("error", Error("합성비공개"));
    assert.equal(p.stops(), 1);
    assert.equal((await p.close(null)).failure?.code, "process");
  }
});
