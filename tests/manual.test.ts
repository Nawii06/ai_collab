import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Provider } from "../src/core/contracts.ts";
import type { ManualAction, ManualStart } from "../src/core/manual.ts";
import { isManualAction, isManualCopy, isManualStart, ManualDesk } from "../src/main/manual.ts";

const project = "project-a";
function start(): ManualStart {
  return {
    requestId: randomUUID(), projectId: project, subject: "budget", request: "합성 요청 · 외부 공유 금지",
    assignment: "auto", writer: "claude", aliases: { codex: "A", claude: "B" },
  };
}
function ref(desk: ManualDesk) {
  const { taskId, revision } = desk.snapshot()!;
  return { taskId, revision };
}
function confirm(desk: ManualDesk, provider: Provider) {
  const previewId = desk.snapshot()!.cards[provider].preview.previewId;
  return { ...ref(desk), action: "issue", provider, previewId, reviewed: true, subscriptionOnly: true } as const;
}
function issue(desk: ManualDesk, provider: Provider) {
  desk.act(confirm(desk, provider), project);
  const attemptId = desk.snapshot()!.cards[provider].ticket!.attemptId;
  return { ...ref(desk), provider, attemptId };
}

test("T03-B · D02 | 인계 준비 중복·미확인 발행·개별 발췌 변경과 명시적인 복사를 검사한다", () => {
  const desk = new ManualDesk();
  const input = start();
  desk.start(input, project);
  const initial = desk.snapshot()!;
  desk.start(input, project);
  assert.deepEqual(desk.snapshot(), initial);
  assert.equal(initial.status, "waiting_approval");
  assert.equal(initial.writer, "codex");
  assert.equal(initial.used, 0);
  assert.equal(initial.cards.codex.preview.role, "writer");
  assert.equal(initial.cards.claude.preview.role, "reviewer");
  assert.throws(() => desk.start(start(), project), { code: "pending" });
  assert.throws(() => desk.start(start(), "project-b"), { code: "scope" });
  for (const change of [{ reviewed: false }, { subscriptionOnly: false }]) {
    assert.throws(() => desk.act({ ...confirm(desk, "codex"), ...change }, project), { code: "consent" });
  }
  const old = confirm(desk, "claude");
  desk.act({ ...ref(desk), action: "fields", provider: "claude", previewId: old.previewId, fields: ["cancelled"] }, project);
  assert.throws(() => desk.act(old, project), { code: "preview" });
  assert.equal(desk.snapshot()!.used, 0);
  const valid = confirm(desk, "claude");
  const b = issue(desk, "claude");
  desk.act(valid, project);
  assert.equal(desk.snapshot()!.used, 1);
  const a = issue(desk, "codex");
  for (let i = 0; i < 2; i++) {
    assert.equal(desk.copy(b, project), "취소 1명");
    assert.equal(desk.copy(a, project), "신청 10명\n취소 1명\n단가 2,000,000원");
  }
  assert.equal(desk.snapshot()!.used, 2);
  assert.equal(desk.snapshot()!.status, "waiting_handoff");
  assert.throws(() => desk.copy(b, "project-b"), { code: "scope" });
  assert.throws(() => desk.copy({ ...b, attemptId: a.attemptId }, project), { code: "scope" });
  assert.throws(() => desk.act({ ...ref(desk), action: "fields", provider: "claude", previewId: valid.previewId,
    fields: ["unitPrice"] }, project), { code: "pending" });
});

