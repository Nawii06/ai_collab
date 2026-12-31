// T06-B의 깨끗한 별도 Windows 설치·제거와 구분하는 로컬 패키지 시험이다.
// 설치 위치·기존 DB에 접근하지 않고 한글과 공백이 포함된 일회성 경로만 쓴다.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import koffi from "koffi";
import { checkCopy } from "../scripts/release/common.mjs";

checkCopy();
const project = dirname(import.meta.dirname);
const stage = join(project, "build", "stage");
const home = realpathSync(tmpdir());
const inventory = join(project, "build", "inventory.tsv");
const fingerprint = path => createHash("sha256").update(readFileSync(path)).digest("hex");

function filesIn(root) {
  const files = [];
  function visit(folder, prefix) {
    assert.ok(realpathSync(folder) === folder && lstatSync(folder).isDirectory());
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      const stat = lstatSync(path);
      if (stat.isDirectory()) visit(path, prefix + name + "/");
      else {
        assert.ok(stat.isFile() && stat.nlink === 1 && stat.size > 0);
        files.push(fingerprint(path) + "\t" + stat.size + "\t" + prefix + name);
      }
    }
  }
  visit(root, "");
  return files.sort().join("\n");
}

function duplicate(target) {
  assert.ok(isAbsolute(process.argv[2] ?? stage) && resolve(process.argv[2] ?? stage) === stage);
  assert.ok(lstatSync(inventory).isFile() && realpathSync(inventory) === inventory);
  const list = readFileSync(inventory, "utf8").trimEnd().split(/\r?\n/).sort();
  const expected = list.join("\n");
  // 경로는 별도 목록을 신뢰해서 쓰지 않고 실제 열거한 원본과 전체 목록이 같을 때만 사용한다.
  assert.ok(filesIn(stage) === expected);
  for (const line of list) {
    const [hash, size, relative, extra] = line.split("\t");
    assert.ok(!extra && /^[0-9a-f]{64}$/.test(hash) && Number(size) > 0 &&
      !/[\\:]/.test(relative) && relative.split("/").every(s => s && s !== "." && s !== ".."));
    const to = join(target, relative);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(stage, relative), to, constants.COPYFILE_EXCL);
  }
  assert.ok(filesIn(target) === expected);
  return expected;
}

// 시험 프로세스 소유의 창 제목만 읽고 종료도 그 창에 한정한다.
const ui = koffi.load("user32.dll");
const top = ui.func("uintptr_t __stdcall GetTopWindow(uintptr_t parent)");
const next = ui.func("uintptr_t __stdcall GetWindow(uintptr_t window, uint32_t command)");
const owner = ui.func("uint32_t __stdcall GetWindowThreadProcessId(uintptr_t window, void *pid)");
const shown = ui.func("int __stdcall IsWindowVisible(uintptr_t window)");
const title = ui.func("int __stdcall GetWindowTextW(uintptr_t window, void *text, int size)");
const post = ui.func("int __stdcall PostMessageW(uintptr_t window, uint32_t msg, uintptr_t wp, intptr_t lp)");

function locate(pid, label) {
  const id = Buffer.alloc(4);
  const buffer = Buffer.alloc(256);
  let count = 0;
  for (let win = top(0); win && ++count <= 4096; win = next(win, 2)) {
    if (!owner(win, id) || id.readUInt32LE() !== pid || !shown(win)) continue;
    const n = title(win, buffer, buffer.length / 2);
    if (n > 0 && buffer.toString("utf16le", 0, 2 * n) === "AI 협업실 · " + label) return win;
  }
}

