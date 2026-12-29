import childProcess, { type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import type { BigIntStats } from "node:fs";
import fs from "node:fs/promises";
import { win32 as path } from "node:path";
import type { Provider } from "../core/contracts.ts";
import { accountQuery, codexFields } from "./account.ts";
import { CleanupFailure, CliFailure, closeUnconfirmed, type CleanupIssue } from "./failure.ts";
import { codexSubscriptionOptions } from "./isolation.ts";
import { inspectCodexSubscription } from "./subscription.ts";
import { cliArgs, type Command, type Output, type ProcessDriver } from "./process.ts";

// 상위 승인 단계에서 검증한 전용 경로만 받는다. 자동 탐색·부모 환경 복사는 하지 않는다.
export type WindowsTrust = Readonly<{
  executables: Readonly<Record<Provider, string>>;
  workRoot: string;
  systemRoot: string;
  profiles: Readonly<Record<Provider, string>>;
}>;

function localPath(value: string): boolean {
  return typeof value === "string" && /^[A-Za-z]:\\.+/.test(value) && path.normalize(value) === value &&
    !/[<>:"|?*;\x00-\x1f]|[. ](?:\\|$)|\\$/.test(value.slice(3)) &&
    !value.slice(3).split("\\").some(part => /^(con|aux|nul|prn|com\d|lpt\d)(\.|$)/i.test(part));
}

function separateRoots(roots: string[]) {
  if (!roots.every(localPath)) return false;
  const dirs = roots.map(dir => dir.toLowerCase() + path.sep);
  return dirs.every((dir, i) => dirs.every((other, j) => i === j || !dir.startsWith(other)));
}

export function isolatedEnv(provider: Provider, systemRoot: string, userProfile: string, cwd: string) {
  if ((provider !== "codex" && provider !== "claude") || ![systemRoot, userProfile, cwd].every(localPath)) {
    throw new CliFailure("denied");
  }
  const common = { SystemRoot: systemRoot, USERPROFILE: userProfile, HOME: userProfile,
    PATH: path.join(systemRoot, "System32"), TEMP: cwd, TMP: cwd };
  return provider === "codex" ? { ...common, CODEX_HOME: path.join(userProfile, ".codex") } : {
    ...common,
    CLAUDE_CONFIG_DIR: path.join(userProfile, ".claude"),
    CLAUDE_CODE_PLUGIN_CACHE_DIR: path.join(cwd, "claude-plugin-root"),
    CLAUDE_CODE_PLUGIN_DIR_WATCH: "0",
    CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL: "1",
    CLAUDE_CODE_SAFE_MODE: "1",
    CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS: "1",
    CLAUDE_CODE_FORK_SUBAGENT: "0",
    CLAUDE_CODE_DISABLE_AGENT_PROGRESS_SUMMARIES: "1",
    CLAUDE_CODE_DISABLE_ADVISOR_TOOL: "1",
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
    CLAUDE_CODE_DISABLE_CRON: "1",
    CLAUDE_CODE_DISABLE_WORKFLOWS: "1",
    CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1",
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
    CLAUDE_CODE_DISABLE_FAST_MODE: "1",
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK: "1",
    CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK: "1",
    CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: "1",
    CLAUDE_CODE_MAX_RETRIES: "0",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
    DISABLE_TELEMETRY: "1",
  };
}

// 로그인에서 파생된 브라우저의 데이터와 임시 파일은 장기 보관하는 사용자 전용 경로에 둔다.
// 계정 대조나 모델 명령에는 이 경로를 전달하지 않는다.
export function loginEnv(provider: Provider, systemRoot: string, profile: string, workRoot: string) {
  const browser = path.join(profile, "login-browser");
  const common = isolatedEnv(provider, systemRoot, profile, workRoot);
  const temp = path.join(browser, "temp");
  return { ...common, LOCALAPPDATA: browser, APPDATA: browser, TEMP: temp, TMP: temp };
}

// app-server에는 exec의 --ignore-user-config가 없다. 설정 파일의 내용이나
// 인증 파일은 열지 않고, 자동 설정이 존재하거나 판별할 수 없으면 시작을 거부한다.
async function checkSettings(provider: Provider, profile: string, systemRoot: string) {
  const home = path.join(profile, provider === "codex" ? ".codex" : ".claude");
  const drive = path.parse(systemRoot).root;
  const blocked = provider === "codex" ? [
    ...["config.toml", ".env", "hooks.json", "AGENTS.md", "AGENTS.override.md", "skills"].map(f => path.join(home, f)),
    path.join(profile, ".agents", "skills"),
    path.join(drive, "ProgramData", "OpenAI", "Codex", "requirements.toml"),
    path.join(drive, "ProgramData", "OpenAI", "Codex", "managed_config.toml"),
  ] : [
    ...["settings.json", "settings.local.json", ".env", "CLAUDE.md", "AGENTS.md", "rules", "plugins", "skills", "hooks", "agents"]
      .map(f => path.join(home, f)),
    path.join(profile, "AGENTS.md"), path.join(profile, "CLAUDE.md"),
    ...["managed-settings.json", "managed-settings.d", "managed-mcp.json", "CLAUDE.md"]
      .map(f => path.join(drive, "Program Files", "ClaudeCode", f)),
  ];
  await verifyPath(home);
  for (const candidate of blocked) {
    try {
      await fs.lstat(candidate);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw new CliFailure("denied");
    }
    throw new CliFailure("denied");
  }
}

// 홈과 일회용 진단 경로만 검사한다. 로그인 도우미는 아직 다른 제공자의 홈이 없을 수 있다.
export async function checkProfileLayout(trust: WindowsTrust, only?: Provider) {
  await verifyPath(trust.workRoot);
  for (const provider of ["codex", "claude"] as const) {
    if (only !== undefined && provider !== only) continue;
    const profile = trust.profiles[provider];
    await verifyPath(profile);
    await checkSettings(provider, profile, trust.systemRoot);
    if (provider === "claude") await verifyPluginRoot(trust.workRoot);
  }
}

async function pluginRootState(cwd: string): Promise<"absent" | "empty" | "populated"> {
  const root = path.join(cwd, "claude-plugin-root");
  try {
    await fs.lstat(root);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "absent";
    throw new CliFailure("denied");
  }
  await verifyPath(root);
  return (await fs.readdir(root)).length === 0 ? "empty" : "populated";
}

async function verifyPluginRoot(cwd: string) {
  // 비어 있는 임시 루트만 허용한다. store나 마켓 자료가 생겨도 결과를 채택하지 않는다.
  if (await pluginRootState(cwd) === "populated") throw new CliFailure("denied");
}

async function verifyPath(target: string, file = false, original?: BigIntStats) {
  const entry = await fs.lstat(target, { bigint: true });
  if (entry.isSymbolicLink() || !(file ? entry.isFile() : entry.isDirectory()) ||
      await fs.realpath(target) !== target) throw new CliFailure("denied");
  // 같은 이름으로 디렉터리를 바꿔치기하거나 실행 파일을 덮어쓴 경우도 차단한다.
  if (original && (entry.dev !== original.dev || entry.ino !== original.ino ||
      (file && (entry.size !== original.size || entry.mtimeNs !== original.mtimeNs ||
        entry.ctimeNs !== original.ctimeNs)))) throw new CliFailure("denied");
  return entry;
}

// 전용 폴더에서도 상위 저장소나 자동 지침을 발견하면 실행하지 않는다.
async function checkParents(root: string) {
  const risk = /^(?:\.git|\.gitconfig|\.agents|\.codex|\.claude|\.claude-plugin|\.claude\.json|\.mcp|\.?mcp\.json|\.?agents(?:\.override)?\.md|\.?claude(?:\.local)?\.md)$/i;
  for (let dir = root; ; dir = path.dirname(dir)) {
    await verifyPath(dir);
    if ((await fs.readdir(dir)).some(name => risk.test(name))) throw new CliFailure("denied");
    if (path.dirname(dir) === dir) break;
  }
}

// 빈 저장소에 필요한 구조만 만든다. 외부 git 실행·사용자 템플릿·훅이 없다.
const headText = "ref: refs/heads/main\n";

async function emptyGit(cwd: string) {
  const git = path.join(cwd, ".git");
  await fs.mkdir(git);
  await verifyPath(git);
  await fs.mkdir(path.join(git, "objects"));
  await fs.mkdir(path.join(git, "refs"));
  await fs.writeFile(path.join(git, "HEAD"), headText, { flag: "wx" });
}

async function checkContents(dir: string, expected: string[]) {
  const names = await fs.readdir(dir);
  if (names.length !== expected.length || names.some(name => !expected.includes(name))) {
    throw new CliFailure("denied");
  }
}

// 실행 직전에 만든 구조만 허용한다. Git 설정, 훅, 참조 또는 다른 입력이 생겼으면 실행하지 않는다.
async function checkWorkspace(cwd: string, original: BigIntStats, provider: Provider) {
  await verifyPath(cwd, false, original);
  if (provider === "codex") {
    const git = path.join(cwd, ".git");
    await verifyPath(git);
    for (const name of ["objects", "refs"]) {
      const dir = path.join(git, name);
      await verifyPath(dir);
      await checkContents(dir, []);
    }
    const head = path.join(git, "HEAD");
    const info = await verifyPath(head, true);
    if (info.nlink !== 1n || info.size !== BigInt(Buffer.byteLength(headText)) ||
        await fs.readFile(head, "utf8") !== headText) throw new CliFailure("denied");
    await checkContents(git, ["HEAD", "objects", "refs"]);
  }
  await checkContents(cwd, provider === "codex" ? [".git"] : []);
}

type Launch = {
  cwd: string;
  env: ReturnType<typeof isolatedEnv>;
  windowsHide: true;
  shell: false;
};

// 실연동과 비로그인 빈 입력 시험에서 검증된 System32 경로와 직접 시작한 자식만 넘긴다.
export async function stopTree(child: ChildProcessWithoutNullStreams, closed: Promise<number | null>, options: Launch) {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 5500); });
  const childClosed = closed.then(() => true, () => false);
  try {
    // 종료된 PID는 재사용될 수 있으므로 새 종료 명령을 보내지 않는다.
    if (!child.pid) throw new CleanupFailure(["pid_missing"]);
    if (child.exitCode !== null || child.signalCode !== null) throw new CleanupFailure(["already_exited"]);
    const killer = childProcess.spawn(path.join(options.env.PATH, "taskkill.exe"),
      ["/PID", String(child.pid), "/T", "/F"], { ...options, stdio: "ignore", timeout: 5000 });
    const checked = once(killer, "close").then(([code]) => {
      if (code !== 0) throw new CleanupFailure(["kill_exit"]);
      return true;
    });
    if (!await Promise.race([checked, deadline])) throw new CleanupFailure(["kill_timeout"]);
    if (!await Promise.race([childClosed, deadline])) throw new CleanupFailure(["close_timeout"]);
  } catch (error) {
    const issues: CleanupIssue[] = error instanceof CleanupFailure ? [...error.issues] : ["kill_start"];
    try {
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill();
    } catch { /* 정리 실패로 보고한다. */ }
    child.stdin.destroy();
    child.stdout.destroy();
    child.stderr.destroy();
    // 종료 도구가 실패하거나 자식이 먼저 종료된 경우도 close 전에 폴더를 회수하지 않는다.
    // 같은 마감 시각을 쓰며 close만으로 트리 종료 실패를 성공으로 바꾸지 않는다.
    if (!await Promise.race([childClosed, deadline])) issues.push("close_timeout");
    throw new CleanupFailure(issues);
  } finally {
    clearTimeout(timer);
  }
}

