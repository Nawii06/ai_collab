import { isSampleA, readBudget, sampleA, verifyBudget, won, type BudgetInput, type BudgetResult } from "./budget.ts";
import type { Provider, Workflow } from "./contracts.ts";
import {
  comparisonExcerpt, comparisonFields, comparisonSource, describeComparison, isComparison, sameComparison,
  verifyComparison, type ComparisonAnswer, type ComparisonSource,
} from "./comparison.ts";
import type { CreateInput, RoomTask, RunAttempt, Sharing, Subject } from "./room.ts";

// 이전 SQLite 기록의 형식 검사용 절대 상한. 실제 예약은 해당 작업의 설정으로 제한한다.
export const callLimit = 6;
export function attemptLimit(workflow: Workflow, maxRounds: 1 | 2): 2 | 4 | 6 {
  if ((maxRounds !== 1 && maxRounds !== 2) ||
      (workflow !== "parallel" && workflow !== "cross" && workflow !== "consensus")) {
    throw new Error("협업 방식과 회차를 확인하세요.");
  }
  return workflow === "parallel" ? 2 : maxRounds === 1 ? 4 : 6;
}

export function revocable(work: RoomTask) {
  return hasScope(work) && work.stopIntent !== "risk" &&
    (["running", "stopping", "paused", "waiting_approval", "waiting_decision"].includes(work.status) || canRetryReview(work));
}

export function canRetryReview(work: RoomTask): boolean {
  const { mode, writer, reviewer, workflow, maxRounds } = work.task;
  return mode === "mock" && hasScope(work) && work.status === "failed" && work.scenario === "failure" &&
    work.providers[writer].status === "completed" && work.providers[reviewer].status === "failed" &&
    work.attempts.some(a => a.status === "failed" && a.provider === reviewer && a.phase === "initial" &&
      a.revision === work.revision && a.attemptId === work.providers[reviewer].attemptId) &&
    !work.attempts.some(a => a.status === "reserved" || a.status === "uncertain") &&
    work.calls === work.attempts.length && work.calls >= 2 && work.calls < work.maxAttempts &&
    work.maxAttempts === attemptLimit(workflow, maxRounds);
}

// 구버전은 수정 직후 다음 회차의 challenge가 있을 때만 재검토가 입증된다.
export function completedRounds(work: RoomTask): number {
  const { workflow, writer, reviewer, maxRounds } = work.task;
  const [first, second] = work.turns;
  if (workflow === "parallel" || first?.phase !== "initial" || second?.phase !== "initial" ||
      first.round !== 0 || second.round !== 0 || first.provider === second.provider) return 0;
  let count = 0;
  for (let round = 1; round <= maxRounds; round++) {
    const start = 2 * round;
    if (work.legacy) {
      const review = work.turns[start];
      if (review?.phase !== "challenge" || review.provider !== reviewer || review.round !== round || round === maxRounds) break;
    }
    const index = start + (work.legacy ? 1 : 0);
    const revision = work.turns[index];
    const next = work.turns[index + 1];
    if (revision?.phase !== "revision" || revision.provider !== writer || revision.round !== round ||
        next?.phase !== (work.legacy ? "challenge" : "recheck") || next.provider !== reviewer ||
        next.round !== round + (work.legacy ? 1 : 0)) break;
    count++;
  }
  return count;
}
export const sample = sampleA;
export const sampleB = Object.freeze({ applicants: 7, cancelled: 2, unitPrice: 300_000 });
type Notice = { title: string; body: string; basis: string };
type Priority = "original" | "extension";
type Phase = RunAttempt["phase"];
export type NoticeEvidence = {
  type: "notice"; original: string; extension: string; approved: boolean;
  originalId: string; extensionId: string; originalScope: string; extensionScope: string; replaces: string;
};
export type Evidence =
  | ({ type: "budget" } & BudgetInput)
  | NoticeEvidence | ComparisonSource;
type Figures = { type: "budget"; eligible: number; amount: number };
export type Answer = Figures | ({ type: "notice" } & Notice) | ComparisonAnswer;
export type Excerpt = Figures | { type: "notice"; priority: Priority; deadline: string } | ComparisonAnswer;

type Binding = { projectId: string; taskId: string; revision: number; stepId: string; attemptId: string; replyTo?: string };
export type Exchange = {
  fields: string[];
  basis: string;
  action: "adopt" | "confirm" | "dispute";
};
export type Turn = Partial<Binding> & {
  provider: Provider;
  phase: Phase | "challenge";
  role?: RunAttempt["role"];
  round: number;
  kind: "proposal" | "evidence" | "objection";
  summary: string;
  answer: Answer;
  exchange?: Exchange;
};