let step = "격리 작업 영역";
async function test(dir) {
  const runtime = join(dir, "패키지 사본");
  const env = {
    SystemRoot: process.env.SystemRoot, SystemDrive: process.env.SystemDrive, WINDIR: process.env.WINDIR,
    APPDATA: join(dir, "로밍"), LOCALAPPDATA: join(dir, "로컬 자료"), USERPROFILE: join(dir, "시험 사용자"),
    TEMP: join(dir, "임시"), TMP: join(dir, "임시"),
  };
  for (const path of [env.APPDATA, env.LOCALAPPDATA, env.USERPROFILE, env.TEMP]) mkdirSync(path);
  const data = join(env.LOCALAPPDATA, "AI-Collab-Local", "user-data");
  const dbPath = join(data, "room.sqlite");
  const program = join(runtime, "AI-Collab.exe");
  const stats = () => {
    assert.ok(realpathSync(dbPath) === dbPath && lstatSync(dbPath).isFile());
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
      assert.equal(db.prepare("PRAGMA user_version").get().user_version, 4);
      assert.equal(db.prepare("SELECT COUNT(*) n FROM task_ledger WHERE mode NOT IN ('mock','handoff')").get().n, 0);
      return ["tasks", "events", "attempts", "copy_events"].map(name =>
        db.prepare("SELECT COUNT(*) n FROM " + name).get().n);
    } finally { db.close(); }
  };
  function start(exe, args, vars, timeout) {
    const child = spawn(exe, args, { env: vars, shell: false, cwd: dir, stdio: ["ignore", "pipe", "ignore"] });
    // 자식 원문·로컬 경로를 기록하지 않는다. 고정된 시험 상태만 중계한다.
    child.stdout.setEncoding("utf8");
    let partial = "";
    child.stdout.on("data", chunk => {
      const lines = (partial + chunk).split(/\r?\n/);
      partial = lines.pop().slice(-180);
      for (const line of lines) if (/^T06 QA · [가-힣A-Za-z0-9 ·.,%/()-]{1,150}$/.test(line)) console.log(line);
    });
    const timer = setTimeout(() => child.kill(), timeout);
    const done = once(child, "close").then(([code]) => code, () => -1).finally(() => clearTimeout(timer));
    return { child, done };
  }
  async function open(label, second = false) {
    const { child, done } = start(program, [], env, 30_000);
    try {
      for (let i = 0; i < 180 && child.exitCode === null; i++) {
        if (existsSync(dbPath) && locate(child.pid, label)) break;
        await delay(80);
      }
      assert.ok(existsSync(dbPath) && locate(child.pid, label));
      if (second) {
        step = "동일 사용자 데이터 중복 실행";
        assert.equal(await start(program, [], env, 10_000).done, 0);
        assert.equal(child.exitCode, null);
      }
      await delay(400);
      const win = locate(child.pid, label);
      const id = Buffer.alloc(4);
      assert.ok(child.exitCode === null && win && owner(win, id) && id.readUInt32LE() === child.pid);
      assert.ok(post(win, 0x10, 0, 0)); // WM_CLOSE
      assert.equal(await done, 0);
    } finally {
      if (child.exitCode === null) child.kill();
      await done;
    }
  }
  step = "준비된 파일 목록과 임시 사본 대조";
  const expected = duplicate(runtime);
  step = "실행 인수 차단";
  assert.equal(await start(program, ["--live"], env, 12_000).done, 1);
  assert.ok(!existsSync(dbPath));
  step = "실행 환경 차단";
  assert.equal(await start(program, [], { ...env, AI_COLLAB_MODE: "live" }, 12_000).done, 1);
  assert.ok(!existsSync(dbPath));
  step = "빈 사용자 환경의 첫 모의 창";
  await open("모의 실행", true);
  assert.deepEqual(stats(), [0, 0, 0, 0]);
  console.log("T06 QA · 임시 EXE 모의 창, 실행 인수 및 환경 거부, 중복 실행 차단, 빈 SQLite v4");
  step = "합성 프로필과 이전 통과 기록";
  const settings = join(data, "profile.json");
  const history = join(data, "previous-result.json");
  writeFileSync(settings, JSON.stringify({ mode: "live", approved: true }), { flag: "wx" });
  writeFileSync(history, JSON.stringify({ "T02-L": "PASS", "T04-L": "PASS" }), { flag: "wx" });
  const preserved = [settings, history].map(fingerprint);
  await open("모의 실행");
  assert.deepEqual(stats(), [0, 0, 0, 0]);
  console.log("T06 QA · 합성 프로필과 과거 통과 기록 주입 후에도 모의 창, 신규 작업 및 시도 0건");
  step = "패키지 모듈과 별도 시험용 Electron";
  const qa = start(join(project, "node_modules", "electron", "dist", "electron.exe"),
    [join(import.meta.dirname, "packaged06.e2e.mjs"), dir], env, 100_000);
  assert.equal(await qa.done, 0);
  const counts = stats();
  assert.ok(counts.every(n => n > 0));
  step = "임시 EXE 합성 인계 재시작";
  await open("사용자 인계");
  assert.deepEqual(stats(), counts);
  assert.deepEqual([settings, history].map(fingerprint), preserved);
  assert.ok(!existsSync(join(env.APPDATA, "AI-Collab", "room.sqlite")));
  step = "시험 후 파일 목록";
  assert.ok(filesIn(runtime) === expected);
  console.log("T06 QA · 임시 EXE 재시작, 합성 인계 이력 및 시도 보존, 자동 재발행 0건, 패키지 바이트 일치");
}

const dir = mkdtempSync(join(home, "ai-collab-06-"));
const original = lstatSync(dir, { bigint: true });
try {
  assert.equal(process.platform, "win32");
  assert.equal(process.arch, "x64");
  await test(dir);
} catch {
  console.error("T06 QA 실패 · " + step);
  process.exitCode = 1;
} finally {
  const current = lstatSync(dir, { bigint: true });
  assert.ok(realpathSync(dir) === dir && dirname(dir) === home && /^ai-collab-06-[a-z0-9]{6}$/i.test(basename(dir)) &&
    current.isDirectory() && !current.isSymbolicLink() && current.dev === original.dev && current.ino === original.ino);
  rmSync(dir, { recursive: true, maxRetries: 10, retryDelay: 200 });
}
