import assert from "node:assert/strict";
import test from "node:test";
import type { RefreshIssue } from "../src/providers/claude-subtype.ts";
import { CliFailure } from "../src/providers/failure.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { CliStream } from "../src/providers/stream.ts";
import { runMockTrial } from "../src/providers/trial.ts";
import { output, simulate } from "./fixtures/cli.ts";
import { ready } from "./fixtures/readiness.ts";

const eventId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const sessionId = "bbbbbbbb-bbbb-7bbb-9bbb-bbbbbbbbbbbb";
const notice = { type: "system", subtype: "ui_invalidate", event: "ui.render", uuid: eventId, session_id: sessionId };
const raw = JSON.stringify(notice);
const privateData = /합성비공개|fixtureSecret|aaaaaaaa|bbbbbbbb|ui_invalidate|ui\.render|uuid|session_id|\\u002e/i;
const single = [
  [JSON.stringify({ ...notice, fixtureSecret: "합성비공개" }), "extra", "허용 목록 밖 필드"],
  [raw.padEnd(257), "overLength", "줄 길이 제한 초과"],
  [raw.replace("ui.render", "ui\\u002erender"), "escaped", "이스케이프 표기"],
  [JSON.stringify({ ...notice, uuid: "합성비공개" }), "eventFormat", "사건 식별자 형식 불일치"],
  [JSON.stringify({ ...notice, session_id: "합성비공개" }), "sessionFormat", "세션 식별자 형식 불일치"],
  [JSON.stringify({ ...notice, session_id: eventId }), "sameId", "두 식별자 동일"],
] as const;

function failure(line: string, tail = "\n", prefix = "") {
  const stream = new CliStream("claude", true);
  if (prefix) stream.write(Buffer.from(prefix + "\n"));
  try {
    stream.write(Buffer.from(line + tail));
    if (!tail) stream.finish(0);
  } catch (error) {
    assert.ok(error instanceof CliFailure);
    assert.doesNotMatch(error.message + JSON.stringify(error), privateData);
    return error;
  }
  return assert.fail("합성 거부 사건이 통과했습니다.");
}

test("T02-B | BUG-014 첫 갱신의 여섯 원인을 단독으로 구별하고 줄이 완성되는 즉시 같은 사유로 중단한다", () => {
  for (const [line, flag, label] of single) {
    for (const end of ["\n", "\r\n", ""]) {
      const bytes = Buffer.from(line + end);
      for (let i = 0; i <= bytes.length; i++) {
        const stream = new CliStream("claude", true);
        let point = "first";
        assert.throws(() => {
          stream.write(bytes.subarray(0, i));
          point = "second";
          stream.write(bytes.subarray(i));
          point = "eof";
          stream.finish(0);
        }, error => {
          assert.ok(error instanceof CliFailure);
          assert.equal(point, !end ? "eof" : i === bytes.length ? "first" : "second");
          assert.equal(error.code, "unexpected");
          assert.equal(error.origin, "event_subtype");
          assert.deepEqual(error.claudeDetail, {
            event: "system", subtype: "text", stage: "none", line: end ? "lf" : "eof",
            unknownSystem: { style: "token", topic: "render", structure: "other" }, refreshIssues: [flag],
          });
          assert.ok(error.message.includes(label));
          assert.doesNotMatch(error.message + JSON.stringify(error), privateData);
          return true;
        });
        assert.deepEqual(stream.claudeTrace, { refresh: false, stage: "none", result: false });
      }
    }
  }
});

test("T02-B | BUG-014 첫 갱신의 가능한 48가지 조합에서 모든 위반을 독립적으로 보존한다", () => {
  const pairs: [string, string, RefreshIssue[]][] = [
    [eventId, sessionId, []], ["a", sessionId, ["eventFormat"]], [eventId, "b", ["sessionFormat"]],
    ["a", "b", ["eventFormat", "sessionFormat"]], [eventId, eventId, ["sameId"]],
    ["a", "a", ["eventFormat", "sessionFormat", "sameId"]],
  ];
  for (const [uuid, session_id, flags] of pairs) {
    for (let bits = 0; bits < 8; bits++) {
      const expected: RefreshIssue[] = [];
      let line = JSON.stringify({ ...notice, uuid, session_id, ...(bits & 1 ? { fixtureSecret: null } : {}) });
      if (bits & 1) expected.push("extra");
      if (bits & 2) expected.push("overLength");
      if (bits & 4) {
        line = line.replace("event", "\\u0065vent");
        expected.push("escaped");
      }
      if (bits & 2) line = line.padEnd(257);
      expected.push(...flags);
      if (!expected.length) {
        const stream = new CliStream("claude", true);
        stream.write(Buffer.from(line + "\n"));
        assert.equal(stream.claudeTrace.refresh, true);
        assert.throws(() => stream.finish(0), { origin: "missing_init" });
        continue;
      }
      const error = failure(line);
      assert.deepEqual(CliFailure.copy(error).claudeDetail?.refreshIssues, expected);
      assert.ok(Object.isFrozen(error.claudeDetail?.refreshIssues));
    }
  }
});

