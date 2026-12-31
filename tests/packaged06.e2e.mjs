// 별도 빌드의 시험용 Electron에서 패키지와 동일한 모듈을 검증한다. 이 진입점은 설치본에 넣지 않는다.
import assert from "node:assert/strict";
import child from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app } from "electron";
import { runFlows } from "./flows.e2e.mjs";
import { runCollaboration } from "./collaboration.e2e.mjs";
import { testTools } from "./tools05.e2e.mjs";
import { testHandoff } from "./handoff.e2e.mjs";

const dir = process.argv.at(-1);
assert.ok(/^ai-collab-06-[a-z0-9]{6}$/i.test(basename(dir)) && fs.realpathSync(dir) === dir &&
  tmpdir() === join(dir, "임시") && process.env.LOCALAPPDATA === join(dir, "로컬 자료"));
const profile = join(dir, "로컬 자료", "AI-Collab-Local", "user-data");
const dist = join(dir, "패키지 사본", "resources", "app", "dist");
assert.ok(fs.realpathSync(profile) === profile && fs.realpathSync(dist) === dist);
app.setPath("userData", profile);
app.setPath("sessionData", profile);
app.setPath("crashDumps", join(profile, "crashes"));
app.enableSandbox();
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("dns-prefetch-disable");

let stage = "모듈 불러오기";
let denied = 0;
function block() {
  denied++;
  throw new Error("허용하지 않은 외부 동작");
}

// 효과가 있는 경계는 시도부터 중단한다. 자격 경로의 파일 내용이나 호출 인수를 기록하지 않는다.
for (const key of ["exec", "execSync", "execFile", "execFileSync", "spawn", "spawnSync", "fork"]) child[key] = block;
globalThis.fetch = block;
net.Socket.prototype.connect = block;
for (const methods of [fs, fs.promises]) {
  for (const key of ["open", "readFile", "readdir", "stat", "access", "lstat", "openSync", "readFileSync",
    "readdirSync", "statSync", "accessSync", "lstatSync", "existsSync", "createReadStream"]) {
    if (typeof methods[key] !== "function") continue;
    const original = methods[key];
    methods[key] = function (path, ...args) {
      if (/(^|[\\/])(\.codex|\.claude|auth\.json|\.credentials\.json|codex\.exe|claude\.exe)([\\/]|$)/i.test(String(path))) block();
      return original.call(this, path, ...args);
    };
  }
}
syncBuiltinESMExports();

async function run() {
  const { createWindow } = await import(pathToFileURL(join(dist, "main", "window.js")).href);
  const { SqliteStore } = await import(pathToFileURL(join(dist, "storage", "sqlite.js")).href);
  await app.whenReady();
  const copies = [];
  const win = createWindow(new SqliteStore(join(profile, "room.sqlite")), text => copies.push(text));
  const web = win.webContents;
  web.session.webRequest.onBeforeSendHeaders((request, reply) => {
    const local = request.url.startsWith("file:");
    if (!local) denied++;
    reply({ cancel: !local });
  });
  await once(web, "did-finish-load");
  assert.ok(fileURLToPath(web.getURL()) === join(dist, "renderer", "index.html"));
  win.show();
  win.focus();
  web.focus();
  const read = fn => web.executeJavaScript("(" + fn + ")()");
  const wait = async predicate => {
    for (let i = 0; i < 150; i++) {
      if (await read(predicate)) return;
      await delay(40);
    }
    assert.fail("화면 준비 시간 초과");
  };
  stage = "모의 초기 배치";
  win.setContentSize(1240, 760);
  await wait(() => {
    const rect = key => document.querySelector("[data-panel=" + key + "]")?.getBoundingClientRect();
    const [left, mid, top, bottom] = ["request", "coordination", "codex", "claude"].map(rect);
    return left && mid && top && bottom && left.right < mid.left && mid.right < top.left &&
      left.height === mid.height && top.left === bottom.left && top.bottom < bottom.top &&
      document.title.includes("모의 실행") && document.querySelector("#mode")?.value === "mock" &&
      document.querySelector("#mode option[value=live]")?.disabled &&
      document.querySelector("[data-testid=run]")?.disabled === false;
  });
  stage = "실연동 IPC 거부";
  const rejectLive = async () => {
    assert.ok(await read(async () => {
      const request = { requestId: crypto.randomUUID(), request: "합성 검산", assignment: "auto", writer: "codex",
        workflow: "cross", projectId: "project-a", subject: "budget", scenario: "normal", mode: "live" };
      const before = await window.room.getSnapshot();
      try { await window.room.createTask(request); return false; }
      catch { return JSON.stringify(await window.room.getSnapshot()) === JSON.stringify(before); }
    }));
  };
  await rejectLive();
  stage = "모의 검토와 취소";
  const noCapture = async () => {};
  await runFlows(win, noCapture, runCollaboration);
  assert.equal(denied, 0);
  console.log("T06 QA · 패키지 모듈 3열 4창, 모의 9명 18,000,000원, 선택 재시도, 권한 거절, IPC 잠금");
  stage = "네이티브 파일 권한";
  const reloaded = once(web, "did-finish-load");
  web.reload();
  await reloaded;
  await wait(() => !!document.querySelector("[data-testid=outcome]"));
  await testTools(win);
  stage = "합성 인계";
  await testHandoff(win, copies, noCapture);
  await rejectLive();
  assert.equal(denied, 0);
  assert.equal(copies.length, 2);
  const db = new DatabaseSync(join(profile, "room.sqlite"), { readOnly: true });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM copy_orders WHERE state='saved'").get().n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM task_ledger WHERE mode='handoff' AND status='completed'").get().n, 2);
  const sqlite = db.prepare("SELECT sqlite_version() AS version").get().version;
  db.close();
  console.log("T06 QA · 시험용 Electron " + process.versions.electron + " ABI " + process.versions.modules +
    " SQLite " + sqlite + " Koffi 사본 2건, 인계 완료 2건");
  console.log("T06 QA · 모의 및 인계 중 렌더러 외부 요청, Node 연결, 자식 실행, 지정 인증 경로 접근 각 0건");
  win.destroy();
}

run().then(() => app.exit(0), () => {
  console.log("T06 QA · 실패 위치 " + stage);
  app.exit(1);
});