export type Job = Partial<Binding> & {
  document?: string;
  automatic?: boolean;
  ordinal?: number;
  provider: Provider;
  role: "writer" | "reviewer";
  workflow: Workflow;
  phase: Phase;
  round: number;
  evidence: Evidence;
  conflict: boolean;
  wrong: boolean;
  peer?: Excerpt;
  shared: string;
};

export type Outcome = { result?: BudgetResult; notice?: Notice; comparison?: ComparisonAnswer; verification: string };
export type Plan =
  | { kind: "send"; jobs: Job[] }
  | { kind: "decide"; reason: string }
  | { kind: "finish"; outcome: Outcome };

const names = { codex: "GPT", claude: "Claude" };

// 권한 부족 시나리오는 요청한 작성자의 작성 도구만 제한한다. 검토 권한은 유지한다.
export function assign(input: CreateInput, proposal?: Provider): { writer: Provider; reason: string; blocked: boolean } {
  const manual = input.assignment === "manual";
  const budget = input.subject === undefined || input.subject === "budget" || input.subject === "budgetB";
  const preferred = manual ? input.writer : budget ? "codex" : "claude";
  const tool = budget ? "예산 산출" : isComparison(input.subject) ? "판본 비교" : "안내문 작성";
  const allowed = (p: Provider) => input.scenario !== "permission" || p !== preferred;
  if (!allowed(preferred)) {
    const writer: Provider = preferred === "codex" ? "claude" : "codex";
    const reason = `${names[preferred]}에 ${tool} 권한이 없습니다. ${names[writer]}로 작성자를 바꾸시겠습니까?`;
    return { writer: preferred, blocked: true, reason };
  }
  if (!manual && (proposal === "codex" || proposal === "claude") && allowed(proposal)) {
    return { writer: proposal, blocked: false, reason: `${tool} 권한을 확인해 ${names[proposal]} 지정 제안을 반영했습니다.` };
  }
  return {
    writer: preferred, blocked: false,
    reason: `${manual ? "직접 지정" : "자동 배정"} · ${names[preferred]}의 ${tool} 권한을 확인했습니다.`,
  };
}

export function evidenceFor(subject: Subject): Evidence {
  if (isComparison(subject)) return comparisonSource(subject);
  if (subject === "budget" || subject === "budgetB") return { type: "budget", ...(subject === "budget" ? sample : sampleB) };
  return {
    type: "notice", original: "3월 12일", extension: "3월 19일", approved: subject === "notice",
    originalId: "N-01", extensionId: "N-02", originalScope: "참여기업", extensionScope: "참여기업", replaces: "N-01",
  };
}

// 합성 공지 A의 대체 관계와 적용 대상을 확인한다. 날짜의 선후만으로 효력을 추정하지 않는다.
export function matchesNoticeDocuments(source: NoticeEvidence): boolean {
  return source.originalId === "N-01" && source.extensionId === "N-02" &&
    source.originalScope === "참여기업" && source.extensionScope === source.originalScope &&
    source.replaces === source.originalId;
}

export function effectiveNotice(source: NoticeEvidence): boolean {
  return source.approved === true && matchesNoticeDocuments(source);
}

// 승인·문서 관계를 입증할 수 없으면 합의를 확인하기 전부터 판단 대기로 보낸다.
export function noticeDecision(source: NoticeEvidence): Extract<Plan, { kind: "decide" }> | null {
  if (effectiveNotice(source)) return null;
  const reason = source.approved !== true ? "변경 승인"
    : source.originalId !== "N-01" || source.extensionId !== "N-02" ? "문서 식별자"
    : source.originalScope !== "참여기업" || source.extensionScope !== source.originalScope ? "적용 대상 일치"
    : "대체 관계";
  return { kind: "decide", reason: `${reason} 미확인으로 효력이 불분명합니다. 최초 모집안과 변경 공지 중 적용할 기한을 선택하세요.` };
}

export function makeNotice(source: NoticeEvidence, priority: Priority): Notice {
  const deadline = source[priority];
  const basis = priority === "original"
    ? `최초 모집안 ${source.originalId} · ${source.originalScope}`
    : effectiveNotice(source)
      ? `승인된 변경 공지 ${source.extensionId} · ${source.extensionScope} · ${source.originalId} 대체`
      : `변경 공지 ${source.extensionId} · ${source.extensionScope} · 대체 효력 미확인`;
  return {
    title: `[참여기업 안내] ${deadline} 회신 요청`,
    body: `참여기업 담당자님, 참여 여부를 ${deadline}까지 회신해 주세요.`,
    basis: `${basis} · ${deadline}`,
  };
}

