import { readBudget, won } from "../core/budget.ts";
import {
  describe, excerpt, makeNotice, same, type Answer, type Job, type Turn,
} from "../core/collaboration.ts";
import { MockProcess } from "./mock-process.ts";
import { execute } from "./process.ts";

// 화면용 설명, 이전 이벤트, 추가 속성을 제외한 공개 근거와 지시만 표준 입력에 넣는다.
function message(job: Job) {
  const { phase, role, workflow, conflict, evidence, peer } = job;
  const source = evidence.type === "budget"
    ? { type: "budget" as const, ...readBudget(evidence) }
    : { type: "notice" as const, original: evidence.original, extension: evidence.extension, approved: evidence.approved };
  const previous = !peer ? undefined : peer.type === "budget"
    ? { type: "budget" as const, eligible: peer.eligible, amount: peer.amount }
    : { type: "notice" as const, deadline: peer.deadline, priority: peer.priority };
  return { phase, role, workflow, conflict, evidence: source, peer: previous };
}

// 작성자는 검토용 초안에만 오류를 넣는다. 병렬 작업은 각각 독립 산출한다.
function respond(job: ReturnType<typeof message>) {
  const { phase, role, peer, evidence, conflict, workflow } = job;
  if ((phase === "initial") !== !peer || (peer && evidence.type !== peer.type)) {
    throw new Error("전달한 근거의 범위를 확인하세요.");
  }
  const original = role === "writer" && (conflict || (phase === "initial" &&
    (workflow !== "parallel" || (evidence.type === "notice" && !evidence.approved))));
  const adopt = phase === "revision" && !conflict;
  let answer: Answer;
  if (evidence.type === "budget") {
    const { applicants, cancelled, unitPrice } = readBudget(evidence);
    const eligible = adopt && peer?.type === "budget"
      ? peer.eligible : original ? applicants : applicants - cancelled;
    answer = { type: "budget", eligible, amount: eligible * unitPrice };
  } else {
    const priority = adopt && peer?.type === "notice"
      ? peer.priority : original ? "original" : "extension";
    answer = { type: "notice", ...makeNotice(evidence, priority) };
  }
  const claim = excerpt(evidence, answer);
  if (!claim) throw new Error("답변을 합성 근거와 대조하지 못했습니다.");
  return { answer, agrees: peer ? same(peer, claim) : false };
}

// 사용자 요청과 전체 대화는 전달하지 않는다. 실행기는 표준 입력의 발췌값으로만 응답한다.
export async function mockAnswer(job: Job, fail: boolean, signal: AbortSignal): Promise<Turn> {
  const { provider, phase, round, evidence, peer } = job;
  const driver = new MockProcess(({ input }) => {
    if (fail) return { chunks: [], exitCode: 1 };
    const text = JSON.stringify(respond(JSON.parse(input)));
    const rows = provider === "codex"
      ? [{ type: "item.completed", item: { type: "agent_message", text } }, { type: "turn.completed" }]
      : [{ type: "result", subtype: "success", is_error: false, result: text }];
    return {
      chunks: rows.map(row => ({ channel: "stdout", data: JSON.stringify(row) + "\n" })),
      exitCode: 0,
    };
  });
  const reply = await execute(driver, {
    provider, purpose: "model", executable: "mock", input: JSON.stringify(message(job)),
  }, signal);
  if (reply.purpose !== "model") throw new Error("모의 응답을 확인할 수 없습니다.");
  let raw: unknown;
  try { raw = JSON.parse(reply.text); } catch { throw new Error("모의 응답의 형식이 잘못됐습니다."); }
  if (!raw || typeof raw !== "object" || !("answer" in raw && "agrees" in raw)) {
    throw new Error("모의 응답 항목이 누락됐습니다.");
  }
  const { answer, agrees } = raw;
  const value = excerpt(evidence, answer);
  if (!value || agrees !== (peer ? same(peer, value) : false)) {
    throw new Error("허용되지 않은 모의 응답입니다.");
  }
  let safe: Answer;
  let detail: string;
  if (value.type === "budget" && evidence.type === "budget") {
    safe = value;
    detail = `${value.eligible}명 × ${won(evidence.unitPrice)} = ${won(value.amount)}`;
  } else if (value.type === "notice" && evidence.type === "notice") {
    safe = { type: "notice", ...makeNotice(evidence, value.priority) };
    detail = describe(value);
  } else throw new Error("모의 응답의 업무 유형을 확인하세요.");
  const turn: Turn = { provider, phase, round, kind: "proposal", summary: "", answer: safe };
  if (phase === "challenge" && peer) {
    const basis = evidence.type === "budget" ? `취소 ${evidence.cancelled}명 제외` : "승인된 변경 공지 우선";
    turn.kind = agrees ? "evidence" : "objection";
    turn.summary = agrees ? `검토 결과가 일치합니다. ${detail}` :
      `${basis} 기준을 적용해 주세요. ${describe(peer)} → ${detail}`;
  } else if (phase === "revision") {
    turn.kind = agrees ? "proposal" : "objection";
    turn.summary = `${agrees ? "검토 반영" : "검토 의견과 달리 기존 기준 유지"} · ${detail}`;
  } else {
    if (job.role === "reviewer" && job.workflow !== "debate") turn.kind = "evidence";
    const label = turn.kind === "evidence" ? "독립 검토" : job.workflow === "review" ? "초안" : "제안";
    turn.summary = `${label} · ${detail}`;
  }
  return turn;
}
