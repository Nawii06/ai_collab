import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { verifyBudget, won } from "../core/budget.ts";
import { assign, attemptLimit, effectiveNotice, evidenceFor, makeNotice } from "../core/collaboration.ts";
import type { Provider } from "../core/contracts.ts";
import { HandoffSession, type HandoffPlan } from "../core/handoff.ts";
import type {
  ManualAction, ManualAliases, ManualCopy, ManualEvent, ManualField, ManualFinding, ManualOperation,
  ManualRef, ManualStart, ManualView,
} from "../core/manual.ts";
import type { Project, RunAttempt } from "../core/room.ts";
import { checkedText, findingFor, handoffBytes, HandoffError, type HandoffData } from "../providers/handoff.ts";

const providers = ["codex", "claude"] as const;
const names = { codex: "ChatGPT", claude: "Claude" };
const budget: ManualField[] = ["applicants", "cancelled", "unitPrice"];
const notice: ManualField[] = ["original", "extension", "approved"];
const results: ManualField[] = ["eligible", "amount", "deadline", "objection"];
const peer = (p: Provider) => p === "codex" ? "claude" : "codex";

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length && keys.every(key => {
      const prop = Object.getOwnPropertyDescriptor(value, key);
      return prop?.enumerable === true && "value" in prop;
    });
}

const uuid = (v: unknown) => typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
const provider = (v: unknown) => v === "codex" || v === "claude";

function aliases(v: unknown): v is ManualAliases {
  return exact(v, [...providers]) && providers.every(p => v[p] === "A" || v[p] === "B");
}

function selection(v: Record<string, unknown>) {
  return (v.assignment === "auto" || v.assignment === "manual") && provider(v.writer) && aliases(v.aliases);
}

export function isManualStart(v: unknown): v is ManualStart {
  if (!v || typeof v !== "object") return false;
  const options = ["workflow", "maxRounds", "scenario"].filter(k => Object.hasOwn(v, k));
  if (!exact(v, ["requestId", "projectId", "subject", "request", "assignment", "writer", "aliases", ...options]) ||
      !uuid(v.requestId) || (v.projectId !== "project-a" && v.projectId !== "project-b") ||
      (v.subject !== "budget" && v.subject !== "budgetB" && v.subject !== "notice" && v.subject !== "uncertain") ||
      ("workflow" in v && v.workflow !== "parallel" && v.workflow !== "cross" && v.workflow !== "consensus") ||
      ("maxRounds" in v && v.maxRounds !== 1 && v.maxRounds !== 2) ||
      ("scenario" in v && v.scenario !== "normal" && v.scenario !== "permission") ||
      !selection(v) || typeof v.request !== "string" || v.request.length > 2000) return false;
  try { checkedText(v.request); return true; }
  catch { return false; }
}

function reference(v: Record<string, unknown>) {
  return uuid(v.taskId) && typeof v.revision === "number" && Number.isSafeInteger(v.revision) && v.revision > 0;
}

export function isManualCopy(v: unknown): v is ManualCopy {
  return exact(v, ["taskId", "revision", "provider", "attemptId"]) &&
    reference(v) && provider(v.provider) && uuid(v.attemptId);
}

function fields(v: unknown): v is ManualField[] {
  if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype || v.length < 1 ||
      v.length > 3 || Reflect.ownKeys(v).length !== v.length + 1) return false;
  const seen = new Set<string>();
  for (let i = 0; i < v.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(v, String(i));
    if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) return false;
    const name = descriptor.value;
    if ((!budget.includes(name) && !notice.includes(name) && !results.includes(name)) || seen.has(name)) return false;
    seen.add(name);
  }
  return true;
}

