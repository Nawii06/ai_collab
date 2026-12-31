import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Provider } from "../src/core/contracts.ts";
import type { ManualStart, ManualView } from "../src/core/manual.ts";
import { isManualStart, ManualDesk, validatedManual } from "../src/main/manual.ts";

const project = "project-a";
const right = "9명, 18,000,000원";
const wrong = "10명, 20000000원";

function begin(changes: Partial<ManualStart> = {}) {
  const desk = new ManualDesk();
  desk.start({
    requestId: randomUUID(), projectId: project, request: "합성용비보관", subject: "budget",
    assignment: "auto", writer: "claude", aliases: { codex: "A", claude: "B" },
    workflow: "cross", maxRounds: 2, ...changes,
  }, project);
  return desk;
}

function ref(desk: ManualDesk) {
  const { taskId, revision } = desk.snapshot()!;
  return { taskId, revision };
}

function offer(desk: ManualDesk, provider: Provider) {
  const preview = desk.snapshot()!.cards[provider].preview;
  return {
    ...ref(desk), action: "issue", provider, previewId: preview.previewId,
    reviewed: true, subscriptionOnly: true, reshare: !!preview.replyTo,
  } as const;
}

function issue(desk: ManualDesk, provider: Provider) {
  desk.act(offer(desk, provider), project);
  return { ...ref(desk), provider, attemptId: desk.snapshot()!.cards[provider].ticket!.attemptId };
}

function respond(desk: ManualDesk, provider: Provider, text = right) {
  const link = issue(desk, provider);
  desk.act({ ...link, action: "paste", text }, project);
  return link;
}

function saved(desk: ManualDesk): ManualView {
  const serialized = JSON.stringify(desk.persist());
  assert.doesNotMatch(serialized, /합성용비보관|공유금지표식|20000000원|"answer"|"reviewed"|"subscriptionOnly"/);
  return validatedManual(JSON.parse(serialized));
}

for (const assignment of ["auto", "manual"] as const) {
  for (const workflow of ["parallel", "cross", "consensus"] as const) {
    test(`T04-A · D03·D05 | 인계 ${assignment} × ${workflow} · 독립 확보 후 작성자 수정, 상대 재검토`, () => {
      const desk = begin({ assignment, workflow });
      const writer = assignment === "manual" ? "claude" : "codex";
      const reviewer = writer === "codex" ? "claude" : "codex";
      assert.equal(desk.snapshot()!.writer, writer);
      const first = respond(desk, reviewer);
      const draft = desk.snapshot()!.cards[writer].preview;
      assert.equal(draft.replyTo, undefined);
      assert.doesNotMatch(draft.text, /18,000,000|9명/);
      respond(desk, writer, workflow === "parallel" ? right : wrong);
      if (workflow !== "parallel") {
        const before = offer(desk, writer);
        const next = desk.snapshot()!.cards[writer].preview;
        assert.equal(next.replyTo, first.attemptId);
        assert.equal(next.text, "대상 9명\n금액 18,000,000원");
        assert.throws(() => desk.act({ ...before, reshare: false }, project), { code: "consent" });
        const select = { ...ref(desk), provider: writer, previewId: before.previewId, action: "fields" } as const;
        assert.throws(() => desk.act({ ...select, fields: ["unitPrice"] }, project), { code: "fields" });
        desk.act({ ...select, fields: ["amount"] }, project);
        assert.throws(() => desk.act(before, project), { code: "preview" });
        const revision = issue(desk, writer);
        assert.equal(desk.copy(revision, project), "금액 18,000,000원");
        assert.equal(desk.snapshot()!.used, 3);
        desk.act({ ...revision, action: "paste", text: right }, project);
        assert.equal(desk.snapshot()!.rounds, 0);
        assert.equal(desk.snapshot()!.cards[reviewer].preview.replyTo, revision.attemptId);
        respond(desk, reviewer);
      }
      const end = saved(desk);
      const parallel = workflow === "parallel";
      assert.equal(end.used, parallel ? 2 : 4);
      assert.equal(end.maxAttempts, parallel ? 2 : 6);
      assert.equal(end.rounds, parallel ? 0 : 1);
      assert.equal(end.status, "completed");
      assert.deepEqual(end.attempts.map(a => a.phase), parallel ?
        ["initial", "initial"] : ["initial", "initial", "revision", "recheck"]);
      assert.equal(end.attempts.every(a => a.status === "succeeded"), true);
      assert.deepEqual(end.events.map(e => e.seq), end.events.map((_, i) => i + 1));
      const imported = end.events.filter(e => e.origin === "user_input");
      assert.equal(imported.length, end.used);
      assert.ok(imported.every(e => e.source === "user" && e.attemptId));
      assert.equal(new Set(end.events.map(e => e.eventId)).size, end.events.length);
      const issues = end.events.filter(e => e.operation.action === "issue");
      assert.deepEqual(issues.map(e => e.remaining), parallel ? [1, 0] : [5, 4, 3, 2]);
      assert.deepEqual(issues.slice(0, 2).map(e => e.replyTo), [undefined, undefined]);
      if (!parallel) {
        assert.deepEqual(issues[2]?.fields, ["amount"]);
        assert.equal(issues[2]?.replyTo, first.attemptId);
        assert.deepEqual(issues[3]?.fields, ["eligible", "amount"]);
        assert.equal(issues[3]?.replyTo, issues[2]?.attemptId);
      }
    });
  }
}

