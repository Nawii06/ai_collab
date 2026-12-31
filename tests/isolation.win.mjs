// scripts/isolation.ps1에서 두 게시자를 확인한 후 실행하는 비로그인 통합 시험.
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, parse } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { accountQuery } from "../dist/providers/account.js";
import { CleanupFailure, cleanupLabels, CliFailure, closeUnconfirmed } from "../dist/providers/failure.js";
import {
  checkedVersions, claudeIsolation, claudeModelOptions, claudeStreamHelpProblem, codexExecHelpProblem, codexIsolation, codexIsolationProblem,
  codexSubscriptionOptions, matchesCliVersion,
} from "../dist/providers/isolation.js";
import { cliArgs } from "../dist/providers/process.js";
import { CliStream, verifyPluginCatalog } from "../dist/providers/stream.js";
import { windowsUtc } from "../dist/providers/windows-utc.js";
import { checkProfileLayout, isolatedEnv, loginEnv, stopTree, windowsAccountDriver, windowsDriver } from "../dist/providers/windows.js";
import { parseAuth } from "../dist/providers/readiness.js";

function check(ok) {
  if (!ok) throw Error("시험 조건 불일치");
}

// 새로 만든 빈 홈에서만 유효 설정을 조회한다. 실제 계정의 설정이나 인증 자료는 조회하지 않는다.
async function verifyCodexSettings(exe, cwd, env, features) {
  const query = accountQuery("codex");
  check(isDeepStrictEqual(query.args, ["app-server", "--stdio", ...codexIsolation()]));
  const [init, ready] = query.input.split("\n");
  check(JSON.parse(init).method === "initialize" && JSON.parse(ready).method === "initialized");
  const args = [...query.args, ...codexSubscriptionOptions()];
  const child = spawn(exe, args, { cwd, env, shell: false, windowsHide: true, timeout: 12000 });
  const closed = once(child, "close");
  let failed = false;
  child.stderr.on("data", () => { failed = true; });
  child.stdin.on("error", () => { failed = true; });
  const lines = createInterface({ input: child.stdout });
  let step = 1;
  try {
    child.stdin.write(init + "\n");
    for await (const line of lines) {
      const row = JSON.parse(line);
      if ("method" in row) {
        check(row.method === "remoteControl/status/changed" && row.params?.status === "disabled" &&
          !("id" in row) && !("error" in row) && !("result" in row));
        continue;
      }
      check(row.id === step && row.result && !("error" in row));
      if (step === 1) {
        child.stdin.write(ready + '\n{"method":"config/read","id":2,"params":{"includeLayers":false}}\n');
      } else {
        check(step === 2);
        child.stdin.end();
        const problem = codexIsolationProblem(row.result.config, features);
        if (problem) console.error("codex 빈 홈 격리 불일치 ·", problem);
        check(problem === null);
      }
      step++;
    }
    check(step === 3 && (await closed)[0] === 0 && !failed);
  } finally {
    lines.close();
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }
}

// 별도 선택 시험 전용. 프롬프트·초기화 요청 없이 빈 파이프를 즉시 닫는다.
// CLI가 스스로 내보내는 첫 줄만 대조한다. 실계정·모델 경로와 자동 사전 검사에서는 호출하지 않는다.
async function verifyEmptyRefresh(exe, env, cwd) {
  const { receiveEmptyRefresh } = await import("./fixtures/empty-refresh.ts");
  const args = ["--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
    ...claudeIsolation(), "--disable-slash-commands", "--no-session-persistence", ...claudeModelOptions()];
  check(!args.includes("-p") && !args.includes("--print"));
  const system32 = join(env.SystemRoot, "System32");
  const killer = join(system32, "taskkill.exe");
  check(env.PATH === system32 && realpathSync.native(system32) === system32 && realpathSync.native(killer) === killer);
  check(lstatSync(system32).isDirectory() && lstatSync(killer).isFile());
  const options = { cwd, env, shell: false, windowsHide: true };
  const stream = new CliStream("claude", true, windowsUtc.now);
  const child = spawn(exe, args, options);
  const result = await receiveEmptyRefresh(child, stream, { CliFailure, CleanupFailure },
    closed => stopTree(child, closed, options));
  if (result.beforeExit !== undefined) {
    console.log("claude 빈 입력 · 첫 줄 수신", result.beforeExit ? "종료 신호 전" : "종료 신호 후");
  }
  if (result.failure) {
    console.error("claude 빈 입력 · 최초 중단", result.failure.message);
    if (result.cleanup.length) {
      console.error("claude 빈 입력 · 정리 실패", result.cleanup.map(issue => cleanupLabels[issue]).join(" · "));
      throw new CleanupFailure(result.cleanup, result.failure);
    }
    throw result.failure;
  }
  console.log("claude 빈 입력 · 실시간 단일 갱신과 기록 시각 통과 · 초기화 없는 종료는 결과로 거부");
}