// 계정 대조는 2개 응답으로 종료한다. 구독 점검은 계정 확인 뒤에만 두 조회를 순서대로 추가한다.
function codexExchange(input: string, stdin: ChildProcessWithoutNullStreams["stdin"], subscription: boolean) {
  const boundary = input.indexOf("\n") + 1;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let partial = "";
  let expected = 1;
  const last = subscription ? 4 : 2;
  const transcript: string[] = [];
  const identity: string[] = [];
  return {
    start() {
      if (!boundary || boundary === input.length) throw new CliFailure("denied");
      stdin.write(input.slice(0, boundary), "utf8");
    },
    receive(chunk: Buffer) {
      const lines = (partial + decoder.decode(chunk, { stream: true })).split("\n");
      partial = lines.pop()!;
      for (const line of lines) {
        const row: unknown = JSON.parse(line);
        if (!row || typeof row !== "object" || Array.isArray(row)) throw new CliFailure("malformed");
        if (subscription) {
          transcript.push(line);
          if (expected <= 2) identity.push(line);
        }
        if (!("id" in row) && "method" in row && typeof row.method === "string") continue;
        if ("error" in row) throw new CliFailure("provider_error");
        if (!("id" in row) || row.id !== expected || expected > last || "method" in row ||
            !("result" in row) || !row.result || typeof row.result !== "object" || Array.isArray(row.result)) {
          throw new CliFailure("malformed");
        }
        expected++;
        if (row.id === 1) stdin.write(input.slice(boundary), "utf8");
        else if (row.id === last) stdin.end();
        else if (row.id === 2) {
          codexFields(identity.join("\n"));
          stdin.write('{"id":3,"method":"model/list","params":{"includeHidden":true,"limit":100}}\n', "utf8");
        } else stdin.write('{"id":4,"method":"account/rateLimits/read"}\n', "utf8");
      }
    },
    complete(output: Output) {
      if (expected !== last + 1 || partial !== "" || decoder.decode() !== "") throw new CliFailure("incomplete");
      if (!subscription) return;
      const state = inspectCodexSubscription(transcript.join("\n"));
      if (!state.modelAvailable || !state.effortAvailable) throw new CliFailure("model_unavailable");
      if (state.credits === "present") throw new CliFailure("billing");
      if (state.quota === "exhausted") throw new CliFailure("limit");
      if (state.credits !== "none" || state.quota !== "available") throw new CliFailure("subscription_unknown");
      const data = Buffer.from(identity.join("\n") + "\n");
      try { output("stdout", data); } finally { data.fill(0); }
    },
  };
}