export function isManualAction(v: unknown): v is ManualAction {
  if (!v || typeof v !== "object") return false;
  const keys = ["action", "taskId", "revision"];
  switch (Object.getOwnPropertyDescriptor(v, "action")?.value) {
    case "pause": case "resume": case "cancel":
      return exact(v, keys) && reference(v);
    case "revise":
      return exact(v, [...keys, "aliases", "assignment", "writer"]) && reference(v) && selection(v);
    case "choose":
      return exact(v, [...keys, "choice"]) && reference(v) &&
        (v.choice === "original" || v.choice === "extension" || v.choice === "verified" || v.choice === "reassign");
    case "fail":
      return exact(v, [...keys, "provider", "attemptId"]) && reference(v) && provider(v.provider) && uuid(v.attemptId);
    case "retry":
      return exact(v, [...keys, "provider"]) && reference(v) && provider(v.provider);
    case "fields":
      return exact(v, [...keys, "provider", "previewId", "fields"]) &&
        reference(v) && provider(v.provider) && uuid(v.previewId) && fields(v.fields);
    case "issue":
      return exact(v, [...keys, "provider", "previewId", "reviewed", "subscriptionOnly",
        ...(Object.hasOwn(v, "reshare") ? ["reshare"] : [])]) &&
        reference(v) && provider(v.provider) && uuid(v.previewId) &&
        typeof v.reviewed === "boolean" && typeof v.subscriptionOnly === "boolean" &&
        (!("reshare" in v) || typeof v.reshare === "boolean");
    case "paste":
      return exact(v, [...keys, "provider", "attemptId", "text"]) &&
        reference(v) && provider(v.provider) && uuid(v.attemptId) &&
        typeof v.text === "string" && v.text.length <= handoffBytes;
    default: return false;
  }
}

function makePlan(input: ManualStart, taskId: string, revision: number, writer: Provider): HandoffPlan {
  const source = evidenceFor(input.subject);
  if (source.type === "comparison") throw new Error("합성 문서 비교는 모의 협업 전용입니다.");
  const data: HandoffData = source.type === "budget" ? { ...source, kind: "budget" } :
    { kind: "notice", original: source.original, extension: source.extension, approved: effectiveNotice(source) };
  const allowed: ManualField[] = data.kind === "budget"
    ? [...budget, "eligible", "amount", "objection"] : [...notice, "deadline", "objection"];
  return {
    projectId: input.projectId, taskId, revision, inputVersion: input.subject, mode: "handoff", writer, data,
    maxAttempts: attemptLimit(input.workflow ?? "parallel", input.maxRounds ?? 2),
    targets: { codex: { allowed, alias: input.aliases.codex }, claude: { allowed, alias: input.aliases.claude } },
  };
}

type Work = { view: ManualView; session: HandoffSession; plan: HandoffPlan };
const hidden = "원문 미보관";

// 복구 시 저장된 ID와 분류만 소비해 동일한 전이를 다시 계산한다. 승인·본문은 읽지 않는다.
class Journal {
  replay?: ManualEvent;
  ids: string[] = [];
  readonly seen = new Set<string>();

  nextId = (): string => {
    const id = this.replay ? this.replay.ids[this.ids.length] : randomUUID();
    if (!id || !uuid(id) || this.seen.has(id)) throw new HandoffError("scope");
    this.seen.add(id);
    this.ids.push(id);
    return id;
  };

  record(view: ManualView, operation: ManualOperation, summary: string, attemptId?: string) {
    const at = this.replay ? this.replay.at : new Date().toISOString();
    const eventId = this.replay ? this.replay.eventId : randomUUID();
    if (!uuid(eventId) || this.seen.has(eventId) || typeof at !== "string" ||
        new Date(at).toISOString() !== at) throw new HandoffError("scope");
    this.seen.add(eventId);
    const preview = operation.action === "issue" ? view.cards[operation.provider].preview : null;
    view.events.push({
      seq: view.events.length + 1, eventId, at, ids: this.ids, operation: structuredClone(operation),
      source: operation.action === "start" || operation.action === "restore" ? "system" : "user",
      ...(preview && { fields: [...preview.fields], remaining: view.maxAttempts - view.used }),
      ...(preview?.replyTo && { replyTo: preview.replyTo }),
      ...(operation.action === "paste" && { origin: "user_input" }), ...(attemptId && { attemptId }), summary,
    });
    this.ids = [];
  }
}

// 저장되는 것은 합성 출력의 분류뿐이다. 재검산·재발췌에 필요한 대표 입력은 근거로 다시 만든다.
function representative(data: HandoffData, finding: ManualFinding): string {
  if (finding === "invalid") return hidden;
  if (data.kind === "notice") return finding === "match" ? data.extension : data.original;
  const result = verifyBudget(data);
  return finding === "match" ? result.eligible + "명, " + won(result.amount) : "0명, 0원";
}

