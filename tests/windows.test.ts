import assert from "node:assert/strict";
import childProcess, { type SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import { PassThrough } from "node:stream";
import { test, type TestContext } from "node:test";
import { cliArgs, execute, type Command } from "../src/providers/process.ts";
import { windowsDriver, type WindowsTrust } from "../src/providers/windows.ts";

const trust: WindowsTrust = {
  executables: { codex: "C:\\도구 폴더\\codex.exe", claude: "C:\\도구 폴더\\claude.exe" },
  workRoot: "C:\\격리\\작업",
  userProfile: "C:\\합성 프로필",
  systemRoot: "C:\\Windows",
};
const command: Command = {
  provider: "codex", purpose: "model", executable: trust.executables.codex,
  args: cliArgs("codex", "model"), input: "합성 입력 & echo %변수% | < >",
};
const cwd = trust.workRoot + "\\ai-collab-fK30yT";
const taskkill = "C:\\Windows\\System32\\taskkill.exe";

function sandbox(t: TestContext) {
  t.mock.property(process, "platform", "win32");
  const state = {
    parentFiles: [] as string[],
    redirect: "",
    created: [] as string[],
    removed: [] as string[],
    calls: [] as { file: string; args: string[]; options: SpawnOptions }[],
    killCode: 0,
    start: () => {},
  };
  t.mock.method(fs, "lstat", async (name: string) => ({
    isDirectory: () => !name.endsWith(".exe"), isFile: () => name.endsWith(".exe"),
    isSymbolicLink: () => false,
  }));
  t.mock.method(fs, "realpath", async (name: string) => name === state.redirect ? "C:\\다른 폴더" : name);
  t.mock.method(fs, "readdir", async (name: string) => name === "C:\\격리" ? state.parentFiles : []);
  t.mock.method(fs, "mkdtemp", async (prefix: string) => prefix + "fK30yT");
  t.mock.method(fs, "mkdir", async (name: string) => state.created.push(name));
  t.mock.method(fs, "writeFile", async (name: string) => state.created.push(name));
  t.mock.method(fs, "rm", async (name: string) => state.removed.push(name));
  const child = Object.assign(new EventEmitter(), {
    pid: 4242, exitCode: null, signalCode: null, kill: t.mock.fn(),
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
  });
  t.mock.method(childProcess, "spawn", (file: string, args: string[], options: SpawnOptions) => {
    state.calls.push({ file, args, options });
    if (file !== taskkill) {
      queueMicrotask(state.start);
      return child;
    }
    const killer = new EventEmitter();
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
    args: ["exec", "--json", "--sandbox", "read-only", "-"],
    options: {
      cwd, shell: false, windowsHide: true,
      env: { SystemRoot: trust.systemRoot, PATH: "C:\\Windows\\System32", USERPROFILE: trust.userProfile, TEMP: cwd, TMP: cwd },
    },
  }]);
  assert.deepEqual(state.created, ["", "\\objects", "\\refs", "\\HEAD"].map(s => cwd + "\\.git" + s));
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-A | Claude 상태 확인 대역은 작업 본문을 받지 않고 Git 파일을 만들지 않는다", async t => {
  const { state, child } = sandbox(t);
  state.start = () => { child.emit("close", 1); };
  const auth: Command = {
    provider: "claude", purpose: "auth", executable: trust.executables.claude,
    args: ["auth", "status"], input: "",
  };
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
  await run(undefined, { ...command, args: ["exec", "--json"] });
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

test("T02-A | 합산 출력 초과 시 Windows 대역에서 트리 종료와 폴더 회수 후 원래 사유를 반환한다", async t => {
  const { state, child } = sandbox(t);
  state.start = () => {
    child.stderr.write("1234");
    child.stdout.write("5678");
  };
  await assert.rejects(execute(windowsDriver(trust), command, new AbortController().signal,
    { bytes: 7, timeoutMs: 1000 }), { code: "overflow" });
  assert.equal(state.calls[1]?.file, taskkill);
  assert.deepEqual(state.removed, [cwd]);
});

test("T02-A | 통신 오류에서 진단 원문을 제외하고 정리를 확인한다", async t => {
  const { state, child } = sandbox(t);
  state.start = () => { child.stdin.emit("error", new Error("비공개 합성 진단")); };
  await assert.rejects(windowsDriver(trust).run(command, new AbortController().signal, () => {}),
    { code: "process", message: "실행기를 시작하거나 통신할 수 없습니다." });
  assert.equal(state.calls[1]?.file, taskkill);
  assert.deepEqual(state.removed, [cwd]);
});
