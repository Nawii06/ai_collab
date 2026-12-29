import assert from "node:assert/strict";
import { test } from "node:test";
import { execute, type ProcessDriver } from "../src/providers/process.ts";
import {
  blockedReason, blockMessages, installationBlock, parseAuth, readAuth, signedOutLabels,
  type AuthState, type BlockCode, type Readiness,
} from "../src/providers/readiness.ts";
import { ready } from "./fixtures/readiness.ts";

test("T02-B | Codex 인증 성공은 종료 0과 명시적인 ChatGPT 로그인 문구를 모두 요구한다", () => {
  const ok = "Logged in using ChatGPT\r\n";
  assert.equal(parseAuth("codex", 0, ok, ""), "subscription");
  assert.equal(parseAuth("codex", 0, "", "Logged in with ChatGPT"), "subscription");
  assert.equal(parseAuth("codex", 1, ok, ""), "unknown");
  assert.equal(parseAuth("codex", 0, "ChatGPT", ""), "unknown");
  assert.equal(parseAuth("codex", 0, ok, "Using API key"), "api_key");
  assert.equal(parseAuth("codex", 1, "", "Not logged in"), "signed_out");
  assert.equal(parseAuth("codex", 1, "", "Login expired"), "expired");
  assert.equal(parseAuth("codex", 0, "Logged in with token", ""), "alternative");
});

test("T02-B | Claude의 로그인·인증 유형과 대체 인증을 구분하고 상태 원문은 반환하지 않는다", () => {
  const status = { loggedIn: true, authMethod: "claude.ai", email: "demo@example.invalid" };
  const cases: [object, AuthState][] = [
    [{ apiProvider: "firstParty" }, "subscription"],
    [{ loggedIn: false }, "signed_out"],
    [{ authMethod: "api_key" }, "api_key"],
    [{ apiKeySource: "other" }, "api_key"],
    [{ apiProvider: "bedrock" }, "alternative"],
    [{ authMethod: "token" }, "alternative"],
    [{ authMethod: "unknown" }, "unknown"],
    [{ authMethod: null }, "unknown"],
    [{ error: "session expired" }, "expired"],
    [{ error: { toString: "임의 값" } }, "unknown"],
  ];
  for (const [override, expected] of cases) {
    assert.equal(parseAuth("claude", 0, JSON.stringify({ ...status, ...override }), ""), expected);
  }
  assert.equal(parseAuth("claude", 0, '{"authMethod":"claude.ai"}', ""), "unknown");
  assert.equal(parseAuth("claude", 0, "{", ""), "unknown");
  assert.equal(parseAuth("claude", null, JSON.stringify(status), ""), "unknown");
  assert.equal(parseAuth("claude", 0, JSON.stringify(status), "warning"), "unknown");
});

test("T02-B | BUG-015 Claude 미로그인 5가지 판독 근거만 구분하고 상태 원문과 식별자는 버린다", async () => {
  const secret = "합성비공개 demo@example.invalid\n\u001b[31m";
  const status = { loggedIn: true, authMethod: "claude.ai", email: secret };
  const out = { ...status, loggedIn: false };
  const cases = [
    ["status", JSON.stringify(out), " "],
    ["error", JSON.stringify({ ...out, error: "Signed out " + secret }), ""],
    ["method", JSON.stringify({ ...status, authMethod: "Not signed in " + secret }), ""],
    ["stderr", JSON.stringify(status), "Logged out " + secret],
    ["invalid_json", "{Not logged in " + secret, ""],
  ] as const;
  for (const [source, stdout, stderr] of cases) {
    const driver: ProcessDriver = {
      mode: "mock",
      async run(command, _signal, output) {
        assert.equal(command.purpose, "auth");
        assert.equal(command.input, "");
        for (const byte of Buffer.from(stdout)) output("stdout", Buffer.of(byte));
        output("stderr", Buffer.from(stderr));
        return 1;
      },
    };
    const response = await execute(driver, {
      provider: "claude", purpose: "auth", executable: "C:\\TestTools\\claude.exe", input: "",
    }, new AbortController().signal);
    assert.deepEqual(response, { purpose: "auth", auth: "signed_out", signedOutSource: source });
    assert.equal(parseAuth("claude", 1, stdout, stderr), "signed_out");
    assert.equal(RegExp.input, "");
    assert.doesNotMatch(JSON.stringify(response) + signedOutLabels[source], /합성비공개|example.invalid|loggedIn|authMethod|\u001b/);
  }
});

