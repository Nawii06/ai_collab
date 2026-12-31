import assert from "node:assert/strict";
import childProcess, { type SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import { win32 as path } from "node:path";
import { PassThrough } from "node:stream";
import { test, type TestContext } from "node:test";
import { accountQuery } from "../src/providers/account.ts";
import { CleanupFailure, CliFailure } from "../src/providers/failure.ts";
import { cliArgs, execute, type Command } from "../src/providers/process.ts";
import { windowsUtc } from "../src/providers/windows-utc.ts";
import {
  checkProfileLayout, isolatedEnv, loginEnv, windowsAccountDriver, windowsDriver, windowsSubscriptionDriver, type WindowsTrust,
} from "../src/providers/windows.ts";

const trust: WindowsTrust = {
  executables: { codex: "C:\\도구 폴더\\codex.exe", claude: "C:\\도구 폴더\\claude.exe" },
  workRoot: "C:\\격리\\작업",
  profiles: { codex: "C:\\합성 프로필\\GPT", claude: "C:\\합성 프로필\\Claude" },
  systemRoot: "C:\\Windows",
};
const command: Command = {
  provider: "codex", purpose: "model", executable: trust.executables.codex,
  args: cliArgs("codex", "model"), input: "합성 입력 & echo %변수% | < >",
};
const cwd = trust.workRoot + "\\ai-collab-fK30yT";
const taskkill = "C:\\Windows\\System32\\taskkill.exe";
const account = (provider: Command["provider"]): Command => ({
  provider, purpose: "auth", executable: trust.executables[provider], args: cliArgs(provider, "auth"), input: "",
});

function sandbox(t: TestContext) {
  t.mock.method(windowsUtc, "now", () => Date.now());
  t.mock.property(process, "platform", "win32");
  const state = {
    parentFiles: [] as string[],
    redirect: "",
    link: "",
    replaced: "",
    entries: new Set<string>(),
    head: "",
    beforeLaunch: () => {},
    tempSuffix: "fK30yT",
    created: [] as string[],
    removed: [] as string[],
    calls: [] as { file: string; args: string[]; options: SpawnOptions }[],
    killCode: 0,
    onKill: undefined as (() => void) | undefined,
    failRemove: false,
    start: () => {},
  };
  let created = false;
  t.mock.method(fs, "lstat", async (name: string, options?: unknown) => {
    if (!options && !state.entries.has(name)) throw Object.assign(new Error(), { code: "ENOENT" });
    return {
    isDirectory: () => !/\.exe$|\\HEAD$/.test(name), isFile: () => /\.exe$|\\HEAD$/.test(name),
    isSymbolicLink: () => name === state.link,
    dev: 1n, ino: name === state.replaced ? 2n : 1n, nlink: 1n,
    size: name.endsWith("\\HEAD") ? BigInt(Buffer.byteLength(state.head)) : 0n,
    };
  });
  t.mock.method(fs, "realpath", async (name: string) => name === state.redirect ? "C:\\다른 폴더" : name);
  t.mock.method(fs, "readdir", async (name: string) => {
    if (name === trust.workRoot && created) state.beforeLaunch();
    if (name === "C:\\격리") return state.parentFiles;
    return [...state.entries].filter(entry => path.dirname(entry) === name).map(entry => path.basename(entry));
  });
  t.mock.method(fs, "mkdtemp", async (prefix: string) => {
    created = true;
    return prefix + state.tempSuffix;
  });
  const add = (name: string) => {
    state.created.push(name);
    state.entries.add(name);
  };
  t.mock.method(fs, "mkdir", async (name: string) => add(name));
  t.mock.method(fs, "writeFile", async (name: string, value: string) => {
    add(name);
    state.head = value;
  });
  t.mock.method(fs, "readFile", async (name: string) => {
    assert.equal(name, cwd + "\\.git\\HEAD");
    return state.head;
  });
  t.mock.method(fs, "rm", async (name: string) => {
    if (state.failRemove) throw new Error("합성비공개 " + name);
    state.removed.push(name);
    state.entries.clear();
    state.head = "";
    created = false;
  });
  const child = Object.assign(new EventEmitter(), {
    pid: 4242, exitCode: null as number | null, signalCode: null,
    kill: t.mock.fn(() => { setImmediate(() => child.emit("close", null)); }),
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
  });
  state.start = () => { child.emit("close", 0); };
  t.mock.method(childProcess, "spawn", (file: string, args: string[], options: SpawnOptions) => {
    state.calls.push({ file, args, options });
    if (file !== taskkill) {
      queueMicrotask(state.start);
      return child;
    }
    const killer = new EventEmitter();
    if (state.onKill) {
      state.onKill();
      return killer;
    }
    queueMicrotask(() => {
      killer.emit("close", state.killCode);
      if (!state.killCode) child.emit("close", null);
    });
    return killer;
  });
  return { state, child };
}

test("T02-A | Windows 대역에서 고정 인수·표준 입력·환경 격리와 빈 Git 폴더 회수를 확인한다", async t => {
  const { state, child } = sandbox(t);
  state.start = () => {
    child.stdout.write("합성 응답");
    child.stderr.write("합성 진단");
    child.emit("close", 0);
  };
  const received: string[] = [];
  const code = await windowsDriver(trust).run(command, new AbortController().signal,
    (channel, chunk) => received.push(channel + " " + Buffer.from(chunk).toString()));
  assert.equal(code, 0);
  assert.deepEqual(received, ["stdout 합성 응답", "stderr 합성 진단"]);
  assert.equal(child.stdin.read().toString(), command.input);
  assert.deepEqual(state.calls, [{
    file: trust.executables.codex,
    args: cliArgs("codex", "model"),
    options: {
      cwd, shell: false, windowsHide: true,
      env: isolatedEnv("codex", trust.systemRoot, trust.profiles.codex, cwd),
    },
  }]);
  assert.deepEqual(state.created, ["", "\\objects", "\\refs", "\\HEAD"].map(s => cwd + "\\.git" + s));
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-A | Claude 상태 확인 대역은 작업 본문을 받지 않고 Git 파일을 만들지 않는다", async t => {
  const { state, child } = sandbox(t);
  state.start = () => { child.emit("close", 1); };
  const auth = account("claude");
  const code = await windowsDriver(trust).run(auth, new AbortController().signal, () => {});
  assert.equal(code, 1);
  assert.equal(child.stdin.read(), null);
  assert.deepEqual(state.created, []);
  assert.deepEqual(state.removed, [cwd]);
});

for (const killCode of [0, 1]) {
  test("T02-A | 취소 시 해당 PID의 트리만 정리하고 종료를 확인한다. 종료 코드 " + killCode, async t => {
    const { state, child } = sandbox(t);
    const controller = new AbortController();
    state.killCode = killCode;
    state.start = () => {
      controller.abort();
      child.stdout.write("늦은 출력");
    };
    const receive = t.mock.fn();
    await assert.rejects(windowsDriver(trust).run(command, controller.signal, receive),
      { code: killCode ? "cleanup" : "cancelled" });
    assert.equal(receive.mock.callCount(), 0);
    assert.equal(state.calls.length, 2);
    assert.equal(state.calls[1]?.file, taskkill);
    assert.deepEqual(state.calls[1]?.args, ["/PID", "4242", "/T", "/F"]);
    assert.equal(state.calls[1]?.options.shell, false);
    assert.equal(child.kill.mock.callCount(), killCode ? 1 : 0);
    assert.deepEqual(state.removed, [cwd]);
  });
}

test("T02-B | 신뢰 설정 누락, 실행 경로·인수 변조, 상위 지침, 경로 우회를 실행 전에 거부한다", async t => {
  const { state } = sandbox(t);
  const run = (driver = windowsDriver(trust), job = command) =>
    assert.rejects(driver.run(job, new AbortController().signal, () => {}), { code: "denied" });
  await run(windowsDriver());
  await run(undefined, { ...command, executable: "C:\\다른 폴더\\codex.exe" });
  await run(undefined, { ...command, args: [...cliArgs("codex", "model"), "--other"] });
  await run(windowsDriver({ ...trust, workRoot: "\\\\server\\share" }));
  await run(windowsDriver({ ...trust, workRoot: "C:\\격리\\..\\우회" }));
  state.parentFiles = ["AGENTS.md"];
  await run();
  state.parentFiles = [];
  state.redirect = trust.workRoot;
  await run();
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.created, []);
  assert.deepEqual(state.removed, []);
});