test("T04-A · D03·D05 | 권한 부족 시 대기, 사용자가 재배정해도 권한·별칭은 유지", () => {
  const desk = begin({ assignment: "manual", scenario: "permission" });
  const blocked = desk.snapshot()!;
  const old = offer(desk, "claude");
  assert.equal(blocked.pending, "role");
  assert.match(blocked.summary, /권한 부족/);
  assert.throws(() => issue(desk, "claude"));
  assert.throws(() => desk.act({ ...ref(desk), action: "choose", choice: "verified" }, project));
  desk.act({ ...ref(desk), action: "choose", choice: "reassign" }, project);
  assert.throws(() => desk.act({ ...old, ...ref(desk) }, project));
  desk.act({ ...ref(desk), action: "pause" }, project);
  assert.throws(() => desk.act({ ...ref(desk), action: "revise", writer: "claude",
    assignment: "manual", aliases: blocked.aliases }, project));
  const after = saved(desk);
  assert.equal(after.writer, "codex");
  assert.deepEqual(after.aliases, blocked.aliases);
  assert.equal(after.used, 0);
  assert.equal(after.cards.claude.preview.role, "reviewer");
  assert.equal(after.cards.codex.preview.role, "writer");
});

test("T04-B · D06 | 예산 B 검산, 동일 오답은 보류하고 원문·잘못된 금액은 재공유하지 않는다", () => {
  for (const valid of [true, false]) {
    const desk = begin({ subject: "budgetB", workflow: "parallel" });
    const value = valid ? "5명, 1500000원" : wrong;
    assert.match(desk.snapshot()!.cards.codex.preview.text, /신청 7명.*취소 2명.*300,000원/s);
    respond(desk, "codex", value);
    respond(desk, "claude", value);
    const done = saved(desk);
    assert.equal(done.status, valid ? "completed" : "waiting_decision");
    assert.match(done.summary, /5명, 1,500,000원.*600,000원/);
    if (!valid) {
      desk.act({ ...ref(desk), action: "choose", choice: "verified" }, project);
      assert.equal(saved(desk).status, "completed");
      assert.match(saved(desk).summary, /사용자 선택.*양쪽 합의 미확인/);
    }
  }
  const bothWrong = begin();
  respond(bothWrong, "claude", wrong);
  respond(bothWrong, "codex", wrong);
  assert.match(saved(bothWrong).summary, /두 반입안 모두 원자료와 불일치/);
  assert.equal(saved(bothWrong).used, 2);
  assert.throws(() => issue(bothWrong, "codex"));
  const untrusted = begin();
  respond(untrusted, "codex", right + "\n공유금지표식");
  respond(untrusted, "claude");
  assert.equal(saved(untrusted).status, "uncertain");
  assert.throws(() => issue(untrusted, "codex"));
});

test("T04-B · D06 | 공지의 제목·본문과 승인 효력을 대조하고 사용자 선택을 검증 성공으로 취급하지 않는다", () => {
  const desk = begin({ subject: "notice" });
  const dates = "제목 3월 19일\n본문 3월 19일";
  respond(desk, "claude", "3월 12일");
  respond(desk, "codex", dates);
  assert.equal(desk.snapshot()!.cards.claude.preview.text, "확인 기한 3월 19일");
  respond(desk, "claude", dates);
  respond(desk, "codex", "3월 19일");
  const valid = saved(desk);
  assert.equal(valid.status, "completed");
  assert.match(valid.summary, /N-02.*참여기업.*N-01 대체.*제목.*3월 19일.*본문.*3월 19일/);
  const mismatch = begin({ subject: "notice", workflow: "parallel" });
  respond(mismatch, "claude", "제목 3월 19일\n본문 3월 12일");
  respond(mismatch, "codex", "3월 19일");
  assert.equal(saved(mismatch).status, "waiting_decision");
  const unknown = begin({ subject: "uncertain" });
  for (const provider of ["codex", "claude"] as const) respond(unknown, provider, dates);
  const blocked = saved(unknown);
  assert.equal(blocked.status, "waiting_decision");
  assert.equal(blocked.used, 2);
  assert.throws(() => desk.act({ ...ref(unknown), action: "choose", choice: "extension" }, project));
  assert.throws(() => unknown.act({ ...ref(unknown), action: "choose", choice: "verified" }, project));
  unknown.act({ ...ref(unknown), action: "choose", choice: "extension" }, project);
  assert.match(saved(unknown).summary, /사용자 선택.*근거 미확인.*제목.*3월 19일.*본문.*3월 19일.*실제 반영·공유 승인 없음/);
  assert.equal(saved(unknown).status, "completed");
});

