import assert from "node:assert/strict";
import { test } from "node:test";
import { preferencePreview } from "../src/providers/preferences.ts";
import { cliArgs, type Command } from "../src/providers/process.ts";
import { runMockTrial } from "../src/providers/trial.ts";
import { windowsDriver } from "../src/providers/windows.ts";
import { simulate } from "./fixtures/cli.ts";
import { ready } from "./fixtures/readiness.ts";

const defaults = { model: null, effort: null, rules: [] };
const settings = { model: "gpt-5.4", effort: "high", rules: ["ko", "evidence", "verify"] };

async function preview(value: unknown) {
  const seen: Command[] = [];
  const { driver } = preferencePreview(JSON.stringify(value), command => {
    seen.push(command);
    return simulate(command);
  });
  const report = await runMockTrial(driver, ready);
  assert.equal(report.status, "completed");
  assert.equal(report.mode, "mock");
  assert.equal(driver.authChecks, 4);
  assert.equal(driver.modelCalls, 4);
  assert.deepEqual(report.result, { eligible: 9, amount: 18_000_000 });
  return { seen, report };
}

test("T02-B | 기존 모델·추론·고정 지침은 GPT 모의 본문과 인수에만 적용한다", async () => {
  const plain = await preview(defaults);
  const { seen, report } = await preview(settings);
  assert.equal(seen.length, 8);
  for (const [i, command] of seen.entries()) {
    const original = plain.seen[i]!;
    const base = cliArgs(original.provider, original.purpose);
    if (command.provider !== "codex" || command.purpose !== "model") {
      assert.deepEqual(original.args, base);
      assert.deepEqual(command, original);
      continue;
    }
    assert.deepEqual(base.slice(-5), ["--model", "gpt-6.3-astra", "--effort", "ultra", "-"]);
    assert.deepEqual(original.args, [...base.slice(0, -5), "-"]);
    assert.deepEqual(command.args, [
      ...original.args.slice(0, -1), "--model", settings.model, "--effort", settings.effort, "-",
    ]);
    assert.equal(command.args[command.args.indexOf("--web-search") + 1], "disabled");
    assert.ok(command.args.includes("--no-subagents"));
    assert.ok(!command.args.some(arg => /^(web_search|agents\.enabled|model_reasoning_effort)=/.test(arg)));
    assert.deepEqual(command.input.split("\n").slice(0, 3), [
      "설명이 필요한 경우 한국어를 사용하세요.", "제공된 근거만 사용하세요.", "제출 전에 계산 결과를 다시 검산하세요.",
    ]);
    assert.ok(command.input.endsWith(original.input));
  }
  assert.doesNotMatch(JSON.stringify(report), /gpt-5|검산하세요|한국어를|reasoning_effort/);
  const fixed = await preview({ ...defaults, model: "gpt-6.3-astra", effort: "ultra" });
  for (const command of fixed.seen) {
    assert.deepEqual(command.args, cliArgs(command.provider, command.purpose));
  }
  assert.deepEqual((await preview(defaults)).seen, plain.seen);
});

test("T02-B | 선택한 필드만 사용하고 빠진 항목은 임의로 채우지 않는다", async () => {
  for (const patch of [{ model: settings.model }, { effort: settings.effort }, { rules: ["verify"] }]) {
    const { seen } = await preview({ ...defaults, ...patch });
    const command = seen.find(c => c.provider === "codex" && c.purpose === "model")!;
    assert.equal(command.args.filter(arg => arg === "--model").length, "model" in patch ? 1 : 0);
    assert.equal(command.args.filter(arg => arg === "--effort").length, "effort" in patch ? 1 : 0);
    assert.equal(command.input.includes("제출 전에"), "rules" in patch);
  }
});

test("T02-B | 추가 키·제어 문자·자유 지침·경로·잘못된 값은 모의 실행 전 차단한다", () => {
  const deny = (value: string) => {
    assert.throws(() => preferencePreview(value, () => assert.fail("모의 요청 금지")), { code: "denied" });
  };
  for (const patch of [
    { notify: ["external"] }, { web_search: "live" }, { model_provider: "custom" }, { auth: true },
    { mcp_servers: {} }, { sandbox: "all" }, { model: "--enable" }, { model: "gpt-5.4\n--enable" },
    { model: "C:\\synthetic" }, { model: "gpt-5-x" }, { model: 5 }, { effort: "high\n" },
    { effort: 'high" --enable' }, { effort: 0 }, { rules: "ko" }, { rules: ["verify", "verify"] },
    { rules: ["constructor"] }, { rules: ["자유 지침"] }, { rules: [["ko"]] }, { rules: [true] },
  ]) deny(JSON.stringify({ ...settings, ...patch }));
  for (const text of ["", "{}", "[]", "null", "x".repeat(513), '{"model":null,"effort":null}']) deny(text);
});

test("T02-B | 실행 조건을 완화하지 않고 결제 경로 불명 시 조회도 시작하지 않는다", async () => {
  const { driver } = preferencePreview(JSON.stringify(settings), () => assert.fail("조회·전송 금지"));
  const result = await runMockTrial(driver, p => ({ ...ready(p), billing: "unknown" }));
  assert.equal(result.status, "blocked");
  assert.equal(result.code, "unknown_billing");
  assert.equal(driver.authChecks, 0);
  assert.equal(driver.modelCalls, 0);
});

test("T02-B | 모의 선호 설정이 포함된 인수는 실제 Windows 실행기에서 거부한다", async () => {
  const { seen } = await preview(settings);
  const command = seen.find(c => c.provider === "codex" && c.purpose === "model")!;
  const driver = windowsDriver({
    executables: { codex: ready("codex").executable!, claude: ready("claude").executable! },
    profiles: { codex: "C:\\SyntheticA", claude: "C:\\SyntheticB" },
    systemRoot: "C:\\Windows", workRoot: "C:\\SyntheticWork",
  });
  await assert.rejects(driver.run(command, new AbortController().signal, () => assert.fail("실행 금지")), { code: "denied" });
});