test("T03-B · D02 | 인계 답변의 연결·크기·문자를 확인하고 재반입과 잘못된 반입은 결과에 영향이 없다", () => {
  const desk = new ManualDesk();
  desk.start(start(), project);
  const a = issue(desk, "codex");
  const b = issue(desk, "claude");
  const paste = { ...a, action: "paste", text: "9명, 18000000원" } as const;
  const before = desk.snapshot();
  for (const change of [{ taskId: randomUUID() }, { attemptId: b.attemptId }, { provider: "claude" }, { revision: 2 }] as const) {
    assert.throws(() => desk.act({ ...paste, ...change }, project), { code: "scope" });
  }
  assert.throws(() => desk.act(paste, "project-b"), { code: "scope" });
  assert.deepEqual(desk.snapshot(), before);
  for (const text of [" ", "\u0000제어", "한".repeat(1366)]) {
    desk.act({ ...paste, text }, project);
    const card = desk.snapshot()!.cards.codex;
    assert.ok(card.error);
    assert.equal(card.answer, undefined);
    assert.equal(card.ticket?.attemptId, a.attemptId);
  }
  desk.act(paste, project);
  const accepted = desk.snapshot()!;
  assert.equal(accepted.cards.codex.error, undefined);
  assert.equal(accepted.cards.codex.label, "사용자 입력 · 출처 미검증");
  assert.equal(accepted.cards.codex.answer, paste.text);
  assert.equal(accepted.cards.claude.answer, undefined);
  assert.equal(accepted.status, "waiting_handoff");
  assert.throws(() => desk.act(paste, project), { code: "duplicate" });
  assert.throws(() => desk.copy(a, project), { code: "scope" });
  desk.act({ ...b, action: "paste", text: "9명, 18,000,000원" }, project);
  assert.match(desk.snapshot()!.summary, /로컬 검산 완료.*9명, 18,000,000원.*2,000,000원/);
  assert.equal(desk.snapshot()!.status, "completed");
  assert.equal(desk.active, false);
});

test("T03-B · D09 | 발행 전 중단·역할과 별칭 변경·재개 시 이전 동의를 무효화한다", () => {
  const desk = new ManualDesk();
  desk.start(start(), project);
  const old = confirm(desk, "codex");
  desk.act({ ...ref(desk), action: "pause" }, project);
  const staleResume = { ...ref(desk), action: "resume" } as const;
  assert.throws(() => issue(desk, "codex"), { code: "scope" });
  desk.act({ ...ref(desk), action: "revise", assignment: "manual", writer: "claude",
    aliases: { codex: "B", claude: "A" } }, project);
  assert.throws(() => desk.act(staleResume, project), { code: "scope" });
  desk.act({ ...ref(desk), action: "resume" }, project);
  assert.throws(() => desk.act(old, project), { code: "scope" });
  assert.throws(() => desk.act({ ...old, ...ref(desk) }, project), { code: "preview" });
  const view = desk.snapshot()!;
  assert.equal(view.cards.codex.preview.role, "reviewer");
  assert.equal(view.cards.codex.preview.alias, "B");
  assert.equal(view.cards.claude.preview.role, "writer");
  assert.equal(view.cards.claude.preview.alias, "A");
  assert.equal(view.used, 0);
  assert.equal(view.status, "waiting_approval");
});

test("T03-B · D09 | 정지 전 미결 답변·취소 뒤 늦은 반입·다른 작업의 과거 시도를 차단한다", () => {
  const desk = new ManualDesk();
  const input = start();
  desk.start(input, project);
  const a = issue(desk, "codex");
  const late = { ...a, action: "paste", text: "이전 답변" } as const;
  desk.act({ ...ref(desk), action: "pause" }, project);
  assert.throws(() => desk.act({ ...late, ...ref(desk) }, project), { code: "scope" });
  assert.throws(() => desk.copy({ ...a, ...ref(desk) }, project), { code: "scope" });
  assert.throws(() => desk.act({ ...ref(desk), action: "revise", assignment: "manual", writer: "claude",
    aliases: input.aliases }, project), { code: "scope" });
  desk.act({ ...ref(desk), action: "resume" }, project);
  assert.throws(() => desk.act(late, project), { code: "scope" });
  assert.equal(desk.snapshot()!.used, 1);
  desk.act({ ...late, ...ref(desk) }, project);
  const b = issue(desk, "claude");
  desk.act({ ...ref(desk), action: "cancel" }, project);
  const cancelled = desk.snapshot()!;
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.cards.codex.answer, late.text);
  assert.match(cancelled.summary, /취소 확인.*확인할 수 없습니다/);
  assert.throws(() => desk.act({ ...b, action: "paste", text: "지연" }, project), { code: "scope" });
  desk.start(start(), project);
  issue(desk, "codex");
  assert.throws(() => desk.act(late, project), { code: "scope" });
  assert.throws(() => desk.act({ ...late, ...ref(desk) }, project), { code: "scope" });
  assert.equal(desk.snapshot()!.cards.codex.answer, undefined);
  assert.throws(() => desk.clear(), { code: "pending" });
  desk.act({ ...ref(desk), action: "cancel" }, project);
  desk.clear();
  assert.equal(desk.snapshot(), null);
  assert.equal(desk.active, false);
  assert.throws(() => desk.start(input, project), { code: "duplicate" });
});

