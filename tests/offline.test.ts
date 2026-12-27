import assert from "node:assert/strict";
import childProcess from "node:child_process";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import { test } from "node:test";
import tls from "node:tls";

test("T01-A | CLI와 계정이 없어도 프로세스 실행과 외부 요청 없이 모의 협업을 마친다", async (t) => {
  const denyProcess = t.mock.fn(() => assert.fail("모의 실행 중 자식 프로세스 호출"));
  const denyNetwork = t.mock.fn(() => assert.fail("모의 실행 중 외부 요청"));
  try {
    t.mock.property(process, "env", { PATH: "" });
    for (const method of [
      "spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork",
    ] as const) {
      t.mock.method(childProcess, method, denyProcess);
    }
    t.mock.method(globalThis, "fetch", denyNetwork);
    for (const method of ["get", "request"] as const) {
      t.mock.method(http, method, denyNetwork);
      t.mock.method(https, method, denyNetwork);
    }
    t.mock.method(net.Socket.prototype, "connect", denyNetwork);
    t.mock.method(tls, "connect", denyNetwork);
    syncBuiltinESMExports();

    const { runDemo } = await import("../src/demo.ts");
    const { task, status, events } = await runDemo();
    assert.equal(denyProcess.mock.callCount(), 0);
    assert.equal(denyNetwork.mock.callCount(), 0);
    assert.equal(task.mode, "mock");
    assert.equal(status, "completed");
    assert.ok(events.some((event) => event.source === "codex"));
    assert.ok(events.some((event) => event.source === "claude"));
  } finally {
    t.mock.reset();
    syncBuiltinESMExports();
  }
});
