import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// DOM 합성 클릭은 차단되고 Electron 입력 경로에서는 같은 승인이 가능해야 한다.
export async function clickConsent(web, id, checkSynthetic = false) {
  const read = (fn, ...args) => web.executeJavaScript("(" + fn + ")(..." + JSON.stringify(args) + ")");
  if (checkSynthetic) {
    const before = await read(async id => {
      const revision = (await window.room.getSnapshot()).revision;
      document.querySelector("[data-testid=" + id + "]").click();
      return revision;
    }, id);
    await delay(100);
    assert.equal(await read(async () => (await window.room.getSnapshot()).revision), before, id + " 합성 클릭 차단");
  }
  web.focus();
  const point = await read(async id => {
    const button = document.querySelector("[data-testid=" + id + "]");
    if (!button || button.disabled) return null;
    button.scrollIntoView({ block: "center", inline: "center" });
    await new Promise(resolve => requestAnimationFrame(resolve));
    const rect = button.getBoundingClientRect();
    const x = Math.round(rect.left + rect.width / 2);
    const y = Math.round(rect.top + rect.height / 2);
    return button.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  }, id);
  assert.ok(point, id + " 승인 버튼 비활성 또는 가림");
  for (const type of ["mouseDown", "mouseUp"]) web.sendInputEvent({ type, button: "left", clickCount: 1, ...point });
}
