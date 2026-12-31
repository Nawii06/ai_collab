import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { app, dialog, Menu } from "electron";
import { createWindow } from "./window.ts";
import { SqliteStore } from "../storage/sqlite.ts";

app.enableSandbox();
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("dns-prefetch-disable");

// 설치본의 작업 DB와 브라우저 자료는 개발 앱 및 설치 경로와 수명이 다르다.
function localData() {
  const base = process.env.LOCALAPPDATA;
  if (!base || !/^[a-z]:\\/i.test(base) || resolve(base) !== base ||
      realpathSync.native(base).toLowerCase() !== base.toLowerCase()) throw new Error("로컬 저장소를 확인하세요.");
  let dir = base;
  for (const part of ["AI-Collab-Local", "user-data"]) {
    dir = join(dir, part);
    if (!lstatSync(dir, { throwIfNoEntry: false })) mkdirSync(dir);
    const entry = lstatSync(dir);
    if (!entry.isDirectory() || entry.isSymbolicLink() || realpathSync.native(dir).toLowerCase() !== dir.toLowerCase()) {
      throw new Error("안전한 저장소를 확인하세요.");
    }
  }
  return dir;
}

async function start() {
  if (app.isPackaged && (process.argv.length !== 1 ||
      Object.hasOwn(process.env, "AI_COLLAB_MODE") || Object.hasOwn(process.env, "AI_COLLAB_LIVE"))) {
    app.exit(1);
    return;
  }
  for (const key of ["remote-debugging-port", "remote-debugging-pipe", "remote-allow-origins", "no-sandbox"]) {
    if (app.commandLine.hasSwitch(key)) {
      app.exit(1);
      return;
    }
  }
  // 개발 창의 기동만 점검한다. 렌더러와 preload의 동작은 별도 화면 시험에서 검증한다.
  if (!app.isPackaged && process.argv.includes("--local-smoke")) {
    await app.whenReady();
    Menu.setApplicationMenu(null);
    const window = createWindow(new SqliteStore(":memory:"), () => { throw new Error("복사 금지"); });
    const deadline = setTimeout(() => app.exit(1), 15000);
    window.once("ready-to-show", () => {
      clearTimeout(deadline);
      console.log("개발 창 · 메모리 DB · 로컬 화면 기동 확인");
      app.exit(0);
    });
    return;
  }
  const userData = app.isPackaged ? localData() : join(app.getPath("appData"), "AI-Collab");
  if (!app.isPackaged) mkdirSync(userData, { recursive: true });
  app.setPath("userData", userData);
  app.setPath("sessionData", userData);
  app.setPath("crashDumps", join(userData, "crashes"));
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  await app.whenReady();
  Menu.setApplicationMenu(null);
  const window = createWindow();
  app.on("second-instance", () => {
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
}
start().catch(() => {
  dialog.showErrorBox("AI 협업실", "모의 작업을 열지 못했습니다. 앱을 닫고 작업 DB의 버전과 쓰기 권한을 확인하세요. 기존 파일은 삭제하지 마세요.");
  app.exit(1);
});
app.on("window-all-closed", () => app.quit());