test("T02-B | BUG-013 전용 옵션 누락·변조·중복과 구식 설정 재주입을 프로세스 시작 전에 거부한다", async t => {
  const { state } = sandbox(t);
  const driver = windowsDriver(trust);
  const { args } = command;
  const deny = (changed: string[]) => assert.rejects(
    driver.run({ ...command, args: changed }, new AbortController().signal, () => {}), { code: "denied" },
  );
  for (const [flag, value, altered, legacy] of [
    ["--web-search", "disabled", ["--web-search", "live"], 'web_search="disabled"'],
    ["--no-subagents", null, ["--subagents"], "agents.enabled=false"],
    ["--effort", "ultra", ["--effort", "high"], 'model_reasoning_effort="ultra"'],
  ] as const) {
    const start = args.indexOf(flag);
    assert.ok(start > 0);
    const option = value === null ? [flag] : [flag, value];
    const end = start + option.length;
    assert.deepEqual(args.slice(start, end), option);
    const before = args.slice(0, start);
    const after = args.slice(end);
    await deny([...before, ...after]);
    await deny([...before, ...altered, ...after]);
    await deny([...before, ...option, ...option, ...after]);
    await deny([...before, "-c", legacy, ...after]);
    await deny([...before, "-c", legacy, ...option, ...after]);
  }
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.created, []);
});