// 임의 문자열이나 원문은 전달하지 않는다. 합성 근거에서 재구성 가능한 값만 허용한다.
export function excerpt(source: Evidence, value: unknown): Excerpt | null {
  if (source.type === "comparison") return comparisonExcerpt(source, value);
  if (!value || typeof value !== "object") return null;
  const answer = value as Partial<Answer>;
  if (source.type === "budget" && answer.type === "budget") {
    const { applicants, cancelled, unitPrice } = readBudget(source);
    const { eligible, amount } = answer;
    if ((eligible === applicants - cancelled || (isSampleA(source) && eligible === applicants)) && amount === eligible * unitPrice) {
      return { type: "budget", eligible, amount };
    }
  }
  if (source.type === "notice" && answer.type === "notice") {
    for (const priority of ["original", "extension"] as const) {
      const expected = makeNotice(source, priority);
      if (answer.title === expected.title && answer.body === expected.body && answer.basis === expected.basis) {
        return { type: "notice", priority, deadline: source[priority] };
      }
    }
  }
  return null;
}

export function describe(value: Excerpt): string {
  if (value.type === "comparison") return describeComparison(value);
  return value.type === "budget"
    ? `${value.eligible}명 · ${won(value.amount)}`
    : `${value.priority === "original" ? "모집안" : "변경 공지"} · 회신 기한 ${value.deadline}`;
}

export function same(a: Excerpt, b: Excerpt): boolean {
  if (a.type === "comparison" && b.type === "comparison") return sameComparison(a, b);
  return a.type === "budget" && b.type === "budget"
    ? a.eligible === b.eligible && a.amount === b.amount
    : a.type === "notice" && b.type === "notice" && a.priority === b.priority && a.deadline === b.deadline;
}

// 허용된 원자료와 직전 공개 결과만으로 전달 근거를 재구성한다. 원문과 파일 경로는 쓰지 않는다.
export function reviewBasis(evidence: Evidence, peer: Excerpt): string {
  if (evidence.type === "comparison" && peer.type === "comparison" && comparisonExcerpt(evidence, peer)) {
    return `${evidence.beforeId} → ${evidence.afterId} · ${evidence.baseDate} · ${describeComparison(peer)}`;
  }
  if (peer.type === "budget" && evidence.type === "budget") {
    const checked = excerpt(evidence, peer);
    if (checked) return peer.eligible === evidence.applicants - evidence.cancelled
      ? `취소 ${evidence.cancelled}명 제외` : "취소 미반영 신청 총액 · 지급안 재검토 필요";
  }
  if (peer.type === "notice" && evidence.type === "notice" && effectiveNotice(evidence) &&
      (peer.priority === "extension" || peer.priority === "original") && evidence[peer.priority] === peer.deadline) {
    return makeNotice(evidence, peer.priority).basis;
  }
  throw new Error("허용된 검토 근거를 확인하세요.");
}

export function exchangeFields(type: Evidence["type"]): string[] {
  if (type === "comparison") return comparisonFields();
  return type === "budget" ? ["인원", "금액", "취소 근거"] : ["적용 문서", "기한", "변경 근거"];
}

export function defaultSharing(subject: Subject): Sharing {
  const direction = () => ({ approved: true, fields: exchangeFields(evidenceFor(subject).type), minutes: 5 });
  return { codex: direction(), claude: direction() };
}

function dataKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length && keys.every(key => {
      const field = Object.getOwnPropertyDescriptor(value, key);
      return field?.enumerable && "value" in field;
    });
}

// 업무별로 정해진 항목이 모두 있어야 반영 근거와 검산을 확인할 수 있다.
export function validSharing(value: unknown, subject: Subject): value is Sharing {
  if (!dataKeys(value, ["codex", "claude"])) return false;
  const required = exchangeFields(evidenceFor(subject).type);
  return [value.codex, value.claude].every(rule => {
    if (!dataKeys(rule, ["approved", "fields", "minutes"]) || rule.approved !== true ||
        typeof rule.minutes !== "number" || !Number.isInteger(rule.minutes) || rule.minutes < 1 || rule.minutes > 5) return false;
    const fields = rule.fields;
    return Array.isArray(fields) && fields.length === required.length && Reflect.ownKeys(fields).length === required.length + 1 &&
      required.every((name, i) => Object.getOwnPropertyDescriptor(fields, i)?.value === name);
  });
}

