// scripts/isolation.ps1에서 두 게시자를 확인한 후 실행하는 비로그인 통합 시험.
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, parse } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { accountQuery } from "../dist/providers/account.js";
import { checkedVersions, claudeIsolation, claudeModelOptions, codexSubscriptionOptions } from "../dist/providers/isolation.js";
import { cliArgs } from "../dist/providers/process.js";
import { checkProfileLayout, isolatedEnv, loginEnv, windowsAccountDriver, windowsDriver } from "../dist/providers/windows.js";
import { parseAuth } from "../dist/providers/readiness.js";

function check(ok) {
  if (!ok) throw Error("시험 조건 불일치");
}

// 새로 만든 빈 홈에서만 유효 설정을 조회한다. 실제 계정의 설정이나 인증 자료는 조회하지 않는다.
async function verifyCodexSettings(exe, cwd, env) {
  const query = accountQuery("codex");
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
      if (row.method === "remoteControl/status/changed" && row.params?.status === "disabled") continue;
      check(row.id === step && row.result && !row.error);
      if (step === 1) {
        child.stdin.write(ready + '\n{"method":"config/read","id":2,"params":{"includeLayers":false}}\n');
      } else {
        check(step === 2);
        child.stdin.end();
        const config = row.result.config;
        check(config?.model === "gpt-6.3-astra" && config.model_reasoning_effort === "ultra");
        console.log("codex 빈 프로필에서 Astra·Ultra 설정 확인");
        check(config.agents?.enabled === false);
        console.log("codex 하위 에이전트 비활성 확인");
        for (const [i, arg] of args.entries()) {
          if (arg === "--disable") check(config.features?.[args[i + 1]] === false);
        }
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

async function test(root, systemRoot, executables) {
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
      check(!r.error && r.status === expectedExit && r.stderr === "");
      return r.stdout;
    }
    const version = diagnostic(["--version"]).trim().split(/\s+/);
    check(version.includes(checkedVersions[provider]));
    const codex = provider === "codex";
    const browser = loginEnv(provider, systemRoot, profiles[provider], scratch);
    mkdirSync(browser.LOCALAPPDATA);
    mkdirSync(browser.TEMP);
    const login = diagnostic(codex ? ["login", "--help"] : ["auth", "login", "--help"], browser);
    if (!codex) check(login.includes("--claudeai"));
    const options = diagnostic(codex ? ["help", "exec"] : ["--help"]);
    const features = codex ? diagnostic(["features", "list"]) : "";
    const args = cliArgs(provider, "model");
    if (codex) {
      check(args.filter(arg => arg === "--model").length === 1);
      check(isDeepStrictEqual(args.slice(-5), ["--model", "gpt-6.3-astra", "-c", 'model_reasoning_effort="ultra"', "-"]));
      check(isDeepStrictEqual(args.filter(arg => arg.startsWith("agents.enabled=")), ["agents.enabled=false"]));
      await verifyCodexSettings(exe, scratch, env);
    } else {
      // 이 버전은 --max-turns를 도움말에서 숨긴다. 고정 인수를 빈 프로필 조회로만 확인한다.
      const flags = claudeModelOptions();
      const probe = [...flags, ...cliArgs("claude", "auth")];
      check(isDeepStrictEqual(probe, [
        "--model", "claude-opus-5-6", "--effort", "medium", "--max-turns", "1",
        "--permission-mode", "dontAsk", "--permission-prompts", "none", "--disallowedTools", "*", "--tools", "",
        ...claudeIsolation(), "auth", "status", "--json",
      ]));
      check(isDeepStrictEqual(args.slice(-flags.length), flags));
      check(JSON.parse(diagnostic(probe, env, 1)).loggedIn === false);
      console.log(provider, "--max-turns 1 포함 고정 인수 · 빈 프로필에서 상태 조회만 확인");
      check(env.CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL === "1");
      check(env.CLAUDE_CODE_PLUGIN_CACHE_DIR === join(scratch, "claude-plugin-root"));
      const base = ["--safe-mode", "--strict-mcp-config", "--setting-sources", ""];
      check(isDeepStrictEqual(claudeIsolation().slice(0, 4), base));
      // 새 빈 홈에서만 내장 기능 목록을 대조한다. 새 버전이나 미확인 항목은 통과시키지 않는다.
      const off = ["agents-md", "plugin-authoring", "verbs"];
      const keep = ["flag-gate", "flag", "privacy"];
      for (const session of [base, claudeIsolation(), base]) {
        const entries = JSON.parse(diagnostic([...session, "plugin", "list", "--json"]));
        check(Array.isArray(entries) && entries.length === off.length + keep.length);
        for (const key of [...off, ...keep]) {
          const entry = entries.find(row => row.id === "cc-plugin-" + key + "@builtin");
          check(entry?.enabled === (session === base || keep.includes(key)));
        }
        await checkProfileLayout({ ...trust, workRoot: scratch }, "claude");
      }
      console.log(provider, "빈 홈 내장 플러그인 6개 대조 · 입력·작성·표시 확장 차단, 보호 기능 유지 · 영구 변경 없음");
    }
    args.forEach((arg, i) => {
      if (!codex && arg === "--max-turns") return;
      if (arg.startsWith("--")) check(options.includes(arg));
      if (arg === "--disable") check(features.split(/\r?\n/).some(line => line.split(/\s+/)[0] === args[i + 1]));
    });
    console.log(provider, checkedVersions[provider], "서명·버전·격리 옵션 확인");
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
  check(process.platform === "win32" && process.argv.length === 6);
  const [systemRoot, codex, claude, parent] = process.argv.slice(2).map(p => realpathSync.native(p));
  const volume = parse(systemRoot).root;
  check(/^[A-Z]:\\$/i.test(volume));
  // 사용자 홈·프로젝트 상위의 자동 지침이 섞이지 않는 일회용 로컬 경로.
  check(dirname(parent) === volume && /^ai-collab-private-[a-f0-9]{32}$/.test(basename(parent)));
  const root = mkdtempSync(join(parent, "ai-collab-isolation-"));
  const owned = lstatSync(root, { bigint: true });
  try {
    await test(root, systemRoot, { codex, claude });
  } finally {
    const now = lstatSync(root, { bigint: true });
    check(now.isDirectory() && !now.isSymbolicLink() && now.dev === owned.dev && now.ino === owned.ino &&
      realpathSync.native(root) === root && dirname(root) === parent && /^ai-collab-isolation-[a-z0-9]{6}$/i.test(basename(root)));
    rmSync(root, { recursive: true, maxRetries: 3, retryDelay: 150 });
  }
  console.log("격리 시험 통과 · 상위 지침 차단 · 모델 호출 0건 · 임시 자료 정리");
}

main().catch(error => {
  const code = ["EPERM", "EACCES", "denied", "cleanup", "incomplete", "process"].includes(error.code) ? error.code : "차단";
  console.error("격리 시험 미통과 ·", code, "· 설치 버전, 격리 경로와 출력 형식을 확인하세요.");
  process.exitCode = 1;
});
