import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { isSampleA, readBudget } from "../core/budget.ts";
import {
  effectiveNotice, excerpt, makeNotice, matchesNoticeDocuments, publicTurn, reviewBasis, same,
  type Answer, type Evidence, type Excerpt, type Job, type Turn,
} from "../core/collaboration.ts";
import { CleanupFailure, CliFailure } from "./failure.ts";
import { MockProcess, type PairHooks } from "./mock-process.ts";
import { createNoticeProtocol, createProtocol, openMemory, sampleEvents } from "./mock-protocol.ts";
import { confirmedNoticeAnswer, confirmedPairAnswer, sampleNoticeEvents } from "./pair-policy.ts";

// 화면용 설명, 이전 이벤트, 추가 속성을 제외한 공개 근거와 지시만 표준 입력에 넣는다.
function message(job: Job) {
  const { phase, role, workflow, conflict, wrong, evidence, peer } = job;
  if ((job.provider !== "codex" && job.provider !== "claude") ||
      (workflow !== "parallel" && workflow !== "cross" && workflow !== "consensus") ||
      (role !== "writer" && role !== "reviewer") ||
      (phase !== "initial" && phase !== "revision" && phase !== "recheck") ||
      typeof conflict !== "boolean" || typeof wrong !== "boolean" ||
      (phase === "initial" ? peer !== undefined || job.replyTo !== undefined : !peer || workflow === "parallel") ||
      (phase === "revision" && role !== "writer") || (phase === "recheck" && role !== "reviewer")) {
    throw new Error("모의 전달 대상과 공유 범위를 확인하세요.");
  }
  let source: Evidence;
  if (evidence.type === "budget") {
    source = { type: "budget", ...readBudget(evidence) };
  } else {
    const { original, extension, approved, originalId, extensionId, originalScope, extensionScope, replaces } = evidence;
    const date = /^(?:[1-9]|1[0-2])월 (?:[1-9]|[12]\d|3[01])일$/;
    if (typeof original !== "string" || typeof extension !== "string" || !date.test(original) || !date.test(extension) ||
        typeof approved !== "boolean" || !matchesNoticeDocuments(evidence)) throw new Error("공지 근거의 형식을 확인하세요.");
    source = { type: "notice", original, extension, approved, originalId, extensionId, originalScope, extensionScope, replaces };
  }
  let previous: Excerpt | null = null;
  if (peer?.type === "budget") previous = excerpt(source, peer);
  if (peer?.type === "notice" && source.type === "notice" && effectiveNotice(source) &&
      (peer.priority === "original" || peer.priority === "extension") && source[peer.priority] === peer.deadline) {
    previous = { type: "notice", deadline: peer.deadline, priority: peer.priority };
  }
  if (peer && !previous) throw new Error("공유 가능한 범위를 벗어난 근거입니다.");
  return {
    phase, role, workflow, conflict, wrong, evidence: source, peer: previous ?? undefined,
    ...(job.automatic && previous && { basis: reviewBasis(source, previous) }),
    // 수신자 전용 표식은 한 요청에만 사용한다. 대화·상대 입력·저장된 결과에는 남기지 않는다.
    ...(job.automatic && { marker: randomUUID() }),
  };
}

// 정상 예산 교차·조율은 A 작성자의 첫 초안만, 동일 오답 대역은 A 양쪽에 오류를 주입한다.
function respond(job: ReturnType<typeof message>) {
  const { phase, role, peer, evidence, conflict, wrong, workflow } = job;
  if ((phase === "initial") !== !peer || (peer && evidence.type !== peer.type) ||
      (phase === "revision" && role !== "writer") || (phase === "recheck" && role !== "reviewer")) {
    throw new Error("전달한 근거의 범위를 확인하세요.");
  }
  const original = wrong || role === "writer" && (conflict || (phase === "initial" &&
    (workflow !== "parallel" || (evidence.type === "notice" && !evidence.approved))));
  if (job.marker && peer && job.basis !== reviewBasis(evidence, peer)) {
    throw new Error("직전 의견의 적용 근거가 누락됐습니다.");
  }
  const adopt = phase === "revision" && !conflict;
  let answer: Answer;
  if (evidence.type === "budget") {
    const { applicants, cancelled, unitPrice } = readBudget(evidence);
    const eligible = adopt && peer?.type === "budget"
      ? peer.eligible : original && isSampleA(evidence) ? applicants : applicants - cancelled;
    answer = { type: "budget", eligible, amount: eligible * unitPrice };
  } else {
    const priority = adopt && peer?.type === "notice"
      ? peer.priority : original ? "original" : "extension";
    answer = { type: "notice", ...makeNotice(evidence, priority) };
  }
  const claim = excerpt(evidence, answer);
  if (!claim) throw new Error("답변을 합성 근거와 대조하지 못했습니다.");
  const agrees = peer ? same(peer, claim) : false;
  // 숫자가 우연히 같아도 어느 입력을 적용했는지 대조할 수 있게 실제 받은 발췌와 처리를 회신한다.
  const action = !agrees ? "dispute" : adopt ? "adopt" : "confirm";
  return {
    answer, agrees, marker: job.marker,
    ...(job.marker && peer && { applied: { peer, basis: job.basis, action } }),
  };
}

function noticeClaim(evidence: Evidence, answer: Answer) {
  const claim = excerpt(evidence, answer);
  if (answer.type !== "notice" || claim?.type !== "notice") throw new Error("공지의 적용 근거가 잘못됐습니다.");
  return { priority: claim.priority, deadline: claim.deadline, basis: answer.basis };
}