export function hasScope(work: RoomTask): boolean {
  // 구형 승인으로 저장된 결과를 열 수 있어도 새 실행이나 재승인 권한은 복구하지 않는다.
  return work.grant?.clockVersion === 2 && hasRecordedScope(work);
}

export function hasRecordedScope(work: RoomTask): boolean {
  const { grant, task } = work;
  return !!work.automation && !work.legacy && !!grant && task.mode === "mock" &&
    dataKeys(grant, ["taskId", "projectId", "revision", "writer", "reviewer", "workflow", "assignment",
      ...(isComparison(work.subject) ? ["document"] : []),
      "subject", "maxAttempts", "issued", ...(Object.hasOwn(grant, "issuedTick") ? ["issuedTick"] : []),
      ...(Object.hasOwn(grant, "clockVersion") ? ["clockVersion"] : []),
      ...(task.workflow === "parallel" ? [] : ["directions"])]) &&
    (!isComparison(work.subject) || grant.clockVersion === 2 && grant.document === comparisonSource(work.subject).binding) &&
    // 과거 기록만 최초 단조 표본을 생략할 수 있다. 현행 버전에서 지문 재계산으로 대체하지 않는다.
    (!Object.hasOwn(grant, "clockVersion") || grant.clockVersion === 2 && Object.hasOwn(grant, "issuedTick")) &&
    (!Object.hasOwn(grant, "issuedTick") || (typeof grant.issuedTick === "number" &&
      grant.issuedTick >= 0 && grant.issuedTick <= Number.MAX_SAFE_INTEGER)) &&
    Number.isSafeInteger(grant.issued) && grant.issued > 0 && grant.revision === work.revision &&
    grant.taskId === work.taskId && grant.projectId === task.projectId && grant.subject === work.subject &&
    grant.writer === task.writer && grant.reviewer === task.reviewer && grant.workflow === task.workflow &&
    grant.assignment === task.assignment && grant.maxAttempts === work.maxAttempts &&
    (task.workflow === "parallel" || validSharing(grant.directions, work.subject));
}

export function remainingMs(work: RoomTask, sender: Provider, now: number) {
  const grant = work.grant;
  // 저장된 사건의 시간축 검증에도 사용한다. 실행 경계는 별도로 현행 hasScope를 요구한다.
  if (!grant || !hasRecordedScope(work) || !Number.isSafeInteger(now) || now < grant.issued) return 0;
  return (grant.directions?.[sender].minutes ?? 5) * 60_000 - (now - grant.issued);
}

export function exchangeFor(source: Evidence, peer: Excerpt, phase: Phase, agrees: boolean): Exchange {
  return {
    fields: exchangeFields(peer.type),
    basis: reviewBasis(source, peer),
    action: !agrees ? "dispute" : phase === "revision" ? "adopt" : "confirm",
  };
}

export function sameExchange(expected: Exchange | undefined, received: Exchange | undefined): boolean {
  if (!expected || !received) return expected === received;
  return Object.keys(received).length === 3 && expected.basis === received.basis &&
    expected.action === received.action && Array.isArray(received.fields) &&
    expected.fields.length === received.fields.length && expected.fields.every((f, i) => f === received.fields[i]);
}

