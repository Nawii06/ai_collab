import assert from "node:assert/strict";
import { test } from "node:test";
import { checkLive } from "../src/check-live.ts";
import { localPolicy, type SyntheticEvidence } from "../src/providers/local-policy.ts";

const targets = ["codex", "claude"] as const;
const common = {
  alias: "A", approvedAlias: "A", userConfirmed: true, installed: "installed", path: "trusted",
  use: "permitted", identity: "matched", session: "valid", plan: "included", quota: "available",
  hardStop: "enforced", autoReload: "off", debit: "blocked", otherBilling: "blocked",
  fallback: "blocked", isolation: "isolated", scope: "approved",
} as const satisfies SyntheticEvidence;
const fixtures = {
  codex: { ...common, method: "chatgpt", balance: "none" },
  claude: { ...common, method: "claude.ai", usageCredits: "off" },
} as const satisfies Record<typeof targets[number], SyntheticEvidence>;

test("T02-B · D01 | 자격 조회 없이 공급사별 미확인 항목을 표시하고 승인 주장과 실행 인수를 거부한다", t => {
  t.mock.property(process, "env", { CI: "true", AI_COLLAB_MODE: "live" });
  const report = checkLive([]);
  assert.equal(report.exitCode, 0);
  for (const provider of targets) {
    const target = localPolicy(provider);
    assert.equal(target.source, "unchecked");
    assert.equal(target.status, "BLOCKED");
    assert.equal(target.userConfirmed, "unknown");
    assert.ok(target.checks.every(c => c.state === "unknown"));
    const line = report.text.split("\n").find(line => line.includes(target.alias));
    assert.ok(line);
    for (const check of target.checks) assert.ok(line.includes(check.label));
  }
  // 실연동 승인이나 서버 응답을 흉내 낸 추가 객체도 실행 경로를 만들 수 없다.
  const execute = t.mock.fn(() => assert.fail("실행·후속 요청 금지"));
  const payment = t.mock.fn(() => assert.fail("자동 충전·유료 대체 금지"));
  const fallback = t.mock.fn(() => assert.fail("계정·다른 공급사 대체 금지"));
  const input = { ...fixtures, status: "approved", execute, payment, fallback };
  for (const args of [["--live"], ["--check-host"], ["--live", "--yes", "합성비공개"]]) {
    const result = Reflect.apply(checkLive, undefined, [args, input]);
    assert.equal(result.exitCode, 1);
    assert.equal(result.text, report.text);
    assert.doesNotMatch(result.text, /합성비공개|통과|사용 가능/);
  }
  assert.deepEqual([execute, payment, fallback].map(fn => fn.mock.callCount()), [0, 0, 0]);
});

for (const provider of targets) {
  const evidence = fixtures[provider];
  test(`T02-B · D03 | ${provider}의 정상 합성 판정과 사용자 확인은 실제 잠금을 해제하지 않는다`, () => {
    const report = localPolicy(provider, evidence);
    assert.equal(report.source, "synthetic");
    assert.ok(report.checks.every(c => c.state === "pass"));
    assert.equal(report.status, "BLOCKED");
    const partial = localPolicy(provider, { method: evidence.method, userConfirmed: true, autoReload: "off" });
    assert.equal(partial.userConfirmed, true);
    for (const c of partial.checks) {
      assert.equal(c.state, c.field === "method" || c.field === "autoReload" ? "pass" : "unknown", c.field);
    }
    assert.equal(partial.status, "BLOCKED");
  });

  test(`T02-B · D03 | ${provider}의 미확인과 실패 사유를 구별하고 상대 제공자 근거로 대체하지 않는다`, () => {
    const cases: SyntheticEvidence[] = [
      { installed: "missing" }, { path: "untrusted" }, { alias: "B" }, { method: "api_key" },
      { use: "denied" }, { identity: "changed" }, { session: "expired" }, { plan: "outside" },
      { quota: "exhausted" }, { hardStop: "absent" }, { autoReload: "on" }, { debit: "possible" },
      { otherBilling: "possible" }, { fallback: "possible" }, { isolation: "loaded" }, { scope: "outside" },
    ];
    for (const change of cases) {
      const report = localPolicy(provider, { ...evidence, ...change });
      assert.deepEqual(report.checks.filter(c => c.state === "fail").map(c => c.field), Object.keys(change));
      assert.equal(report.status, "BLOCKED");
    }
    const other = provider === "codex" ? "claude" : "codex";
    const mixed = localPolicy(provider, fixtures[other]);
    assert.ok(mixed.checks.some(c => c.field === "method" && c.state === "fail"));
    assert.ok(mixed.checks.some(c => c.state === "unknown"));
    const unknown = localPolicy(provider, { ...evidence, use: "unknown", identity: "unknown", debit: "unknown" });
    assert.deepEqual(unknown.checks.filter(c => c.state === "unknown").map(c => c.field), ["use", "identity", "debit"]);
    assert.equal(unknown.status, "BLOCKED");
  });
}

test("T02-B · D03 | 자동 충전이 꺼진 Codex의 잔액과 차감 위험, Claude의 만료와 대체 청구를 각각 보존한다", () => {
  const codex = localPolicy("codex", { ...fixtures.codex, balance: "present", debit: "possible" });
  const claude = localPolicy("claude", { ...fixtures.claude, session: "expired", fallback: "possible", usageCredits: "on" });
  for (const report of [codex, claude]) {
    assert.equal(report.status, "BLOCKED");
    assert.ok(report.checks.some(c => c.field === "autoReload" && c.state === "pass"));
  }
  assert.deepEqual(codex.checks.filter(c => c.state === "fail").map(c => c.field), ["debit", "balance"]);
  assert.deepEqual(claude.checks.filter(c => c.state === "fail").map(c => c.field), ["session", "fallback", "usageCredits"]);
});

test("T02-B · D03 | 미등록 별칭·인증·경로와 임의 속성은 진단에 남기지 않는다", () => {
  const raw = "합성비공개";
  const report = localPolicy("claude", JSON.parse(JSON.stringify({
    alias: raw, method: raw, path: raw, extra: raw, userConfirmed: raw,
  })));
  assert.doesNotMatch(JSON.stringify(report), /합성비공개/);
  assert.equal(report.status, "BLOCKED");
});
