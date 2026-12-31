import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import net from "node:net";
import { test } from "node:test";
import tls from "node:tls";

test("T01-A · T02-B · D01 | CLI와 계정 없이 모의 협업·합성 인계·잠금 진단을 마친다", async (t) => {
  const denyProcess = t.mock.fn(() => assert.fail("모의 실행 중 자식 프로세스 호출"));
  const denyNetwork = t.mock.fn(() => assert.fail("모의 실행 중 외부 요청"));
  const denyAccount = t.mock.fn(() => assert.fail("계정·프로필 모듈 진입"));
  const denyModel = t.mock.fn(() => assert.fail("실행기 모듈 진입"));
  const denyConnector = t.mock.fn(() => assert.fail("외부 연결 모듈 진입"));
  const denyClipboard = t.mock.fn(() => assert.fail("클립보드 모듈 진입"));
  const denyWrite = t.mock.fn(() => assert.fail("로컬 파일 변경"));
  // 실제 동작보다 앞선 모듈 해석부터 거절한다. 시험 자체의 대역과 분리해 새 진입점으로 읽는다.
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (/\/(account|subscription|preferences|trial-host|readiness)\.[jt]s(?:$|[?#])/.test(specifier)) denyAccount();
      if (/\/(windows|cli|trial|process)\.[jt]s(?:$|[?#])/.test(specifier)) denyModel();
      if (/(?:^|\/)(?:tools|connectors?)(?:[./]|$)/.test(specifier)) denyConnector();
      if (/electron|clipboard/i.test(specifier)) denyClipboard();
      return nextResolve(specifier, context);
    },
  });
  try {
    t.mock.property(process, "env", { PATH: "", AI_COLLAB_MODE: "live", CI: "true" });
    for (const method of [
      "spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork",
    ] as const) {
      t.mock.method(childProcess, method, denyProcess);
    }
    t.mock.method(globalThis, "fetch", denyNetwork);
    for (const method of ["writeFile", "appendFile", "mkdir", "rename", "unlink", "rm", "copyFile"] as const) {
      t.mock.method(fs, method, denyWrite);
      t.mock.method(fs.promises, method, denyWrite);
      t.mock.method(fs, `${method}Sync` as const, denyWrite);
    }
    t.mock.method(fs, "createWriteStream", denyWrite);
    for (const method of ["get", "request"] as const) {
      t.mock.method(http, method, denyNetwork);
      t.mock.method(https, method, denyNetwork);
    }
    t.mock.method(net.Socket.prototype, "connect", denyNetwork);
    t.mock.method(tls, "connect", denyNetwork);
    syncBuiltinESMExports();

    const entry = (file: string) => new URL("../src/" + file + ".ts?offline", import.meta.url).href;
    const { runDemo }: typeof import("../src/demo.ts") = await import(entry("demo"));
    const { checkLive }: typeof import("../src/check-live.ts") = await import(entry("check-live"));
    const { demoHandoff }: typeof import("../src/handoff-demo.ts") = await import(entry("handoff-demo"));
    assert.match(demoHandoff(), /발행 2건 · 사용자 입력 2건/);
    const requests = [ ["--live"], ["--check-host"], ["--live", "--yes"], ["--force"], ["--blocked"] ];
    assert.equal(checkLive([]).exitCode, 0);
    for (const args of requests) assert.equal(checkLive(args).exitCode, 1);
    const { task, status, events } = await runDemo();
    const counts = [denyProcess, denyAccount, denyModel, denyNetwork, denyConnector, denyClipboard, denyWrite]
      .map(fn => fn.mock.callCount());
    assert.deepEqual(counts, [0, 0, 0, 0, 0, 0, 0]);
    t.diagnostic(`잠금 거부 ${requests.length}건 · AI 프로세스/인증/모델/외부 요청/연결/클립보드/파일 변경 ${counts.join("/")}`);
    assert.equal(task.mode, "mock");
    assert.equal(status, "completed");
    assert.ok(events.some((event) => event.source === "codex"));
    assert.ok(events.some((event) => event.source === "claude"));
  } finally {
    hooks.deregister();
    t.mock.reset();
    syncBuiltinESMExports();
  }
});