test("T04-B · D07 | 2번 실패 후 3번 재시도, 4·5번 수정·재검토 이후 잔여 한 건으로 새 회차를 열지 않는다", () => {
  const desk = begin();
  respond(desk, "codex");
  const failed = issue(desk, "claude");
  desk.act({ ...failed, action: "fail" }, project);
  assert.equal(saved(desk).pending, "retry");
  assert.throws(() => desk.act({ ...ref(desk), action: "retry", provider: "codex" }, project));
  desk.act({ ...ref(desk), action: "retry", provider: "claude" }, project);
  assert.equal(desk.snapshot()!.used, 2);
  const replacement = issue(desk, "claude");
  assert.notEqual(failed.attemptId, replacement.attemptId);
  assert.throws(() => desk.act({ ...failed, action: "paste", text: right }, project));
  desk.act({ ...replacement, action: "paste", text: right }, project);
  respond(desk, "codex");
  respond(desk, "claude", wrong);
  const done = saved(desk);
  assert.deepEqual(done.attempts.map(a => a.status), ["succeeded", "failed", "succeeded", "succeeded", "succeeded"]);
  assert.deepEqual([done.used, done.maxAttempts, done.rounds], [5, 6, 1]);
  assert.equal(done.status, "waiting_decision");
  assert.match(done.summary, /다음 회차 시도 부족/);
  assert.throws(() => issue(desk, "codex"));
  const restored = new ManualDesk();
  restored.restore(done);
  restored.act({ ...ref(restored), action: "resume" }, project);
  assert.equal(saved(restored).summary, done.summary);
  assert.throws(() => issue(restored, "codex"));
});

test("T04-B · D07 | 이견이 계속되면 1·2회 계획을 각각 4·6건에서 마감한다", () => {
  for (const maxRounds of [1, 2] as const) {
    const desk = begin({ workflow: "consensus", maxRounds });
    respond(desk, "codex");
    respond(desk, "claude", wrong);
    for (let i = 1; i <= maxRounds; i++) {
      const draft = desk.snapshot()!.cards.codex.preview;
      assert.deepEqual(draft.fields, ["objection"]);
      assert.doesNotMatch(draft.text, /10명|20000000/);
      assert.match(draft.text, /검산 불일치/);
      respond(desk, "codex");
      assert.equal(desk.snapshot()!.rounds, i - 1);
      respond(desk, "claude", wrong);
      assert.equal(desk.snapshot()!.rounds, i);
    }
    const done = saved(desk);
    assert.equal(done.used, done.maxAttempts);
    assert.equal(done.used, 2 + maxRounds * 2);
    assert.equal(done.status, "waiting_decision");
    assert.throws(() => issue(desk, "codex"));
  }
});

test("T04-B · D07 | 작성자 수정 실패 후 재검토할 횟수까지 부족하면 재시도를 예약하지 않는다", () => {
  const desk = begin({ maxRounds: 1 });
  respond(desk, "codex");
  respond(desk, "claude");
  const correction = issue(desk, "codex");
  desk.act({ ...correction, action: "fail" }, project);
  const blocked = saved(desk);
  assert.deepEqual([blocked.used, blocked.maxAttempts, blocked.rounds, blocked.pending], [3, 4, 0, "decision"]);
  assert.throws(() => desk.act({ ...ref(desk), action: "retry", provider: "codex" }, project));
  assert.throws(() => issue(desk, "codex"));
  assert.equal(saved(desk).used, 3);
});

test("T04-B · D07 | 독립 답변 한 건이 빠진 병렬 인계는 사용자 선택으로도 검증 완료할 수 없다", () => {
  const desk = begin({ workflow: "parallel" });
  respond(desk, "codex");
  const ticket = issue(desk, "claude");
  desk.act({ ...ticket, action: "fail" }, project);
  const stopped = saved(desk);
  assert.equal(stopped.status, "waiting_decision");
  assert.equal(stopped.used, 2);
  assert.throws(() => desk.act({ ...ref(desk), action: "choose", choice: "verified" }, project));
  assert.deepEqual(saved(desk), stopped);
});

