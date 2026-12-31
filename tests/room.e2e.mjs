// 개발 전용 Electron 진입점. 실제 한글 입력기와 Windows의 시스템 배율은 별도 확인한다.
import assert from "node:assert/strict";
import { once } from "node:events";
import { lstatSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { lstat, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { app } from "electron";
import { createWindow } from "../dist/main/window.js";
import { SqliteStore } from "../dist/storage/sqlite.js";
import { TemporaryFiles } from "../dist/tools/workspace.js";
import { runFlows } from "./flows.e2e.mjs";
import { testLayout03 } from "./layout03.e2e.mjs";
import { testHandoff } from "./handoff.e2e.mjs";
import { runCollaboration } from "./collaboration.e2e.mjs";
import { testTools } from "./tools05.e2e.mjs";

app.enableSandbox();
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("dns-prefetch-disable");

let stage = "모의 창 시작";
let finished = false;
let cleanupTools;
function toolWorkspace() {
  const root = realpathSync(tmpdir());
  const dir = mkdtempSync(join(root, "ai-collab-ui-"));
  const original = lstatSync(dir, { bigint: true });
  cleanupTools = () => {
    const target = realpathSync(dir);
    const current = lstatSync(dir, { bigint: true });
    assert.ok(target === dir && dirname(target) === root && /^ai-collab-ui-[a-z0-9]{6}$/i.test(basename(target)) &&
      current.isDirectory() && !current.isSymbolicLink() && current.dev === original.dev && current.ino === original.ino);
    rmSync(target, { recursive: true, maxRetries: 8, retryDelay: 200 });
  };
  return new TemporaryFiles(dir);
}
const deadline = setTimeout(() => finish(new Error("전체 시험 시간 초과")), 85_000);
function finish(error) {
  if (finished) return;
  finished = true;
  clearTimeout(deadline);
  if (error) console.error("화면 시험 실패 ·", stage, error.message);
  try {
    cleanupTools?.();
  } catch {
    console.error("화면 시험의 합성 임시 폴더 정리 실패");
    return app.exit(1);
  }
  app.exit(error ? 1 : 0);
}

async function capture(contents, name) {
  if (!process.argv.includes("--capture")) return;
  const directory = join(import.meta.dirname, "..", "artifacts");
  await mkdir(directory, { recursive: true });
  assert.ok((await lstat(directory)).isDirectory());
  const file = join(directory, "v12-05-" + name);
  const previous = await lstat(file).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (previous) assert.ok(previous.isFile() && previous.nlink === 1);
  const image = await contents.capturePage();
  assert.ok(!image.isEmpty(), "화면 캡처 실패");
  await writeFile(file, image.toPNG());
}

// 아래 함수들은 이 시험에서 연 로컬 렌더러 안에서만 실행된다.
function boxes() {
  return Object.fromEntries([...document.querySelectorAll("[data-panel]")].map(panel => [
    panel.dataset.panel, panel.getBoundingClientRect().toJSON(),
  ]));
}

function inspect() {
  const visible = el => {
    const r = el.getBoundingClientRect();
    return el.checkVisibility({ visibilityProperty: true }) && r.width > 0 && r.height > 0 &&
      r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
  };
  const approvals = document.querySelector("[data-testid=approvals]");
  const panel = document.querySelector("[data-panel=request]");
  const filename = document.querySelector("[data-testid=filename]");
  const controls = ["run", "stop"].every(name => {
    const button = document.querySelector("[data-testid=" + name + "]");
    button.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (!visible(button)) return false;
    if (button.disabled) return name === "stop";
    button.focus({ preventScroll: true });
    const focused = document.activeElement === button;
    button.blur();
    return focused;
  });
  const range = document.createRange();
  range.selectNodeContents(filename);
  const bounds = filename.getBoundingClientRect();
  const fits = [...range.getClientRects()].every(r => r.left >= bounds.left - 1 &&
    r.right <= bounds.right + 1 && r.bottom <= bounds.bottom + 2);
  return {
    controls,
    filename: filename.checkVisibility() && filename.textContent.trim().length >= 30 && fits &&
      filename.scrollWidth <= filename.clientWidth + 1 && filename.scrollHeight <= filename.clientHeight + 1,
    approval: visible(approvals) && /\d/.test(approvals.textContent),
    width: document.documentElement.scrollWidth <= innerWidth + 1 && panel.scrollWidth <= panel.clientWidth + 1,
  };
}

function key(selector, value) {
  const target = document.querySelector(selector);
  target.focus();
  return document.activeElement === target && !target.dispatchEvent(
    new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true }),
  );
}

