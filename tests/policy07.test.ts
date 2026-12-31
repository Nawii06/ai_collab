import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleA } from "../src/core/budget.ts";
import type { Provider } from "../src/core/contracts.ts";
import { actualQualification, assess, targetFor } from "../src/qualification/policy.ts";
import { memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { prepareSimulation } from "../src/qualification/trial.ts";
import { diagnose } from "../src/qualification/diagnose.ts";
import { checkLive } from "../src/check-live.ts";

function refuse(provider: Provider, observation: unknown, ...expected: string[]) {
  let opened = 0;
  const report = prepareSimulation(provider, 1)({
    ...memoryPort(provider, 1, undefined, { onOpen() { opened++; throw new Error("대역 생성 금지"); } }),
    observe: () => observation,
  });
  assert.equal(report.status, "BLOCKED");
  assert.equal(report.firstStop, "prepare");
  assert.deepEqual([opened, report.created, report.sent, report.result, report.billing], [0, 0, 0, null, "NOT_RUN"]);
  for (const key of expected) assert.ok(report.reasons.some(r => r.field === key), key);
  assert.doesNotMatch(JSON.stringify(report), /FAKE_SECRET/);
  return report.reasons;
}

for (const provider of ["codex", "claude"] as const) {
  const target = targetFor(provider, 1);
  const observation = syntheticObservation(target);
  const { evidence, request } = observation;

  test(`T07-A · D01·D03·D15 | ${provider} 합성 통과와 실제 자격·승인·일반 잠금은 분리된다`, () => {
    assert.deepEqual(assess(target, observation, 10).reasons, []);
    const claims = { ...observation, approved: true, userConfirmed: true, status: "PASS", live: true };
    refuse(provider, claims, "schema");
    refuse(provider, { evidence: { userConfirmed: true } }, "binding", "hardStop", "explicitGrant");
    const actual = Reflect.apply(actualQualification, null, [provider, claims]);
    assert.deepEqual([actual.status, actual.singleTrial], ["BLOCKED", "NOT_RUN"]);
    assert.equal(checkLive(["--live", "--yes"]).exitCode, 1);
    const other = provider === "codex" ? "claude" : "codex";
    refuse(provider, syntheticObservation(targetFor(other, 1)), "method", "binding", "target");
  });

  test(`T07-A · D03 | ${provider} 모든 필수 증거·격리 조건을 한 항목씩 제거하면 생성 전에 거절한다`, () => {
    for (const group of ["facts", "controls", "proofs"] as const) {
      for (const key of Object.keys(evidence[group])) {
        const partial = { ...evidence[group] } as Record<string, unknown>;
        delete partial[key];
        const expected = group === "proofs" ? "proof." + key : key === "approvedAlias" ? "alias" : key;
        const reasons = refuse(provider, { request, evidence: { ...evidence, [group]: partial } }, expected);
        assert.ok(reasons.some(r => r.field === expected && r.state === "unknown"), key);
      }
    }
    for (const [kind, proof] of Object.entries(evidence.proofs)) {
      for (const change of [
        { source: "user" }, { state: "unknown" }, { state: "fail" }, { version: "old" },
        { bound: targetFor(provider, 2) }, { issued: 11 }, { expires: 10 }, { expires: NaN },
      ]) {
        const proofs = { ...evidence.proofs, [kind]: { ...proof, ...change } };
        refuse(provider, { request, evidence: { ...evidence, proofs } },
          "proof." + kind + ("issued" in change || "expires" in change ? ".time" : ""));
      }
    }
  });

  test(`T07-A · D10·D14 · OA-03·OA-16·OA-17·AC-01·AC-14·AC-18 | ${provider} 빌드·인수·신원·버전·범위 결속`, () => {
    for (const key of Object.keys(target)) {
      const changed = { ...target, [key]: "FAKE_SECRET" };
      refuse(provider, { request: { ...request, target: changed }, evidence: { ...evidence, bound: changed } },
        "target", "binding");
    }
    for (const override of [{ alias: "B", approvedAlias: "B" }, { alias: "A", approvedAlias: "A" }]) {
      if (override.alias !== target.alias) refuse(provider,
        { request, evidence: { ...evidence, facts: { ...evidence.facts, ...override } } }, "subject");
    }
    let reads = 0;
    const hidden = { ...sampleA, get secret() { reads++; return "FAKE_SECRET"; } };
    for (const input of [hidden, Object.create(sampleA), { ...sampleA, unitPrice: 0 }, { ...sampleA, path: "FAKE_SECRET" }]) {
      refuse(provider, { evidence, request: { target, input } }, "input");
    }
    assert.equal(reads, 0);
  });
}

function risks(provider: Provider, facts: object, controls: object, ...fields: string[]) {
  const source = syntheticObservation(targetFor(provider, 1));
  const e = source.evidence;
  return refuse(provider, { ...source, evidence: {
    ...e, facts: { ...e.facts, ...facts }, controls: { ...e.controls, ...controls },
  } }, ...fields);
}

test("T07-A · OA-01~06 | 인증 성공 주장·공급자 변경·한도 누락·기존 잔액·소진은 각각 차단", () => {
  for (const method of ["api_key", "unknown"]) risks("codex", { method, userConfirmed: true }, {}, "method");
  risks("codex", {}, { destination: false }, "destination");
  risks("codex", { identity: "changed" }, {}, "identity");
  const reasons = risks("codex", { quota: "unknown", balance: "present", debit: "possible", autoReload: "off" },
    {}, "quota", "balance", "debit");
  assert.equal(reasons.find(r => r.field === "quota")?.state, "unknown");
  assert.equal(reasons.length, 3);
  risks("codex", { quota: "exhausted" }, {}, "quota");
});

test("T07-A · OA-14~19 | 읽기 범위·훅·서버·지침·자동 심사·SDK 전환·SIWC 우회 거절", () => {
  for (const key of ["privateRoot", "noHooks", "noServers", "noInstructions", "readOnly", "noAutoReview"]) {
    risks("codex", {}, { [key]: false }, key);
  }
  const target = targetFor("codex", 1);
  const source = syntheticObservation(target);
  for (const route of ["app-server", "sdk", "siwc", "responses", "workspace-write"]) {
    const request = { ...source.request, target: { ...target, route } };
    refuse("codex", { ...source, request }, "target");
  }
  risks("codex", { plan: "outside", fallback: "possible" }, {}, "plan", "fallback");
});

test("T07-A · AC-01~05·08·09·14·17 | 만료·Console·유료 모드·관리 훅·서버·비원본 실행 배제", () => {
  risks("claude", { method: "claude.ai", alias: "A" }, {}, "alias");
  risks("claude", { session: "expired", fallback: "possible" }, { noConsole: false }, "session", "fallback", "noConsole");
  risks("claude", { usageCredits: "on", autoReload: "off", debit: "possible" }, {}, "usageCredits", "debit");
  for (const key of ["noOtherAuth", "noFastMode", "noPaidMode", "noHooks", "noServers", "nativeBinary", "exactArgs"]) {
    risks("claude", {}, { [key]: false }, key);
  }
  for (const route of ["typescript-sdk", "python-sdk", "shell.cmd", "console", "cloud"]) {
    const source = syntheticObservation(targetFor("claude", 1));
    const request = { ...source.request, target: { ...source.request.target, route } };
    refuse("claude", { request, evidence: { ...source.evidence,
      controls: { ...source.evidence.controls, noOtherAuth: false }, parentKey: "FAKE_SECRET",
    } }, "target", "schema", "noOtherAuth");
  }
});

test("T07-A · D15 | 진단의 실제 자격·합성 정상·복수 거절 행은 서로 대체되지 않는다", () => {
  const report = diagnose([]);
  assert.equal(report.exitCode, 0);
  for (const provider of ["codex", "claude"]) {
    assert.ok(report.text.includes(provider + " 실제 자격 BLOCKED · 단독 시험 NOT_RUN"));
    assert.ok(report.text.includes(provider + " 합성 대역 PASS"));
    assert.ok(report.text.includes(provider + " 합성 위험 주입 BLOCKED · 대역 생성 0건 · 거절 사유 3건"));
  }
  assert.equal(diagnose(["--live"]).exitCode, 1);
  assert.doesNotMatch(diagnose(["FAKE_SECRET"]).text, /FAKE_SECRET/);
});