async function test(root, systemRoot, executables, checkRefresh) {
  const profiles = { codex: join(root, "profile-a"), claude: join(root, "profile-b") };
  const workRoot = join(root, "work");
  const scratch = join(root, "temp");
  for (const dir of [profiles.codex, profiles.claude, workRoot, scratch, join(profiles.codex, ".codex"), join(profiles.claude, ".claude")]) {
    mkdirSync(dir);
  }
  const trust = { systemRoot, profiles, workRoot, executables };
  const accounts = windowsAccountDriver(trust);
  for (const provider of ["codex", "claude"]) {
    const exe = executables[provider];
    const env = isolatedEnv(provider, systemRoot, profiles[provider], scratch);
    function diagnostic(args, environment = env, expectedExit = 0) {
      check(!args.includes("-p") && !args.includes("--print") && args[0] !== "exec");
      const r = spawnSync(exe, args, {
        env: environment, cwd: scratch, shell: false, windowsHide: true, timeout: 12000,
        encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024,
      });
      // 진단 명령의 원문·경로는 출력하지 않는다. 실패한 단계와 검사 위치만 구분한다.
      if (r.error || r.status !== expectedExit || r.stderr !== "") {
        const stage = args[0] === "--version" ? "버전" : args.includes("--help") || args[0] === "help"
          ? "도움말" : args.includes("features") ? "기능 목록" : "빈 홈 진단";
        const issue = r.error ? new CliFailure(r.error.code === "ETIMEDOUT" ? "timeout" : "process")
          : r.stderr !== "" ? CliFailure.unexpected("stderr") : new CliFailure("exit");
        console.error(provider, stage, issue.message);
        throw issue;
      }
      return r.stdout;
    }
    if (!matchesCliVersion(provider, diagnostic(["--version"]))) {
      const issue = CliFailure.unexpected("stdout");
      console.error(provider, "승인 버전 확인 실패 · 기준", checkedVersions[provider], issue.message);
      throw issue;
    }
    const codex = provider === "codex";
    const browser = loginEnv(provider, systemRoot, profiles[provider], scratch);
    mkdirSync(browser.LOCALAPPDATA);
    mkdirSync(browser.TEMP);
    const login = diagnostic(codex ? ["login", "--help"] : ["auth", "login", "--help"], browser);
    if (!codex) check(login.match(/--[a-zA-Z0-9-]+/g)?.includes("--claudeai"));
    const options = diagnostic(codex ? ["help", "exec"] : ["--help"]);
    const args = cliArgs(provider, "model");
    if (codex) {
      const problem = codexExecHelpProblem(options);
      if (problem) console.error("codex 전용 옵션 도움말 불일치 ·", problem);
      check(problem === null);
      // exec는 시작하지 않는다. 조회 경로에서 두 격리 옵션의 표현만 바꾸어 전체 인수를 대조한다.
      const expected = codexIsolation();
      for (const [setting, flags] of [
        ['web_search="disabled"', ["--web-search", "disabled"]],
        ["agents.enabled=false", ["--no-subagents"]],
      ]) {
        const i = expected.indexOf(setting);
        check(i > 0 && expected[i - 1] === "-c");
        expected.splice(i - 1, 2, ...flags);
      }
      check(isDeepStrictEqual(args, [
        "exec", "--json", "--sandbox", "read-only", "--ignore-user-config", "--ephemeral",
        ...expected, "--model", "gpt-6.3-astra", "--effort", "ultra", "-",
      ]));
      for (const flag of ["--web-search", "--no-subagents", "--model", "--effort"]) {
        check(args.filter(arg => arg === flag).length === 1);
      }
      check(!args.some(arg => /^(?:web_search|agents\.enabled|model_reasoning_effort)=/.test(arg)));
      console.log("codex 전용 옵션 선언·검색 비활성 값·모델 고정 인수 확인 · exec 실행 0건");
      const features = diagnostic(["features", "list", ...codexIsolation(), ...codexSubscriptionOptions()]);
      await verifyCodexSettings(exe, scratch, env, features);
      console.log("codex 빈 홈에서 Astra·Ultra, 읽기 전용, 지침·MCP·하위 에이전트 차단 확인");
      console.log("codex 내부 실행 백엔드 활성 · 명령 도구 등록 및 터미널 비활성 확인");
    } else {
      const problem = claudeStreamHelpProblem(options);
      if (problem) console.error("claude 출력 옵션 도움말 불일치 ·", problem);
      check(problem === null);
      // 이 버전은 --max-turns를 도움말에서 숨긴다. 고정 인수를 빈 프로필 조회로만 확인한다.
      const flags = claudeModelOptions();
      const probe = ["--disable-slash-commands", "--no-session-persistence", ...flags, ...cliArgs("claude", "auth")];
      check(isDeepStrictEqual(probe, [
        "--disable-slash-commands", "--no-session-persistence",
        "--model", "claude-opus-5-6", "--effort", "medium", "--max-turns", "1",
        "--permission-mode", "dontAsk", "--permission-prompts", "none", "--disallowedTools", "*", "--tools", "",
        ...claudeIsolation(), "auth", "status", "--json",
      ]));
      check(isDeepStrictEqual(args, [
        "-p", "--output-format", "stream-json", "--verbose", ...claudeIsolation(),
        "--disable-slash-commands", "--no-session-persistence", ...flags,
      ]));
      console.log(provider, "stream-json·상세 출력 선언과 고정 인수 대조 · 모델 명령 실행 0건");
      check(JSON.parse(diagnostic(probe, env, 1)).loggedIn === false);
      console.log(provider, "슬래시 명령·세션 저장 차단 및 한 턴 제한 인수 · 빈 프로필에서 상태 조회만 확인");
      check(env.CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL === "1");
      check(env.CLAUDE_CODE_PLUGIN_DIR_WATCH === "0");
      check(env.CLAUDE_CODE_PLUGIN_CACHE_DIR === join(scratch, "claude-plugin-root"));
      const base = ["--safe-mode", "--strict-mcp-config", "--setting-sources", ""];
      check(isDeepStrictEqual(claudeIsolation().slice(0, 4), base));
      // 새 빈 홈에서만 내장 기능 목록을 대조한다. 새 버전이나 미확인 항목은 통과시키지 않는다.
      const settings = JSON.parse(claudeIsolation().at(-1));
      check(settings.disableAllHooks === true && settings.syncClaudeAiPlugins === false &&
        settings.syncClaudeAiSkills === false);
      const fixed = ["--disable-slash-commands", "--no-session-persistence", ...flags, ...claudeIsolation()];
      // 도구 목록 인수가 하위 명령을 삼키지 않도록 고정 격리 옵션을 목록 조회 바로 앞에 둔다.
      check(diagnostic([...claudeIsolation(), "plugin", "list", "--help"]).includes("--json"));
      for (const [session, expected] of [[base, "default"], [claudeIsolation(), "isolated"],
        [fixed, "isolated"], [base, "default"]]) {
        const text = diagnostic([...session, "plugin", "list", "--json"]);
        if (!verifyPluginCatalog(text, expected)) {
          console.error("claude 빈 홈 플러그인 구성 불일치 · 모델 실행 차단");
          throw new CliFailure("denied");
        }
        await checkProfileLayout({ ...trust, workRoot: scratch }, "claude");
      }
      console.log(provider, "빈 홈 내장 기능 대조 · 기본 6개 → 격리 3개 → 모델 고정 인수 3개 → 기본 6개 활성 · 보호 기능 유지");
    }
    const supported = new Set(options.match(/--[a-zA-Z0-9-]+/g));
    for (const arg of args) {
      if (!codex && arg === "--max-turns") continue;
      if (arg.startsWith("--")) check(supported.has(arg));
    }
    console.log(provider, checkedVersions[provider], "서명·버전·격리 옵션 확인");
    if (!codex && checkRefresh) {
      check(supported.has("--input-format"));
      const blank = { ...trust, workRoot: scratch };
      await checkProfileLayout(blank, "claude");
      try { await verifyEmptyRefresh(exe, env, scratch); }
      catch (error) {
        if (!closeUnconfirmed(error)) {
          try { await checkProfileLayout(blank, "claude"); }
          catch { console.error("claude 빈 입력 · 중단 후 격리 확인 실패"); }
        }
        throw error;
      }
      await checkProfileLayout(blank, "claude");
    }
    const command = { provider, purpose: "auth", executable: exe, args: cliArgs(provider, "auth"), input: "" };
    const status = { stdout: "", stderr: "" };
    const exit = await windowsDriver(trust).run(command, AbortSignal.timeout(20000), (channel, chunk) => {
      status[channel] += chunk.toString("utf8");
    });
    check(parseAuth(provider, exit, status.stdout, status.stderr) === "signed_out");
    console.log(provider, "구독 인증 없음 · 계정 비교 경로 재검사");
    for (let i = 0; i < 2; i++) {
      let stdout = "", stderr = false;
      const code = await accounts.run(command, AbortSignal.timeout(20000), (channel, chunk) => {
        if (channel === "stdout") stdout += chunk.toString("utf8");
        else stderr = true;
      });
      check(!stderr);
      if (codex) {
        const rows = stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
        check(code === 0 && rows.some(row => row.id === 2 && row.result?.account === null));
        check(rows.every(row => !row.method || (row.method === "remoteControl/status/changed" && row.params.status === "disabled")));
      } else {
        check(code === 1 && JSON.parse(stdout).loggedIn === false);
      }
      check(readdirSync(workRoot).length === 0);
    }
    console.log(provider, "빈 프로필 비로그인 2회 확인 · 작업 폴더 회수");
  }
  // 상위 지침을 추가하면 이 계정 드라이버도 시작 전 거부해야 한다.
  writeFileSync(join(root, "AGENTS.md"), "Synthetic isolation check", { flag: "wx" });
  for (const provider of ["codex", "claude"]) {
    let denied = false;
    try {
      await accounts.run({ provider, purpose: "auth", executable: executables[provider],
        args: cliArgs(provider, "auth"), input: "" }, AbortSignal.timeout(15000), () => {});
    } catch (error) { denied = error.code === "denied"; }
    check(denied && readdirSync(workRoot).length === 0);
  }
}