export function publicTurn(job: Job, answer: unknown): Turn {
  const { provider, phase, round, evidence, peer, attemptId, taskId, projectId, revision, stepId } = job;
  const value = excerpt(evidence, answer);
  if (!value) throw new Error("허용되지 않은 모의 응답입니다.");
  const agrees = peer && same(peer, value);
  let safe: Answer;
  let detail: string;
  if (value.type === "budget" && evidence.type === "budget") {
    safe = value;
    detail = `${value.eligible}명 × ${won(evidence.unitPrice)} = ${won(value.amount)}`;
  } else if (value.type === "notice" && evidence.type === "notice") {
    safe = { type: "notice", ...makeNotice(evidence, value.priority) };
    detail = safe.basis;
  } else if (value.type === "comparison" && evidence.type === "comparison") {
    safe = value;
    detail = describeComparison(value);
  } else throw new Error("모의 응답의 업무 유형을 확인하세요.");
  const turn: Turn = {
    provider, role: job.role, phase, round, kind: "proposal", summary: "", answer: safe,
    ...(attemptId && taskId && projectId && revision && stepId && { attemptId, taskId, projectId, revision, stepId }),
    ...(job.replyTo && { replyTo: job.replyTo }),
  };
  if (job.automatic && peer) turn.exchange = exchangeFor(evidence, peer, phase, !!agrees);
  const basis = evidence.type === "budget" ? `취소 ${evidence.cancelled}명 제외` :
    evidence.type === "comparison" ? "조항별 전후 값·위치 대조" : "승인된 변경 공지 우선";
  if (phase === "recheck" && peer) {
    turn.kind = agrees ? "evidence" : "objection";
    turn.summary = agrees ? `재검토 일치 · ${basis} · ${detail}` :
      `재검토 이견 · ${basis} 기준을 적용해 주세요. ${describe(peer)} → ${detail}`;
  } else if (phase === "revision") {
    turn.kind = agrees ? "proposal" : "objection";
    turn.summary = `${agrees ? "검토 반영 · " + basis : "검토 의견과 달리 기존 기준 유지"} · ${detail}`;
  } else {
    if (job.role === "reviewer" && job.workflow !== "consensus") turn.kind = "evidence";
    const label = turn.kind === "evidence" ? "독립 검토" : job.workflow === "cross" ? "초안" : "제안";
    turn.summary = `${label} · ${detail}`;
  }
  return turn;
}

function checked(source: Evidence, priority?: Priority): Outcome {
  if (source.type === "comparison") {
    const comparison = verifyComparison(source);
    return { comparison, verification: `${source.baseDate} 기준 · 승인 ${source.approved.length}개 조항 원자료 대조 · 변경 ${comparison.rows.length}건 · 사본 저장·발송 0건` };
  }
  if (source.type === "budget") {
    const result = verifyBudget(source);
    return {
      result,
      verification: `신청 ${source.applicants}명 중 취소 ${source.cancelled}명을 제외했습니다. ` +
        `${result.eligible}명 × ${won(source.unitPrice)} = ${won(result.amount)}. 실제 지급 없음.`,
    };
  }
  if (!priority && !effectiveNotice(source)) throw new Error("공지의 우선순위를 먼저 선택하세요.");
  const notice = makeNotice(source, priority ?? "extension");
  return {
    notice,
    verification: `${priority ? "효력 미확인 · 사용자가 선택한 " : ""}${notice.basis} 기준으로 제목과 본문 기한을 확인했습니다. 사본 저장·발송 0건.`,
  };
}

// 합의 여부와 입력 근거의 일치 여부를 각각 확인한다.
function verified(source: Evidence, a: Excerpt, b: Excerpt): Outcome | null {
  if (!same(a, b)) return null;
  const outcome = checked(source);
  if (a.type === "comparison" ? !outcome.comparison || !sameComparison(a, outcome.comparison)
    : a.type === "budget"
    ? a.eligible !== outcome.result?.eligible || a.amount !== outcome.result.amount
    : a.priority !== "extension") return null;
  return { ...outcome, verification: "양쪽 합의 · 두 제안 일치 · 원자료 확인 · " + outcome.verification };
}

function question(reason: string): Plan {
  return { kind: "decide", reason };
}

// 독립 응답의 도착 순서와 무관하게 직전 논리 단계의 상대 결과를 찾는다.
export function replyTarget(work: RoomTask, phase: Phase, round: number): Turn | undefined {
  if (phase === "initial") return undefined;
  const prior = phase === "recheck" ? "revision" : round === 1 ? "initial" : "recheck";
  const provider = phase === "recheck" ? work.task.writer : work.task.reviewer;
  const number = phase === "recheck" ? round : round - 1;
  return work.turns.find(t => t.provider === provider && t.phase === prior && t.round === number);
}