test("T02-A | 합산 출력 초과 시 Windows 대역에서 트리 종료와 폴더 회수 후 원래 사유를 반환한다", async t => {
  const { state, child } = sandbox(t);
  state.start = () => {
    // 미분류 진단을 먼저 보내면 합산 한도에 도달하기 전에 중단된다.
    child.stdout.write("5678");
    child.stderr.write("1234");
  };
  await assert.rejects(execute(windowsDriver(trust), command, new AbortController().signal,
    { bytes: 7, timeoutMs: 1000 }), { code: "overflow" });
  assert.equal(state.calls[1]?.file, taskkill);
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-B | BUG-013 Windows 대역은 첫 표준 오류에서 트리 종료와 작업 폴더 회수를 마친다", async t => {
  const { state, child } = sandbox(t);
  state.start = () => {
    child.stdout.write('{"type":"thread.started"}\n');
    child.stderr.write("WARNING: failed to clean up stale arg0 temp dirs: 비공개");
    child.stdout.write('{"type":"turn.started"}\n');
    child.stderr.write("billing");
  };
  await assert.rejects(execute(windowsDriver(trust), command, new AbortController().signal,
    { bytes: 4096, timeoutMs: 1000 }), {
    code: "unexpected", origin: "stderr",
    stderrDetail: { kind: "path", stage: "thread", warning: "cleanup", line: "open" },
  });
  assert.deepEqual(state.calls.map(call => call.file), [trust.executables.codex, taskkill]);
  assert.deepEqual(state.calls[1]?.args, ["/PID", "4242", "/T", "/F"]);
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-B | BUG-014 Windows 대역은 Claude 상태 사건에서 즉시 한 번 알리고 트리와 작업 폴더를 정리한다", async t => {
  const { state, child } = sandbox(t);
  const driver = windowsDriver(trust);
  const alerts: [CliFailure, string][] = [];
  driver.onRisk = (failure, provider) => alerts.push([failure, provider]);
  let immediate = false;
  state.start = () => {
    child.stdout.write('{"type":"system","subtype":"init","tools":[]}\n');
    child.stdout.write('{"type":"system","subtype":"status","session_id":"합성비공개"}\n');
    immediate = alerts.length === 1;
    child.stdout.write('{"type":"system","subtype":"task_started","agent_id":"늦은입력"}\n');
    child.stderr.write("billing");
  };
  const job = { provider: "claude", purpose: "model", executable: trust.executables.claude, input: "합성 입력" } as const;
  await assert.rejects(execute(driver, job, new AbortController().signal, { bytes: 4096, timeoutMs: 1000 }), error => {
    assert.ok(error instanceof CliFailure);
    assert.equal(error.code, "unexpected");
    assert.equal(error.origin, "event_subtype");
    assert.deepEqual(error.claudeDetail, { event: "system", subtype: "status", stage: "init", line: "lf" });
    assert.deepEqual(alerts, [[error, "claude"]]);
    assert.doesNotMatch(error.message + JSON.stringify([error, alerts]), /합성비공개|session_id|늦은입력|task_started|billing/);
    return true;
  });
  assert.ok(immediate);
  assert.deepEqual(state.calls.map(call => call.file), [trust.executables.claude, taskkill]);
  assert.deepEqual(state.calls[1]?.args, ["/PID", "4242", "/T", "/F"]);
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-B | BUG-014 Claude 취소 후 종료된 트리의 격리 상태만 회수 전에 확인한다", async t => {
  for (const [variant, home, cache] of [
    ["none", "clear", "absent"], ["empty", "clear", "empty"], ["stored", "clear", "populated"],
    ["link", "clear", "unverified"], ["home", "unverified", "absent"],
    ["moved", "clear", "unverified"], ["killFailed", undefined, undefined],
  ] as const) {
    await t.test(variant, async sub => {
      const { state, child } = sandbox(sub);
      const order: string[] = [];
      const observations: unknown[] = [];
      const cacheRoot = path.join(cwd, "claude-plugin-root");
      const driver = windowsDriver(trust, {
        beforeLaunch() {}, started() {}, exited() {},
        claudeStopped(profile, temporary) {
          order.push(state.removed.length ? "too-late" : "check");
          observations.push([profile, temporary]);
          if (variant === "stored") throw new Error("합성 알림 실패");
        },
      });
      driver.onRisk = () => order.push("stop");
      child.on("close", () => order.push("closed"));
      state.start = () => {
        if (variant === "killFailed") state.killCode = 1;
        if (variant === "home") state.entries.add(path.join(trust.profiles.claude, ".claude", "plugins"));
        if (["stored", "link", "empty"].includes(variant)) state.entries.add(cacheRoot);
        if (variant === "link") state.link = cacheRoot;
        if (variant === "stored") state.entries.add(path.join(cacheRoot, "합성비공개"));
        if (variant === "moved") state.replaced = cwd;
        child.stdout.write('{"type":"system","subtype":"ui_invalidate","event":"ui.render","uuid":"합성비공개"}\n');
      };
      const unsafe = variant === "killFailed" || variant === "moved";
      const job = { provider: "claude", executable: trust.executables.claude, purpose: "model", input: "합성" } as const;
      await assert.rejects(execute(driver, job, new AbortController().signal), error => {
        assert.ok(error instanceof CliFailure);
        assert.equal(error.code, unsafe ? "cleanup" : "unexpected");
        if (!unsafe) assert.equal(error.claudeDetail?.unknownSystem?.topic, "render");
        assert.doesNotMatch(error.message + JSON.stringify([error, observations]), /합성비공개|ui_invalidate|ui\.render|uuid/);
        return true;
      });
      assert.deepEqual(order, variant === "killFailed" ? ["stop", "closed"] : ["stop", "closed", "check"]);
      assert.deepEqual(observations, home ? [[home, cache]] : []);
      assert.deepEqual(state.calls.map(call => call.file), [trust.executables.claude, taskkill]);
      assert.deepEqual(state.removed, variant === "moved" ? [] : [cwd]);
    });
  }
});

test("T02-B | BUG-015 생성 경로가 유효하지 않으면 프로세스 시작·임의 삭제 없이 격리 실패를 보고한다", async t => {
  const { state } = sandbox(t);
  state.tempSuffix = "합성비공개";
  await assert.rejects(execute(windowsDriver(trust), command, new AbortController().signal), error => {
    assert.ok(error instanceof CleanupFailure);
    assert.deepEqual(error.issues, ["workspace_create"]);
    assert.equal(error.primary, undefined);
    assert.doesNotMatch(error.message + JSON.stringify(error), /합성비공개/);
    return true;
  });
  assert.deepEqual(state.calls, []);
  assert.deepEqual(state.removed, []);
});