async function main() {
  const checkRefresh = process.argv.length === 7 && process.argv[6] === "--check-refresh";
  check(process.platform === "win32" && (process.argv.length === 6 || checkRefresh));
  const [systemRoot, codex, claude, parent] = process.argv.slice(2, 6).map(p => realpathSync.native(p));
  const volume = parse(systemRoot).root;
  check(/^[A-Z]:\\$/i.test(volume));
  // 사용자 홈·프로젝트 상위의 자동 지침이 섞이지 않는 일회용 로컬 경로.
  check(dirname(parent) === volume && /^ai-collab-private-[a-f0-9]{32}$/.test(basename(parent)));
  const root = mkdtempSync(join(parent, "ai-collab-isolation-"));
  const owned = lstatSync(root, { bigint: true });
  let canRemove = true;
  try {
    await test(root, systemRoot, { codex, claude }, checkRefresh);
  } catch (error) {
    canRemove = !closeUnconfirmed(error);
    throw error;
  } finally {
    if (canRemove) {
      const now = lstatSync(root, { bigint: true });
      check(now.isDirectory() && !now.isSymbolicLink() && now.dev === owned.dev && now.ino === owned.ino &&
        realpathSync.native(root) === root && dirname(root) === parent && /^ai-collab-isolation-[a-z0-9]{6}$/i.test(basename(root)));
      rmSync(root, { recursive: true, maxRetries: 3, retryDelay: 150 });
    }
  }
  console.log("격리 시험 통과 · 상위 지침 차단 · 모델 호출 0건 · 임시 자료 정리");
}

main().catch(error => {
  const code = ["EPERM", "EACCES", "denied", "cleanup", "incomplete", "process"].includes(error.code) ? error.code : "차단";
  console.error("격리 시험 미통과 ·", code, "· 설치 버전, 격리 경로와 출력 형식을 확인하세요.");
  process.exitCode = 1;
});