// 성공한 턴에서 다음 요청을 계산한다. 중단·실패한 쪽의 기록만 빠져 있으면 그 요청만 남는다.
export function plan(work: RoomTask): Plan {
  const { writer, reviewer, workflow, maxRounds, mode } = work.task;
  if (mode !== "mock" || writer === reviewer || !Number.isSafeInteger(work.calls) || work.calls < 0 ||
      work.maxAttempts !== attemptLimit(workflow, maxRounds) || work.calls > work.maxAttempts) {
    throw new Error("모의 협업의 배정과 호출 기록을 확인하세요.");
  }
  if (work.legacy || work.attempts.some(a => a.status === "uncertain")) {
    throw new Error("이전 기록이나 결과 미확정 시도는 자동 재개할 수 없습니다.");
  }
  const source = evidenceFor(work.subject);
  if (source.type === "comparison" && !hasScope(work)) throw new Error("문서 비교의 판본과 공유 승인을 확인하세요.");
  const limit = work.maxAttempts;
  const find = (provider: Provider, phase: Phase, round: number) =>
    work.turns.find(t => t.provider === provider && t.phase === phase && t.round === round);
  function send(targets: Provider[], phase: Phase, round: number, peer?: Excerpt): Plan {
    if (work.calls + targets.length > limit) {
      return question(`요청 상한 ${limit}건 안에서 추가 응답을 받을 수 없습니다. 누락된 검토를 확인하세요.`);
    }
    if (phase === "revision" && limit - work.calls < 2) {
      return question("남은 시도 1건으로는 두 단계가 필요한 새 조율을 시작할 수 없습니다. 검토가 미완료입니다.");
    }
    const replyTo = replyTarget(work, phase, round)?.attemptId;
    const shared = peer ? `상대 요약 · ${describe(peer)}` : source.type === "budget"
      ? `신청 ${source.applicants}명 · 취소 ${source.cancelled}명 · 단가 ${won(source.unitPrice)}`
      : source.type === "comparison" ? `${source.beforeId} → ${source.afterId} · ${source.baseDate} · ${source.approved.join("·")}`
      : `${makeNotice(source, "original").basis} · ${makeNotice(source, "extension").basis}`;
    return {
      kind: "send",
      jobs: targets.map(provider => ({
        ...(work.automation && { automatic: true }),
        ...(source.type === "comparison" && { document: source.binding }),
        provider, role: provider === writer ? "writer" : "reviewer", phase, round, workflow,
        evidence: structuredClone(source), conflict: work.scenario === "conflict", wrong: work.scenario === "wrong", shared,
        ...(peer && { peer }), ...(replyTo && { replyTo }),
      })),
    };
  }

  const draft = find(writer, "initial", 0);
  const independent = find(reviewer, "initial", 0);
  if (work.automation && work.attempts.length && work.turns.some(t => {
    const a = work.attempts.find(item => item.attemptId === t.attemptId);
    if (!a || a.status !== "succeeded" || t.phase === "challenge") return true;
    const prior = replyTarget(work, t.phase, t.round);
    return t.provider !== a.provider || a.phase !== t.phase || a.round !== t.round ||
      a.revision !== work.revision || t.revision !== a.revision || t.taskId !== work.taskId ||
      t.projectId !== work.task.projectId || t.stepId !== a.stepId || t.role !== a.role ||
      t.replyTo !== a.replyTo || (t.phase !== "initial" && !prior) || t.replyTo !== prior?.attemptId;
  })) return question("확정된 선행 결과와 검토의 연결을 확인할 수 없습니다.");
  if (!draft || !independent) {
    return send([writer, reviewer].filter(p => !find(p, "initial", 0)), "initial", 0);
  }
  const unresolved = source.type === "notice" && noticeDecision(source);
  if (unresolved) return unresolved;
  if (source.type === "comparison" && source.after.find(r => r.clause === "제3항")?.value !== source.baseDate) {
    return question("기준일이 제3항의 적용일과 충돌합니다. 효력 판단은 미결이며 상대에게 전달하지 않았습니다.");
  }
  if (source.type === "comparison" && source.after.some(r =>
    r.clause === "제5항" && r.value !== "온라인 접수" && r.value !== "방문 접수")) {
    return question("제5항만으로는 접수 방법을 확정할 수 없습니다. 의미 해석은 미결이며 상대에게 전달하지 않았습니다.");
  }
  const invalid = source.type === "comparison" ? "판본과 일치하지 않는 비교 결과는 공유하지 않았습니다."
    : "근거와 대조할 수 없는 답변은 공유하지 않았습니다. 검증 기준을 선택하세요.";
  const proposed = excerpt(source, draft.answer);
  let feedback = excerpt(source, independent.answer);
  if (!proposed || !feedback) return question(invalid);
  const initial = verified(source, proposed, feedback);
  if (!initial && same(proposed, feedback)) {
    if (source.type === "comparison") return question("양쪽이 같은 변경을 누락했습니다. 원자료 대조 실패로 확정을 보류합니다.");
    return question("두 독립 결과가 같지만 원자료 검증에 실패했습니다. 적용할 기준을 선택하세요.");
  }
  if (workflow === "parallel") {
    if (!initial && source.type === "comparison") return question("두 판본의 변경 목록에 이견이 있습니다.");
    return initial ? { kind: "finish", outcome: initial } : question("두 독립 결과가 다릅니다. 적용할 기준을 선택하세요.");
  }
  for (let round = 1; round <= maxRounds; round++) {
    const revision = find(writer, "revision", round);
    if (!revision) return send([writer], "revision", round, feedback);
    const revised = excerpt(source, revision.answer);
    if (!revised) return question(invalid);
    if (work.automation && !sameExchange(exchangeFor(source, feedback, "revision", same(feedback, revised)), revision.exchange)) {
      return question("검토 의견을 수정안에 적용한 근거가 없습니다. 수정안을 확인하세요.");
    }
    const review = find(reviewer, "recheck", round);
    if (!review) return send([reviewer], "recheck", round, revised);
    feedback = excerpt(source, review.answer);
    if (!feedback) return question(invalid);
    if (work.automation && !sameExchange(exchangeFor(source, revised, "recheck", same(revised, feedback)), review.exchange)) {
      return question("수정안 재검토 근거가 없습니다. 검토 결과를 확인하세요.");
    }
    const outcome = verified(source, revised, feedback);
    if (outcome) {
      if (work.automation && (revision.exchange?.action !== "adopt" || review.exchange?.action !== "confirm")) {
        return question("수치가 일치하지만 양방향 검토 반영은 확인되지 않았습니다.");
      }
      return { kind: "finish", outcome };
    }
    if (same(revised, feedback)) return question("수정과 재검토가 일치하지만 원자료 검증에 실패했습니다.");
  }
  if (source.type === "comparison") return question(`수정 ${maxRounds}회 후에도 변경 목록에 이견이 있습니다.`);
  return question(`수정 ${maxRounds}회 후에도 이견이 남았습니다. 검증한 근거를 적용할지 결정하세요.`);
}

