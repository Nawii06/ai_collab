import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { app } from "electron";
import { createWindow } from "../dist/main/window.js";
import { SqliteStore } from "../dist/storage/sqlite.js";

const [dir, phase] = process.argv.slice(-2);
assert.equal(dirname(realpathSync(dir)), realpathSync(tmpdir()));
assert.match(basename(dir), /^ai-collab-restart-[a-z0-9]{6}$/i);
app.setPath("userData", dir);
app.setPath("sessionData", dir);
app.enableSandbox();
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("dns-prefetch-disable");
const fixture = join(dir, "checkpoint.json");
const saved = () => JSON.parse(readFileSync(fixture, "utf8"));
const ref = work => ({ taskId: work.taskId, attemptId: work.attemptId });

function interrupt(data) {
  writeFileSync(fixture, JSON.stringify(data));
  process.stdout.write("READY_TO_INTERRUPT:" + phase + "\n");
  // 부모가 종료하기 전에 다음 단계가 진행되면 시험 자체가 실패해야 한다.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
  throw new Error("비정상 종료 시험 시간 초과");
}

function migration(work) {
  const legacy = join(dir, "old.sqlite");
  const db = new DatabaseSync(legacy);
  db.exec("CREATE TABLE tasks(task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL, snapshot TEXT NOT NULL, UNIQUE(project_id, request_id)) STRICT; PRAGMA user_version = 1");
  db.prepare("INSERT INTO tasks VALUES(?,?,?,?)").run(work.taskId, work.task.projectId, work.requestId, JSON.stringify(work));
  db.close();
  const migrated = new SqliteStore(legacy);
  assert.deepEqual(migrated.latest("project-a"), work);
  migrated.close();
  const backups = readdirSync(dir).filter(file => file.startsWith("old.sqlite.v1-"));
  assert.equal(backups.length, 1);
  const backup = new DatabaseSync(join(dir, backups[0]), { readOnly: true });
  assert.equal(backup.prepare("PRAGMA user_version").get().user_version, 1);
  assert.deepEqual(JSON.parse(backup.prepare("SELECT snapshot FROM tasks").get().snapshot), work);
  backup.close();
}

async function check() {
  await app.whenReady();
  const win = createWindow();
  const web = win.webContents;
  await once(web, "did-finish-load");
  const read = (fn, ...args) => web.executeJavaScript("(" + fn + ")(..." + JSON.stringify(args) + ")");
  const state = () => read(() => window.room.getSnapshot());
  const run = (projectId, scenario) => read(input => window.room.createTask(input), {
    requestId: randomUUID(), request: projectId === "project-a" ? "합성 예산 검산" : "별도 승인 연습",
    projectId, assignment: "auto", writer: "codex", workflow: "review", subject: "budget", scenario,
  });
  const wait = async predicate => {
    for (let index = 0; index < 200; index++) {
      const snapshot = await state();
      if (predicate(snapshot)) return snapshot;
      await delay(30);
    }
    throw new Error("모의 작업 상태 대기 시간 초과");
  };
  if (phase === "running") {
    assert.equal((await state()).current, null);
    await run("project-a", "normal");
    const { current } = await wait(s => s.current.turns.length === 2);
    assert.equal(current.calls, 2);
    assert.equal(current.status, "running");
    interrupt({ started: current });
  }
  const checkpoint = saved();
  const first = await state();
  assert.equal(first.current.status, "paused");
  assert.equal(first.history.length, 1);
  await delay(1000);
  assert.deepEqual(await state(), first, "복구된 작업을 자동으로 실행하면 안 됩니다.");
  assert.ok(await read(() => document.querySelector("[data-testid=recovery]")?.checkVisibility()));
  if (phase === "approval") {
    const { started } = checkpoint;
    assert.equal(first.projectId, "project-a");
    assert.equal(first.current.calls, 2);
    assert.deepEqual(first.current.turns, started.turns);
    assert.notEqual(first.current.attemptId, started.attemptId);
    await read(() => document.querySelector("[data-testid=pause]").click());
    const { current } = await wait(s => s.current.status === "completed");
    assert.equal(current.calls, 4, "종료 전 응답을 중복 실행했습니다.");
    assert.equal(current.rounds, 1);
    assert.equal(current.result.amount, 18_000_000);
    assert.deepEqual(current.turns.slice(0, 2), started.turns);
    assert.equal(current.events.length, new Set(current.events.map(event => event.eventId)).size);
    assert.deepEqual(current.events.map(e => e.seq), current.events.map((_, i) => i + 1));
    const empty = await read(() => window.room.selectProject("project-b"));
    assert.equal(empty.current, null);
    assert.deepEqual(empty.history, []);
    const pending = (await run("project-b", "approval")).current;
    assert.equal(pending.status, "waiting_approval");
    interrupt({ completed: current, pending });
  }
  assert.equal(phase, "verify");
  assert.equal(first.projectId, "project-b");
  assert.equal(first.current.pending, "share");
  assert.notEqual(first.current.attemptId, checkpoint.pending.attemptId);
  assert.ok(!JSON.stringify(first).includes(checkpoint.completed.taskId));
  const ready = await read(value => window.room.resumeTask(value), ref(first.current));
  assert.equal(ready.current.status, "waiting_approval");
  assert.ok(await read(async old => {
    try { await window.room.resolveApproval(old); return false; } catch { return true; }
  }, { ...ref(checkpoint.pending), approved: true }));
  assert.equal((await state()).current.calls, 0);
  const declined = await read(value => window.room.resolveApproval(value), { ...ref(ready.current), approved: false });
  assert.equal(declined.current.status, "cancelled");
  assert.equal(declined.current.calls, 0);
  const restored = await read(() => window.room.selectProject("project-a"));
  assert.deepEqual(restored.current, checkpoint.completed);
  assert.deepEqual(restored.history, [checkpoint.completed]);
  assert.ok(!JSON.stringify(restored).includes(checkpoint.pending.taskId));
  migration(restored.current);
  const db = new DatabaseSync(join(dir, "room.sqlite"), { readOnly: true });
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM tasks").get().n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM events").get().n,
    restored.current.events.length + declined.current.events.length);
  console.log("T04-C PASS · Electron", process.versions.electron, "SQLite", db.prepare("SELECT sqlite_version() v").get().v,
    "· 종료 2회, 자동 재전송 0건, 검토 2→4건, 이전 승인 거부, 프로젝트 격리, 이관 사본 검증");
  db.close();
  win.destroy();
}

check().then(() => app.exit(0), error => {
  console.error(error.message, error.stack?.split("\n")[1]);
  app.exit(1);
});