test("T02-B | BUG-015 첫 갱신 후 최초 중단 신호와 Windows 트리·폴더 정리 실패를 분리한다", async t => {
  for (const [tree, workspace] of [
    ["pid_missing"], ["already_exited"], ["kill_start"], ["kill_exit"], ["kill_timeout"],
    [undefined, "workspace_check"], [undefined, "workspace_remove"], ["kill_exit", "workspace_remove"],
  ] as const) {
    const issues = [tree, workspace].filter(Boolean);
    await t.test(issues.join(" + "), async sub => {
      const { state, child } = sandbox(sub);
      if (tree === "kill_timeout") {
        sub.mock.timers.enable({ apis: ["setTimeout"] });
        state.onKill = () => queueMicrotask(() => {
          child.emit("close", null);
          sub.mock.timers.tick(5500);
        });
      }
      if (tree === "kill_start") state.onKill = () => { throw new Error("합성비공개 " + taskkill); };
      if (tree === "kill_exit") state.killCode = 1;
      state.failRemove = workspace === "workspace_remove";
      const observations: string[] = [];
      const driver = windowsDriver(trust, {
        beforeLaunch() {}, started() {}, exited() {},
        claudeStopped() { observations.push("checked"); },
      });
      driver.onRisk = (error, provider) => observations.push([provider, error.code, error.origin].join("/"));
      const traces: unknown[] = [];
      driver.onClaudeTrace = trace => traces.push(trace);
      state.start = () => {
        const meta = { type: "system", session_id: "00000000-0000-4000-8000-000000000009" };
        child.stdout.write(JSON.stringify({ ...meta, subtype: "ui_invalidate", event: "ui.render",
          uuid: "00000000-0000-4000-8000-000000000001", written_at: new Date().toISOString() }) + "\n");
        if (tree === "pid_missing") Reflect.deleteProperty(child, "pid");
        if (tree === "already_exited") child.exitCode = 1;
        if (tree === "pid_missing" || tree === "already_exited") setImmediate(() => child.emit("close", 1));
        if (workspace === "workspace_check") state.replaced = cwd;
        child.stdout.write(JSON.stringify({ ...meta, subtype: "init",
          uuid: "00000000-0000-4000-8000-000000000002" }) + "\n");
        child.stderr.write("billing 합성비공개");
      };
      const job = { provider: "claude", executable: trust.executables.claude, purpose: "model", input: "합성" } as const;
      await assert.rejects(execute(driver, job, new AbortController().signal), error => {
        assert.ok(error instanceof CleanupFailure);
        assert.equal(error.code, "cleanup");
        assert.deepEqual(error.issues, issues);
        assert.equal(error.primary?.code, "unexpected");
        assert.equal(error.primary?.origin, "refresh_init");
        assert.doesNotMatch(error.message + JSON.stringify([error, traces, observations]),
          /합성비공개|격리\\\\작업|taskkill\.exe|4242|00000000-|written_at|billing/);
        return true;
      });
      assert.deepEqual(observations, ["claude/unexpected/refresh_init", ...(tree ? [] : ["checked"])]);
      assert.deepEqual(traces, [{ refresh: true, timedRefresh: true, stage: "none", result: false }]);
      const noKill = tree === "already_exited" || tree === "pid_missing";
      assert.deepEqual(state.calls.map(call => call.file), [trust.executables.claude, ...(noKill ? [] : [taskkill])]);
      if (noKill) assert.equal(child.kill.mock.callCount(), 0);
      assert.deepEqual(state.removed, workspace ? [] : [cwd]);
    });
  }
});