export function hasBothProposals(work: RoomTask) {
  return [work.task.writer, work.task.reviewer].every(provider =>
    work.turns.some(t => t.provider === provider && t.phase === "initial"));
}

export function decide(work: RoomTask, choice: "verified" | Priority): Outcome {
  if (isComparison(work.subject)) throw new Error("미결 비교는 확정할 수 없습니다. 판본과 근거를 확인해 새로 요청하세요.");
  if (plan(work).kind !== "decide" || !hasBothProposals(work)) {
    throw new Error("판단에 필요한 양쪽 응답이 없습니다.");
  }
  const source = evidenceFor(work.subject);
  if (work.subject === "uncertain" && (choice === "original" || choice === "extension")) {
    const notice = checked(source, choice);
    return { ...notice, verification: "미합의 · " + notice.verification };
  }
  if (work.subject !== "uncertain" && choice === "verified") {
    const local = checked(source);
    return { ...local, verification: "미합의 · 협업 검증 미통과 · 사용자 선택으로 로컬 검증만 적용 · " + local.verification };
  }
  throw new Error("이 쟁점에 사용할 수 없는 선택입니다.");
}

// 최초 두 시도에 한정한다. 예약과 응답의 단조 시각이 모두 없는 구형 기록은 구조만 확인한다.
export function parallelEvidence(work: RoomTask): { measured: boolean; ms: number } | undefined {
  const intervals = work.automation?.intervals;
  if (!intervals || !hasRecordedScope(work) || !dataKeys(intervals, ["codex", "claude"]) ||
      work.calls < 2 || work.attempts.length < 2 || work.attempts[0]!.provider === work.attempts[1]!.provider) return;
  let reservedAt = work.grant!.issued;
  let firstReply = Infinity;
  let lastReply = 0;
  let reservationTick = 0;
  let lastReplyTick = 0;
  let previousReplySeq = 0;
  let measured = 0;
  for (const initial of work.attempts.slice(0, 2)) {
    const { provider } = initial;
    if (provider !== "codex" && provider !== "claude") return;
    const slot = intervals[provider];
    if (!dataKeys(slot, ["attemptId", "start", "end"]) || initial.phase !== "initial" ||
        initial.revision !== work.revision || (initial.status !== "succeeded" && initial.status !== "failed") ||
        !initial.attemptId || slot.attemptId !== initial.attemptId || !Number.isFinite(slot.start) ||
        !Number.isFinite(slot.end) || slot.start < 0 || slot.end <= slot.start || slot.end > Number.MAX_SAFE_INTEGER) return;
    const [reservation, reply, extra] = work.events.filter(e =>
      e.source === provider && e.attemptId === initial.attemptId);
    if (reservation?.kind !== "status" || !reply || extra ||
        (initial.status === "failed" ? reply.kind !== "error" : !["proposal", "evidence"].includes(reply.kind))) return;
    const time = Date.parse(reservation.at);
    const answered = Date.parse(reply.at);
    if (!Number.isFinite(time) || time < reservedAt || !Number.isFinite(answered)) return;
    if (reservation.tick !== undefined || reply.tick !== undefined) {
      if (reservation.tick === undefined || reply.tick === undefined ||
          !Number.isFinite(reservation.tick) || !Number.isFinite(reply.tick) ||
          reservation.tick < reservationTick || slot.end > reply.tick ||
          reply.tick > Number.MAX_SAFE_INTEGER ||
          (reply.seq > previousReplySeq ? reply.tick < lastReplyTick : reply.tick > lastReplyTick)) return;
      reservationTick = reservation.tick;
      previousReplySeq = reply.seq;
      lastReplyTick = Math.max(lastReplyTick, reply.tick);
      measured++;
    }
    reservedAt = time;
    firstReply = Math.min(firstReply, answered);
    lastReply = Math.max(lastReply, answered);
  }
  const { codex, claude } = intervals;
  const earliest = Math.min(codex.start, claude.start);
  const span = Math.max(codex.end, claude.end) - earliest;
  // 두 예약이 저장된 뒤에야 실행할 수 있다. 단조 시계와 벽시계의 절대값은 섞지 않는다.
  const remaining = Math.min(remainingMs(work, "codex", reservedAt), remainingMs(work, "claude", reservedAt));
  if (measured === 1 || earliest < reservationTick || codex.attemptId === claude.attemptId || firstReply < reservedAt ||
      Math.max(span, lastReply - reservedAt, lastReplyTick - reservationTick) >= remaining) return;
  const ms = Math.max(0, Math.min(codex.end, claude.end) - Math.max(codex.start, claude.start));
  if (work.automation?.overlapMs === (ms || undefined)) return { measured: measured === 2, ms };
}

