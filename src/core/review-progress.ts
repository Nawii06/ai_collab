import { verifyBudget } from "./budget.ts";
import {
  attemptLimit, completedRounds, effectiveNotice, evidenceFor, excerpt, exchangeFor,
  hasScope, remainingMs, same, sameExchange, type Evidence, type Excerpt, type Turn,
} from "./collaboration.ts";
import { verifyComparison } from "./comparison.ts";
import type { RoomTask } from "./room.ts";

// 0은 독립 응답 둘의 동일 오류다. 재검토 횟수나 승인·실행·종료 판정에 더하지 않는다.
export type ReviewProgress = Readonly<{
  round: number;
  corrected: boolean;
  newEvidence: boolean;
  repeatedOmission: boolean;
  reworded: boolean;
  unresolved: boolean;
  disagreement: boolean;
  progressed: boolean;
}>;

// 승인한 원자료에서 직접 확인한 항목만 비교한다. 판본과 전후 값·위치는 excerpt에서 검증된다.
function verifiedFacts(source: Evidence, value: Excerpt): string[] {
  if (source.type === "comparison" && value.type === "comparison") return value.rows.map(row => row.clause);
  if (source.type === "budget" && value.type === "budget") {
    const checked = verifyBudget(source);
    return checked.eligible === value.eligible && checked.amount === value.amount ? ["취소 제외"] : [];
  }
  return source.type === "notice" && value.type === "notice" && effectiveNotice(source) &&
    value.priority === "extension" ? ["변경 공지 적용"] : [];
}

type Observation = { turn: Turn; value: Excerpt; facts: string[] };

// 화면에는 확정된 성공 시도와 그 응답 사건이 함께 있는 경우만 표시한다.
// 복구된 과거 기록의 기한은 응답 당시를 기준으로 삼는다. 재승인이나 새 실행 권한을 발급하지 않는다.
function observation(work: RoomTask, source: Evidence, role: "writer" | "reviewer", round: number,
  peer?: Observation): Observation | undefined {
  const phase = round === 0 ? "initial" : role === "writer" ? "revision" : "recheck";
  const [turn, extra] = work.turns.filter(t => t.role === role && t.round === round);
  if (!turn || extra || turn.phase !== phase || turn.provider !== work.task[role] || !turn.attemptId ||
      turn.projectId !== work.task.projectId || turn.taskId !== work.taskId || turn.revision !== work.revision ||
      turn.replyTo !== peer?.turn.attemptId || turn.stepId !== [phase, role, round].join("-")) return;
  const attempt = work.attempts.find(a => a.attemptId === turn.attemptId);
  if (attempt?.status !== "succeeded" || attempt.revision !== work.revision || attempt.role !== role ||
      attempt.phase !== phase || attempt.provider !== turn.provider || attempt.round !== round ||
      attempt.stepId !== turn.stepId || attempt.replyTo !== turn.replyTo) return;
  const [start, response, surplus] = work.events.filter(e => e.attemptId === turn.attemptId);
  if (start?.kind !== "status" || !response || surplus || start.source !== turn.provider ||
      start.taskId !== work.taskId || response.taskId !== work.taskId || response.source !== turn.provider ||
      response.kind !== turn.kind || response.summary !== turn.summary || response.seq <= start.seq) return;
  const at = Date.parse(start.at);
  const end = Date.parse(response.at);
  // elapsedMs는 중단·복구·재승인 체크포인트 전용이다. 누적 기한 집행은 기존 원장에서 맡는다.
  if (start.elapsedMs !== undefined || response.elapsedMs !== undefined ||
      !(end >= at) || remainingMs(work, turn.provider, at) <= 0 ||
      remainingMs(work, "codex", end) <= 0 || remainingMs(work, "claude", end) <= 0 ||
      start.tick === undefined || response.tick === undefined || !(start.tick >= 0) ||
      !(response.tick >= start.tick) || response.tick > Number.MAX_SAFE_INTEGER ||
      response.tick - start.tick >= Math.min(remainingMs(work, "codex", at), remainingMs(work, "claude", at))) return;
  const value = excerpt(source, turn.answer);
  if (!value || !sameExchange(peer && exchangeFor(source, peer.value, phase, same(peer.value, value)), turn.exchange)) return;
  return { turn, value, facts: verifiedFacts(source, value) };
}

// 사용자 요청·원문·근거 문자열을 저장하거나 다음 제공자에게 보내지 않는 파생 진단이다.
export function reviewProgress(work: RoomTask): ReviewProgress[] {
  const { task, calls, attempts, rounds } = work;
  if ((task.workflow !== "cross" && task.workflow !== "consensus") || (task.maxRounds !== 1 && task.maxRounds !== 2) ||
      task.writer === task.reviewer || task.taskId !== work.taskId ||
      work.automation?.version !== 1 || !hasScope(work) || work.stopIntent === "risk" || work.stopIntent === "cancel" ||
      work.status === "cancelled" || work.status === "uncertain" || work.pending === "share" || work.pending === "role" ||
      calls !== attempts.length || calls > work.maxAttempts || new Set(attempts.map(a => a.attemptId)).size !== calls ||
      work.maxAttempts !== attemptLimit(task.workflow, task.maxRounds) || rounds !== completedRounds(work) ||
      attempts.filter(a => a.status === "succeeded").length !== work.turns.length) return [];
  const source = evidenceFor(work.subject);
  if (source.type === "notice" && !effectiveNotice(source) || work.subject === "ambiguous" || work.subject === "semantic") return [];
  const required = source.type === "comparison" ? verifyComparison(source).rows.map(r => r.clause)
    : [source.type === "budget" ? "취소 제외" : "변경 공지 적용"];
  let writer = observation(work, source, "writer", 0);
  let reviewer = observation(work, source, "reviewer", 0);
  if (!writer || !reviewer) return [];
  if (same(writer.value, reviewer.value) && writer.facts.length < required.length) {
    return rounds ? [] : [{ round: 0, corrected: false, newEvidence: false, reworded: false,
      repeatedOmission: source.type !== "notice", disagreement: false, unresolved: true, progressed: false }];
  }
  const known = new Set([...writer.facts, ...reviewer.facts]);
  const results: ReviewProgress[] = [];
  for (let round = 1; round <= rounds; round++) {
    const revision = observation(work, source, "writer", round, reviewer);
    if (!revision) return [];
    const review = observation(work, source, "reviewer", round, revision);
    if (!review) return [];
    const prior = writer.facts;
    const corrected = prior.every(fact => revision.facts.includes(fact)) && revision.facts.length > prior.length;
    const previousReview = reviewer.facts;
    const repeatedOmission = source.type !== "notice" && required.some(fact =>
      (!prior.includes(fact) && !revision.facts.includes(fact)) ||
      (!previousReview.includes(fact) && !review.facts.includes(fact)));
    const disagreement = !same(revision.value, review.value);
    const unresolved = disagreement || revision.facts.length < required.length || revision.turn.exchange?.action !== "adopt";
    // 작성자가 앞서 받은 근거를 채택하거나 같은 근거가 다시 등장해도 새 근거로 세지 않는다.
    const before = known.size;
    for (const fact of [...revision.facts, ...review.facts]) known.add(fact);
    const newEvidence = known.size > before;
    const reworded = disagreement && same(writer.value, revision.value) && same(reviewer.value, review.value) &&
      reviewer.turn.summary !== review.turn.summary;
    results.push({ round, corrected, newEvidence, repeatedOmission, reworded,
      unresolved, disagreement, progressed: corrected || newEvidence });
    writer = revision;
    reviewer = review;
  }
  return results;
}
