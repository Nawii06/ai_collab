import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, clipboard, session } from "electron";
import { SqliteStore } from "../storage/sqlite.ts";
import { allowResource, commands, dispatchRoom, isRoomPage } from "./ipc.ts";
import { Session } from "./session.ts";
import { ToolDesk } from "./tools.ts";
import { dispatchTool, toolChannels } from "./tool-ipc.ts";
import type { Workspaces } from "../tools/workspace.ts";

const documentPath = join(import.meta.dirname, "../renderer/index.html");
const page = pathToFileURL(documentPath).href;

export function createWindow(store = new SqliteStore(join(app.getPath("userData"), "room.sqlite")),
  writeClipboard: (text: string) => void = text => clipboard.writeText(text), files?: Workspaces): BrowserWindow {
  // 작업은 메인의 SQLite에만 저장하고 브라우저 세션은 분리한다.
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
  win.on("page-title-updated", (event, title) => {
    if (!["AI 협업실 · 모의 실행", "AI 협업실 · 사용자 인계"].includes(title)) event.preventDefault();
  });
  const contents = win.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", event => event.preventDefault());
  contents.on("will-frame-navigate", event => event.preventDefault());
  contents.on("will-redirect", event => event.preventDefault());
  contents.on("will-attach-webview", event => event.preventDefault());

  const room = new Session(snapshot => {
    tools.reset();
    if (isRoomPage(contents, page)) contents.mainFrame.send("room:event", snapshot);
  }, 700, store, writeClipboard);
  const tools = new ToolDesk(store, () => room.snapshot(), files);
  contents.on("did-start-navigation", () => tools.reset());
  const ipc = contents.ipc;
  const channels = [...commands, ...toolChannels];
  for (const channel of channels) {
    ipc.handle(channel, (source, ...args) => {
      try {
        if (toolChannels.includes(channel)) return dispatchTool(contents, page, tools, source, channel, args);
        return dispatchRoom(contents, page, room, source, channel, args);
      } catch {
        // Electron의 기본 오류 출력에 로컬 경로나 호출 스택을 남기지 않는다.
        return null;
      }
    });
  }
  contents.once("destroyed", () => {
    for (const channel of channels) ipc.removeHandler(channel);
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