test("T02-B | BUG-014 길이는 LF 앞의 UTF-16 단위로 대조하고 누락·널·문자열 동일성을 구분한다", () => {
  for (const [size, end] of [[255, "\r\n"], [256, "\n"], [256, ""]] as const) {
    const stream = new CliStream("claude", true);
    stream.write(Buffer.from(raw.padEnd(size) + end));
    assert.throws(() => stream.finish(0), { origin: "missing_init" });
    assert.equal(stream.claudeTrace.refresh, true);
  }
  assert.deepEqual(failure(raw.padEnd(256), "\r\n").claudeDetail?.refreshIssues, ["overLength"]);
  const korean = JSON.stringify({ ...notice, fixtureSecret: "한".repeat(24) }).padEnd(256);
  assert.equal(korean.length, 256);
  assert.ok(Buffer.byteLength(korean) > 256);
  assert.deepEqual(failure(korean).claudeDetail?.refreshIssues, ["extra"]);
  const issues = (fields: object) => failure(JSON.stringify({ ...notice, ...fields })).claudeDetail?.refreshIssues;
  assert.equal(issues({ uuid: undefined, session_id: undefined }), undefined);
  assert.deepEqual(issues({ uuid: undefined, fixtureSecret: null }), ["extra"]);
  assert.deepEqual(issues({ uuid: null, session_id: null }), ["eventFormat", "sessionFormat"]);
  assert.deepEqual(issues({ uuid: 1, session_id: 1 }), ["eventFormat", "sessionFormat"]);
  assert.deepEqual(issues({ uuid: eventId.toUpperCase() }), ["eventFormat"]);
  assert.deepEqual(issues({ session_id: sessionId.replace("-7", "-1") }), ["sessionFormat"]);
  assert.deepEqual(issues({ ["__proto__"]: null }), ["extra"]);
  assert.deepEqual(issues({ instances: [], unhooked: [], prompts_screened: false }), ["extra"]);
});

test("T02-B | BUG-014 첫 갱신 이외와 우선 중단 사유에는 여섯 진단을 붙이지 않는다", () => {
  for (const [fields, code] of [
    [{ tool_use_id: "합성비공개" }, "tool"], [{ fast_mode: true }, "billing"],
    [{ effort: "high" }, "model_unavailable"], [{ error: "rate limit" }, "limit"],
    [{ event: "ui.render " }, "unexpected"], [{ subtype: "ui_invalidate_v2" }, "unexpected"],
  ] as const) {
    const error = failure(JSON.stringify({ ...notice, ...fields, fixtureSecret: true }));
    assert.equal(error.code, code);
    assert.equal(error.claudeDetail?.refreshIssues, undefined);
  }
  const duplicate = failure('{"\\u0065vent":null,' + raw.slice(1));
  assert.equal(duplicate.origin, "duplicate_field");
  assert.equal(duplicate.claudeDetail, undefined);
  for (const prefix of [raw, '{"type":"system","subtype":"init"}']) {
    assert.equal(failure(single[0][0], "\n", prefix).claudeDetail?.refreshIssues, undefined);
  }
  assert.equal(failure(raw, "\n", raw).origin, "refresh_order");
  assert.equal(failure(raw.slice(0, -1)).code, "malformed");
});

test("T02-B | BUG-014 진단 복사 시 임의 속성·접근자·상속값·불가능한 조합을 버린다", () => {
  const base = failure(single[0][0]).claudeDetail!;
  const withFlags = (refreshIssues: unknown, extra = {}) =>
    CliFailure.unexpected("event_subtype", { ...base, refreshIssues, ...extra } as never);
  let accessed = false;
  const getter = () => { accessed = true; return "extra"; };
  const inherited = Object.setPrototypeOf(new Array(1), { 0: "extra" });
  for (const bad of [null, "extra", ["fixtureSecret"], ["constructor"], ["extra", "extra"],
    ["sameId", "sessionFormat"], ["eventFormat", "sameId"], ["extra", {}], inherited,
    Object.defineProperty([], "0", { get: getter }), new Array(1000)]) {
    const error = withFlags(bad);
    assert.equal(error.claudeDetail?.refreshIssues, undefined);
    assert.doesNotMatch(JSON.stringify(error), privateData);
  }
  for (const extra of [{ stage: "init" }, { subtype: "status" }, { event: "assistant" },
    { unknownSystem: { ...base.unknownSystem, topic: "other" } }]) {
    assert.equal(withFlags(["extra"], extra).claudeDetail?.refreshIssues, undefined);
  }
  for (const structure of ["uiMissing", "uiHooks", "metadata", "bare"]) {
    const fake = { unknownSystem: { ...base.unknownSystem, structure } };
    assert.equal(withFlags(["sameId"], fake).claudeDetail?.refreshIssues, undefined);
  }
  const flags = Object.assign(["escaped", "extra"], { toJSON: getter, secret: "합성비공개" });
  const copy = CliFailure.copy(withFlags(flags));
  flags.fill("fixtureSecret");
  assert.deepEqual(copy.claudeDetail?.refreshIssues, ["extra", "escaped"]);
  assert.doesNotMatch(copy.message + JSON.stringify(copy), privateData);
  assert.equal(accessed, false);
});

test("T02-B | BUG-014 각 불일치가 병렬 요청을 취소하고 후속 정상 출력·전달·재시도를 막는다", async () => {
  for (const [line, flag, label] of single) {
    const driver = new MockProcess(command => {
      if (command.purpose === "auth") return simulate(command);
      if (command.provider === "codex") return { ...simulate(command), waitMs: 500 };
      return output(line + '\n{"type":"system","subtype":"init"}\n' +
        '{"type":"result","subtype":"success","is_error":false,"stop_reason":"end_turn","result":"합성비공개"}\n');
    }, { strictModelOutput: true });
    const report = await runMockTrial(driver, ready);
    assert.equal(report.status, "failed");
    assert.equal(report.origin, "event_subtype");
    assert.deepEqual(report.claudeDetail?.refreshIssues, [flag]);
    assert.ok(report.message.includes(label));
    assert.doesNotMatch(JSON.stringify(report), privateData);
    assert.deepEqual(report.events, []);
    assert.equal(report.modelCalls, 2);
    assert.equal(driver.modelCalls, 2);
    assert.equal(driver.peak, 2);
    assert.equal(driver.active, 0);
  }
});
