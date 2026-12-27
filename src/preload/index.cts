import type { RoomBridge, Snapshot } from "../core/room.ts";

// 샌드박스 preload는 Electron 외의 런타임 모듈을 불러오지 않는다.
const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

if (window === window.top) {
  const subscriptions = new Set<() => void>();
  async function invoke(channel: string, ...args: unknown[]): Promise<Snapshot> {
    const response: Snapshot | null = await ipcRenderer.invoke(channel, ...args);
    if (!response) throw new Error("허용되지 않은 요청이거나 작업 상태가 변경됐습니다.");
    return response;
  }
  const room: RoomBridge = {
    createTask: input => invoke("room:createTask", input),
    pauseTask: ref => invoke("room:pauseTask", ref),
    resumeTask: ref => invoke("room:resumeTask", ref),
    cancelTask: ref => invoke("room:cancelTask", ref),
    retryTask: ref => invoke("room:retryTask", ref),
    resolveApproval: input => invoke("room:resolveApproval", input),
    choose: input => invoke("room:choose", input),
    changeFormat: input => invoke("room:changeFormat", input),
    selectProject: projectId => invoke("room:selectProject", projectId),
    getSnapshot: () => invoke("room:getSnapshot"),
    onEvent(listener) {
      if (typeof listener !== "function") throw new TypeError("화면 갱신 함수를 지정하세요.");
      const receive = (_event: Electron.IpcRendererEvent, snapshot: Snapshot) => listener(snapshot);
      const unsubscribe = () => {
        ipcRenderer.off("room:event", receive);
        subscriptions.delete(unsubscribe);
      };
      ipcRenderer.on("room:event", receive);
      subscriptions.add(unsubscribe);
      return unsubscribe;
    },
  };
  window.addEventListener("pagehide", () => {
    for (const unsubscribe of subscriptions) unsubscribe();
  }, { once: true });
  contextBridge.exposeInMainWorld("room", room);
}
