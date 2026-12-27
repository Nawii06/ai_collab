import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BrowserWindow, session } from "electron";
import { allowResource, commands, dispatchRoom, isRoomPage } from "./ipc.ts";
import { Session } from "./session.ts";

const documentPath = join(import.meta.dirname, "../renderer/index.html");
const page = pathToFileURL(documentPath).href;

export function createWindow(): BrowserWindow {
  // 창마다 지속 저장하지 않는 독립 세션을 사용한다.
  const isolated = session.fromPartition("room-" + randomUUID(), { cache: false });
  isolated.setPermissionCheckHandler(() => false);
  isolated.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  isolated.setDevicePermissionHandler(() => false);
  isolated.setDisplayMediaRequestHandler((_request, reply) => reply(null));
  isolated.on("will-download", event => event.preventDefault());
  isolated.webRequest.onBeforeRequest((request, reply) => {
    reply({ cancel: !allowResource(page, request) });
  });

  const win = new BrowserWindow({
    title: "AI 협업실 · 모의 실행",
    width: 1440,
    height: 940,
    minWidth: 460,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      session: isolated,
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
      webSecurity: true,
      devTools: false,
      spellcheck: false,
      disableDialogs: true,
      navigateOnDragDrop: false,
    },
  });
  win.setMenu(null);
  win.on("page-title-updated", event => event.preventDefault());
  const contents = win.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", event => event.preventDefault());
  contents.on("will-frame-navigate", event => event.preventDefault());
  contents.on("will-redirect", event => event.preventDefault());
  contents.on("will-attach-webview", event => event.preventDefault());

  const room = new Session(snapshot => {
    if (isRoomPage(contents, page)) contents.mainFrame.send("room:event", snapshot);
  });
  const ipc = contents.ipc;
  for (const channel of commands) {
    ipc.handle(channel, (source, ...args) => {
      try {
        return dispatchRoom(contents, page, room, source, channel, args);
      } catch {
        // Electron의 기본 오류 출력에 로컬 경로나 호출 스택을 남기지 않는다.
        return null;
      }
    });
  }
  contents.once("destroyed", () => {
    for (const channel of commands) ipc.removeHandler(channel);
    room.dispose();
  });

  win.once("ready-to-show", () => win.show());
  void win.loadFile(documentPath).catch(() => {
    if (!win.isDestroyed()) {
      console.error("업무 화면을 열지 못했습니다. 앱을 다시 빌드하세요.");
      win.destroy();
    }
  });
  return win;
}
