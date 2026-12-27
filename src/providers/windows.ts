import childProcess, { type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import { win32 as path } from "node:path";
import type { Provider } from "../core/contracts.ts";
import { CliFailure } from "./failure.ts";
import { cliArgs, type Command, type Output, type ProcessDriver } from "./process.ts";

// 상위 승인 단계에서 검증한 전용 경로만 받는다. 자동 탐색·부모 환경 복사는 하지 않는다.
export type WindowsTrust = Readonly<{
  executables: Readonly<Record<Provider, string>>;
  workRoot: string;
  systemRoot: string;
  userProfile: string;
}>;

function localPath(value: string): boolean {
  return /^[A-Za-z]:\\.+/.test(value) && path.normalize(value) === value &&
    !/[<>:"|?*;\x00-\x1f]|[. ](?:\\|$)|\\$/.test(value.slice(3)) &&
    !value.slice(3).split("\\").some(part => /^(con|aux|nul|prn|com\d|lpt\d)(\.|$)/i.test(part));
}

async function verifyPath(target: string, file = false) {
  const entry = await fs.lstat(target);
  if (entry.isSymbolicLink() || !(file ? entry.isFile() : entry.isDirectory()) ||
      await fs.realpath(target) !== target) throw new CliFailure("denied");
}

// 전용 폴더에서도 상위 저장소나 자동 지침을 발견하면 실행하지 않는다.
async function checkParents(root: string) {
  const risk = /^(?:\.git|\.codex|\.claude|\.claude-plugin|\.claude\.json|\.mcp\.json|agents(?:\.override)?\.md|claude(?:\.local)?\.md)$/i;
  for (let dir = root; ; dir = path.dirname(dir)) {
    await verifyPath(dir);
    if ((await fs.readdir(dir)).some(name => risk.test(name))) throw new CliFailure("denied");
    if (path.dirname(dir) === dir) break;
  }
}

// 빈 저장소에 필요한 구조만 만든다. 외부 git 실행·사용자 템플릿·훅이 없다.
async function emptyGit(cwd: string) {
  const git = path.join(cwd, ".git");
  await fs.mkdir(git);
  await fs.mkdir(path.join(git, "objects"));
  await fs.mkdir(path.join(git, "refs"));
  await fs.writeFile(path.join(git, "HEAD"), "ref: refs/heads/main\n", { flag: "wx" });
}

type Launch = {
  cwd: string;
  env: { SystemRoot: string; USERPROFILE: string; PATH: string; TEMP: string; TMP: string };
  windowsHide: true;
  shell: false;
};

async function stopTree(child: ChildProcessWithoutNullStreams, closed: Promise<number | null>, options: Launch) {
  let timer: NodeJS.Timeout | undefined;
  try {
    // 종료된 PID는 재사용될 수 있으므로 새 종료 명령을 보내지 않는다.
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) throw new CliFailure("cleanup");
    const killer = childProcess.spawn(path.join(options.env.PATH, "taskkill.exe"),
      ["/PID", String(child.pid), "/T", "/F"], { ...options, stdio: "ignore", timeout: 5000 });
    const checked = once(killer, "close").then(([code]) => {
      if (code !== 0) throw new CliFailure("cleanup");
    });
    await Promise.race([
      Promise.all([closed, checked]),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new CliFailure("cleanup")), 5500);
      }),
    ]);
  } catch {
    try {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    } catch { /* 정리 실패로 보고한다. */ }
    child.stdin.destroy();
    child.stdout.destroy();
    child.stderr.destroy();
    throw new CliFailure("cleanup");
  } finally {
    clearTimeout(timer);
  }
}

async function launch(command: Command, options: Launch, signal: AbortSignal, output: Output) {
  if (signal.aborted) throw new CliFailure("cancelled");
  const child = childProcess.spawn(command.executable, command.args, options);
  const closed = new Promise<number | null>(resolve => child.once("close", resolve));
  let stopping = false;
  let onStop!: (failure: CliFailure) => void;
  const interrupted = new Promise<CliFailure>(resolve => {
    onStop = failure => {
      stopping = true;
      resolve(failure);
    };
  });
  const cancel = () => onStop(new CliFailure("cancelled"));
  const fail = () => onStop(new CliFailure("process"));
  signal.addEventListener("abort", cancel, { once: true });
  child.on("error", fail);
  child.stdin.on("error", fail);
  for (const channel of ["stdout", "stderr"] as const) {
    child[channel].on("error", fail);
    child[channel].on("data", (chunk: Buffer) => {
      if (stopping) return;
      try { output(channel, chunk); } catch { fail(); }
    });
  }
  try {
    if (signal.aborted) cancel();
    else try { child.stdin.end(command.input, "utf8"); } catch { fail(); }
    const result = await Promise.race([interrupted, closed]);
    if (result instanceof CliFailure) {
      if (child.pid) await stopTree(child, closed, options);
      throw result;
    }
    return result;
  } finally {
    stopping = true;
    signal.removeEventListener("abort", cancel);
  }
}

export function windowsDriver(settings?: WindowsTrust): ProcessDriver {
  const trust = settings && { ...settings, executables: { ...settings.executables } };
  return {
    mode: "live",
    async run(command, signal, output) {
      const { provider, purpose, executable, input } = command;
      const args = cliArgs(provider, purpose);
      if (signal.aborted) throw new CliFailure("cancelled");
      if (process.platform !== "win32" || !trust || !["codex", "claude"].includes(provider) ||
          !["model", "auth"].includes(purpose) || executable !== trust.executables[provider] ||
          typeof executable !== "string" || path.basename(executable).toLowerCase() !== provider + ".exe" ||
          !Array.isArray(command.args) || command.args.length !== args.length ||
          args.some((arg, i) => command.args[i] !== arg) ||
          typeof input !== "string" || (purpose === "auth" && input !== "")) throw new CliFailure("denied");

      const { workRoot, systemRoot, userProfile } = trust;
      if (![workRoot, systemRoot, userProfile, executable].every(localPath)) throw new CliFailure("denied");
      const system32 = path.join(systemRoot, "System32");
      let cwd: string | undefined;
      try {
        await checkParents(workRoot);
        await verifyPath(userProfile);
        await verifyPath(systemRoot);
        await verifyPath(system32);
        await verifyPath(path.join(system32, "taskkill.exe"), true);
        await verifyPath(executable, true);
        if (signal.aborted) throw new CliFailure("cancelled");
        cwd = await fs.mkdtemp(path.join(workRoot, "ai-collab-"));
        if (path.dirname(cwd) !== workRoot || !/^ai-collab-[a-z0-9]{6}$/i.test(path.basename(cwd))) {
          cwd = undefined;
          throw new CliFailure("cleanup");
        }
        await verifyPath(cwd);
        if ((await fs.readdir(cwd)).length) throw new CliFailure("denied");
        if (provider === "codex") await emptyGit(cwd);
        await checkParents(workRoot);
        await verifyPath(cwd);
        await verifyPath(executable, true);
        const env = { SystemRoot: systemRoot, USERPROFILE: userProfile, PATH: system32, TEMP: cwd, TMP: cwd };
        return await launch({ provider, purpose, executable, args, input },
          { cwd, env, windowsHide: true, shell: false }, signal, output);
      } catch (error) {
        if (error instanceof CliFailure) throw error;
        throw new CliFailure(cwd ? "process" : "denied");
      } finally {
        if (cwd) {
          try {
            await verifyPath(workRoot);
            await verifyPath(cwd);
            await fs.rm(cwd, { recursive: true, maxRetries: 2 });
          } catch {
            throw new CliFailure("cleanup");
          }
        }
      }
    },
  };
}