// 사용자 요청과 전체 대화는 전달하지 않는다. 실행기는 표준 입력의 발췌값으로만 응답한다.
export async function mockAnswer(job: Job, fail: boolean, signal: AbortSignal, waitMs = 8,
  hooks?: PairHooks): Promise<Turn> {
  const { provider, ordinal: reserved } = job;
  const request = message(job);
  const ordinal = reserved ?? 1;
  const memory = openMemory(signal, ({ answer, source }: { answer: Answer; source: Evidence }) =>
    answer.type === "budget" && source.type === "budget"
      ? sampleEvents(provider, ordinal, {
        people: answer.eligible, amount: answer.amount, cancelled: source.cancelled,
      }) : sampleNoticeEvents(provider, ordinal, noticeClaim(source, answer)));
  const driver = new MockProcess(({ input }) => {
    if (fail) return { chunks: [], exitCode: 1, waitMs };
    const parsed: ReturnType<typeof message> = JSON.parse(input);
    const response = respond(parsed);
    const { answer } = response;
    const events = job.automatic ? memory.send({ answer, source: parsed.evidence }) : undefined;
    const text = JSON.stringify({ ...response, events });
    const rows = provider === "codex"
      ? [{ type: "item.completed", item: { type: "agent_message", text } }, { type: "turn.completed" }]
      : [{ type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: text }];
    return {
      chunks: rows.map(row => ({ channel: "stdout", data: JSON.stringify(row) + "\n" })),
      exitCode: 0, waitMs,
    };
  }, job.automatic ? {
    memoryControls: true, hooks,
    contract: {
      // 수신 검사에는 예약된 번호만 사용한다. 독립 대역의 기본 번호는 승계하지 않는다.
      ordinal: reserved,
      inspectReply: (raw, inspect) => {
        // 답변 봉투가 깨져도 예약에 속한 제어 사건은 독립적으로 판독한다.
        // 공지는 근거에서 만들 수 있는 두 형태만 후보로 두고 잘못된 선행 사건에서 즉시 멈춘다.
        const source = job.evidence;
        const protocols = source.type === "budget" ? [createProtocol(provider, ordinal)] :
          (["original", "extension"] as const).map(priority => createNoticeProtocol(provider, ordinal,
            { priority, deadline: source[priority], basis: makeNotice(source, priority).basis }));
        if (!Array.isArray(raw.events)) throw new CliFailure("malformed");
        for (const event of raw.events) {
          inspect(event);
          for (const protocol of protocols) protocol.push(event);
          if (protocols.every(p => p.snapshot().stop !== null)) throw CliFailure.unexpected("unexpected_control");
        }
        checkedTurn(job, request, ordinal, raw);
      },
    },
  } : undefined);
  let reply: string;
  let failure: CliFailure | undefined;
  try {
    reply = await driver.readModel(provider, JSON.stringify(request), signal);
  } catch (error) {
    failure = error instanceof CliFailure ? error : new CliFailure("process");
    throw failure;
  } finally {
    const closed = memory.close();
    if (closed.exitCode !== 0 || !closed.cleaned || driver.active) {
      const prior = failure instanceof CleanupFailure ? failure.primary : failure;
      const issues = failure instanceof CleanupFailure ? failure.issues : [];
      throw new CleanupFailure([...issues, driver.active ? "close_timeout" : "unknown"], prior);
    }
  }
  signal.throwIfAborted();
  let raw: unknown;
  try { raw = JSON.parse(reply); } catch { throw new Error("모의 응답의 형식이 잘못됐습니다."); }
  // 종료·정리 후 반환값도 다시 대조한다. 수신 이후의 치환 및 중복 키를 허용하지 않는다.
  if (job.automatic && JSON.stringify(raw) !== reply) throw new Error("모의 사건의 표현이 일치하지 않습니다.");
  return checkedTurn(job, request, ordinal, raw);
}

function checkedTurn(job: Job, request: ReturnType<typeof message>, ordinal: number, raw: unknown): Turn {
  const { provider, evidence, peer } = job;
  if (!raw || typeof raw !== "object" || !("answer" in raw && "agrees" in raw)) {
    throw new Error("모의 응답 항목이 누락됐습니다.");
  }
  const { answer, agrees } = raw;
  const value = excerpt(evidence, answer);
  if (!value || agrees !== (peer ? same(peer, value) : false)) {
    throw new Error("허용되지 않은 모의 응답입니다.");
  }
  const turn = publicTurn(job, answer);
  if (job.automatic) {
    const output = raw as Record<string, unknown>;
    const expected = new Set(["answer", "agrees", "marker", "events"]);
    if (request.peer) expected.add("applied");
    if (output.marker !== request.marker || !isDeepStrictEqual(answer, turn.answer) ||
        Object.keys(output).some(k => !expected.has(k))) throw new Error("잘못된 모의 응답 범위입니다.");
    if (!Array.isArray(output.events)) throw new Error("공급사 사건이 없습니다.");
    if (value.type === "notice" && !confirmedNoticeAnswer(provider, ordinal, noticeClaim(evidence, turn.answer),
      output.events)) {
      throw new Error("공급사 사건과 최종 공지가 일치하지 않습니다.");
    }
    if (value.type === "budget" && (evidence.type !== "budget" ||
        !confirmedPairAnswer(provider, ordinal, {
          people: value.eligible, amount: value.amount, cancelled: evidence.cancelled,
        }, output.events))) throw new Error("공급사 사건과 최종 수치가 일치하지 않습니다.");
    if (request.peer && (!turn.exchange || !isDeepStrictEqual(output.applied, {
      peer: request.peer, basis: request.basis, action: turn.exchange.action,
    }))) throw new Error("실제 발췌와 반영 근거가 일치하지 않습니다.");
  }
  return turn;
}