test("T02-B | BUG-014 Windows 대역에서 UTC 초기화 실패는 실행 전에 차단하고 수신 중 장애는 트리를 중단한다", async t => {
  const { child, state } = sandbox(t);
  const driver = windowsDriver(trust);
  let reads = 0;
  const job = { provider: "claude", purpose: "model", executable: trust.executables.claude, input: "합성" } as const;
  t.mock.method(windowsUtc, "now", () => { throw Error("합성비공개"); });
  await assert.rejects(execute(driver, job, new AbortController().signal), { origin: "utc_clock" });
  assert.equal(state.calls.length, 0);
  t.mock.method(windowsUtc, "now", () => ++reads === 1 ? Date.now() : NaN);
  state.start = () => {
    child.stdout.write(JSON.stringify({ type: "system", subtype: "init", written_at: new Date().toISOString() }) + "\n");
  };
  await assert.rejects(execute(driver, job, new AbortController().signal), { origin: "utc_clock" });
  assert.equal(reads, 2);
  assert.deepEqual(state.calls.map(item => item.file), [job.executable, taskkill]);
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-B | BUG-015 트리 종료 도구 실패 후 닫힘을 확인하고 폴더를 회수한다", async t => {
  const { state, child } = sandbox(t);
  state.killCode = 1;
  let beforeClose: string[] | undefined;
  child.on("close", () => { beforeClose = [...state.removed]; });
  state.start = () => { child.stderr.write("합성비공개"); };
  await assert.rejects(execute(windowsDriver(trust), command, new AbortController().signal), error => {
    assert.ok(error instanceof CleanupFailure);
    assert.deepEqual(error.issues, ["kill_exit"]);
    assert.equal(error.primary?.origin, "stderr");
    return true;
  });
  assert.deepEqual(beforeClose, []);
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-B | BUG-015 닫힘을 확인하지 못하면 같은 마감 시각에 중단하고 작업 폴더 회수를 보류한다", async t => {
  const { state, child } = sandbox(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  state.start = () => { child.stderr.write("합성비공개"); };
  state.onKill = () => queueMicrotask(() => t.mock.timers.tick(5500));
  await assert.rejects(execute(windowsDriver(trust), command, new AbortController().signal), error => {
    assert.ok(error instanceof CleanupFailure);
    assert.deepEqual(error.issues, ["kill_timeout", "close_timeout"]);
    assert.equal(error.primary?.origin, "stderr");
    return true;
  });
  assert.deepEqual(state.removed, []);
  assert.equal(child.kill.mock.callCount(), 1);
});

test("T02-A | 통신 오류에서 진단 원문을 제외하고 정리를 확인한다", async t => {
  const { state, child } = sandbox(t);
  state.start = () => { child.stdin.emit("error", new Error("비공개 합성 진단")); };
  await assert.rejects(windowsDriver(trust).run(command, new AbortController().signal, () => {}),
    { code: "process", message: "실행기를 시작하거나 통신할 수 없습니다." });
  assert.equal(state.calls[1]?.file, taskkill);
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-B | BUG-015 통신 오류는 종료 도구 실패와 폴더 회수 실패보다 먼저 한 번만 알린다", async t => {
  const { state, child } = sandbox(t);
  const driver = windowsDriver(trust);
  const alerts: unknown[] = [];
  driver.onRisk = (error, provider) => {
    alerts.push([provider, error.code, state.calls.length, error.message]);
  };
  state.killCode = 1;
  state.failRemove = true;
  state.start = () => {
    child.stdin.emit("error", new Error("합성비공개 " + cwd));
    child.stderr.write("billing 합성비공개");
    child.emit("error", new Error("추가 오류"));
  };
  await assert.rejects(execute(driver, command, new AbortController().signal), error => {
    assert.ok(error instanceof CleanupFailure);
    assert.equal(error.code, "cleanup");
    assert.deepEqual(error.issues, ["kill_exit", "workspace_remove"]);
    assert.equal(error.primary?.code, "process");
    assert.doesNotMatch(error.message + JSON.stringify([error, alerts]), /합성비공개|추가 오류|billing|4242/);
    return true;
  });
  assert.deepEqual(alerts, [["codex", "process", 1, new CliFailure("process").message]]);
  assert.deepEqual(state.calls.map(call => call.file), [trust.executables.codex, taskkill]);
});

test("T02-B | BUG-015 정상 close 경로의 마지막 줄·종료 판정도 폴더 회수 실패에 덮이지 않는다", async t => {
  for (const scenario of ["tail", "missing", "exit", "valid", "ok"]) {
    await t.test(scenario, async sub => {
      const { state, child } = sandbox(sub);
      const driver = windowsDriver(trust);
      const alerts: string[] = [];
      driver.onRisk = failure => alerts.push(failure.code);
      state.failRemove = scenario !== "ok";
      const text = '{"eligible":9,"amount":18000000}';
      state.start = () => {
        if (scenario === "tail") child.stdout.write('{"type":"system","subtype":"init","tools":["합성비공개"]}');
        if (scenario === "missing") child.stdout.write(JSON.stringify({
          type: "system", subtype: "ui_invalidate", event: "ui.render", written_at: new Date().toISOString(),
          uuid: "00000000-0000-4000-8000-000000000001", session_id: "00000000-0000-4000-8000-000000000009",
        }) + "\n");
        if (scenario === "valid" || scenario === "ok") {
          child.stdout.write('{"type":"system","subtype":"init","tools":[],"agents":[],"mcp_servers":[],"plugins":[],"skills":[]}\n');
          child.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: text }));
        }
        child.emit("close", scenario === "exit" ? 1 : 0);
      };
      const result = execute(driver, { provider: "claude", executable: trust.executables.claude, purpose: "model", input: "" },
        new AbortController().signal);
      if (scenario === "ok") {
        assert.deepEqual(await result, { purpose: "model", text });
        assert.deepEqual(alerts, []);
      } else {
        const code = scenario === "exit" ? "exit" : scenario === "missing" ? "unexpected" : scenario === "tail" ? "tool" : undefined;
        await assert.rejects(result, error => {
          assert.ok(error instanceof CleanupFailure);
          assert.deepEqual(error.issues, ["workspace_remove"]);
          assert.equal(error.primary?.code, code);
          if (scenario === "missing") assert.equal(error.primary?.origin, "missing_init");
          assert.doesNotMatch(error.message + JSON.stringify(error), /합성비공개|18000000|00000000-/);
          return true;
        });
        assert.deepEqual(alerts, [code ?? "cleanup"]);
      }
      assert.equal(state.calls.length, 1);
    });
  }
});

test("T02-B | 지정한 Windows 변수와 Claude의 도구·위임·Fast·재시도 차단 설정만 전달한다", () => {
  const { systemRoot, profiles: { codex: userProfile } } = trust;
  const common = { SystemRoot: systemRoot, USERPROFILE: userProfile, HOME: userProfile, PATH: "C:\\Windows\\System32", TEMP: cwd, TMP: cwd };
  assert.deepEqual(isolatedEnv("codex", systemRoot, userProfile, cwd), {
    ...common, CODEX_HOME: path.join(userProfile, ".codex"),
  });
  assert.deepEqual(isolatedEnv("claude", systemRoot, userProfile, cwd), {
    ...common, CLAUDE_CONFIG_DIR: path.join(userProfile, ".claude"),
    CLAUDE_CODE_PLUGIN_CACHE_DIR: path.join(cwd, "claude-plugin-root"),
    CLAUDE_CODE_PLUGIN_DIR_WATCH: "0",
    CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL: "1",
    CLAUDE_CODE_SAFE_MODE: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS: "1", CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
    CLAUDE_CODE_FORK_SUBAGENT: "0", CLAUDE_CODE_DISABLE_AGENT_PROGRESS_SUMMARIES: "1",
    CLAUDE_CODE_DISABLE_ADVISOR_TOOL: "1", CLAUDE_CODE_DISABLE_CRON: "1",
    CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1", CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
    CLAUDE_CODE_DISABLE_WORKFLOWS: "1", CLAUDE_CODE_DISABLE_FAST_MODE: "1",
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK: "1",
    CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK: "1",
    CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: "1", CLAUDE_CODE_MAX_RETRIES: "0",
    DISABLE_AUTOUPDATER: "1", DISABLE_TELEMETRY: "1",
  });
  assert.throws(() => isolatedEnv("codex", systemRoot + ";C:\\다른 폴더", userProfile, cwd));
});

