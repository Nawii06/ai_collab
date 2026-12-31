import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { toolRef } from "../dist/core/tools.js";

// 경로와 승인 내용은 화면 안에서만 대조한다. 이 창은 캡처하거나 로그에 기록하지 않는다.
export async function testTools(win) {
  const web = win.webContents;
  const read = (fn, ...args) => web.executeJavaScript("(" + fn + ")(..." + JSON.stringify(args) + ")")
    .catch(() => { throw new Error("도구 화면 검사 실패"); });
  const wait = async (label, fn, ...args) => {
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      if (await read(fn, ...args)) return;
      await delay(35);
    }
    throw new Error(label + " 확인 시간 초과");
  };
  const click = async (id, trusted = false) => {
    await wait(id, id => {
      const button = document.querySelector("[data-testid=" + id + "]");
      return button?.checkVisibility() && !button.disabled;
    }, id);
    if (!trusted) return read(id => document.querySelector("[data-testid=" + id + "]").click(), id);
    const point = await read(async id => {
      const button = document.querySelector("[data-testid=" + id + "]");
      button.scrollIntoView({ block: "center" });
      await new Promise(resolve => requestAnimationFrame(resolve));
      const r = button.getBoundingClientRect();
      const x = Math.round(r.left + r.width / 2);
      const y = Math.round(r.top + r.height / 2);
      return button.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    }, id);
    assert.ok(point, id + " 버튼 가림");
    for (const type of ["mouseDown", "mouseUp"]) web.sendInputEvent({ type, button: "left", clickCount: 1, ...point });
  };
  const close = async () => {
    await read(() => document.querySelector("dialog .modal-heading button").click());
    await wait("도구 닫기", () => !document.querySelector("dialog"));
  };
  const alert = () => wait("스크립트 클릭 차단", () =>
    document.querySelector(".tools-panel [role=alert]")?.textContent.includes("도구 요청을 확인하지 못했습니다"));
  const preview = async format => {
    await click("preview-" + format);
    await wait(format + " 미리보기", format => {
      const text = document.querySelector("[data-testid=copy-preview]")?.textContent;
      return document.querySelector("[data-testid=copy-target]")?.textContent.endsWith("예산-A-검산." + format) &&
        !document.querySelector("[data-testid=copy-number]") && text?.includes("모의 자동 협업") &&
        text.includes("미합의 · 사용자 선택") && (format === "md"
          ? text.includes("지급 대상 9명 · 지급 예정액 18,000,000원")
          : text.includes('"합성 예산 A",10,1,2000000,9,18000000,2000000,'));
    }, format);
  };

  const scope = toolRef(await read(async () => (await window.room.getSnapshot()).current));
  assert.equal(scope.subject, "budget");
  assert.equal(scope.mode, "mock");
  await click("open-copy");
  await click("prepare-files");
  await alert();
  assert.ok(await read(async ref => !(await window.room.tools.status(ref)).files, scope));
  await click("prepare-files", true);
  const checkInput = async () => {
    await click("read-source");
    await wait("합성 원본", () => document.querySelector("[data-testid=tool-content]")?.textContent ===
      "신청,취소,단가\r\n10,1,2000000\r\n");
  };
  await checkInput();
  await preview("md");
  await click("decline-copy");
  await wait("저장 거절", () => !!document.querySelector(".tool-record[data-state=declined]"));
  await preview("csv");
  await close();
  await click("tools");
  await wait("창 닫기 취소", () => !!document.querySelector(".tool-record[data-state=cancelled]") &&
    !document.querySelector(".tool-record[data-state=saved]"));

  for (const [i, format] of ["md", "csv"].entries()) {
    await preview(format);
    await click("approve-copy");
    await alert();
    assert.ok(await read(async (ref, i) => {
      const view = await window.room.tools.status(ref);
      return !!view.pending && view.pending.id === document.querySelector("[data-save-copy]")?.dataset.saveCopy &&
        view.copies.filter(item => item.state === "saved").length === i;
    }, scope, i), "스크립트만으로 승인 처리됨");
    await click("approve-copy", true);
    await wait(format + " 개별 승인", count =>
      document.querySelectorAll(".tool-record[data-state=saved]").length === count &&
      [...document.querySelectorAll(".tool-record[data-state=saved]")].every(row => row.textContent.includes("승인 사용 · 저장 확인")) &&
      document.querySelector("[data-testid=open-copy]")?.textContent.includes("저장 확인 " + count + "건"), i + 1);
    await click("read-copy-" + format);
    await wait(format + " 재열람", format => {
      const text = document.querySelector("[data-testid=tool-content]")?.textContent;
      return document.querySelector("[data-testid=tool-message]")?.textContent === "저장한 사본과 일치합니다." &&
        (format === "md" ? text?.startsWith("# 합성 예산 A 검산 결과") : text?.includes(",10,1,2000000,9,18000000,2000000,"));
    }, format);
  }
  await checkInput();
  console.log("T05-A·B · 합성 원본 전후 확인, 거절·닫기 취소·스크립트 클릭 차단, Markdown·CSV 개별 승인과 재열람 통과");

  const permissions = value => wait("모의 권한 " + value, value => {
    const rows = [...document.querySelectorAll(".tool-service")];
    return rows.length === 6 && rows.every(row => {
      const field = row.querySelector("select");
      const expected = field.dataset.testid === "permission-slack" ? value : "off";
      const [read, draft] = row.querySelectorAll("button");
      return !field.disabled && field.value === expected && read.disabled === (expected === "off") &&
        draft.disabled === (expected !== "draft") && (expected === "draft" || !row.textContent.includes("초안 있음"));
    });
  }, value);
  await permissions("off");
  for (const value of ["read", "draft", "off"]) {
    await read(() => {
      const field = document.querySelector("[data-testid=permission-slack]");
      field.scrollIntoView({ block: "center" });
      field.focus();
    });
    for (const type of ["keyDown", "keyUp"]) web.sendInputEvent({ type, keyCode: value === "off" ? "Home" : "Down" });
    await permissions(value);
    if (value === "off") break;
    await click(value + "-slack");
    await wait("모의 결과 " + value, value => {
      const result = document.querySelector("[data-testid=tool-content]")?.textContent;
      return result?.includes("모의 · Slack") && result.includes("외부 반영 없음") &&
        (value === "read" ? result.includes("지정 스레드 2건") :
          result.includes("회신 초안") && result.includes("메모리에만 보관"));
    }, value);
  }
  await close();
  console.log("T05-C · 모의 도구 6종 권한 분리, Slack 읽기·메모리 초안·권한 해제 통과");
}