test("T03-B · D02 | 합성 공지는 변경 기한과 승인 근거를 대조하고 출처나 실행 완료를 추정하지 않는다", () => {
  for (const subject of ["notice", "uncertain"] as const) {
    const desk = new ManualDesk();
    desk.start({ ...start(), subject, writer: "codex" }, project);
    assert.equal(desk.snapshot()!.writer, "claude");
    for (const p of ["codex", "claude"] as const) {
      desk.act({ ...issue(desk, p), action: "paste", text: "3월 19일" }, project);
    }
    assert.equal(desk.snapshot()!.status, subject === "notice" ? "completed" : "waiting_decision");
    if (subject === "uncertain") assert.equal(desk.snapshot()!.pending, "decision");
    assert.match(desk.snapshot()!.summary, subject === "notice" ? /변경 기한 3월 19일 일치/ : /승인 근거/);
  }
});

test("T03-C · D12 | 실행 태그와 출처 주장은 카드의 텍스트로만 남고 기록과 상대 인계문으로 전파되지 않는다", () => {
  const desk = new ManualDesk();
  desk.start(start(), project);
  const text = "9명, 18000000원\n<script>합성비공개</script> 확인 완료";
  desk.act({ ...issue(desk, "codex"), action: "paste", text }, project);
  const b = issue(desk, "claude");
  assert.doesNotMatch(desk.copy(b, project), /script|합성비공개|외부 공유 금지/);
  desk.act({ ...b, action: "paste", text: "9명, 18000000원" }, project);
  const view = desk.snapshot()!;
  assert.equal(view.status, "uncertain");
  assert.equal(view.cards.codex.answer, text);
  assert.doesNotMatch(JSON.stringify([view.events, view.cards.claude, view.summary]), /script|합성비공개|외부 공유 금지/);
  view.cards.codex.answer = "위조";
  assert.equal(desk.snapshot()!.cards.codex.answer, text);
});

test("T03-C · D12 | 인계 요청은 허용 목록으로 검사하고 숨은 속성·접근자·실행 인수·범위 밖 필드를 거부한다", () => {
  const input = start();
  const extra = () => assert.fail("입력 접근자 호출 금지");
  for (const invalid of [
    { ...input, mode: "live" }, { ...input, request: "가\u0000" }, { ...input, request: "가".repeat(2001) },
    { ...input, aliases: { codex: "누구", claude: "B" } }, { ...input, subject: "path" },
    Object.defineProperty({ ...input }, "request", { get: extra }), Object.create(input),
  ]) assert.equal(isManualStart(invalid), false);
  const desk = new ManualDesk();
  desk.start(input, project);
  const p = confirm(desk, "codex");
  const change: ManualAction = { ...ref(desk), action: "fields", provider: "codex", previewId: p.previewId,
    fields: ["original"] };
  assert.throws(() => desk.act(change, project), { code: "fields" });
  // 금액은 재공유 단계에서만 허용되므로 발췌를 실제 단계에 대조한다.
  assert.throws(() => desk.act({ ...change, fields: ["amount"] }, project), { code: "fields" });
  for (const invalid of [
    { ...p, action: "post" }, { ...p, reviewed: "true" }, { ...p, path: "파일" }, { ...p, provider: "__proto__" },
    Object.defineProperty({ ...p }, "action", { get: extra }), { ...change, fields: [] },
    { ...change, fields: ["cancelled", "cancelled"] }, { ...change, fields: ["raw"] },
    { ...change, fields: ["original", ,] }, { ...change, fields: Object.defineProperty(["x"], 0, { get: extra }) },
  ]) assert.equal(isManualAction(invalid), false);
  const ticket = issue(desk, "codex");
  assert.equal(isManualCopy(ticket), true);
  assert.equal(isManualCopy({ ...ticket, text: "변조" }), false);
  assert.equal(isManualCopy({ ...ticket, action: "auto" }), false);
});