function waitDecision(view: ManualView, reason: string) {
  view.status = "waiting_decision";
  view.pending = "decision";
  view.decisionReason = reason;
  view.summary = reason + " · 사용자 판단 필요 · 실제 반영 없음";
}

function waiting({ session, view }: Work) {
  view.used = session.used;
  if (view.pending === "role") {
    view.status = "waiting_decision";
    view.summary = names[view.writer] + " 작성 권한 부족 · " + names[peer(view.writer)] + "로 재배정하거나 취소하세요.";
    return;
  }
  if (view.pending === "decision") {
    waitDecision(view, view.decisionReason ?? "근거 불일치 또는 시도 부족");
    return;
  }
  if (providers.some(p => view.cards[p].failed) && !view.attempts.some(a => a.status === "reserved")) {
    // 작성자 수정이 실패했으면 재검토까지 두 건을 모두 예약할 수 있어야 한다.
    const missing = view.cards[view.writer].failed && view.cards[view.writer].preview.replyTo
      ? 2 : providers.filter(p => !view.cards[p].answer).length;
    if (view.maxAttempts - view.used < missing) {
      waitDecision(view, "실패 후 남은 단계에 필요한 시도가 부족합니다.");
    } else {
      view.status = "waiting_decision";
      view.pending = "retry";
      view.summary = "결과 없음 확인 · 실패도 사용량에 포함됩니다. 해당 제공자만 다시 준비하거나 취소하세요.";
    }
    return;
  }
  if (providers.some(p => !view.cards[p].ticket || view.cards[p].confirmAgain)) {
    view.status = "waiting_approval";
    view.summary = "발췌문과 구독 범위를 대상별로 확인하세요. 재공유는 별도 확인이 필요합니다.";
  } else {
    view.status = "waiting_handoff";
    view.summary = "사용자 인계 대기 · 외부 실행 여부·비용 미확인";
  }
}

function nextStep(work: Work, recipient: Provider, phase: "revision" | "recheck") {
  const { view, session, plan } = work;
  const previous = view.cards[peer(recipient)];
  const selected: ManualField[] = previous.finding === "disagree" ? ["objection"] :
    plan.data.kind === "budget" ? ["eligible", "amount"] : ["deadline"];
  const step = phase + "-" + (view.rounds + 1);
  const preview = session.preview(recipient, step, selected, previous.ticket!.attemptId);
  view.cards[recipient] = { preview };
  waiting(work);
  const stage = phase === "revision" ? "작성자 수정" : "검토자 재검토";
  const topic = previous.finding === "disagree" ? "검산 불일치 요약" : "검증된 근거";
  view.summary = `${view.rounds + 1}회 ${stage} · ${names[recipient]}에 ${topic} 재공유 전 확인 필요`;
}

function verify(view: ManualView): string | null {
  const source = evidenceFor(view.subject);
  if (source.type === "budget") {
    const result = verifyBudget(source);
    return `${result.eligible}명, ${won(result.amount)} · 취소분 ${won(result.reduction)} 감소 · ` +
      `(${source.applicants} - ${source.cancelled}) × ${won(source.unitPrice)}`;
  }
  if (source.type !== "notice" || !effectiveNotice(source)) return null;
  const notice = makeNotice(source, "extension");
  if (![notice.title, notice.body].every(line => line.includes(source.extension) && !line.includes(source.original))) return null;
  return `변경 기한 ${source.extension} 일치 · ${notice.basis} · 제목 ${notice.title} · 본문 ${notice.body}`;
}

