import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareTransfer, syntheticTransfer } from "../src/qualification/transfer.ts";
import type { ResearchRoute } from "../src/qualification/routes.ts";

const pair = ["codex-cli", "claude-cli", 1] as const;
const sample = () => syntheticTransfer(...pair);

function blocked(value: unknown, field: string) {
  const check = prepareTransfer(...pair);
  const report = check(value, 10);
  assert.equal(report.status, "BLOCKED");
  assert.ok(report.reasons.some(reason => reason.field === field), field);
  assert.deepEqual([report.actual, report.sent], ["BLOCKED", 0]);
  assert.doesNotMatch(JSON.stringify(report), /FAKE_SECRET/);
  assert.equal(check(sample(), 11).reasons[0]?.field, "revoked");
}

test("T07-A · 교차 검토 | 네 경로 조합별 합성 통과와 실제 양방향 전송 권한은 독립", () => {
  for (const sender of ["codex-cli", "codex-app-server"] as const) {
    for (const receiver of ["claude-cli", "claude-sdk"] as const) {
      const evidence = syntheticTransfer(sender, receiver, 1);
      const check = prepareTransfer(sender, receiver, 1);
      for (const tick of [1, 10, 99]) {
        assert.deepEqual(check(evidence, tick), {
          source: "synthetic", status: "PASS", reasons: [], sent: 0, actual: "BLOCKED",
        });
      }
      assert.equal(check(evidence, 100).status, "BLOCKED");
      if (sender !== pair[0] || receiver !== pair[1]) blocked(evidence, "toClaude.sender");
    }
  }
});

test("T07-A · 교차 검토 | SIWC·잘못된 공급사·미등록 경로·다른 시도에는 승인 재사용 불가", () => {
  for (const route of ["siwc", "claude-cli", "unknown", "__proto__"] as ResearchRoute[]) {
    assert.equal(prepareTransfer(route, "claude-cli", 1)(sample(), 10).reasons[0]?.field, "pair");
    assert.throws(() => syntheticTransfer(route, "claude-cli", 1), RangeError);
  }
  assert.equal(prepareTransfer("codex-cli", "codex-cli", 1)(sample(), 10).status, "BLOCKED");
  assert.equal(prepareTransfer("codex-cli", "claude-cli", 0)(sample(), 10).status, "BLOCKED");
  blocked(syntheticTransfer("codex-cli", "claude-cli", 2), "toCodex.user");
  const evidence = sample();
  blocked({ ...evidence, toClaude: evidence.toCodex }, "toClaude.sender");
  blocked({ ...evidence, toCodex: { ...evidence.toCodex, sender: evidence.toCodex.user } }, "toCodex.sender");
});

for (const direction of ["toClaude", "toCodex"] as const) {
  for (const party of ["sender", "receiver", "user"] as const) {
    const field = direction + "." + party;
    test(`T07-A · 교차 검토 | ${field} 명시적 허용·당사자·버전·작업·승인 범위 독립 검증`, () => {
      const evidence = sample();
      const proof = evidence[direction][party];
      const replace = (value: unknown) => ({
        ...evidence, [direction]: { ...evidence[direction], [party]: value },
      });
      blocked(replace(null), field);
      blocked(replace({ ...proof, state: "unknown" }), field);
      blocked(replace({ ...proof, raw: "FAKE_SECRET" }), field);
      for (const key of Object.keys(proof)) {
        const expected = key === "issued" || key === "expires" ? field + ".time" : field;
        blocked(replace({ ...proof, [key]: "FAKE_SECRET" }), expected);
      }
    });

    test(`T07-A · 교차 검토 | ${field} 개별 만료·기한 연장·철회가 양방향을 중단`, () => {
      const evidence = sample();
      const proof = evidence[direction][party];
      proof.expires = 12;
      for (const change of [{ expires: 13 }, { issued: 2 }, { state: "fail" }]) {
        const check = prepareTransfer(...pair);
        assert.equal(check(evidence, 10).status, "PASS");
        const altered = { ...evidence[direction], [party]: { ...proof, ...change } };
        assert.equal(check({ ...evidence, [direction]: altered }, 11).status, "BLOCKED");
        assert.equal(check(evidence, 11).status, "BLOCKED");
      }
      const check = prepareTransfer(...pair);
      assert.equal(check(evidence, 11).status, "PASS");
      assert.deepEqual(check(evidence, 12).reasons.map(r => r.field), [field + ".time"]);
      assert.equal(check(sample(), 13).status, "BLOCKED");
    });
  }
}

test("T07-A · 교차 검토 | 미등록 자료·속성 접근자·비정상 시각과 복수 결손 거부", () => {
  const evidence = sample();
  let reads = 0;
  blocked({ ...evidence, raw: "FAKE_SECRET" }, "schema");
  blocked({ ...evidence, get toCodex() { reads++; return evidence.toCodex; } }, "schema");
  blocked({ ...evidence, toClaude: { ...evidence.toClaude, path: "FAKE_SECRET" } }, "toClaude");
  assert.equal(reads, 0);
  for (const now of [9, NaN, Infinity, 10.5]) {
    const check = prepareTransfer(...pair);
    assert.equal(check(evidence, 10).status, "PASS");
    assert.equal(check(evidence, now).reasons[0]?.field, "clock");
    assert.equal(check(evidence, 12).status, "BLOCKED");
  }
  evidence.toClaude.sender.state = "unknown";
  evidence.toCodex.receiver.state = "fail";
  evidence.toCodex.user.expires = 10;
  assert.deepEqual(prepareTransfer(...pair)(evidence, 10).reasons.map(r => [r.field, r.state]), [
    ["toClaude.sender", "unknown"], ["toCodex.receiver", "fail"], ["toCodex.user.time", "fail"],
  ]);
});

test("T07-A · 교차 검토 | 근거 판독 중 중복 판정으로 발생한 철회도 유지", () => {
  const check = prepareTransfer(...pair);
  let nested: ReturnType<typeof check> | undefined;
  const observed = new Proxy(sample(), {
    getPrototypeOf(target) {
      nested = check(sample(), 10);
      return Reflect.getPrototypeOf(target);
    },
  });
  assert.equal(check(observed, 10).status, "BLOCKED");
  assert.equal(nested?.reasons[0]?.field, "reentry");
  assert.equal(check(sample(), 11).status, "BLOCKED");
});