// 입출력 원문과 경로를 넘기지 않는다. 첫 두 요청은 자식 프로세스 수명으로 중첩을 판단한다.
export interface ModelMonitor {
  beforeLaunch(provider: Provider): void;
  started(provider: Provider): void;
  exited(provider: Provider): void;
  claudeStopped?(home: "clear" | "unverified", cache: "absent" | "empty" | "populated" | "unverified"): void;
}

async function launch(command: Command, options: Launch, signal: AbortSignal, output: Output, accountOnly: boolean,
  subscription: boolean, monitor?: ModelMonitor, afterStop?: () => Promise<void>, interrupt?: (error: CliFailure) => void) {
  if (command.purpose === "model") monitor?.beforeLaunch(command.provider);
  if (signal.aborted) throw new CliFailure("cancelled");
  const child = childProcess.spawn(command.executable, command.args, options);
  if (monitor && command.purpose === "model") {
    child.once("spawn", () => monitor.started(command.provider));
    child.once("exit", () => monitor.exited(command.provider));
  }
  const exchange = accountOnly && command.provider === "codex" ? codexExchange(command.input, child.stdin, subscription) : null;
  let bytes = 0;
  const closed = new Promise<number | null>(resolve => child.once("close", resolve));
  let stopping = false;
  let onStop!: (failure: CliFailure) => void;
  const interrupted = new Promise<CliFailure>(resolve => {
    onStop = failure => {
      if (stopping) return;
      stopping = true;
      resolve(failure);
      // 통신 오류가 트리 정리 중에 사라지지 않도록 기다리기 전에 양쪽을 중단한다.
      if (failure.code !== "cancelled") interrupt?.(failure);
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
      if (accountOnly && (bytes += chunk.byteLength) > (subscription ? 2 * 1024 * 1024 : 65536)) {
        return onStop(new CliFailure("overflow"));
      }
      if (subscription && channel === "stderr") return onStop(new CliFailure("account_unknown"));
      if (!subscription) {
        try { output(channel, chunk); } catch { return fail(); }
      }
      if (!stopping && exchange && channel === "stdout") {
        try { exchange.receive(chunk); } catch (error) {
          onStop(error instanceof CliFailure ? error : new CliFailure("malformed"));
        }
      }
    });
  }
  try {
    try {
      if (signal.aborted) cancel();
      else if (exchange) exchange.start();
      else child.stdin.end(command.input, "utf8");
    } catch { fail(); }
    const result = await Promise.race([interrupted, closed]);
    if (result instanceof CliFailure) {
      try {
        await stopTree(child, closed, options);
      } catch (error) {
        // 계정 대조처럼 스트림 실행기를 거치지 않는 경로에도 선행 사유를 전달한다.
        throw new CleanupFailure(error instanceof CleanupFailure ? error.issues : ["unknown"], result);
      }
      // 취소와 실제 종료가 먼저다. 정리를 확인하지 못하면 중단 후 경로를 조사하지 않는다.
      await afterStop?.();
      throw result;
    }
    if (subscription && result !== 0) throw new CliFailure("account_unknown");
    exchange?.complete(output);
    return result;
  } finally {
    stopping = true;
    signal.removeEventListener("abort", cancel);
  }
}