test("T02-B | 로그인 브라우저의 로컬 자료와 임시 파일은 제공자별 전용 경로에만 둔다", () => {
  for (const provider of ["codex", "claude"] as const) {
    const home = trust.profiles[provider];
    const login = loginEnv(provider, trust.systemRoot, home, trust.workRoot);
    if (provider === "claude") {
      assert.ok("CLAUDE_CODE_PLUGIN_CACHE_DIR" in login);
      assert.equal(login.CLAUDE_CODE_PLUGIN_CACHE_DIR, path.join(trust.workRoot, "claude-plugin-root"));
    } else {
      assert.ok(!("CLAUDE_CODE_PLUGIN_CACHE_DIR" in login));
    }
    assert.equal(login.LOCALAPPDATA, path.join(home, "login-browser"));
    assert.equal(login.APPDATA, login.LOCALAPPDATA);
    assert.equal(login.TEMP, path.join(login.LOCALAPPDATA, "temp"));
    assert.equal(login.TMP, login.TEMP);
    assert.equal(login.USERPROFILE, home);
    assert.ok(!JSON.stringify(login).includes("ai-collab-"));
    const runtime = isolatedEnv(provider, trust.systemRoot, home, cwd);
    assert.ok(!("LOCALAPPDATA" in runtime) && !("APPDATA" in runtime));
    assert.equal(runtime.TEMP, cwd);
  }
});

test("T02-B | 두 프로필과 작업 폴더가 겹치면 어느 쪽도 실행하지 않는다", async t => {
  const { state } = sandbox(t);
  for (const claude of [trust.profiles.codex.toUpperCase(), path.dirname(trust.profiles.codex),
    path.join(trust.profiles.codex, "중첩"), trust.workRoot, trust.systemRoot]) {
    const driver = windowsAccountDriver({ ...trust, profiles: { ...trust.profiles, claude } });
    for (const provider of ["codex", "claude"] as const) {
      await assert.rejects(driver.run(account(provider), new AbortController().signal, () => {}), { code: "denied" });
    }
  }
  assert.equal(state.calls.length, 0);
});

test("T02-B | Codex 자동 설정과 Claude 관리 파일이 존재하면 내용을 열지 않고 중단한다", async t => {
  const { state } = sandbox(t);
  for (const [provider, location] of [
    ["codex", path.join(trust.profiles.codex, ".codex", "config.toml")],
    ["codex", path.join(trust.profiles.codex, ".codex", ".env")],
    ["codex", path.join(trust.profiles.codex, ".codex", "hooks.json")],
    ["claude", path.join(trust.profiles.claude, ".claude", "settings.json")],
    ["claude", path.join(trust.profiles.claude, ".claude", "plugins")],
    ["claude", path.join(trust.profiles.claude, ".claude", "rules")],
    ["claude", "C:\\Program Files\\ClaudeCode\\managed-mcp.json"],
    ["claude", "C:\\Program Files\\ClaudeCode\\managed-settings.d"],
  ] as const) {
    state.entries.add(location);
    await assert.rejects(windowsAccountDriver(trust).run(account(provider), new AbortController().signal, () => {}),
      { code: "denied" });
    state.entries.clear();
  }
  assert.equal(state.calls.length, 0);
});

test("T02-B | 버전 확인과 로그인에 쓰는 임시 경로도 플러그인 자료가 있으면 차단한다", async t => {
  const { state } = sandbox(t);
  const root = path.join(trust.workRoot, "claude-plugin-root");
  state.entries.add(root);
  await checkProfileLayout(trust, "claude");
  state.entries.add(path.join(root, "store"));
  await assert.rejects(checkProfileLayout(trust, "claude"), { code: "denied" });
  await assert.rejects(checkProfileLayout(trust), { code: "denied" });
  assert.equal(state.calls.length, 0);
});

test("T02-B | 보관 위치의 기록은 실행 경로가 아니며 전용 홈 안의 같은 기록은 차단한다", async t => {
  const { state } = sandbox(t);
  const stored = path.join(path.dirname(trust.profiles.claude), "archive-T02-L-20261228", "plugins");
  const active = path.join(trust.profiles.claude, ".claude", "plugins");
  const marker = "store\\cc-plugin-agents-md_builtin-000000000000.json";
  state.entries.add(stored).add(path.join(stored, marker));
  await checkProfileLayout(trust);
  state.entries.add(active).add(path.join(active, marker));
  await assert.rejects(checkProfileLayout(trust), { code: "denied" });
  await assert.rejects(windowsSubscriptionDriver(trust).run(account("claude"), new AbortController().signal, () => {}),
    { code: "denied" });
  assert.equal(state.calls.length, 0);
  assert.equal(state.removed.length, 0);
});

