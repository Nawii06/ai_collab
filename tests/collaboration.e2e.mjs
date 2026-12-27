import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function runCollaboration(win, capture) {
  let timer;
  try {
    await Promise.race([
      inspectRoom(win.webContents, capture),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("T04 모의 화면 시험 시간 초과")), 34_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function inspectRoom(web, capture) {
  const read = (fn, ...args) => web.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`);
  const snapshot = () => read(() => window.room.getSnapshot());
  async function wait(label, fn, ...args) {
    const end = Date.now() + 7500;
    do {
      if (await read(fn, ...args)) return;
      await delay(40);
    } while (Date.now() < end);
    throw new Error("화면 전환 시간 초과 · " + label);
  }
  async function click(id) {
    await wait(id, key => {
      const button = document.querySelector("[data-testid=" + key + "]");
      if (!button?.checkVisibility() || button.disabled) return false;
      button.click();
      return true;
    }, id);
  }
  async function select(id, value) {
    assert.ok(await read((id, value) => {
      const el = document.getElementById(id);
      if (!el?.checkVisibility() || el.disabled) return false;
      el.value = value;
      if (el.value !== value) return false;
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, id, value), id + " 선택 실패");
  }
  async function status(expected) {
    await wait(expected, async name =>
      document.querySelector(".state ." + name)?.checkVisibility() &&
      (await window.room.getSnapshot()).current?.status === name, expected);
    return (await snapshot()).current;
  }
  async function prepare(subject, assignment, workflow, scenario = "normal") {
    await click("new");
    await wait("업무요청", () => document.querySelector("#subject")?.checkVisibility());
    await select("subject", subject);
    await select("assignment", assignment);
    await select("scenario", scenario);
    await click("workflow-" + workflow);
    await wait("실행 전 배정", mode => document.querySelector("[data-testid=workflow-" + mode + "]")
      ?.getAttribute("aria-pressed") === "true" && !!document.querySelector("[data-testid=assignment-reason]")?.innerText, workflow);
  }

  assert.equal((await snapshot()).projectId, "project-a");
  await prepare("notice", "auto", "review");
  assert.ok(await read(() => document.querySelector("[data-panel=claude] .chip").innerText === "작성자" &&
    document.querySelector("[data-testid=assignment-reason]").innerText.includes("권한")));
  await click("run");
  const notice = await status("completed");
  assert.equal(notice.task.writer, "claude");
  assert.equal(notice.task.assignment, "auto");
  assert.equal(notice.calls, 4);
  assert.equal(notice.rounds, 1);
  assert.match(notice.notice.title, /3월 19일/);
  assert.match(notice.notice.body, /3월 19일/);
  assert.match(notice.notice.basis, /승인된 변경 공지/);
  assert.ok(await read(({ title, body, basis }) => {
    const result = document.querySelector(".outcome").innerText;
    return [title, body, basis, "발송 0건"].every(text => result.includes(text)) &&
      !result.includes("3월 12일") && document.querySelector(".agreement").innerText.includes(basis);
  }, notice.notice));
  if (capture) await capture(web, "room-notice.png");

  await click("scope-propose");
  await wait("표시 범위 확인", () => document.querySelector(".approval")?.innerText.includes("검증 상세 포함 → 요약만 보기"));
  assert.deepEqual((await snapshot()).current, notice, "확인 전 작업 변경");
  await click("scope-confirm");
  await wait("요약 적용", () => !!document.querySelector(".outcome[data-format=summary]") &&
    !document.querySelector(".outcome .verification"));
  const summary = (await snapshot()).current;
  assert.equal(summary.format, "summary");
  assert.equal(summary.taskId, notice.taskId);
  assert.equal(summary.calls, notice.calls);
  assert.deepEqual(summary.notice, notice.notice);

  await prepare("uncertain", "auto", "parallel");
  await click("run");
  const uncertain = await status("waiting_approval");
  assert.equal(uncertain.pending, "decision");
  assert.equal(uncertain.notice, undefined);
  assert.ok(await read(() => {
    const choices = document.querySelector("#approval").innerText;
    return choices.includes("3월 12일") && choices.includes("3월 19일") &&
      !document.querySelector("[data-testid=approve]");
  }));
  await click("decision-original");
  const original = await status("completed");
  assert.equal(original.calls, uncertain.calls);
  assert.match(original.notice.title, /3월 12일/);
  assert.match(original.notice.body, /3월 12일/);
  assert.ok(await read(() => document.querySelector(".outcome").innerText.includes("최초 모집안")));

  await prepare("budget", "claude", "parallel", "permission");
  await click("run");
  const blocked = await status("waiting_approval");
  assert.equal(blocked.pending, "role");
  assert.equal(blocked.task.writer, "claude");
  assert.equal(blocked.calls, 0);
  assert.ok(await read(() => document.querySelector("#approval").innerText.includes("권한") &&
    document.querySelector("[data-panel=claude] .chip").innerText === "작성자"));
  await click("decision-reassign");
  const reassigned = await status("completed");
  assert.equal(reassigned.task.writer, "codex");
  assert.equal(reassigned.taskId, blocked.taskId);
  assert.ok(await read(() => {
    const gpt = document.querySelector("[data-panel=codex]");
    const claude = document.querySelector("[data-panel=claude]");
    return gpt.querySelector(".chip").innerText === "작성자" && claude.querySelector(".chip").innerText === "검토자" &&
      gpt.getBoundingClientRect().bottom < claude.getBoundingClientRect().top;
  }));
  console.log("T04-A · 자동·수동 배정, 권한 부족 보류와 사용자 재배정 통과");

  await prepare("budget", "auto", "debate", "conflict");
  await click("run");
  const conflict = await status("waiting_approval");
  assert.equal(conflict.pending, "decision");
  assert.equal(conflict.calls, 6);
  assert.equal(conflict.rounds, 2);
  assert.match(conflict.question, /9명 · 18,000,000원/);
  assert.ok(await read(() => {
    const limits = document.querySelector("[data-testid=limits]").innerText;
    return limits.includes("2/2") && limits.includes("6/6") && !!document.querySelector(".feed .objection") &&
      !document.querySelector(".outcome") && document.querySelector("#approval").checkVisibility();
  }));
  if (capture) await capture(web, "room-decision.png");
  await click("decision-verified");
  const final = await status("completed");
  assert.equal(final.calls, 6);
  assert.equal(final.result.amount, 18_000_000);
  assert.ok(await read(() => document.querySelector(".outcome").innerText.includes("18,000,000원")));
  console.log("T04-B · 공지 A·B, 추가 호출 없는 표시 변경, 2회·6건 후 로컬 검증 선택 통과");

  async function switchTo(project) {
    await select("project", project);
    await wait(project, async id => document.querySelector("#project").value === id &&
      !document.querySelector("#project").disabled && (await window.room.getSnapshot()).projectId === id, project);
  }
  async function searchNotice(expected) {
    await click("history");
    await wait("기록 열기", () => !!document.querySelector("dialog[open] input[type=search]"));
    await read(() => {
      const search = document.querySelector("[data-testid=history-search]");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, "공지 A");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await wait("프로젝트별 검색", count => document.querySelectorAll("dialog[open] details").length === count, expected);
    await read(() => document.querySelector("dialog .modal-heading button").click());
    await wait("기록 닫기", () => !document.querySelector("dialog"));
  }
  await switchTo("project-b");
  assert.equal((await snapshot()).current, null);
  await prepare("budget", "auto", "parallel");
  await click("run");
  const other = await status("completed");
  assert.equal(other.task.projectId, "project-b");
  assert.ok((await snapshot()).history.every(work => work.task.projectId === "project-b"));
  await searchNotice(0);
  await switchTo("project-a");
  const restored = await snapshot();
  assert.deepEqual(restored.current, final);
  assert.ok(restored.history.every(work => work.task.projectId === "project-a" && work.taskId !== other.taskId));
  await searchNotice(1);
  console.log("T04-C · 두 프로젝트 전환, 기록 검색 분리와 완료 작업 복원 통과");
}
