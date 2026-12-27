import { readBudget, verifyBudget, won, type BudgetInput, type BudgetResult } from "./budget.ts";
import type { Provider, Workflow } from "./contracts.ts";
import type { CreateInput, RoomTask, Subject } from "./room.ts";

export const callLimit = 6;
export const sample = Object.freeze({ applicants: 10, cancelled: 1, unitPrice: 2_000_000 });
type Notice = { title: string; body: string; basis: string };
type Priority = "original" | "extension";
type Phase = "initial" | "challenge" | "revision";
type Evidence =
  | ({ type: "budget" } & BudgetInput)
  | { type: "notice"; original: string; extension: string; approved: boolean };
type Figures = { type: "budget"; eligible: number; amount: number };
export type Answer = Figures | ({ type: "notice" } & Notice);
export type Excerpt = Figures | { type: "notice"; priority: Priority; deadline: string };

export type Turn = {
  provider: Provider;
  phase: Phase;
  round: number;
  kind: "proposal" | "evidence" | "objection";
  summary: string;
  answer: Answer;
};

export type Job = {
  provider: Provider;
  role: "writer" | "reviewer";
  workflow: Workflow;
  phase: Phase;
  round: number;
  evidence: Evidence;
  conflict: boolean;
  peer?: Excerpt;
  shared: string;
};

export type Outcome = { result?: BudgetResult; notice?: Notice; verification: string };
export type Plan =
  | { kind: "send"; jobs: Job[] }
  | { kind: "decide"; reason: string }
  | { kind: "finish"; outcome: Outcome };

const names = { codex: "GPT", claude: "Claude" };