async function smoke() {
  await app.whenReady();
  const copies = [];
  let files;
  try { files = toolWorkspace(); }
  catch { throw new Error("도구 시험용 임시 폴더 준비 실패"); }
  const win = createWindow(new SqliteStore(":memory:"), text => copies.push(text), files);
  const web = win.webContents;
  let networkRequests = 0;
  web.session.webRequest.onBeforeSendHeaders((request, reply) => {
    const local = request.url.startsWith("file:");
    if (!local) networkRequests++;
    reply({ cancel: !local });
  });
  const failed = () => finish(new Error("로컬 화면 로드 실패"));
  web.once("did-fail-load", failed);
  web.once("render-process-gone", () => finish(new Error("렌더러 비정상 종료")));
  await once(web, "did-finish-load");
  web.off("did-fail-load", failed);
  win.show();
  win.focus();
  web.focus();
  const read = (fn, ...args) => web.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`);
  async function waitFor(fn, ...args) {
    const end = Date.now() + 4500;
    while (Date.now() < end) {
      if (await read(fn, ...args)) return;
      await delay(40);
    }
    throw new Error("화면 갱신 대기 시간 초과");
  }
  async function layout(width, zoom = 1) {
    win.setContentSize(width, 760);
    web.setZoomFactor(zoom);
    const expected = win.getContentSize()[0] / zoom;
    await waitFor(target => Math.abs(innerWidth - target) <= 2 &&
      document.querySelector(".workspace")?.dataset.narrow === String(innerWidth < 960) &&
      document.querySelector("textarea")?.value.trim() && !!document.querySelector("[data-testid=filename]") &&
      document.querySelector("[data-testid=run]")?.disabled === false, expected);
    await read(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
    assert.ok(Math.abs(web.getZoomFactor() - zoom) < .001);
    const checks = await read(inspect);
    for (const [name, valid] of Object.entries(checks)) assert.ok(valid, name + " 표시 범위");
  }

  stage = "T03-A · 3열 4영역";
  await layout(1240);
  const scale = process.argv.find(arg => arg.startsWith("--scale="));
  const actual = await read(() => devicePixelRatio);
  if (scale) assert.ok(Math.abs(actual - Number(scale.slice(8))) < .01, "앱 배율 확인");
  console.log("T03-A · Windows Electron 기기 배율", actual * 100 + "%");
  const before = await read(boxes);
  const { request, coordination, codex, claude } = before;
  assert.ok(request.width > 0 && request.right < coordination.left && coordination.right < codex.left);
  assert.equal(request.top, coordination.top);
  assert.equal(request.height, coordination.height);
  assert.equal(codex.left, claude.left);
  assert.ok(codex.bottom < claude.top && Math.abs(claude.bottom - request.bottom) <= 1);
  await capture(web, "room-desktop.png");

  stage = "T03-A · 가로 경계 드래그 및 방향키";
  const x = Math.round(codex.left + codex.width / 2);
  const y = Math.round((codex.bottom + claude.top) / 2);
  web.sendInputEvent({ type: "mouseMove", x, y });
  web.sendInputEvent({ type: "mouseDown", button: "left", clickCount: 1, x, y });
  web.sendInputEvent({ type: "mouseMove", x, y: y + 30, modifiers: ["leftbuttondown"] });
  web.sendInputEvent({ type: "mouseUp", button: "left", clickCount: 1, x, y: y + 30 });
  await waitFor(h => document.querySelector("[data-panel=codex]").clientHeight > h + 10, codex.height);
  const moved = await read(boxes);
  assert.equal(moved.request.height, request.height);
  assert.equal(moved.coordination.height, coordination.height);
  assert.ok(moved.claude.height < claude.height);
  const divider = '[role="separator"][aria-orientation="horizontal"]';
  assert.ok(await read(key, divider, "ArrowUp"));
  await waitFor(h => document.querySelector("[data-panel=codex]").clientHeight < h - 5, moved.codex.height);
  assert.ok(await read(key, divider, "Enter"));
  await waitFor(h => Math.abs(document.querySelector("[data-panel=codex]").clientHeight - h) < 1, codex.height);
  const vertical = '[role="separator"][aria-orientation="vertical"]';
  assert.ok(await read(key, vertical, "ArrowRight"));
  await waitFor(w => document.querySelector("[data-panel=request]").clientWidth > w + 5, request.width);
  assert.ok(await read(key, vertical, "Enter"));
  await waitFor(w => Math.abs(document.querySelector("[data-panel=request]").clientWidth - w) < 1, request.width);

  stage = "T03-A · 합성 한글 조합 및 Shift+Enter";
  assert.ok(await read(() => {
    const field = document.querySelector("textarea");
    field.focus();
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "검" }));
    const enter = options => field.dispatchEvent(new KeyboardEvent("keydown",
      { key: "Enter", code: "Enter", bubbles: true, cancelable: true, ...options }));
    enter({ keyCode: 229, isComposing: true });
    field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "검" }));
    enter({ keyCode: 229 });
    return enter({ shiftKey: true, keyCode: 13 });
  }), "Shift+Enter의 기본 줄바꿈이 차단됨");
  assert.ok(await read(async () => (await window.room.getSnapshot()).current === null));
  const original = await read(() => {
    const field = document.querySelector("textarea");
    field.select();
    return field.value;
  });
  const longText = "지급 대상과 취소 인원을 다시 확인해 주세요. ".repeat(50);
  await web.insertText(longText);
  await waitFor(text => document.querySelector("textarea").value === text &&
    document.querySelector(".request-body").scrollWidth <= document.querySelector(".request-body").clientWidth + 1, longText);
  await read(() => document.querySelector("textarea").select());
  await web.insertText(original);
  await waitFor(text => document.querySelector("textarea").value === text, original);
  web.sendInputEvent({ type: "keyDown", keyCode: "Tab" });
  web.sendInputEvent({ type: "keyUp", keyCode: "Tab" });
  await waitFor(() => document.activeElement.matches("button.file"));
  await read(() => document.activeElement.click());
  await waitFor(() => document.querySelector("dialog[open]")?.innerText.includes("2,000,000원"));
  await read(() => document.querySelector("dialog button").click());
  await waitFor(() => !document.querySelector("dialog"));

  stage = "T03-A · 좁은 창과 키보드 탭 전환";
  await layout(680);
  const titles = await read(() => [...document.querySelectorAll("[role=tab]")].map(t => t.textContent.trim()));
  assert.deepEqual(titles, ["업무요청", "공동조율", "GPT", "Claude"]);
  await capture(web, "room-tabs.png");
  for (const name of ["coordination", "codex", "claude", "request"]) {
    assert.ok(await read(key, '[role="tab"][aria-selected="true"]', "ArrowRight"));
    await waitFor(expected => {
      const shown = [...document.querySelectorAll("[data-panel]")].filter(el => el.checkVisibility());
      const selected = document.querySelector('[role="tab"][aria-selected="true"]');
      return shown.length === 1 && shown[0].dataset.panel === expected &&
        selected === document.activeElement && selected.getAttribute("aria-controls") === shown[0].id &&
        document.querySelector("[data-testid=approvals]").checkVisibility();
    }, name);
  }
  for (const factor of [1.25, 1.5, 1]) {
    stage = "T03-A · 웹 콘텐츠 확대 " + factor * 100 + "%";
    await layout(1240, factor);
  }
  assert.equal(await read(() => document.querySelectorAll("[role=separator]").length), 3);
  assert.ok(await read(async () => (await window.room.getSnapshot()).current === null));
  console.log("T03-A · 3열·탭·경계·합성 키 입력·웹 확대 125/150%와 복원 통과");
  stage = "T03-A · 초기 비율과 개별 확대 복귀";
  await testLayout03(win, waitFor);
  stage = "모의 작업 및 보안 검사";
  await runFlows(win, capture, runCollaboration);
  stage = "T05 · 완료된 합성 예산 A에서 사본 승인과 모의 도구";
  // 직전 위조 표시 시험의 화면 사본을 비우고 메인에 남은 상태에서 다시 시작한다.
  const reloaded = once(web, "did-finish-load");
  web.reload();
  await reloaded;
  await waitFor(() => !!document.querySelector("[data-testid=outcome]"));
  await testTools(win);
  stage = "T03 · 인계 작업과 명시적 복사";
  await testHandoff(win, copies, capture);
  assert.equal(networkRequests, 0, "외부 요청 감지");
  console.log("T03-C · 렌더러 외부 전송 요청 0건");
}

app.on("window-all-closed", () => finish(new Error("시험 중 창이 닫혔습니다.")));
smoke().then(() => finish(), finish);