for (const target of ["home", "cache", "linked", "empty"] as const) {
  test("T02-B | Claude가 실행 중 만든 플러그인 경로를 결과 채택 전에 다시 확인한다 · " + target, async t => {
    const { state, child } = sandbox(t);
    const cache = path.join(cwd, "claude-plugin-root");
    state.start = () => {
      if (target === "home") state.entries.add(path.join(trust.profiles.claude, ".claude", "plugins"));
      else state.entries.add(cache);
      if (target === "cache") state.entries.add(path.join(cache, "store"));
      if (target === "linked") state.link = cache;
      child.stdout.write('{"type":"system","subtype":"init"}\n');
      child.stdout.write('{"type":"result","subtype":"success","is_error":false,"stop_reason":"end_turn","result":"합성 결과"}\n');
      child.emit("close", 0);
    };
    const result = execute(windowsDriver(trust), {
      provider: "claude", executable: trust.executables.claude, purpose: "model", input: "합성 요청",
    }, new AbortController().signal);
    if (target === "empty") assert.deepEqual(await result, { purpose: "model", text: "합성 결과" });
    else await assert.rejects(result, { code: "denied" });
    assert.equal(state.calls[0]?.options.env?.CLAUDE_CODE_PLUGIN_CACHE_DIR, cache);
    assert.deepEqual(state.removed, [cwd]);
  });
}

test("T02-B | 상위 지침, MCP, 실행 직전 생긴 자동 설정은 계정 조회도 차단한다", async t => {
  const { state } = sandbox(t);
  const driver = windowsAccountDriver(trust);
  for (const file of [".AGENTS", ".mcp", ".Mcp.json", "MCP.json", "AGENTS.override.md", "CLAUDE.local.md", ".claude-plugin"]) {
    state.parentFiles = [file];
    await assert.rejects(driver.run(account("claude"), new AbortController().signal, () => {}), { code: "denied" });
  }
  assert.deepEqual(state.created, []);
  state.parentFiles = [];
  state.beforeLaunch = () => { state.parentFiles.push(".codex"); };
  await assert.rejects(driver.run(account("codex"), new AbortController().signal, () => {}), { code: "denied" });
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-B | 비어 있던 작업 공간과 임시 Git 구조가 바뀌면 실행하지 않는다", async t => {
  const { state } = sandbox(t);
  const driver = windowsDriver(trust);
  for (const file of ["AGENTS.md", ".git\\config", ".git\\hooks", ".git\\refs\\heads", ".git\\objects\\info"]) {
    state.beforeLaunch = () => state.entries.add(path.join(cwd, file));
    await assert.rejects(driver.run(command, new AbortController().signal, () => {}), { code: "denied" });
  }
  state.beforeLaunch = () => { state.head = "ref: refs/heads/test\n"; };
  await assert.rejects(driver.run(command, new AbortController().signal, () => {}), { code: "denied" });
  state.beforeLaunch = () => state.entries.add(path.join(cwd, ".claude"));
  await assert.rejects(driver.run(account("claude"), new AbortController().signal, () => {}), { code: "denied" });
  assert.equal(state.calls.length, 0);
});

test("T02-B | 링크와 실행 파일 교체를 거부하고 주인이 달라진 작업 폴더를 삭제하지 않는다", async t => {
  const { state } = sandbox(t);
  const run = () => windowsDriver(trust).run(command, new AbortController().signal, () => {});
  state.beforeLaunch = () => { state.link = cwd + "\\.git\\HEAD"; };
  await assert.rejects(run(), { code: "denied" });
  state.link = "";
  state.beforeLaunch = () => { state.redirect = cwd + "\\.git\\refs"; };
  await assert.rejects(run(), { code: "denied" });
  state.redirect = "";
  state.beforeLaunch = () => { state.replaced = trust.executables.codex; };
  await assert.rejects(run(), { code: "denied" });
  state.replaced = "";
  state.beforeLaunch = () => { state.replaced = cwd; };
  await assert.rejects(run(), { code: "cleanup" });
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.removed, [cwd, cwd, cwd]);
});

test("T02-B | 계정 조회 전용 실행기는 모델 요청, 임의 인수와 입력을 받지 않는다", async t => {
  const { state } = sandbox(t);
  const auth = account("codex");
  for (const driver of [windowsAccountDriver(trust), windowsSubscriptionDriver(trust)]) {
    for (const request of [command, { ...auth, args: accountQuery("codex").args }, { ...auth, input: "임의 지시" }]) {
      await assert.rejects(driver.run(request, new AbortController().signal, () => {}), { code: "denied" });
    }
  }
  assert.equal(state.calls.length, 0);
  assert.deepEqual(state.created, []);
});

test("T02-B | Claude 계정 조회 대역은 고정 인수와 빈 입력만 사용한다", async t => {
  const { state, child } = sandbox(t);
  const result = await windowsAccountDriver(trust).run(account("claude"), new AbortController().signal, () => {});
  assert.equal(result, 0);
  assert.equal(child.stdin.read(), null);
  assert.equal(child.stdin.writableEnded, true);
  assert.deepEqual(state.calls[0]?.args, accountQuery("claude").args);
  assert.deepEqual(state.calls[0]?.options.env, isolatedEnv("claude", trust.systemRoot, trust.profiles.claude, cwd));
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-B | Codex 계정 조회는 알림과 한글 분할을 처리하며 응답 ID 순서대로만 쓴다", async t => {
  const { state, child } = sandbox(t);
  const query = accountQuery("codex");
  const split = query.input.indexOf("\n") + 1;
  const writes: [string, boolean][] = [];
  const inspect = () => writes.push([child.stdin.read()?.toString() ?? "", child.stdin.writableEnded]);
  const first = Buffer.from('{"method":"notice","params":"안내"}\n{"id":1,"result":{}}\r\n');
  const second = Buffer.from('{"id":2,"result":{"account":null}}\n');
  const middle = first.indexOf("안") + 1;
  state.start = () => {
    inspect();
    child.stdout.write(first.subarray(0, middle));
    inspect();
    child.stdout.write(first.subarray(middle));
    inspect();
    child.stdout.write(second);
    inspect();
    child.emit("close", 0);
  };
  const received: Uint8Array[] = [];
  const code = await windowsAccountDriver(trust).run(account("codex"), new AbortController().signal,
    (_channel, data) => received.push(data));
  assert.equal(code, 0);
  assert.deepEqual(writes, [
    [query.input.slice(0, split), false], ["", false], [query.input.slice(split), false], ["", true],
  ]);
  assert.deepEqual(Buffer.concat(received), Buffer.concat([first, second]));
  assert.deepEqual(state.calls[0]?.args, query.args);
  assert.deepEqual(state.calls[0]?.options.env, isolatedEnv("codex", trust.systemRoot, trust.profiles.codex, cwd));
  assert.deepEqual(state.removed, [cwd]);
});