// 유효한 순차 실행은 0, 누락·불일치와 이전 방식의 구간 값은 미입증으로 표시한다.
export function parallelMs(work: RoomTask): number | undefined {
  const evidence = parallelEvidence(work);
  return evidence?.measured ? evidence.ms : undefined;
}

// 사건을 만들 때와 SQLite에서 선행 확정분으로 다시 계산할 때 같은 표시 계약을 쓴다.
export const sources = Object.freeze({
  budget: "합성 예산 A", budgetB: "합성 예산 B", notice: "합성 공지 A", uncertain: "합성 공지 B",
  comparison: "합성 문서 비교 A", comparisonB: "합성 문서 비교 B", identical: "합성 문서 비교 · 동일",
  deadlineOnly: "합성 문서 비교 · 기한만 변경",
  ambiguous: "합성 문서 비교 · 기준일 충돌",
  semantic: "합성 문서 비교 · 의미 해석 필요",
});

export function reservationStage(job: Pick<Job, "phase" | "role">) {
  return job.phase === "initial" ? (job.role === "writer" ? "초안 작성 중" : "독립 검증 중")
    : job.phase === "recheck" ? "수정안 재검토 중" : "검토 의견 반영 중";
}

export function reservationSummary(job: Job, ordinal: number, limit: number) {
  return `시도 ${ordinal}/${limit} 예약 · ${reservationStage(job)} · 전달 · ${job.shared}`;
}

export function objectionSummary(work: RoomTask, job: Job) {
  if (job.phase !== "revision" || !job.peer) return;
  const prior = work.turns.find(t => t.provider === work.task.writer && t.round === job.round - 1);
  const draft = prior && excerpt(job.evidence, prior.answer);
  if (draft && !same(draft, job.peer)) return `근거 차이 · 작성자 ${describe(draft)} · 검토자 ${describe(job.peer)}`;
}

export function formatSummary(format: "summary" | "detail") {
  return "추가 지시 · " + (format === "summary" ? "최종 결과만 요약" : "검증 상세 포함") +
    ". 기존 결과를 사용해 다시 구성했습니다. 추가 전달 없음.";
}

export function decisionQuestion(work: RoomTask, reason: string) {
  if (isComparison(work.subject)) return reason + " 비교 미결 · 취소 후 자료를 확인해 다시 요청하세요.";
  if (work.subject === "uncertain") return reason;
  const { result, notice } = decide(work, "verified");
  const preview = result ? result.eligible + "명 · " + won(result.amount) : notice!.basis;
  return reason + " 로컬 검증 결과는 " + preview + "입니다.";
}
