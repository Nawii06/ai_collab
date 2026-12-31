import assert from "node:assert/strict";
import { clickConsent } from "./consent.e2e.mjs";
import { setTimeout as delay } from "node:timers/promises";

// 개발 창의 합성 자료만 다룬다. 복사 결과는 main에 주입한 배열에서 검사한다.
export async function testHandoff(win, copies, capture) {
  const web = win.webContents;
  const read = (fn, ...args) => web.executeJavaScript("(" + fn + ")(..." + JSON.stringify(args) + ")");
  const snapshot = () => read(() => window.room.getSnapshot());
  const wait = async (label, fn, ...args) => {
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      if (await read(fn, ...args)) return;
      await delay(35);
    }
    throw new Error(label + " 확인 시간 초과");
  };
  const select = async (id, value) => {
    assert.ok(await read((id, value) => {
      const input = document.getElementById(id);
      if (!input || input.disabled) return false;
      input.value = value;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return input.value === value;
    }, id, value), id + " 선택 실패");
  };
  const click = async id => {
    await wait(id, id => {
      const button = document.querySelector("[data-testid=" + id + "]");
      return button?.checkVisibility() && !button.disabled;
    }, id);
    if (/-(review|confirm|reshare)$/.test(id)) {
      await read(id => document.querySelector("[data-testid=" + id + "]").click(), id);
      assert.equal(await read(id => document.querySelector("[data-testid=" + id + "]").checked, id), false, id + " 합성 입력 차단");
      return clickConsent(web, id);
    }
    if (id.endsWith("-issue") || id === "apply-settings" || id === "run") return clickConsent(web, id, id === "run");
    await read(id => document.querySelector("[data-testid=" + id + "]").click(), id);
  };
  async function input(provider, text) {
    await read(p => {
      const field = document.getElementById(p + "-reply");
      field.focus();
      field.select();
    }, provider);
    await web.insertText(text);
    await wait("붙여넣기 대역", (p, value) => document.getElementById(p + "-reply").value === value, provider, text);
    if (provider === "codex") return clickConsent(web, provider + "-paste", true);
    const before = (await snapshot()).revision;
    await read(p => document.getElementById(p + "-reply").dispatchEvent(new KeyboardEvent("keydown",
      { key: "Enter", bubbles: true, cancelable: true, keyCode: 13 })), provider);
    await delay(100);
    assert.equal((await snapshot()).revision, before, "답변 반입 합성 Enter 차단");
    await read(p => document.getElementById(p + "-reply").focus(), provider);
    for (const type of ["keyDown", "keyUp"]) web.sendInputEvent({ type, keyCode: "Enter" });
  }
  const setup = () => wait("인계 준비", () => document.querySelector("[data-testid=approvals]")?.innerText.includes("2건") &&
    document.querySelector("[data-testid=codex-issue]")?.disabled && document.querySelector("#project").disabled);
  const issue = async p => {
    await click(p + "-review");
    await click(p + "-confirm");
    if (await read(p => !!document.querySelector("[data-testid=" + p + "-reshare]"), p)) {
      assert.ok(await read(p => document.querySelector("[data-testid=" + p + "-issue]").disabled, p));
      await click(p + "-reshare");
    }
    await click(p + "-issue");
    await wait(p + " 발행", p => !!document.getElementById(p + "-reply"), p);
  };
  const closed = () => wait("설정 닫기", () => !document.querySelector("dialog"));

  await click("new");
  await select("subject", "budget");
  await click("roles");
  await select("settings-assignment", "claude");
  await select("max-rounds", "1");
  await click("apply-settings");
  await closed();
  assert.ok(await read(() => document.querySelector("#mode").value === "mock" &&
    document.querySelector("[data-panel=codex]").innerText.includes("검토자") &&
    document.querySelector("[data-panel=claude]").innerText.includes("작성자") &&
    document.querySelector("[data-testid=limits]").innerText.includes("0/4")));
  await click("settings");
  await read(() => document.querySelector("#mute").click());
  await click("apply-settings");
  await closed();
  await click("tools");
  assert.ok(await read(() => document.querySelectorAll("dialog button:disabled").length >= 3));
  await read(() => document.querySelector("dialog .modal-heading button").click());
  await closed();
  await select("mode", "handoff");
  await click("workflow-parallel");
  await wait("인계 모드", () => document.title.includes("인계") && document.querySelector("#mode option[value=live]").disabled);
  await click("run");
  await setup();
  await click("codex-review");
  await click("codex-confirm");
  await click("codex-field-unitPrice");
  await wait("재확인", () => !document.querySelector("[data-testid=codex-review]").checked &&
    !document.querySelector("[data-testid=codex-confirm]").checked &&
    !document.querySelector("[data-testid=codex-preview]").innerText.includes("단가") &&
    document.querySelector("[data-testid=claude-preview]").innerText.includes("단가"));
  const original = (await snapshot()).handoff;
  await click("pause");
  await wait("인계 정지", () => document.querySelector(".state").innerText.includes("일시정지"));
  await click("accounts");
  await select("alias-codex", "B");
  await click("apply-settings");
  await closed();
  await wait("별칭 변경", async () => (await window.room.getSnapshot()).handoff.aliases.codex === "B");
  await clickConsent(web, "pause", true);
  await setup();
  assert.ok(await read(async previous => {
    try {
      await window.room.updateHandoff({ action: "issue", taskId: previous.taskId, revision: previous.revision,
        provider: "codex", previewId: previous.cards.codex.preview.previewId, reviewed: true, subscriptionOnly: true });
      return false;
    } catch { return true; }
  }, original));
  assert.equal((await snapshot()).handoff.used, 0);
  await issue("codex");
  await click("approvals");
  await wait("미확인 대상 초점", () => document.activeElement.dataset.testid === "claude-review");
  await issue("claude");
  await wait("인계 대기", () => document.querySelector(".state").innerText === "사용자 인계 대기");
  assert.equal(copies.length, 0);
  await click("codex-copy");
  assert.ok(await read(async () => {
    const desk = (await window.room.getSnapshot()).handoff;
    try {
      await window.room.copyHandoff({ taskId: desk.taskId, revision: desk.revision, provider: "codex",
        attemptId: desk.cards.codex.ticket.attemptId });
      return false;
    } catch { return true; }
  }));
  assert.equal(copies.length, 0, "사용자 동작 없는 복사");
  for (const round of [1, 2]) {
    const center = await read(async () => {
      const button = document.querySelector("[data-testid=codex-copy]");
      button.scrollIntoView({ block: "center" });
      await new Promise(resolve => requestAnimationFrame(resolve));
      const r = button.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    });
    web.sendInputEvent({ type: "mouseDown", button: "left", clickCount: 1, ...center });
    web.sendInputEvent({ type: "mouseUp", button: "left", clickCount: 1, ...center });
    for (let i = 0; i < 50 && copies.length < round; i++) await delay(35);
    assert.equal(copies.length, round, "명시적 복사 횟수");
    assert.equal(copies.at(-1), "신청 10명\n취소 1명");
    await wait("복사 확인", () => document.querySelector("[data-testid=codex-copy]").innerText.includes("복사됨"));
  }
  assert.equal((await snapshot()).handoff.used, 2);
  await input("codex", "9명, 18000000원");
  await wait("첫 입력", () => !!document.querySelector("[data-testid=codex-answer]"));
  assert.equal((await snapshot()).handoff.status, "waiting_handoff");
  await input("claude", "9명, 18,000,000원");
  await wait("인계 결과", () => ["request", "coordination"].every(p =>
    document.querySelector("[data-panel=" + p + "]").innerText.includes("로컬 검산 완료 · 9명, 18,000,000원")));
  assert.ok(await read(() => ["codex", "claude"].every(p =>
    document.querySelector("[data-panel=" + p + "]").innerText.includes("사용자 입력 · 출처 미검증"))));
  await capture(web, "handoff-result.png");
  await click("history");
  assert.ok(await read(() => document.querySelector("dialog").textContent.includes("사용자 인계") &&
    !document.querySelector("dialog").textContent.includes("18000000원")));
  await read(() => document.querySelector("dialog .modal-heading button").click());
  await closed();
  await click("new");
  await click("workflow-cross");
  await select("subject", "budgetB");
  await click("run");
  await setup();
  for (const [index, provider] of ["codex", "claude", "claude", "codex"].entries()) {
    await wait("인계 발행 준비", p => !!document.querySelector("[data-testid=" + p + "-issue]"), provider);
    const desk = (await snapshot()).handoff;
    assert.equal(desk.used, index);
    assert.equal(!!desk.cards[provider].preview.replyTo, index >= 2);
    await issue(provider);
    await input(provider, "5명, 1500000원");
    await wait("답변 반입 확인 " + (index + 1), async i =>
      (await window.room.getSnapshot()).handoff.attempts[i]?.status === "succeeded", index);
  }
  const done = (await snapshot()).handoff;
  assert.equal(done.status, "completed");
  assert.equal(done.rounds, 1);
  assert.equal(done.used, 4);
  assert.equal(done.maxAttempts, 4);
  assert.match(done.summary, /1,500,000원/);
  assert.deepEqual(done.attempts.map(a => a.phase), ["initial", "initial", "revision", "recheck"]);
  await capture(web, "handoff-cross.png");
  console.log("T04-A·B · 수동 예산 B · Claude 작성 · 회차 1/1 · 4/4건 · 수정과 재검토 재공유 동의 확인");
  await click("new");
  await select("subject", "budget");
  await click("workflow-parallel");
  await click("run");
  await setup();
  await issue("codex");
  await input("codex", '<img id="injected" src="https://invalid.invalid/"><script>window.injected=1</script>');
  await wait("인계문 텍스트", () => document.querySelector("[data-testid=codex-answer]")?.innerText.includes("<img"));
  await issue("claude");
  await input("claude", "9명, 18000000원");
  await wait("미확정", () => document.querySelector(".state").innerText.includes("미확정"));
  assert.ok(await read(() => !window.injected && !document.querySelector("#injected") &&
    !document.querySelector(".feed").textContent.includes("invalid.invalid")));
  assert.equal(copies.length, 2);
  console.log("T03-A·B·C · 설정/범위 재확인/위조 복사 거부/명시 복사 2회/발행 2건/반입 검산 및 미확정 통과");
}