for (const [name, data, code] of [
  ["순서 위반", '{"id":2,"result":{}}\n', "malformed"],
  ["검증 불가", '{"id":1}\n', "malformed"],
  ["초기화 오류", '{"id":1,"error":{}}\n', "provider_error"],
  ["UTF-8 손상", Buffer.from([0xff]), "malformed"],
  ["합산 출력 초과", Buffer.alloc(65536), "overflow"],
] as const) {
  test("T02-B | 계정 조회 중 " + name + " 발생 시 다음 입력 없이 종료한다", async t => {
    const { state, child } = sandbox(t);
    state.start = () => {
      child.stderr.write("x");
      child.stdout.write(data);
    };
    await assert.rejects(windowsAccountDriver(trust).run(account("codex"), AbortSignal.timeout(1000), () => {}),
      { code });
    assert.equal(child.stdin.read().toString(), accountQuery("codex").input.split("\n")[0] + "\n");
    assert.equal(state.calls[1]?.file, taskkill);
    assert.deepEqual(state.removed, [cwd]);
  });
}

test("T02-B | 계정 결과 없이 정상 종료 코드만 온 경우 성공으로 처리하지 않는다", async t => {
  const { state } = sandbox(t);
  await assert.rejects(windowsAccountDriver(trust).run(account("codex"), new AbortController().signal, () => {}),
    { code: "incomplete" });
  assert.deepEqual(state.removed, [cwd]);
});

for (const [scenario, failure] of [
  ["정상", ""], ["잘못된 계정", "account_unknown"], ["중간 취소", "cancelled"],
  ["대체 모델", "model_unavailable"], ["추가 크레딧", "billing"], ["한도 소진", "limit"],
  ["잔액 불명", "subscription_unknown"], ["늦은 변경", "account_changed"],
] as const) {
  test("T02-B | Windows 구독 조회 대역의 요청 순서와 후속 전송 차단 · " + scenario, async t => {
    const { state, child } = sandbox(t);
    const controller = new AbortController();
    const identity = {
      account: { type: "chatgpt", planType: "pro" }, requiresOpenaiAuth: true, userId: "synthetic",
      workspaceRouting: { backendOrigin: "https://chatgpt.com", chatgptAccountId: "test" },
    };
    const model = {
      id: "gpt-6.3-astra", model: "gpt-6.3-astra", hidden: scenario === "대체 모델",
      supportedReasoningEfforts: [{ reasoningEffort: "ultra" }],
    };
    const limits = {
      limitId: "codex", primary: { usedPercent: scenario === "한도 소진" ? 100 : 5, windowDurationMins: 10080 },
      secondary: null, rateLimitReachedType: null, credits: {
        hasCredits: scenario === "추가 크레딧", unlimited: false, balance: scenario === "잔액 불명" ? null : "0",
      },
    };
    const response = (id: number, result: unknown) => JSON.stringify({ id, result }) + "\n";
    const init = response(1, {});
    const user = response(2, scenario === "잘못된 계정" ? {} : identity);
    const writes: string[] = [];
    const inspect = () => writes.push(child.stdin.read()?.toString() ?? "");
    state.start = () => {
      inspect();
      child.stdout.write(init);
      inspect();
      child.stdout.write(user);
      inspect();
      if (scenario === "잘못된 계정") return;
      if (scenario === "중간 취소") return controller.abort();
      child.stdout.write(response(3, { data: [model], nextCursor: null }));
      inspect();
      child.stdout.write(response(4, { rateLimits: limits, rateLimitsByLimitId: { codex: limits } }));
      if (scenario === "늦은 변경") child.stdout.write('{"method":"account/updated","params":{}}\n');
      child.emit("close", 0);
    };
    const received: string[] = [];
    const run = windowsSubscriptionDriver(trust).run(account("codex"), controller.signal,
      (_channel, data) => received.push(Buffer.from(data).toString()));
    if (failure) await assert.rejects(run, { code: failure });
    else assert.equal(await run, 0);
    const query = accountQuery("codex");
    const split = query.input.indexOf("\n") + 1;
    const expected = [query.input.slice(0, split), query.input.slice(split)];
    if (scenario !== "잘못된 계정") {
      expected.push('{"id":3,"method":"model/list","params":{"includeHidden":true,"limit":100}}\n');
      if (scenario !== "중간 취소") expected.push('{"id":4,"method":"account/rateLimits/read"}\n');
    } else expected.push("");
    assert.deepEqual(writes, expected);
    assert.deepEqual(received, failure ? [] : [init + user]);
    assert.deepEqual(state.calls[0]?.args, [
      ...query.args, "-c", 'model="gpt-6.3-astra"', "-c", 'model_reasoning_effort="ultra"',
    ]);
    assert.equal(child.stdin.read(), null);
    assert.deepEqual(state.removed, [cwd]);
  });
}
