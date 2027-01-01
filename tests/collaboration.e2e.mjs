import assert from "node:assert/strict";
import { clickConsent } from "./consent.e2e.mjs";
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
    if (id === "run") return clickConsent(web, id);
    if (id.startsWith("decision-")) {
      await wait(id, key => {
        const button = document.querySelector("[data-testid=" + key + "]");
        return button?.checkVisibility() && !button.disabled;
      }, id);
      return clickConsent(web, id, true);
    }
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
  async function checkAutomaticReview(work, fields) {
    assert.equal(work.automation?.version, 1);
    assert.ok(work.automation.overlapMs > 0);
    assert.equal(work.calls, 4);
    assert.equal(work.events.filter(e => e.source === "user").length, 0);
    const [revision, recheck] = work.turns.slice(2);
    const initialReview = work.turns.find(t => t.phase === "initial" && t.provider === work.task.reviewer);
    assert.equal(revision.replyTo, initialReview.attemptId);
    assert.equal(recheck.replyTo, revision.attemptId);
    assert.deepEqual([revision.exchange.action, recheck.exchange.action], ["adopt", "confirm"]);
    assert.ok(await read((fields, revisions) => {
      const receipts = [...document.querySelectorAll(".feed .exchange")];
      return receipts.length === 2 && receipts.every((receipt, i) =>
        receipt.dataset.action === revisions[i].action && receipt.innerText.includes(revisions[i].basis) &&
        receipt.innerText.includes(i === 0 ? "GPT → Claude" : "Claude → GPT") && receipt.innerText.includes(fields)) &&
        document.querySelector("[data-testid=auto-scope]").innerText.includes(fields) &&
        document.querySelector("[data-testid=overlap]").innerText.includes("모의 동시 실행 확인") &&
        document.querySelector(".outcome [data-testid=parallel-result]").innerText.includes("모의 동시 실행 확인") &&
        document.querySelector("[data-testid=review-result]").innerText.includes("재검토 일치") &&
        document.querySelector("[data-testid=review-progress]")?.innerText.includes("실제 수정") &&
        document.querySelector("[data-panel=codex] [data-testid=verified-response]").innerText.includes("재검토 확인") &&
        document.querySelector("[data-panel=claude] [data-testid=verified-response]").innerText.includes("검토 반영") &&
        !document.querySelector("#approval");
    }, fields, [revision.exchange, recheck.exchange]));
  }

  assert.equal((await snapshot()).projectId, "project-a");
  await prepare("notice", "auto", "cross");
  assert.ok(await read(() => document.querySelector("[data-panel=claude] .chip").innerText === "작성자" &&
    document.querySelector("[data-testid=assignment-reason]").innerText.includes("권한")));
  assert.ok(await read(() => {
    const scope = document.querySelector("[data-testid=auto-scope]").innerText;
    const storage = document.querySelector("[data-testid=local-storage]").innerText;
    return ["GPT A", "Claude B", "GPT → Claude", "Claude → GPT", "적용 문서·기한·변경 근거",
      "요청 원문 제외", "양쪽 모두 중단"].every(s => scope.includes(s)) &&
      storage.includes("요청 원문") && storage.includes("SQLite에 저장") && storage.includes("상대에게 전달하지 않습니다");
  }));
  await click("run");
  const notice = await status("completed");
  assert.equal(notice.task.writer, "claude");
  assert.equal(notice.task.assignment, "auto");
  assert.equal(notice.calls, 4);
  assert.equal(notice.rounds, 1);
  assert.deepEqual(Object.values(notice.grant.directions).map(direction => direction.minutes), [5, 5]);
  await checkAutomaticReview(notice, "적용 문서·기한·변경 근거");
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
  assert.ok(await read(() => !document.querySelector(".direction")));
  await click("run");
  const uncertain = await status("waiting_decision");
  assert.ok(!Object.hasOwn(uncertain.grant, "directions"));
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

  // 이전 공지의 요청 ID를 시험 창에서 한 번 더 제출한다. 현재 작업과 편집 중인 초안을 바꾸면 안 된다.
  await read(id => {
    const previous = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
    Object.defineProperty(crypto, "randomUUID", { configurable: true, value: () => {
      if (previous) Object.defineProperty(crypto, "randomUUID", previous);
      else delete crypto.randomUUID;
      return id;
    } });
  }, notice.requestId);
  await prepare("notice", "auto", "cross");
  const beforeDuplicate = await snapshot();
  const draft = await read(() => document.querySelector("#request").value);
  await click("run");
  await wait("최초 접수 ID", (taskId, request) => {
    const receipt = document.querySelector("[data-testid=duplicate]")?.innerText;
    return receipt?.includes(taskId) && receipt.includes("추가 실행 없음") &&
      document.querySelector("#request")?.value === request && !document.querySelector("[data-testid=run]").disabled;
  }, notice.taskId, draft);
  assert.deepEqual((await snapshot()).current, beforeDuplicate.current);
  assert.deepEqual((await snapshot()).history, beforeDuplicate.history);
  console.log("08-1 · 중복 요청에 최초 접수 작업 ID 표시, 현재 작업·초안·기록 보존 통과");

  await prepare("budget", "claude", "cross");
  await click("share-edit-codex");
  await click("share-edit-claude");
  await select("share-minutes-codex", "2");
  await select("share-minutes-claude", "4");
  await click("share-deny-claude");
  await click("share-exclude-codex-1");
  await wait("양방향 차단 사유", () => {
    const warning = document.querySelector("[data-testid=share-blocked]")?.innerText;
    return document.querySelector("[data-testid=run]").disabled && warning?.includes("Claude → GPT 전달 차단") &&
      warning.includes("GPT → Claude 필수 항목 누락 · 금액");
  });
  await click("share-deny-claude");
  assert.ok(await read(() => document.querySelector("[data-testid=run]").disabled &&
    document.querySelector("[data-testid=direction-codex]").innerText.includes("인원·취소 근거") &&
    document.querySelector("[data-testid=direction-claude]").innerText.includes("인원·금액·취소 근거")));
  await read(() => document.querySelector("#request").dispatchEvent(new KeyboardEvent("keydown",
    { key: "Enter", bubbles: true, cancelable: true, keyCode: 13 })));
  assert.deepEqual((await snapshot()).current, original);
  await click("share-exclude-codex-1");
  await clickConsent(web, "run", true);
  const assigned = await status("completed");
  for (const [sender, minutes] of [["codex", 2], ["claude", 4]]) {
    assert.deepEqual(assigned.grant.directions[sender], { approved: true, fields: ["인원", "금액", "취소 근거"], minutes });
    assert.ok(await read((from, until) => {
      const scope = document.querySelector("[data-testid=direction-" + from + "]");
      return !scope.querySelector("input,select") && Date.parse(scope.querySelector("time").dateTime) === until;
    }, sender, assigned.grant.issued + minutes * 60_000));
  }
  assert.equal(assigned.task.assignment, "manual");
  assert.equal(assigned.task.writer, "claude");
  assert.equal(assigned.result.amount, 18_000_000);
  await checkAutomaticReview(assigned, "인원·금액·취소 근거");
  console.log("08-1 · 방향별 필수 항목·승인·유효시간 독립 설정, 원문 저장·전달 범위 표시 통과");
  assert.ok(await read(() => document.querySelector("[data-testid=open-copy]") &&
    document.querySelector(".outcome").innerText.includes("외부 발송 없음")));

  await prepare("budget", "auto", "cross", "wrong");
  await click("run");
  const wrong = await status("waiting_decision");
  assert.equal(wrong.calls, 2);
  assert.deepEqual(wrong.turns[0].answer, wrong.turns[1].answer);
  assert.ok(await read(() => document.querySelector("#approval").innerText.includes("원자료 검증에 실패") &&
    !document.querySelector(".exchange,.outcome,[data-testid=review-result]")));
  await click("decision-verified");
  const corrected = await status("completed");
  assert.equal(corrected.calls, wrong.calls);
  assert.equal(corrected.result.amount, 18_000_000);
  assert.ok(await read(() => document.querySelector(".outcome").innerText.includes("미합의") &&
    !document.querySelector("[data-testid=review-result]")));

  await prepare("budget", "auto", "cross", "expired");
  await click("run");
  const expired = await status("cancelled");
  assert.equal(expired.calls, 2);
  assert.equal(expired.turns.length, 0);
  assert.ok(expired.attempts.every(attempt => ["failed", "interrupted"].includes(attempt.status)));
  assert.match(expired.error, /자격/);
  assert.match(expired.error, /양쪽 중단/);
  assert.ok(await read(error => ["request", "coordination"].every(id =>
    document.querySelector("[data-panel=" + id + "]").innerText.includes(error)) &&
    ["codex", "claude"].every(id => document.querySelector("[data-panel=" + id + "] .status:is(.failed,.cancelled)")) &&
    !document.querySelector(".exchange,.outcome,[data-testid=verified-response],[data-testid=retry]"), expired.error));
  await delay(900);
  assert.deepEqual((await snapshot()).current, expired, "자격 상실 이후 재예약 또는 늦은 응답 반영");
  console.log("08-1 모의 화면 · 자동·직접 배정 후 양방향 조율, 동일 오답 차단, 자격 상실 시 양쪽 중단 통과");

  await prepare("budget", "claude", "parallel", "permission");
  await click("run");
  const blocked = await status("waiting_decision");
  assert.equal(blocked.pending, "role");
  assert.equal(blocked.task.writer, "claude");
  assert.equal(blocked.calls, 0);
  assert.ok(await read(() => document.querySelector("#approval").innerText.includes("권한") &&
    document.querySelector("[data-panel=claude] .chip").innerText === "작성자"));
  await click("decision-reassign");
  const reassigned = await status("completed");
  assert.equal(reassigned.task.writer, "codex");
  assert.equal(reassigned.taskId, blocked.taskId);
  assert.ok(await read(() => document.querySelector("[data-testid=auto-scope]").innerText.includes("상대 자료 전달 없음") &&
    !document.querySelector(".feed .exchange")));
  assert.ok(await read(() => {
    const gpt = document.querySelector("[data-panel=codex]");
    const claude = document.querySelector("[data-panel=claude]");
    return gpt.querySelector(".chip").innerText === "작성자" && claude.querySelector(".chip").innerText === "검토자" &&
      gpt.getBoundingClientRect().bottom < claude.getBoundingClientRect().top;
  }));
  console.log("T04-A · 자동·수동 배정, 권한 부족 보류와 사용자 재배정 통과");

  await prepare("budget", "auto", "consensus", "conflict");
  await click("run");
  const conflict = await status("waiting_decision");
  assert.equal(conflict.pending, "decision");
  assert.equal(conflict.calls, 6);
  assert.equal(conflict.rounds, 2);
  assert.match(conflict.question, /9명 · 18,000,000원/);
  assert.ok(await read(() => {
    const notes = [...document.querySelectorAll(".feed [data-testid=review-progress]")];
    return notes.length === 2 && notes[0].innerText.includes("표현만 바뀐 지적") &&
      notes.every((note, i) => note.dataset.round === String(i + 1) &&
        note.innerText.includes("진전 없음") && note.innerText.includes("미해결 이견"));
  }), "이견 2회와 시도 6건을 별도 표시");
  assert.ok(await read(() => {
    const limits = document.querySelector("[data-testid=limits]").innerText;
    return limits.includes("재검토 2/2") && limits.includes("6/6") && !!document.querySelector(".feed .objection") &&
      !document.querySelector(".outcome") && document.querySelector("#approval").checkVisibility();
  }));
  if (capture) await capture(web, "room-decision.png");
  await click("decision-verified");
  const final = await status("completed");
  assert.equal(final.calls, 6);
  assert.equal(final.result.amount, 18_000_000);
  assert.ok(await read(() => document.querySelector(".outcome").innerText.includes("18,000,000원") &&
    document.querySelector(".feed .exchange[data-action=dispute]") && !document.querySelector("[data-testid=review-result]")));
  console.log("T04-B · 공지 A·B, 추가 호출 없는 표시 변경, 수정 2회·재검토 2회·6건 후 로컬 검증 선택 통과");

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
