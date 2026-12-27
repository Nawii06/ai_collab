import { app, Menu } from "electron";
import { createWindow } from "./window.ts";

app.enableSandbox();
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("dns-prefetch-disable");

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
}).catch(() => {
  console.error("AI 협업실의 모의 실행 창을 열지 못했습니다.");
  app.exit(1);
});
app.on("window-all-closed", () => app.quit());
