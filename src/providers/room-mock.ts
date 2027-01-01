import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { isSampleA, readBudget } from "../core/budget.ts";
import {
  comparisonSource, issuedComparison, isComparison, matchesComparisonSource, type ComparisonAnswer,
} from "../core/comparison.ts";
import {
  effectiveNotice, excerpt, makeNotice, matchesNoticeDocuments, publicTurn, reviewBasis, same,
  type Answer, type Evidence, type Excerpt, type Job, type Turn,
} from "../core/collaboration.ts";
import { CleanupFailure, CliFailure } from "./failure.ts";
import { MockProcess, type PairHooks } from "./mock-process.ts";
import {
  createComparisonProtocol, createNoticeProtocol, createProtocol, openMemory, sampleComparisonEvents, sampleEvents,
  type ComparisonReceipt,
} from "./mock-protocol.ts";
import { confirmedComparisonAnswer, confirmedNoticeAnswer, confirmedPairAnswer, sampleNoticeEvents } from "./pair-policy.ts";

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
  if (!Object.getOwnPropertyDescriptor(evidence, "type")?.value) throw new Error("모의 근거 형식을 확인하세요.");
  if (evidence.type !== "comparison" && Object.hasOwn(job, "document")) {
    throw new Error("다른 업무에 문서 비교 승인을 적용할 수 없습니다.");
  }
  if (evidence.type === "budget") {
    source = { type: "budget", ...readBudget(evidence) };
  } else if (evidence.type === "comparison") {
    const subject = Object.getOwnPropertyDescriptor(evidence, "subject")?.value;
    if (job.automatic !== true || !isComparison(subject) || typeof job.ordinal !== "number" ||
        !Number.isSafeInteger(job.ordinal) || job.ordinal < 1 || job.ordinal > 6 ||
        (phase !== "initial" && !job.replyTo)) throw new Error("승인된 문서 비교 시도가 아닙니다.");
    // 호출자가 넘긴 행을 그대로 직렬화하지 않는다. 판본·기준일·조항을 승인된 대역으로 재구성한다.
    source = comparisonSource(subject);
    if (Object.getOwnPropertyDescriptor(job, "document")?.value !== source.binding ||
        !matchesComparisonSource(evidence, source)) throw new Error("비교 자료가 승인된 판본과 다릅니다.");
  } else {
    const { original, extension, approved, originalId, extensionId, originalScope, extensionScope, replaces } = evidence;
    const date = /^(?:[1-9]|1[0-2])월 (?:[1-9]|[12]\d|3[01])일$/;
    if (typeof original !== "string" || typeof extension !== "string" || !date.test(original) || !date.test(extension) ||
        typeof approved !== "boolean" || !matchesNoticeDocuments(evidence)) throw new Error("공지 근거의 형식을 확인하세요.");
    source = { type: "notice", original, extension, approved, originalId, extensionId, originalScope, extensionScope, replaces };
  }
  let previous: Excerpt | null = null;
  if (source.type === "comparison" || peer?.type === "budget") previous = excerpt(source, peer);
  if (source.type === "notice" && peer?.type === "notice" && effectiveNotice(source) &&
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
  } else if (evidence.type === "comparison") {
    answer = issuedComparison(evidence, job, peer?.type === "comparison" ? peer : undefined);
  } else {
    const priority = adopt && peer?.type === "notice"
      ? peer.priority : original ? "original" : "extension";
    answer = { type: "notice", ...makeNotice(evidence, priority) };
  }
  const claim = excerpt(evidence, answer);
  if (!claim) throw new Error("답변을 합성 근거와 대조하지 못했습니다.");
  const agrees = peer ? same(peer, claim) : false;
  // 숫자가 우연히 같아도 어느 입력을 적용했는지 대조할 수 있게 실제 받은 발췌와 처리를 회신한다.
  const revised = adopt || evidence.type === "comparison" && phase === "revision";
  const action = !agrees ? "dispute" : revised ? "adopt" : "confirm";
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