// 권한 부족 시나리오는 요청한 작성자의 작성 도구만 제한한다. 검토 권한은 유지한다.
export function assign(input: CreateInput, proposal?: Provider): { writer: Provider; reason: string; blocked: boolean } {
  const manual = input.assignment === "manual";
  const budget = (input.subject ?? "budget") === "budget";
  const preferred = manual ? input.writer : budget ? "codex" : "claude";
  const tool = budget ? "예산 산출" : "안내문 작성";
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

function evidenceFor(subject: Subject): Evidence {
  return subject === "budget" ? { type: "budget", ...sample } : {
    type: "notice", original: "3월 12일", extension: "3월 19일", approved: subject === "notice",
  };
}

export function makeNotice(source: Extract<Evidence, { type: "notice" }>, priority: Priority): Notice {
  const deadline = source[priority];
  const basis = priority === "original" ? "최초 모집안" : source.approved ? "승인된 변경 공지" : "변경 공지";
  return {
    title: `[참여기업 안내] ${deadline} 회신 요청`,
    body: `참여기업 담당자님, 참여 여부를 ${deadline}까지 회신해 주세요.`,
    basis: `${basis} · ${deadline}`,
  };
}

// 임의 문자열이나 원문은 전달하지 않는다. 합성 근거에서 재구성 가능한 값만 허용한다.
export function excerpt(source: Evidence, value: unknown): Excerpt | null {
  if (!value || typeof value !== "object") return null;
  const answer = value as Partial<Answer>;
  if (source.type === "budget" && answer.type === "budget") {
    const { applicants, cancelled, unitPrice } = readBudget(source);
    const { eligible, amount } = answer;
    if ((eligible === applicants || eligible === applicants - cancelled) && amount === eligible * unitPrice) {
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
  return value.type === "budget"
    ? `${value.eligible}명 · ${won(value.amount)}`
    : `${value.priority === "original" ? "모집안" : "변경 공지"} · 회신 기한 ${value.deadline}`;
}

export function same(a: Excerpt, b: Excerpt): boolean {
  return a.type === "budget" && b.type === "budget"
    ? a.eligible === b.eligible && a.amount === b.amount
    : a.type === "notice" && b.type === "notice" && a.priority === b.priority && a.deadline === b.deadline;
}

function checked(source: Evidence, priority?: Priority): Outcome {
  if (source.type === "budget") {
    const result = verifyBudget(source);
    return {
      result,
      verification: `신청 ${source.applicants}명 중 취소 ${source.cancelled}명을 제외했습니다. ` +
        `${result.eligible}명 × ${won(source.unitPrice)} = ${won(result.amount)}. 실제 지급 없음.`,
    };
  }
  if (!priority && !source.approved) throw new Error("공지의 우선순위를 먼저 선택하세요.");
  const notice = makeNotice(source, priority ?? "extension");
  return {
    notice,
    verification: `${priority ? "사용자가 선택한 " : ""}${notice.basis} 기준으로 제목과 본문 기한을 확인했습니다. 발송 0건.`,
  };
}

// 합의 여부와 입력 근거의 일치 여부를 각각 확인한다.
function verified(source: Evidence, a: Excerpt, b: Excerpt): Outcome | null {
  if (!same(a, b)) return null;
  const outcome = checked(source);
  if (a.type === "budget") {
    return a.eligible === outcome.result?.eligible && a.amount === outcome.result.amount ? outcome : null;
  }
  return a.priority === "extension" ? outcome : null;
}

function question(reason: string): Plan {
  return { kind: "decide", reason };
}

// 성공한 턴에서 다음 요청을 계산한다. 중단·실패한 쪽의 기록만 빠져 있으면 그 요청만 남는다.
export function plan(work: RoomTask): Plan {
  const { writer, reviewer, workflow, maxRounds, mode } = work.task;
  if (mode !== "mock" || writer === reviewer || !Number.isSafeInteger(work.calls) || work.calls < 0) {
    throw new Error("모의 협업의 배정과 호출 기록을 확인하세요.");
  }
  const source = evidenceFor(work.subject);
  const find = (provider: Provider, phase: Phase, round: number) =>
    work.turns.find(t => t.provider === provider && t.phase === phase && t.round === round);
  function send(targets: Provider[], phase: Phase, round: number, peer?: Excerpt): Plan {
    if (work.calls + targets.length > callLimit) {
      return question("요청 상한 6건 안에서 추가 응답을 받을 수 없습니다. 누락된 검토를 확인하세요.");
    }
    const shared = peer ? `상대 요약 · ${describe(peer)}` : source.type === "budget"
      ? `신청 ${source.applicants}명 · 취소 ${source.cancelled}명 · 단가 ${won(source.unitPrice)}`
      : `모집안 ${source.original} · 변경 공지 ${source.extension} · ${source.approved ? "승인됨" : "효력 미확인"}`;
    return {
      kind: "send",
      jobs: targets.map(provider => ({
        provider, role: provider === writer ? "writer" : "reviewer", phase, round, workflow,
        evidence: { ...source }, conflict: work.scenario === "conflict", shared,
        ...(peer && { peer }),
      })),
    };
  }

  const draft = find(writer, "initial", 0);
  const independent = find(reviewer, "initial", 0);
  if (!draft || !independent) {
    return send([writer, reviewer].filter(p => !find(p, "initial", 0)), "initial", 0);
  }
  if (source.type === "notice" && !source.approved) {
    return question("두 공지의 효력이 불분명합니다. 최초 모집안과 변경 공지 중 적용할 기한을 선택하세요.");
  }
  const invalid = "근거와 대조할 수 없는 답변은 공유하지 않았습니다. 검증 기준을 선택하세요.";
  let proposed = excerpt(source, draft.answer);
  const baseline = excerpt(source, independent.answer);
  if (!proposed || !baseline) return question(invalid);
  if (workflow !== "review") {
    const outcome = verified(source, proposed, baseline);
    if (outcome) return { kind: "finish", outcome };
    if (workflow === "parallel") return question("두 독립 결과가 다르거나 근거와 일치하지 않습니다. 적용할 기준을 선택하세요.");
  }
  for (let round = 1; round <= Math.min(2, maxRounds); round++) {
    const challenge = find(reviewer, "challenge", round);
    if (!challenge) return send([reviewer], "challenge", round, proposed);
    const feedback = excerpt(source, challenge.answer);
    if (!feedback) return question(invalid);
    const revision = find(writer, "revision", round);
    if (!revision) return send([writer], "revision", round, feedback);
    proposed = excerpt(source, revision.answer);
    if (!proposed) return question(invalid);
    const outcome = verified(source, proposed, feedback);
    if (outcome) return { kind: "finish", outcome };
  }
  return question(`조율 ${maxRounds}회 후에도 이견이 남았습니다. 검증한 근거를 적용할지 결정하세요.`);
}

export function hasBothProposals(work: RoomTask) {
  return [work.task.writer, work.task.reviewer].every(provider =>
    work.turns.some(t => t.provider === provider && t.phase === "initial"));
}

export function decide(work: RoomTask, choice: "verified" | Priority): Outcome {
  if (plan(work).kind !== "decide" || !hasBothProposals(work)) {
    throw new Error("판단에 필요한 양쪽 응답이 없습니다.");
  }
  const source = evidenceFor(work.subject);
  if (work.subject === "uncertain" && (choice === "original" || choice === "extension")) {
    return checked(source, choice);
  }
  if (work.subject !== "uncertain" && choice === "verified") {
    return checked(source);
  }
  throw new Error("이 쟁점에 사용할 수 없는 선택입니다.");
}
