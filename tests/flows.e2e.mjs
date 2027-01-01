import assert from "node:assert/strict";
import { clickConsent } from "./consent.e2e.mjs";
import { MockProcess } from "../dist/providers/mock-process.js";
import { setTimeout as delay } from "node:timers/promises";

export async function runFlows(win, capture, runCollaboration) {
  const web = win.webContents;
  const read = (fn, ...args) => web.executeJavaScript("(" + fn + ")(..." + JSON.stringify(args) + ")");
  const current = () => read(async () => (await window.room.getSnapshot()).current);
  const click = async id => {
    if (id === "run") return clickConsent(web, id);
    if (id === "approve") return clickConsent(web, id, true);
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
  async function pointOf(selector) {
    const point = await read(selector => {
      const button = document.querySelector(selector);
      const box = button.getBoundingClientRect();
      const x = Math.round(box.left + box.width / 2);
      const y = Math.round(box.top + box.height / 2);
      return button.contains(document.elementFromPoint(x, y)) && !button.disabled ? { x, y } : null;
    }, selector);
    assert.ok(point, selector + " 버튼 가림");
    return point;
  }
  function nativeClick(point, clickCount) {
    for (const type of ["mouseDown", "mouseUp"]) web.sendInputEvent({ ...point, type, button: "left", clickCount });
  }
  async function reset(scenario) {
    await click("new");
    await wait("요청 입력", () => !!document.querySelector("#scenario"));
    await read(value => {
      const input = document.querySelector("#scenario");
      input.value = value;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, scenario);
  }

  const before = await read(async () => (await window.room.getSnapshot()).revision);
  await read(() => document.querySelector("[data-testid=run]").click());
  await delay(100);
  assert.equal(await read(async () => (await window.room.getSnapshot()).revision), before, "기본 업무 지시 합성 클릭 차단");
  const center = await pointOf("[data-testid=run]");
  for (const clickCount of [1, 2]) {
    nativeClick(center, clickCount);
    await delay(65);
  }
  await status("running");
  const work = await current();
  const pausePoint = await pointOf("[data-testid=pause]");
  nativeClick(pausePoint, 1);
  await status("paused");
  const paused = await current();
  nativeClick(pausePoint, 2);
  await delay(100);
  assert.equal((await current()).status, "paused", "BUG-078 정지 직후 연속 클릭으로 재개");
  await read(() => document.querySelector("[data-testid=pause]").focus());
  for (const type of ["keyDown", "char", "keyUp"]) {
    web.sendInputEvent({ type, keyCode: "Enter", modifiers: ["isautorepeat"] });
  }
  await delay(100);
  assert.equal((await current()).status, "paused", "BUG-078 반복 Enter로 재개");
  assert.ok(await read(() => ["codex", "claude"].every(p =>
    document.querySelector("[data-panel=" + p + "] .agent-content h3")?.innerText === "일시정지")));
  assert.ok(await read(() => document.querySelector("[data-testid=recovery]")?.innerText.includes("자격을 다시 확인")));
  await delay(1100);
  assert.deepEqual(await current(), paused, "일시정지 중 상태 변경");
  await clickConsent(web, "pause", true);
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
  assert.ok(await read(() => ["codex", "claude"].every(id => {
    const panel = document.querySelector("[data-panel=" + id + "]");
    return panel.querySelector(".evidence") && panel.innerText.includes("9명") && panel.innerText.includes("18,000,000원");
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
  const completedCounts = await read(() => document.querySelector("dialog details p").textContent);
  await read(() => document.querySelector("dialog button").click());
  await wait("기록 닫기", () => !document.querySelector("dialog"));
  console.log("T03-A · 두 모의 응답 및 9명·18,000,000원 검산 통과");

  const freshPoint = await pointOf(".action .primary");
  nativeClick(freshPoint, 1);
  await wait("새 작업", () => !!document.querySelector("#scenario"));
  assert.ok(await read(({ x, y }) => document.querySelector("[data-testid=run]").contains(document.elementFromPoint(x, y)),
    freshPoint), "새 작업 자리에 실행 버튼 표시");
  nativeClick(freshPoint, 2);
  await delay(150);
  assert.equal((await current()).taskId, completed.taskId, "BUG-078 새 작업 직후 연속 클릭으로 접수");
  console.log("BUG-078 · 정지→재개 및 새 작업→실행 연속 클릭, 반복 Enter 차단");
  await read(() => {
    const role = document.querySelector("#assignment");
    role.value = "claude";
    role.dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelector("textarea").dispatchEvent(new KeyboardEvent("keydown",
      { key: "Enter", bubbles: true, cancelable: true, keyCode: 13 }));
  });
  await delay(100);
  assert.deepEqual(await current(), completed, "직접 역할 지정 후 합성 Enter로 접수됨");
  await read(() => document.querySelector("#request").focus());
  for (const type of ["keyDown", "keyUp"]) web.sendInputEvent({ type, keyCode: "Enter" });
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
  assert.ok(await read(() => ["request", "coordination"].every(id =>
    document.querySelector("[data-panel=" + id + "]").innerText.includes("최종 검증은 미완료"))));
  await clickConsent(web, "retry", true);
  await status("completed");
  const retried = await current();
  assert.equal(retried.taskId, failed.taskId);
  assert.notEqual(retried.attemptId, failed.attemptId);
  assert.notEqual(retried.providers.codex.attemptId, failed.providers.codex.attemptId);
  assert.equal(retried.turns[0].attemptId, failed.providers.claude.attemptId);
  assert.equal(retried.attempts.filter(a => a.provider === "claude" && a.phase === "initial").length, 1);

  await reset("auth");
  await click("run");
  await status("failed");
  assert.ok(await read(() => document.body.innerText.includes("인증이 필요") &&
    !document.querySelector("[data-testid=approve], input[type=password]")));
  const unstarted = await current();
  assert.equal(unstarted.calls, 0);
  assert.ok(await read(() => ["codex", "claude"].every(p =>
    !document.querySelector("[data-panel=" + p + "] .agent-content .meta").innerText.includes("시도 "))),
    "시작 전 중단에 시도 식별자 표시");
  assert.ok(await read(p => document.querySelector("[data-panel=" + p + "] .agent-content h3")?.innerText ===
    "시작 전 중단", unstarted.task.writer));
  for (const [phase, label] of [["revision", "수정 실패"], ["recheck", "재검토 실패"]]) {
    await reset("normal");
    const original = MockProcess.prototype.run;
    try {
      MockProcess.prototype.run = async function(...args) {
        if (JSON.parse(args[0].input).phase === phase) return 1;
        return original.apply(this, args);
      };
      await click("run");
      await status("failed");
      const work = await current();
      const last = work.attempts.at(-1);
      assert.equal(last.phase, phase);
      assert.equal(work.providers[last.provider].stage, label);
      assert.equal(work.events.at(-1).summary, work.error);
      assert.ok(await read((p, text) =>
        document.querySelector("[data-panel=" + p + "] .agent-content h3")?.innerText === text &&
        ["request", "coordination", p].every(panel =>
          document.querySelector("[data-panel=" + panel + "]").innerText.includes(text)), last.provider, label));
    } finally {
      MockProcess.prototype.run = original;
    }
  }
  console.log("08-1 · 일시정지·미실행·수정 실패·재검토 실패의 작업·공급자·화면 일치");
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
  await testComparisons(win, read, wait, click, status, current);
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
  // 화면 사본에서만 동시 구간 증거를 제거한다. 검산 결과와 병렬 입증은 독립적으로 표시한다.
  delete snapshot.current.automation.overlapMs;
  snapshot.revision = (await read(() => window.room.getSnapshot())).revision + 1;
  web.mainFrame.send("room:event", snapshot);
  await wait("출력 격리", text => document.querySelector(".feed").textContent.includes(text), html);
  assert.ok(await read(() => !document.querySelector("#unsafe") && !window.unexpected &&
    !document.querySelector(".feed script, .agent-content script")));
  assert.ok(await read(() => document.querySelector(".outcome").innerText.includes("18,000,000원") &&
    ["parallel-result", "overlap"].every(id =>
      document.querySelector("[data-testid=" + id + "]")?.innerText.includes("동시 실행 미확인"))));
  // 구형 미결 기록을 표시할 때 승인·재개 경로가 남지 않아야 한다.
  for (const kind of ["승인 누락", "시각 표본 누락"]) {
    const old = structuredClone(paused);
    old.task.request = "구형 모의 업무 · " + kind;
    if (kind === "승인 누락") delete old.grant;
    else {
      delete old.grant.issuedTick;
      delete old.grant.clockVersion;
    }
    snapshot.current = old;
    snapshot.revision++;
    web.mainFrame.send("room:event", snapshot);
    await wait("구형 작업 취소만 허용 · " + kind, request => !!document.querySelector(".state .paused") &&
      document.querySelector(".request .request-text")?.textContent === request &&
      document.querySelector(".request").innerText.includes("이전 형식") &&
      document.querySelector("[data-testid=pause]").disabled && !document.querySelector("[data-testid=stop]").disabled &&
      !document.querySelector("#approval,[data-testid=retry],[data-testid=recovery]"), old.task.request);
  }
  console.log("08-1 · 동시 실행 미확인과 검산 완료 독립 표시, 구형 미결 기록 재개 차단 통과");
  assert.equal(opened, 0);
  console.log("T03-C · 격리·권한 제한·잘못된 요청 거부·새 창 차단·HTML 문자 표시 통과");
  await interruptedHistory(web, read, wait, paused);
  assert.match(completedCounts, /예약 포함 시도 4건 · 실행 확인 4건/, "BUG-088 완료 작업 · " + completedCounts);
  console.log("BUG-088 · 예약·실행 확인 건수 분리, 실행기 진입 전 중단 건수 0건");
}

// 기존 공지·예산 회귀와 별도로, 작업마다 최초 승인 한 번 이후에는 상태만 관찰한다.
async function testComparisons(win, read, wait, click, status, current) {
  async function select(id, value) {
    assert.ok(await read((id, value) => {
      const el = document.getElementById(id);
      if (!el || el.disabled || ![...el.options].some(o => o.value === value && !o.disabled)) return false;
      el.value = value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, id, value), id + " · " + value);
  }
  async function prepare(subject, assignment = "auto", scenario = "normal") {
    await click("new");
    await wait("문서 비교 선택", () => !!document.querySelector("#subject"));
    await select("subject", subject);
    await select("assignment", assignment);
    await select("scenario", scenario);
    await click("workflow-cross");
    await wait("문서 비교 준비", () => document.querySelector("#mode option[value=handoff]")?.disabled &&
      document.querySelector("[data-testid=comparison-source]")?.innerText.includes("제3항·제4항·제5항") &&
      !document.querySelector("[data-testid=run]")?.disabled);
  }
  await prepare("comparison");
  await read(() => document.querySelector("button.file").click());
  await wait("두 판본 미리보기", () => document.querySelectorAll("[data-testid=comparison-preview] tbody tr").length === 3);
  assert.ok(await read(() => {
    const text = document.querySelector("dialog").innerText;
    return ["제4항", "12일", "19일", "A1 2쪽", "B1 2쪽"].every(t => text.includes(t)) && !text.includes("제2항");
  }));
  await read(() => document.querySelector("dialog button").click());
  await wait("비교 자료 닫기", () => !document.querySelector("dialog"));
  await click("share-edit-codex");
  await select("share-minutes-codex", "2");
  await click("share-exclude-codex-1");
  await wait("비교 방향별 차단", () => document.querySelector("[data-testid=run]").disabled &&
    document.querySelector("[data-testid=share-blocked]")?.innerText.includes("GPT → Claude 필수 항목 누락 · 조항"));
  await click("share-exclude-codex-1");
  await clickConsent(win.webContents, "run", true);
  await status("completed");
  const work = await current();
  assert.equal(work.subject, "comparison");
  assert.equal(work.task.assignment, "auto");
  assert.equal(work.task.writer, "claude");
  assert.equal(work.grant.directions.codex.minutes, 2);
  assert.equal(work.grant.directions.claude.minutes, 5);
  assert.equal(work.calls, 4);
  assert.equal(work.events.filter(e => e.source === "user").length, 0);
  assert.ok(work.automation.overlapMs > 0);
  assert.deepEqual(work.comparison.rows.map(row => row.clause), ["제4항", "제5항"]);
  assert.ok(await read(() => {
    const diff = document.querySelector(".agreement .comparison-table");
    return diff && ["제4항", "12일", "19일", "A1 2쪽", "B1 3쪽"].every(t => diff.innerText.includes(t)) &&
      document.querySelector(".outcome")?.innerText.includes("문서 비교 완료") &&
      document.querySelector(".comparison-added")?.innerText.includes("누락 보완 제4항") &&
      document.querySelector("[data-testid=review-progress]")?.innerText.includes("진전 있음 · 실제 수정") &&
      document.querySelector(".feed [data-action=confirm]")?.innerText.includes("재검토 확인") &&
      document.querySelectorAll("[data-testid=independent-comparison]").length === 2 &&
      document.querySelectorAll("[data-testid=received-comparison]").length === 2 &&
      !document.querySelector("[data-testid=open-copy],#approval") &&
      !/제2항|비공개 표식|실제 지급 명단/.test(document.body.innerText);
  }), "문서 비교 결과·누락·재검토 표시");
  await click("zoom-coordination");
  await wait("비교 확대", () => document.querySelector("[data-testid=zoom-coordination]").ariaPressed === "true" &&
    document.querySelector(".agreement .comparison-table").checkVisibility());
  await click("zoom-coordination");
  win.setContentSize(680, 760);
  await wait("비교 탭", () => document.querySelectorAll("[role=tab]").length === 4);
  await read(() => document.querySelectorAll("[role=tab]")[1].click());
  await wait("비교표 복원", () => document.querySelector(".agreement .comparison-table").checkVisibility());
  win.setContentSize(1240, 760);
  await wait("비교 3열", () => document.querySelectorAll("[role=separator]").length === 3);
  assert.deepEqual(await current(), work);

  await prepare("comparisonB", "codex");
  await click("run");
  await status("completed");
  const manual = await current();
  assert.equal(manual.task.writer, "codex");
  assert.equal(manual.task.assignment, "manual");
  assert.equal(manual.calls, 4);
  assert.equal(manual.comparison.rows.find(r => r.clause === "제4항").after, "26일");
  assert.ok(await read(() => document.querySelector(".outcome").innerText.includes("26일") &&
    document.querySelector("[data-panel=codex] .chip").innerText === "작성자"));

  await prepare("deadlineOnly");
  await click("run");
  await status("completed");
  const single = await current();
  assert.equal(single.calls, 4);
  assert.deepEqual(single.comparison.rows, [
    { clause: "제4항", from: "A1 2쪽", to: "B1 2쪽", before: "12일", after: "19일" },
  ]);
  assert.ok(await read(() => document.querySelector(".comparison-added")?.innerText.includes("누락 보완 제4항") &&
    document.querySelectorAll(".agreement .comparison-table tbody tr").length === 1));
  await prepare("identical");
  await click("run");
  await status("completed");
  assert.ok(await read(() => document.querySelector(".agreement")?.innerText.includes("변경 없음")));
  assert.ok(await read(() => document.querySelector("[data-testid=review-progress]")?.innerText.includes("기존 근거 재확인")));
  for (const [subject, scenario, message] of [
    ["comparison", "wrong", "검증 실패"], ["ambiguous", "normal", "기준일 미결"],
    ["semantic", "normal", "의미 해석 미결"],
  ]) {
    await prepare(subject, "auto", scenario);
    await click("run");
    await status("waiting_decision");
    if (scenario === "wrong") {
      assert.ok(await read(() => document.querySelector("[data-testid=review-progress][data-round='0']")
        ?.innerText.includes("독립 비교 · 진전 없음 · 동일 누락 · 검증 미결")));
    }
    assert.ok(await read(message => document.querySelector("#approval")?.innerText.includes(message) &&
      !document.querySelector("[data-testid=decision-verified],.outcome,.agreement"), message), message);
    await click("stop");
    await status("cancelled");
  }
  console.log("08-1 문서 비교 · 판본·방향별 승인, 자동·직접 배정, 누락 수정과 재검토, 동일·미결·검증 실패, 확대·탭 복원 통과");
}

// 예약 직후 중단된 작업은 예산을 소비해도 대역 실행 확인 건수는 0이다. 렌더러 사본만 교체한다.
async function interruptedHistory(web, read, wait, work) {
  const view = await read(() => window.room.getSnapshot());
  const task = structuredClone(work);
  task.calls = 2;
  task.attempts = ["codex", "claude"].map(provider => ({ provider, attemptId: task.providers[provider].attemptId,
    status: "interrupted", phase: "initial", stepId: "initial-" + provider, revision: task.revision, round: 0,
    role: task.task.writer === provider ? "writer" : "reviewer" }));
  view.history = [task];
  view.confirmed = { [task.taskId]: [] };
  view.revision += 10;
  web.mainFrame.send("room:event", view);
  await read(() => document.querySelector("[data-testid=history]").click());
  await wait("중단된 예약 이력", () => document.querySelectorAll("dialog details").length === 1);
  const note = await read(() => document.querySelector("dialog details p").textContent);
  assert.match(note, /예약 포함 시도 2건 · 실행 확인 0건/, "BUG-088 " + note);
}