function advance(work: Work, current: RunAttempt) {
  const { view } = work;
  if (providers.some(p => !view.cards[p].answer)) return waiting(work);
  if (providers.some(p => view.cards[p].finding === "invalid")) {
    view.status = "uncertain";
    view.summary = "결과 미확정 · 반입 형식이 불명확하여 재공유 및 실제 반영 중단";
    return;
  }
  const verification = verify(view);
  if (!verification) return waitDecision(view, "변경 기한의 승인 근거 또는 적용 범위 미확인");
  if (current.phase === "revision") return nextStep(work, peer(view.writer), "recheck");
  if (current.phase === "recheck") view.rounds++;
  const agreed = providers.every(p => view.cards[p].finding === "match");
  if (providers.every(p => view.cards[p].finding === "disagree")) {
    return waitDecision(view, "두 반입안 모두 원자료와 불일치 · 로컬 근거 " + verification);
  }
  if (view.workflow !== "parallel" && (view.rounds === 0 || !agreed) &&
      view.rounds < view.maxRounds && view.maxAttempts - view.used >= 2) {
    return nextStep(work, view.writer, "revision");
  }
  if (!agreed || (view.workflow !== "parallel" && !view.rounds)) {
    return waitDecision(view, (!agreed ? "반입 결과와 검산 근거 불일치" : "수정·재검토 미완료") +
      (view.workflow === "parallel" ? "" : " · 다음 회차 시도 부족") + " · 로컬 근거 " + verification);
  }
  view.status = "completed";
  view.summary = "로컬 검산 완료 · " + verification +
    (view.workflow === "consensus" ? " · 두 반입안 합의" : " · 두 반입안 일치") +
    " · 실제 반영 없음 · 외부 실행·비용 미확인";
}

// 요청문·반입문은 창의 Session 한 곳에만 보관한다.
export class ManualDesk {
  #work: Work | null = null;
  #journal = new Journal();
  readonly #requests = new Set<string>();

  get active() {
    const status = this.#work?.view.status;
    return status === "waiting_approval" || status === "waiting_handoff" ||
      status === "waiting_decision" || status === "paused";
  }

  snapshot(): ManualView | null {
    return this.#work ? structuredClone(this.#work.view) : null;
  }

  persist(): ManualView | null {
    const view = this.snapshot();
    if (!view) return null;
    view.request = hidden;
    for (const card of Object.values(view.cards)) {
      delete card.answer;
      delete card.error;
      if (card.ticket && !card.finding && !card.failed && view.status !== "cancelled") card.confirmAgain = true;
    }
    return view;
  }