test("T02-B | BUG-015 인증 진단은 만료·불명·다른 공급자와 정상 구독의 판독을 바꾸지 않는다", () => {
  const ok = '{"loggedIn":true,"authMethod":"claude.ai"}';
  assert.deepEqual(readAuth("claude", 0, ok, ""), { auth: "subscription" });
  assert.deepEqual(readAuth("claude", 1, ok, ""), { auth: "unknown" });
  assert.deepEqual(readAuth("claude", 0, ok, "not logged in, expired"), { auth: "expired" });
  assert.deepEqual(readAuth("claude", 0, '{"loggedIn":false,"expired":true}', ""), { auth: "expired" });
  assert.deepEqual(readAuth("claude", 1, '{"loggedIn":false}', "warning"), { auth: "unknown" });
  assert.deepEqual(readAuth("claude", 0, '{"loggedIn":"false","error":{"reason":"signed out"}}', ""), { auth: "unknown" });
  assert.deepEqual(readAuth("claude", 0, '{"authMethod":"api_key"}', ""), { auth: "api_key" });
  assert.deepEqual(readAuth("claude", 0, '{"apiProvider":"bedrock"}', ""), { auth: "alternative" });
  assert.deepEqual(readAuth("codex", 1, "", "Not logged in"), { auth: "signed_out" });
});

test("T02-B | 승인된 로컬 절대 경로의 제공자별 실행 파일만 허용한다", () => {
  const state = ready("codex");
  assert.equal(installationBlock({ ...state, executable: null }), "not_installed");
  assert.equal(installationBlock({ ...state, trustedPath: null }), "untrusted_path");
  assert.equal(installationBlock({ ...state, executable: "C:\\Other\\codex.exe" }), "untrusted_path");
  for (const file of [
    "codex.exe", ".\\codex.exe", "C:codex.exe", "\\\\server\\share\\codex.exe",
    "C:\\TestTools\\..\\codex.exe", "C:\\TestTools\\codex.ps1", "C:\\TestTools\\codex.cmd",
    "C:\\TestTools\\claude.exe", "C:\\TestTools.\\codex.exe", "C:\\Test:Tools\\codex.exe",
  ]) {
    assert.equal(installationBlock({ ...state, executable: file, trustedPath: file }), "untrusted_path");
  }
  assert.equal(installationBlock({ ...state, gitVerified: false }), "unsafe_workspace");
  assert.equal(installationBlock({ ...ready("claude"), gitVerified: false }), null);
});

test("T02-B | 버전과 격리 조건을 확인하기 전에는 인증 상태 조회도 차단한다", () => {
  const cases: [Partial<Readiness>, BlockCode][] = [
    [{ helpVerified: false }, "unverified_version"],
    [{ version: null }, "unverified_version"],
    [{ version: "unknown" }, "unverified_version"],
    [{ workspaceIsolated: false }, "unsafe_workspace"],
    [{ environmentClean: false }, "unsafe_environment"],
    [{ instructionsDisabled: false }, "unsafe_instructions"],
    [{ hooksDisabled: false }, "unsafe_hooks"],
    [{ mcpDisabled: false }, "unsafe_mcp"],
    [{ pluginsDisabled: false }, "unsafe_plugins"],
    [{ toolsRestricted: false }, "unsafe_tools"],
  ];
  for (const provider of ["codex", "claude"] as const) {
    for (const [override, expected] of cases) {
      const state = { ...ready(provider), ...override };
      assert.equal(installationBlock(state), expected);
      assert.equal(blockedReason(state), expected);
      assert.match(blockMessages[expected], /[가-힣]/);
    }
  }
});

test("T02-B | 로그인, 구독, 한도, 추가 과금 조건을 따로 검사한다", () => {
  const cases: [Partial<Readiness>, BlockCode][] = [
    [{ auth: "signed_out" }, "signed_out"],
    [{ auth: "expired" }, "expired"],
    [{ auth: "api_key" }, "api_key"],
    [{ auth: "alternative" }, "alternative"],
    [{ auth: "unknown" }, "unknown_auth"],
    [{ subscription: "unconfirmed" }, "unconfirmed_subscription"],
    [{ quota: "exhausted" }, "limit"],
    [{ quota: "unknown" }, "unknown_quota"],
    [{ billing: "possible" }, "billing"],
    [{ billing: "unknown" }, "unknown_billing"],
  ];
  for (const provider of ["codex", "claude"] as const) {
    assert.equal(blockedReason(ready(provider)), null);
    for (const [override, expected] of cases) {
      const state = { ...ready(provider), ...override };
      assert.equal(installationBlock(state), null);
      assert.equal(blockedReason(state), expected);
      assert.match(blockMessages[expected], /[가-힣]/);
    }
  }
});
