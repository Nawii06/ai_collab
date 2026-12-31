import assert from "node:assert/strict";

// Electron의 로컬 시험 창에서만 실행한다. 입력 중인 원본 예제를 마지막에 되돌린다.
export async function testLayout03(win, waitFor) {
  const web = win.webContents;
  const read = (fn, ...args) => web.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`);
  const dimensions = () => [...document.querySelectorAll("[data-panel]")].map(element => {
    const { width, height } = element.getBoundingClientRect();
    return { width, height };
  });
  const initial = await read(dimensions);
  const [request, coordination, codex, claude] = initial;
  const available = request.width + coordination.width + codex.width;
  for (const [box, ratio] of [[request, .30], [coordination, .34], [codex, .36], [claude, .36]]) {
    assert.ok(Math.abs(box.width - available * ratio) < 2, "사용 가능한 열 너비 비율");
  }
  assert.ok(Math.abs(codex.height - claude.height) < 2, "우측 초기 높이");
  const move = key => document.querySelectorAll("[role=separator]")[1].dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  await read(move, "ArrowRight");
  await waitFor(width => document.querySelector("[data-panel=coordination]").clientWidth > width + 5, coordination.width);
  const resized = await read(dimensions);
  const original = await read(() => {
    const input = document.querySelector("#request");
    input.focus();
    input.select();
    return input.value;
  });
  const draft = "합성 검산 · 9,007,199,254,740,991원 금액과 자료명을 다시 확인하세요.\n".repeat(24);
  await web.insertText(draft);
  await waitFor(text => document.querySelector("#request").value === text, draft);
  const scroll = await read(() => {
    const input = document.querySelector("#request");
    input.setSelectionRange(3, 8);
    input.scrollTop = 52;
    return input.scrollTop;
  });
  assert.ok(scroll > 0, "긴 초안 스크롤");
  const preserved = (text, top) => {
    const input = document.querySelector("#request");
    return input.value === text && input === document.activeElement &&
      input.selectionStart === 3 && input.selectionEnd === 8 && Math.abs(input.scrollTop - top) < 2;
  };
  const toggle = name => document.querySelector('[data-testid="zoom-' + name + '"]').click();
  for (const name of ["request", "coordination", "codex", "claude"]) {
    await read(toggle, name);
    await waitFor(expected => {
      const shown = [...document.querySelectorAll("[data-panel]")].filter(el => el.checkVisibility());
      const root = document.querySelector(".workspace");
      return shown.length === 1 && shown[0].dataset.panel === expected &&
        Math.abs(shown[0].clientWidth - root.clientWidth) < 2 &&
        Math.abs(shown[0].clientHeight - root.clientHeight) < 2 &&
        !!shown[0].querySelector('.workspace-zoom[aria-pressed="true"]') &&
        ["approvals", "stop"].every(key => document.querySelector("[data-testid=" + key + "]")?.checkVisibility());
    }, name);
    if (name === "codex") {
      web.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
      web.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
    } else await read(toggle, name);
    await waitFor(() => document.querySelectorAll("[role=separator]").length === 3);
    assert.deepEqual(await read(dimensions), resized, name + " 확대 전 크기 복귀");
    assert.ok(await read(preserved, draft, scroll), name + " 입력 초안·초점·선택·스크롤 복귀");
  }
  web.setZoomFactor(1.5);
  await waitFor(() => document.querySelectorAll("[role=tab]").length === 4 &&
    document.querySelector("#request") === document.activeElement);
  await read(() => document.querySelectorAll("[role=tab]")[3].click());
  await waitFor(() => document.querySelector("[data-panel=claude]").checkVisibility());
  await read(() => document.querySelectorAll("[role=tab]")[0].click());
  await waitFor(preserved, draft, scroll);
  await read(toggle, "request");
  await waitFor(() => !!document.querySelector('.workspace[data-maximized="request"]'));
  await read(toggle, "request");
  await waitFor(() => document.querySelectorAll("[role=tab]").length === 4);
  web.setZoomFactor(1);
  await waitFor(() => document.querySelectorAll("[role=separator]").length === 3);
  await waitFor(preserved, draft, scroll);
  await read(move, "Enter");
  await waitFor(width => Math.abs(document.querySelector("[data-panel=coordination]").clientWidth - width) < 2, coordination.width);
  await read(() => document.querySelector("#request").select());
  await web.insertText(original);
  await waitFor(text => document.querySelector("#request").value === text, original);
  assert.ok(await read(async () => (await window.room.getSnapshot()).current === null));
  console.log("T03-A · 30/34/36 · 4창 확대와 복귀 · 탭·배율 전환 시 초안·초점·선택·스크롤 보존");
}
