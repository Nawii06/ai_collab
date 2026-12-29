import assert from "node:assert/strict";
import test from "node:test";
import { CliFailure } from "../src/providers/failure.ts";
import { CliStream } from "../src/providers/stream.ts";
import { fileTimeMillis } from "../src/providers/windows-utc.ts";

const base = Date.parse("2032-02-29T01:02:03.456Z");
const at = (offset: number) => new Date(base + offset).toISOString();
const notice = {
  type: "system", subtype: "ui_invalidate", event: "ui.render",
  uuid: "00000000-0000-4000-8000-000000000001", session_id: "00000000-0000-4000-8000-000000000009",
};
const init = { type: "system", subtype: "init" };
const bytes = (row: object, offset: number) => Buffer.from(JSON.stringify({ ...row, written_at: at(offset) }) + "\n");

test("T02-B | BUG-014 Windows FILETIME은 마지막 100ns까지 정수 변환하며 반올림하지 않는다", () => {
  const epoch = 116_444_736_000_000_000n;
  for (const ms of [0, base, 253_402_300_799_999]) {
    const ticks = epoch + BigInt(ms) * 10_000n;
    for (const part of [0n, 1n, 5000n, 9999n]) assert.equal(fileTimeMillis(ticks + part), ms);
  }
  for (const invalid of [0n, epoch - 1n, epoch + 253_402_300_800_000n * 10_000n, (1n << 64n) - 1n]) {
    assert.throws(() => fileTimeMillis(invalid), { origin: "utc_clock" });
  }
});

test("T02-B | BUG-014 공통 UTC는 프로세스 시계 차이와 관계없이 갱신·초기화의 양 끝과 1ms 이탈을 구분한다", t => {
  t.mock.method(Date, "now", () => { throw Error("로컬 시계로 대체 금지"); });
  for (const [event, row] of [["refresh", notice], ["init", init]] as const) {
    for (const offset of [-1, 0, 1, 2]) {
      let reads = 0;
      const stream = new CliStream("claude", true, () => base + reads++);
      if (offset === 0 || offset === 1) {
        stream.write(bytes(row, offset));
        assert.equal(stream.claudeTrace.refresh, event === "refresh");
        assert.equal(stream.claudeTrace.stage, event === "init" ? "init" : "none");
      } else {
        assert.throws(() => stream.write(bytes(row, offset)), {
          origin: "write_order", writeOrder: { event, reason: offset < 0 ? "before_stream" : "after_check" },
        });
        assert.throws(() => stream.finish(0), { code: "malformed" });
      }
      assert.equal(reads, 2);
      stream.discard();
    }
  }
});

test("T02-B | BUG-014 UTC 읽기 실패·비정상 값·시계 역행은 원문이나 시각을 노출하지 않고 차단한다", () => {
  function safe(error: unknown) {
    assert.ok(error instanceof CliFailure);
    assert.equal(error.origin, "utc_clock");
    assert.doesNotMatch(error.message + JSON.stringify(error), /합성비공개|2032-|\d{10}|written_at|session_id/);
    return true;
  }
  for (const bad of [() => NaN, () => Infinity, () => -1, () => 0.5, () => 253_402_300_800_000,
    () => { throw Error("합성비공개"); }]) {
    assert.throws(() => new CliStream("claude", true, bad), safe);
    let start = true;
    const stream = new CliStream("claude", true, () => start ? base : bad());
    start = false;
    assert.throws(() => stream.write(bytes(notice, 0)), safe);
    assert.equal(stream.claudeTrace.refresh, false);
  }
  let now = base;
  const stream = new CliStream("claude", true, () => now);
  now += 10;
  stream.write(bytes(init, 1));
  now--;
  assert.throws(() => stream.write(bytes({ type: "rate_limit_event", rate_limit_info: { status: "allowed" } }, 2)), safe);
  assert.equal(stream.claudeTrace.stage, "init");
});
