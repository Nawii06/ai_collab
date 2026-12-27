// scripts/isolation.ps1에서 두 게시자를 확인한 후 실행하는 비로그인 통합 시험.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, parse } from "node:path";
import { checkedVersions } from "../dist/providers/isolation.js";
import { cliArgs } from "../dist/providers/process.js";
import { isolatedEnv, loginEnv, windowsAccountDriver, windowsDriver } from "../dist/providers/windows.js";
import { parseAuth } from "../dist/providers/readiness.js";

function check(ok) {
  if (!ok) throw Error("시험 조건 불일치");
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
    function help(args, environment = env) {
      const r = spawnSync(exe, args, {
        env: environment, cwd: scratch, shell: false, windowsHide: true, timeout: 12000,
        encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024,
      });
      check(!r.error && r.status === 0 && !r.stderr.trim());
      return r.stdout;
    }
    const version = help(["--version"]).trim().split(/\s+/);
    check(version.includes(checkedVersions[provider]));
    const codex = provider === "codex";
    const browser = loginEnv(provider, systemRoot, profiles[provider]);
    mkdirSync(browser.LOCALAPPDATA);
    mkdirSync(browser.TEMP);
    const login = help(codex ? ["login", "--help"] : ["auth", "login", "--help"], browser);
    if (!codex) check(login.includes("--claudeai"));
    const options = help(codex ? ["help", "exec"] : ["--help"]);
    const features = codex ? help(["features", "list"]) : "";
    const args = cliArgs(provider, "model");
    args.forEach((arg, i) => {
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