// 해당 대역에서 실제 발행한 변경표를 요청별 표식과 결속한다. 비교 행은 사건 원문에 재복제하지 않는다.
function comparisonReceipt(answer: ComparisonAnswer, marker: string): ComparisonReceipt {
  const rows = answer.rows.map(row => [row.clause, row.from, row.to, row.before, row.after]);
  const changes = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  return { binding: answer.binding, marker, changes };
}

function checkComparisonRequest(job: Job, request: ReturnType<typeof message>, ordinal: number) {
  if (request.evidence.type !== "comparison") return;
  if (job.automatic !== true || job.ordinal !== ordinal || job.phase !== request.phase ||
      job.role !== request.role || job.workflow !== request.workflow ||
      Object.getOwnPropertyDescriptor(job, "document")?.value !== request.evidence.binding ||
      !matchesComparisonSource(job.evidence, request.evidence) || !isDeepStrictEqual(job.peer, request.peer)) {
    throw new Error("승인한 문서 비교 요청이 바뀌었습니다.");
  }
}

// 사용자 요청과 전체 대화는 전달하지 않는다. 실행기는 표준 입력의 발췌값으로만 응답한다.
export async function mockAnswer(job: Job, fail: boolean, signal: AbortSignal, waitMs = 8,
  hooks?: PairHooks): Promise<Turn> {
  const { provider, ordinal: reserved } = job;
  const request = message(job);
  const ordinal = reserved ?? 1;
  let issued: ComparisonReceipt | undefined;
  const memory = openMemory(signal, ({ answer, source }: { answer: Answer; source: Evidence }) => {
    if (answer.type === "comparison" && source.type === "comparison" && request.marker) {
      issued = comparisonReceipt(answer, request.marker);
      return sampleComparisonEvents(provider, ordinal, issued);
    }
    return answer.type === "budget" && source.type === "budget"
      ? sampleEvents(provider, ordinal, {
        people: answer.eligible, amount: answer.amount, cancelled: source.cancelled,
      }) : sampleNoticeEvents(provider, ordinal, noticeClaim(source, answer));
  });
  const driver = new MockProcess(({ input }) => {
    if (fail) return { chunks: [], exitCode: 1, waitMs };
    checkComparisonRequest(job, request, ordinal);
    const parsed: ReturnType<typeof message> = JSON.parse(input);
    if (request.evidence.type === "comparison" && input !== JSON.stringify(request)) {
      throw new Error("문서 비교 입력이 승인 이후 변경됐습니다.");
    }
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
        const source = request.evidence;
        const protocols = source.type === "budget" ? [createProtocol(provider, ordinal)] :
          source.type === "comparison" ? [createComparisonProtocol(provider, ordinal, issued)] :
          (["original", "extension"] as const).map(priority => createNoticeProtocol(provider, ordinal,
            { priority, deadline: source[priority], basis: makeNotice(source, priority).basis }));
        if (!Array.isArray(raw.events)) throw new CliFailure("malformed");
        for (const event of raw.events) {
          inspect(event);
          for (const protocol of protocols) protocol.push(event);
          if (protocols.every(p => p.snapshot().stop !== null)) throw CliFailure.unexpected("unexpected_control");
        }
        checkedTurn(job, request, ordinal, raw, issued);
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
  return checkedTurn(job, request, ordinal, raw, issued);
}

function checkedTurn(job: Job, request: ReturnType<typeof message>, ordinal: number, raw: unknown,
  issued: ComparisonReceipt | undefined): Turn {
  checkComparisonRequest(job, request, ordinal);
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
  if (request.evidence.type === "comparison" && (!issued || !request.marker ||
      value.type !== "comparison" || !isDeepStrictEqual(comparisonReceipt(value, request.marker), issued) ||
      !confirmedComparisonAnswer(provider, ordinal, issued, (raw as Record<string, unknown>).events))) {
    throw new Error("공급사 사건과 발행한 문서 비교 결과가 일치하지 않습니다.");
  }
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
