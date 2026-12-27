import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function runFlows(win, capture, runCollaboration) {
  const web = win.webContents;
  const read = (fn, ...args) => web.executeJavaScript("(" + fn + ")(..." + JSON.stringify(args) + ")");
  const current = () => read(async () => (await window.room.getSnapshot()).current);
  const click = async id => {
    assert.ok(await read(id => {
      const button = document.querySelector("[data-testid=" + id + "]");
      if (!button || button.disabled || !button.checkVisibility()) return false;
      button.click();
      return true;
    }, id), id + " 버튼이 비활성 상태");
  };
  async function wait(label, test, ...args) {
    const end = Date.now() + 9000;
    while (Date.now() < end) {
      if (await read(test, ...args)) return;
      await delay(45);
    }
    throw new Error(label + " 화면 전환 시간 초과");
  }
  const status = name => wait(name, async expected =>
    (await window.room.getSnapshot()).current?.status === expected &&
    document.querySelector(".state ." + expected) !== null, name);
  async function reset(scenario) {
    await click("new");
    await wait("요청 입력", () => !!document.querySelector("#scenario"));
    await read(value => {
      const input = document.querySelector("#scenario");
      input.value = value;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, scenario);
  }

  const center = await read(() => {
    const box = document.querySelector("[data-testid=run]").getBoundingClientRect();
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
  });
  for (const clickCount of [1, 2]) {
    web.sendInputEvent({ ...center, type: "mouseDown", button: "left", clickCount });
    web.sendInputEvent({ ...center, type: "mouseUp", button: "left", clickCount });
    await delay(65);
  }
  await status("running");
  const work = await current();
  await click("pause");
  await status("paused");
  const paused = await current();
  await delay(1100);
  assert.deepEqual(await current(), paused, "일시정지 중 상태 변경");
  await click("pause");
  await status("completed");
  const completed = await current();
  assert.equal(completed.taskId, work.taskId);
  assert.equal(completed.task.request, "신청 10명 중 1명이 취소했습니다. 1인당 2,000,000원 기준으로 지급 총액을 검토해 주세요.");
  assert.equal(completed.result.amount, 18_000_000);
  assert.equal(completed.result.eligible, 9);
  assert.ok(await read(() => ["request", "coordination"].every(id => {
    const text = document.querySelector("[data-panel=" + id + "]").innerText;
    return text.includes("9명") && text.includes("18,000,000원");
  })));
  if (capture) await capture(web, "room-result.png");
  win.setContentSize(680, 760);
  await wait("결과 탭", () => document.querySelectorAll("[role=tab]").length === 4);
  await read(() => document.querySelectorAll("[role=tab]")[1].click());
  await wait("조율 결과 탭", () => document.querySelector(".agreement")?.checkVisibility() &&
    document.querySelector(".agreement").innerText.includes("18,000,000원"));
  win.setContentSize(1240, 760);
  await wait("결과 복원", () => document.querySelectorAll("[role=separator]").length === 3 &&
    document.querySelector(".outcome")?.checkVisibility());
  assert.deepEqual(await current(), completed);
  await read(() => [...document.querySelectorAll("nav button")].find(b => b.innerText === "기록").click());
  await wait("중복 실행 방지", () => document.querySelectorAll("dialog[open] details").length === 1);
  await read(() => document.querySelector("dialog button").click());
  await wait("기록 닫기", () => !document.querySelector("dialog"));
  console.log("T03-A · 두 모의 응답 및 9명·18,000,000원 검산 통과");

  await reset("normal");
  await read(() => {
    const role = document.querySelector("#assignment");
    role.value = "claude";
    role.dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelector("textarea").dispatchEvent(new KeyboardEvent("keydown",
      { key: "Enter", bubbles: true, cancelable: true, keyCode: 13 }));
  });
  await status("running");
  assert.equal((await current()).task.writer, "claude");
  assert.ok(await read(() => {
    const gpt = document.querySelector("[data-panel=codex]");
    const claude = document.querySelector("[data-panel=claude]");
    const button = document.querySelector("[data-testid=stop]");
    button.focus();
    return button === document.activeElement && gpt.innerText.includes("검토자") &&
      claude.innerText.includes("작성자") && gpt.getBoundingClientRect().bottom < claude.getBoundingClientRect().top;
  }));
  await click("stop");
  await status("cancelled");
  const cancelled = await current();
  await delay(1200);
  assert.deepEqual(await current(), cancelled);
  await reset("failure");
  await click("run");
  await status("failed");
  const failed = await current();
  assert.equal(failed.providers.codex.status, "failed");
  await click("retry");
  await status("completed");
  const retried = await current();
  assert.equal(retried.taskId, failed.taskId);
  assert.notEqual(retried.attemptId, failed.attemptId);
  assert.notEqual(retried.providers.codex.attemptId, failed.providers.codex.attemptId);
  assert.equal(retried.providers.claude.attemptId, failed.providers.claude.attemptId);

  await reset("auth");
  await click("run");
  await status("failed");
  assert.ok(await read(() => document.body.innerText.includes("인증이 필요") &&
    !document.querySelector("[data-testid=approve], input[type=password]")));
  for (const approve of [false, true]) {
    await reset("approval");
    await click("run");
    await status("waiting_approval");
    assert.ok(await read(() => document.querySelector("[data-testid=approvals]").innerText.includes("1건")));
    await click(approve ? "approve" : "reject");
    await status(approve ? "completed" : "cancelled");
    assert.equal(!!(await current()).result, approve);
  }
  console.log("T03-B · 중복·정지·재개·취소·재시도·역할 교체·인증·승인·거절 통과");

  const baseline = await read(() => window.room.getSnapshot());
  await runCollaboration(win, capture);

  // 메인에서 합성 출력 하나를 보내 렌더러의 텍스트 처리만 검사한다.
  const prefs = web.getLastWebPreferences();
  assert.ok(prefs.sandbox && prefs.contextIsolation && !prefs.nodeIntegration && !prefs.webviewTag);
  let opened = 0;
  web.on("did-create-window", () => opened++);
  const safe = await read(async () => {
    const api = window.room;
    if (window.require || window.process || api.send || api.invoke || api.exec || api.openPath) return false;
    try {
      await api.createTask({ request: "모의 입력", command: "ignored", path: "ignored", mode: "live" });
      return false;
    } catch {
      return window.open("about:blank") === null;
    }
  });
  assert.ok(safe);
  const snapshot = baseline;
  const html = '<img id="unsafe" src="invalid" onerror="window.unexpected=true"><script>window.unexpected=true</script>';
  const output = snapshot.current.events.find(event => event.kind === "proposal");
  output.summary = html;
  snapshot.revision = (await read(() => window.room.getSnapshot())).revision + 1;
  web.mainFrame.send("room:event", snapshot);
  await wait("출력 격리", text => document.querySelector(".feed").textContent.includes(text), html);
  assert.ok(await read(() => !document.querySelector("#unsafe") && !window.unexpected &&
    !document.querySelector(".feed script, .agent-content script")));
  assert.equal(opened, 0);
  console.log("T03-C · 격리·권한 제한·잘못된 요청 거부·새 창 차단·HTML 문자 표시 통과");
}