export function windowsDriver(settings?: WindowsTrust, monitor?: ModelMonitor): ProcessDriver {
  return driver(settings, false, false, monitor);
}

// 호출자가 전달한 본문이나 인수를 조회 명령으로 전달하지 않는다.
export function windowsAccountDriver(settings?: WindowsTrust): ProcessDriver {
  return driver(settings, true);
}

export function windowsSubscriptionDriver(settings?: WindowsTrust): ProcessDriver {
  return driver(settings, true, true);
}

function driver(settings: WindowsTrust | undefined, accountOnly: boolean, limits = false, monitor?: ModelMonitor): ProcessDriver {
  const trust = settings && { ...settings, executables: { ...settings.executables }, profiles: { ...settings.profiles } };
  return {
    mode: "live",
    async run(command, signal, output, events) {
      const { provider, purpose, executable, input } = command;
      if (signal.aborted) throw new CliFailure("cancelled");
      if (process.platform !== "win32" || !trust || !["codex", "claude"].includes(provider) ||
          (accountOnly && purpose !== "auth") ||
          !["model", "auth"].includes(purpose) || executable !== trust.executables[provider] ||
          typeof executable !== "string" || path.basename(executable).toLowerCase() !== provider + ".exe" ||
          typeof input !== "string" || (purpose === "auth" && input !== "")) throw new CliFailure("denied");
      const args = cliArgs(provider, purpose);
      if (!Array.isArray(command.args) || command.args.length !== args.length ||
          args.some((arg, i) => command.args[i] !== arg)) throw new CliFailure("denied");

      const { workRoot, systemRoot, profiles } = trust;
      if (!localPath(executable) || !separateRoots([workRoot, systemRoot, profiles.codex, profiles.claude])) {
        throw new CliFailure("denied");
      }
      const userProfile = profiles[provider];
      const system32 = path.join(systemRoot, "System32");
      const taskkill = path.join(system32, "taskkill.exe");
      let owned: { cwd: string; root: BigIntStats; original: BigIntStats } | undefined;
      let launching = false;
      let preceding: CliFailure | undefined;
      try {
        await checkParents(workRoot);
        const root = await verifyPath(workRoot);
        const profile = await verifyPath(userProfile);
        const system = await verifyPath(systemRoot);
        await checkSettings(provider, userProfile, systemRoot);
        const bin = await verifyPath(system32);
        const killer = await verifyPath(taskkill, true);
        const cli = await verifyPath(executable, true);
        if (signal.aborted) throw new CliFailure("cancelled");
        const cwd = await fs.mkdtemp(path.join(workRoot, "ai-collab-"));
        if (!localPath(cwd) || path.dirname(cwd) !== workRoot || !/^ai-collab-[a-z0-9]{6}$/i.test(path.basename(cwd))) {
          throw new CleanupFailure(["workspace_create"]);
        }
        await verifyPath(workRoot, false, root);
        const original = await verifyPath(cwd);
        await checkContents(cwd, []);
        owned = { cwd, root, original };
        if (provider === "codex") await emptyGit(cwd);
        await checkParents(workRoot);
        await verifyPath(workRoot, false, root);
        await verifyPath(userProfile, false, profile);
        await verifyPath(systemRoot, false, system);
        await verifyPath(system32, false, bin);
        await verifyPath(taskkill, true, killer);
        await verifyPath(executable, true, cli);
        await checkSettings(provider, userProfile, systemRoot);
        await checkWorkspace(cwd, original, provider);
        const env = isolatedEnv(provider, systemRoot, userProfile, cwd);
        const query = accountOnly ? accountQuery(provider) : { args, input };
        const subscription = limits && provider === "codex";
        const queryArgs = subscription ? [...query.args, ...codexSubscriptionOptions()] : query.args;
        // 최초 사유는 이미 통지됐다. 정상 결과의 검증과 별도로 회수 전 상태만 고정값으로 알린다.
        const afterStop = provider === "claude" && purpose === "model" && monitor?.claudeStopped
          ? async () => {
            let home: "clear" | "unverified" = "unverified";
            let cache: Awaited<ReturnType<typeof pluginRootState>> | "unverified" = "unverified";
            try {
              await verifyPath(userProfile, false, profile);
              await checkSettings("claude", userProfile, systemRoot);
              home = "clear";
            } catch { /* 전용 홈 검사 실패 */ }
            try {
              await verifyPath(workRoot, false, root);
              await verifyPath(cwd, false, original);
              cache = await pluginRootState(cwd);
            } catch { /* 경로 변경 시 하위 경로를 따라가지 않는다. */ }
            try { monitor.claudeStopped?.(home, cache); } catch { /* 알림 실패로 최초 사유를 덮지 않는다. */ }
          } : undefined;
        launching = true;
        const exit = await launch({ provider, purpose, executable, args: queryArgs, input: query.input },
          { cwd, env, windowsHide: true, shell: false }, signal, output, accountOnly, subscription, monitor, afterStop, events?.interrupt);
        if (purpose === "model") events?.closed(exit);
        if (provider === "claude") {
          await verifyPath(workRoot, false, root);
          await verifyPath(cwd, false, original);
          await verifyPath(userProfile, false, profile);
          await checkSettings(provider, userProfile, systemRoot);
          await verifyPluginRoot(cwd);
        }
        return exit;
      } catch (error) {
        preceding = error instanceof CliFailure ? error : new CliFailure(launching ? "process" : "denied");
        if (preceding.code !== "cancelled") events?.interrupt(preceding);
        throw preceding;
      } finally {
        if (owned && !closeUnconfirmed(preceding)) {
          let stage: CleanupIssue = "workspace_check";
          try {
            await verifyPath(workRoot, false, owned.root);
            await verifyPath(owned.cwd, false, owned.original);
            stage = "workspace_remove";
            await fs.rm(owned.cwd, { recursive: true, maxRetries: 2 });
          } catch {
            if (preceding instanceof CleanupFailure) {
              throw new CleanupFailure([...preceding.issues, stage], preceding.primary);
            }
            throw new CleanupFailure([stage], preceding);
          }
        }
      }
    },
  };
}
