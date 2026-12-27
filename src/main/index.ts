import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { app, dialog, Menu } from "electron";
import { createWindow } from "./window.ts";

app.enableSandbox();
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("dns-prefetch-disable");

async function start() {
  const userData = join(app.getPath("appData"), "AI-Collab");
  mkdirSync(userData, { recursive: true });
  app.setPath("userData", userData);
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