test("T04-C · D08·D09 | 복구 뒤 미결 두 건 중 하나만 재확인해도 상대 인계문은 계속 잠긴다", () => {
  const original = begin({ workflow: "parallel" });
  const first = issue(original, "claude");
  const second = issue(original, "codex");
  const reopened = new ManualDesk();
  reopened.restore(saved(original));
  reopened.act({ ...ref(reopened), action: "resume" }, project);
  const confirmed = issue(reopened, "codex");
  assert.equal(confirmed.attemptId, second.attemptId);
  assert.throws(() => reopened.copy({ ...first, ...ref(reopened) }, project));
  const again = new ManualDesk();
  again.restore(saved(reopened));
  again.act({ ...ref(again), action: "resume" }, project);
  assert.throws(() => again.copy({ ...confirmed, ...ref(again) }, project));
  assert.equal(respond(again, "claude").attemptId, first.attemptId);
  assert.equal(respond(again, "codex").attemptId, second.attemptId);
  assert.equal(saved(again).status, "completed");
  assert.equal(saved(again).used, 2);
});

test("T04-C · D08·D09 | 복구 시 같은 미결 슬롯과 확정분을 유지하고 재승인 전 복사·반입을 막는다", () => {
  const original = begin();
  respond(original, "codex", wrong);
  respond(original, "claude");
  const old = issue(original, "codex");
  const backup = saved(original);
  assert.equal(backup.cards.codex.confirmAgain, true);
  const desk = new ManualDesk();
  desk.restore(backup);
  assert.equal(desk.snapshot()!.status, "paused");
  assert.equal(desk.snapshot()!.cards.claude.answer, "원문 미보관");
  assert.throws(() => desk.copy(old, project));
  const copy = desk.fork();
  copy.act({ ...ref(copy), action: "cancel" }, project);
  assert.equal(saved(copy).attempts[2]?.status, "interrupted");
  assert.equal(desk.snapshot()!.status, "paused");
  desk.act({ ...ref(desk), action: "resume" }, project);
  const fresh = { ...old, ...ref(desk) };
  assert.throws(() => desk.act({ ...offer(original, "codex"), ...ref(desk) }, project), { code: "preview" });
  assert.throws(() => desk.copy(fresh, project));
  assert.throws(() => desk.act({ ...fresh, action: "paste", text: right }, project));
  assert.throws(() => desk.act({ ...offer(desk, "codex"), reshare: false }, project));
  assert.deepEqual(issue(desk, "codex"), fresh);
  assert.equal(desk.snapshot()!.used, 3);
  assert.equal(desk.copy(fresh, project), "대상 9명\n금액 18,000,000원");
  assert.throws(() => desk.act({ ...old, action: "paste", text: right }, project));
  const confirmed = desk.fork();
  confirmed.act({ ...fresh, action: "paste", text: right }, project);
  respond(confirmed, "claude");
  assert.equal(saved(confirmed).status, "completed");
  assert.equal(saved(confirmed).used, 4);
  assert.equal(saved(desk).used, 3);
});

test("T04-C · D09·D10 | 인계 사건·행위 순서·발췌·역할·시도 변조, 만료된 승인과 금지 인수를 차단한다", () => {
  const desk = begin();
  respond(desk, "codex");
  issue(desk, "claude");
  const data = saved(desk);
  const changes: ((v: ManualView) => void)[] = [
    v => { v.used--; }, v => { v.maxAttempts = 4; }, v => { v.events.reverse(); },
    v => { v.events[1]!.seq = 99; }, v => { v.events[2]!.eventId = v.events[1]!.eventId; },
    v => { v.attempts[0]!.status = "reserved"; }, v => { v.attempts[0]!.role = "reviewer"; },
    v => { v.events[2]!.summary = "공유금지표식"; }, v => { v.request = "공유금지표식"; },
    v => { delete v.cards.claude.confirmAgain; }, v => { v.cards.codex.answer = "원문"; },
    v => { v.cards.claude.preview = { ...v.cards.claude.preview, text: "공유금지표식" }; },
  ];
  for (const change of changes) {
    const copy = structuredClone(data);
    change(copy);
    assert.throws(() => validatedManual(copy), { code: "scope" });
  }
  const { requestId, projectId, subject, request, assignment, writer, aliases } = data;
  const start = { requestId, projectId, subject, request, assignment, writer, aliases };
  for (const change of [{ workflow: "review" }, { scenario: "live" }, { maxRounds: 3 }, { attempts: [] }]) {
    assert.equal(isManualStart({ ...start, ...change }), false);
  }
});