  // DB 예약이 거부되면 호출자가 원래 장부를 유지할 수 있게 별도 사본을 만든다.
  fork(): ManualDesk {
    const saved = this.persist();
    const copy = new ManualDesk();
    if (saved && this.#work) {
      copy.#read(saved);
      copy.#work!.view = structuredClone(this.#work.view);
    }
    for (const id of this.#requests) copy.#requests.add(id);
    return copy;
  }

  restore(saved: ManualView) {
    if (this.active) throw new HandoffError("pending");
    const copy = new ManualDesk();
    copy.#read(saved);
    if (copy.active) copy.#expire();
    this.#work = copy.#work;
    this.#journal = copy.#journal;
    this.#requests.add(saved.requestId);
  }

  #expire() {
    if (!this.active || !this.#work) throw new HandoffError("scope");
    const { view } = this.#work;
    view.status = "paused";
    view.revision++;
    for (const card of Object.values(view.cards)) {
      if (card.ticket && !card.finding && !card.failed) {
        Object.assign(card, this.#work.session.expire(card.ticket), { confirmAgain: true });
      }
    }
    view.summary = "복구 일시정지 · 확인 만료 · 기존 발행과 반입 판정 유지 · 미결 결과를 대조한 뒤 재개하세요.";
    this.#journal.record(view, { action: "restore" }, view.summary);
  }

  // DB 문구·단계·시도·이벤트를 그대로 신뢰하지 않는다. 합성 사건을 외부 효과 없이 재계산한다.
  #read(saved: ManualView) {
    const { requestId, projectId, subject, workflow, maxRounds, scenario = "normal", events } = saved;
    if (!Array.isArray(events) || !events.length) throw new HandoffError("scope");
    for (const event of events) {
      const op = event.operation;
      this.#journal.replay = event;
      if (op.action === "start") {
        const { writer, assignment, aliases } = op;
        this.start({ requestId, projectId, subject, workflow, maxRounds, scenario, writer, assignment, aliases,
          request: hidden }, projectId);
      } else if (op.action === "restore") {
        this.#expire();
      } else {
        const work = this.#work;
        if (!work) throw new HandoffError("scope");
        const { taskId, revision, cards } = work.view;
        const ref = { taskId, revision };
        switch (op.action) {
          case "issue": case "fields": {
            const preview = cards[op.provider].preview;
            const common = { ...ref, provider: op.provider, previewId: preview.previewId };
            this.act(op.action === "fields" ? { ...common, action: "fields", fields: op.fields } :
              { ...common, action: "issue", reviewed: true, subscriptionOnly: true, reshare: !!preview.replyTo }, projectId);
            break;
          }
          case "fail": case "paste": {
            const common = { ...ref, provider: op.provider, attemptId: event.attemptId! };
            this.act(op.action === "fail" ? { ...common, action: "fail" } :
              { ...common, action: "paste", text: representative(work.plan.data, op.finding) }, projectId);
            break;
          }
          case "retry":
            this.act({ ...ref, action: "retry", provider: op.provider }, projectId);
            break;
          default:
            this.act({ ...ref, ...op }, projectId);
        }
      }
      delete this.#journal.replay;
    }
    if (!isDeepStrictEqual(this.persist(), saved)) throw new HandoffError("scope");
    for (const card of Object.values(this.#work!.view.cards)) if (card.finding) card.answer = hidden;
  }

  clear() {
    if (this.active) throw new HandoffError("pending");
    this.#work = null;
  }

  dispose() {
    this.#work = null;
    this.#requests.clear();
  }

  start(input: ManualStart, projectId: Project) {
    if (!isManualStart(input) || input.projectId !== projectId) throw new HandoffError("scope");
    if (this.#requests.has(input.requestId)) {
      if (this.#work?.view.requestId === input.requestId && this.#work.view.projectId === projectId) return;
      throw new HandoffError("duplicate");
    }
    if (this.active) throw new HandoffError("pending");
    const { workflow = "parallel", maxRounds = 2, scenario = "normal", aliases, writer, assignment } = input;
    const role = assign({ ...input, scenario, workflow });
    const plan = makePlan(input, this.#journal.nextId(), 1, role.writer);
    const session = new HandoffSession(plan, this.#journal.nextId);
    const preview = (p: Provider) => session.preview(p, "initial-" + p, plan.data.kind === "budget" ? budget : notice);
    const view: ManualView = {
      ...structuredClone(input), mode: "handoff", taskId: plan.taskId, writer: plan.writer,
      revision: 1, used: 0, maxAttempts: plan.maxAttempts, events: [], status: "waiting_approval", summary: "",
      workflow, maxRounds, scenario, rounds: 0, attempts: [], ...(role.blocked && { pending: "role" }),
      cards: { codex: { preview: preview("codex") }, claude: { preview: preview("claude") } },
    };
    this.#work = { view, session, plan };
    waiting(this.#work);
    const flow = { parallel: "병렬 비교", cross: "교차 검토", consensus: "의견 조율" };
    this.#journal.record(view, { action: "start", aliases, assignment, writer },
      "사용자 인계 · " + flow[workflow] + " · " + role.reason + " · 독립 발췌 준비");
    this.#requests.add(view.requestId);
  }

  #owned(ref: ManualRef, projectId: Project): Work {
    const work = this.#work;
    if (!work || !this.active || work.view.projectId !== projectId || work.view.taskId !== ref.taskId ||
        work.view.revision !== ref.revision) throw new HandoffError("scope");
    return work;
  }

  copy(input: ManualCopy, projectId: Project): string {
    if (!isManualCopy(input)) throw new HandoffError("scope");
    const { view, session } = this.#owned(input, projectId);
    const card = view.cards[input.provider];
    if (view.status === "paused" || view.status === "waiting_decision" || card.answer || card.failed ||
        card.confirmAgain || !card.ticket || card.ticket.attemptId !== input.attemptId) {
      throw new HandoffError("scope");
    }
    return session.copyText(card.ticket, "copy");
  }

  act(input: ManualAction, projectId: Project) {
    if (!isManualAction(input)) throw new HandoffError("scope");
    const work = this.#owned(input, projectId);
    const { view, session } = work;
    const journal = this.#journal;
    switch (input.action) {
      case "cancel":
        for (const card of Object.values(view.cards)) {
          if (card.ticket && !card.answer && !card.failed) session.cancel(card.ticket);
          delete card.confirmAgain;
        }
        for (const attempt of view.attempts) if (attempt.status === "reserved") attempt.status = "interrupted";
        delete view.pending;
        delete view.decisionReason;
        view.status = "cancelled";
        view.summary = "앱 작업 취소 확인 · 외부 앱의 실행·취소·비용은 확인할 수 없습니다.";
        journal.record(view, { action: "cancel" }, view.summary);
        return;
      case "pause":
        if (view.status === "paused") throw new HandoffError("scope");
        view.revision++;
        view.status = "paused";
        view.summary = "일시정지 · 기존 발행과 반입은 유지됩니다.";
        journal.record(view, { action: "pause" }, view.summary);
        return;
      case "revise": {
        if (view.status !== "paused" || session.used > 0 || view.pending === "role") throw new HandoffError("scope");
        const { aliases, assignment, writer } = input;
        const next = { ...view, aliases, assignment, writer };
        const desired = assign({ ...next, scenario: "normal" }).writer;
        if (view.scenario === "permission" && desired !== view.writer) throw new HandoffError("scope");
        const plan = makePlan(next, view.taskId, view.revision + 1, desired);
        session.revise(plan);
        work.plan = plan;
        const before = names[view.writer] + " · " + view.aliases.codex + "/" + view.aliases.claude;
        Object.assign(view, { assignment, writer: plan.writer, aliases: { ...aliases }, revision: plan.revision });
        for (const p of providers) {
          const { stepId, fields } = view.cards[p].preview;
          view.cards[p] = { preview: session.preview(p, stepId, fields) };
        }
        journal.record(view, { action: "revise", aliases, assignment, writer },
          "작성자와 별칭 변경 · " + before + " → " + names[view.writer] + " · " +
          aliases.codex + "/" + aliases.claude + " · 이전 확인 무효");
        return;
      }
      case "resume":
        if (view.status !== "paused") throw new HandoffError("scope");
        view.revision++;
        for (const p of providers) {
          const { ticket, preview } = view.cards[p];
          if (!ticket) view.cards[p] = { preview: session.preview(p, preview.stepId, preview.fields, preview.replyTo) };
        }
        waiting(work);
        journal.record(view, { action: "resume" }, "재개 · 미발행 발췌문과 만료된 확인을 다시 검토하세요.");
        return;
      case "choose": {
        if (view.status !== "waiting_decision") throw new HandoffError("scope");
        const { choice } = input;
        if (choice === "reassign") {
          if (view.pending !== "role" || view.used > 0) throw new HandoffError("scope");
          const plan = makePlan(view, view.taskId, view.revision + 1, peer(view.writer));
          session.revise(plan);
          work.plan = plan;
          view.writer = plan.writer;
          view.revision = plan.revision;
          delete view.pending;
          for (const p of providers) {
            const { stepId, fields } = view.cards[p].preview;
            view.cards[p] = { preview: session.preview(p, stepId, fields) };
          }
          waiting(work);
          journal.record(view, { action: "choose", choice }, names[view.writer] + " 작성자로 재배정 · 별칭·권한 유지");
          return;
        }
        if (view.pending !== "decision" || !providers.every(p =>
          view.attempts.some(a => a.provider === p && a.phase === "initial" && a.status === "succeeded"))) {
          throw new HandoffError("scope");
        }
        const source = evidenceFor(view.subject);
        let selected: string;
        if (source.type === "notice" && !effectiveNotice(source)) {
          if (choice !== "original" && choice !== "extension") throw new HandoffError("scope");
          const notice = makeNotice(source, choice);
          selected = notice.basis + " · 변경 승인 근거 미확인 · 제목 " + notice.title + " · 본문 " + notice.body;
        } else {
          if (choice !== "verified") throw new HandoffError("scope");
          selected = verify(view)!;
        }
        delete view.pending;
        delete view.decisionReason;
        view.status = "completed";
        view.summary = "사용자 선택 · " + selected + " · 양쪽 합의 미확인 · 실제 반영·공유 승인 없음";
        journal.record(view, { action: "choose", choice }, view.summary);
        return;
      }
      case "retry": {
        const { provider } = input;
        const card = view.cards[provider];
        if (view.status !== "waiting_decision" || view.pending !== "retry" || !card.failed ||
            view.used >= view.maxAttempts) throw new HandoffError("scope");
        const { stepId, fields, replyTo } = card.preview;
        view.cards[provider] = { preview: session.preview(provider, stepId, fields, replyTo) };
        delete view.pending;
        waiting(work);
        journal.record(view, { action: "retry", provider }, names[provider] + " 재시도 준비 · 새 발행 전 재확인");
        return;
      }
      case "fields": case "issue": case "paste": case "fail": {
        if (view.status !== "waiting_approval" && view.status !== "waiting_handoff") throw new HandoffError("scope");
        const { provider } = input;
        const card = view.cards[provider];
        const { preview } = card;
        const name = names[provider];
        if (card.answer) throw new HandoffError("duplicate");
        if (card.failed) throw new HandoffError("scope");
        if (input.action === "paste" || input.action === "fail") {
          const attempt = view.attempts.find(a => a.attemptId === input.attemptId);
          if (card.confirmAgain || !card.ticket || card.ticket.attemptId !== input.attemptId ||
              attempt?.status !== "reserved" || attempt.provider !== provider || attempt.role !== preview.role ||
              attempt.stepId !== preview.stepId || attempt.revision !== work.plan.revision) throw new HandoffError("scope");
          if (input.action === "fail") {
            session.cancel(card.ticket);
            attempt.status = "failed";
            card.failed = true;
            delete card.error;
            waiting(work);
            journal.record(view, { action: "fail", provider }, name + " 결과 없음 확인 · 시도 유지", attempt.attemptId);
            return;
          }
          try {
            const answer = session.paste(card.ticket, input.text, "paste");
            card.answer = answer.text;
            card.label = answer.label;
            card.finding = findingFor(work.plan.data, answer.text);
            delete card.error;
            attempt.status = "succeeded";
            advance(work, attempt);
            const finding = { match: "합성값 일치", disagree: "합성값 불일치", invalid: "형식 미확정" }[card.finding];
            journal.record(view, { action: "paste", provider, finding: card.finding },
              name + " 대상 답변 반입 · " + answer.label + " · " + finding + " · " + view.summary, attempt.attemptId);
          } catch (error) {
            if (!(error instanceof HandoffError) || (error.code !== "text" && error.code !== "size")) throw error;
            card.error = error.message;
          }
          return;
        }
        if (preview.previewId !== input.previewId) throw new HandoffError("preview");
        if (input.action === "fields") {
          if (card.ticket) throw new HandoffError("pending");
          card.preview = session.preview(provider, preview.stepId, input.fields, preview.replyTo);
          delete card.error;
          journal.record(view, { action: "fields", provider, fields: input.fields }, name + " 발췌 범위 변경 · 이전 확인 무효");
          return;
        }
        if (!input.reviewed || !input.subscriptionOnly || (preview.replyTo && !input.reshare)) {
          throw new HandoffError("consent");
        }
        const ticket = session.issue(preview, input);
        if (card.ticket) {
          if (!card.confirmAgain) return;
          delete card.confirmAgain;
          waiting(work);
          journal.record(view, { action: "issue", provider }, name + " 기존 미결 발행 재확인 · 추가 차감 없음", ticket.attemptId);
          return;
        }
        card.ticket = ticket;
        const phase = !preview.replyTo ? "initial" : provider === view.writer ? "revision" : "recheck";
        const round = phase === "initial" ? 0 : view.rounds + 1;
        view.attempts.push({
          attemptId: ticket.attemptId, stepId: ticket.stepId, revision: ticket.revision, role: ticket.role,
          provider, phase, round, status: "reserved", ...(preview.replyTo && { replyTo: preview.replyTo }),
        });
        waiting(work);
        const stage = { initial: "독립", revision: "수정", recheck: "재검토" }[phase];
        journal.record(view, { action: "issue", provider }, name + " " + stage + " 인계문 발행 · " +
          (preview.replyTo ? "재공유 확인" : "사용자 직접 확인") + " · 사용자 인계 대기", ticket.attemptId);
        return;
      }
    }
  }
}

export function validatedManual(value: unknown): ManualView {
  try {
    const desk = new ManualDesk();
    desk.restore(value as ManualView);
    return structuredClone(value as ManualView);
  } catch {
    throw new HandoffError("scope");
  }
}
