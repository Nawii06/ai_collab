import { randomUUID } from "node:crypto";
import type { Invocation, Mode, Provider, Scope } from "./contracts.ts";
import {
  HandoffError, checkedText, cleanData, clipboardNotice, excerpt, handoffBytes, unverified,
  type Field, type HandoffData,
} from "../providers/handoff.ts";
import { localPolicy, type SyntheticEvidence } from "../providers/local-policy.ts";

type Target = Readonly<{ alias: "A" | "B"; allowed: readonly Field[] }>;
export type HandoffPlan = Scope & Readonly<{
  mode: Extract<Mode, "handoff">;
  writer: Provider;
  targets: Readonly<Record<Provider, Target>>;
  data: HandoffData;
  maxAttempts: 2 | 4 | 6;
}>;
type Binding = Scope & Readonly<{
  provider: Provider;
  alias: Target["alias"];
  role: Invocation["role"];
  stepId: string;
  previewId: string;
}>;
export type Preview = Binding & Readonly<{
  fields: readonly Field[];
  text: string;
  replyTo?: string;
  maxBytes: number;
  notice: string;
}>;
export type Confirmation = Readonly<{
  previewId: string;
  reviewed: boolean;
  subscriptionOnly: boolean;
  reshare?: boolean;
}>;
export type Ticket = Binding & Readonly<{ attemptId: string }>;
type Imported = Readonly<{
  ticket: Ticket;
  mode: "handoff";
  source: "user";
  origin: "user_input";
  label: typeof unverified;
  text: string;
  external: typeof external;
}>;
const external = Object.freeze({
  author: "unknown", account: "unknown", transmissions: "unknown", cost: "unknown", cancellation: "unknown",
});

function id(value: string): boolean {
  return typeof value === "string" && /^[\p{L}\p{N}_.-]{1,128}$/u.test(value);
}
function target(value: Target): Target {
  if (!value || !["A", "B"].includes(value.alias) || !Array.isArray(value.allowed)) throw new HandoffError("scope");
  return Object.freeze({ alias: value.alias, allowed: Object.freeze([...value.allowed]) });
}
function snapshot(plan: HandoffPlan): HandoffPlan {
  if (plan?.mode !== "handoff" || !id(plan.projectId) || !id(plan.taskId) || !id(plan.inputVersion) ||
      !Number.isSafeInteger(plan.revision) || plan.revision < 1 || ![2, 4, 6].includes(plan.maxAttempts) ||
      !["codex", "claude"].includes(plan.writer)) throw new HandoffError("scope");
  const { projectId, taskId, revision, inputVersion, mode, writer, maxAttempts } = plan;
  return Object.freeze({
    projectId, taskId, revision, inputVersion, mode, writer, maxAttempts, data: cleanData(plan.data),
    targets: Object.freeze({ codex: target(plan.targets?.codex), claude: target(plan.targets?.claude) }),
  });
}

function same(a: Binding, b: Binding) {
  return a.projectId === b.projectId && a.taskId === b.taskId && a.revision === b.revision &&
    a.inputVersion === b.inputVersion && a.provider === b.provider && a.alias === b.alias &&
    a.role === b.role && a.stepId === b.stepId && a.previewId === b.previewId;
}

// 02의 한 작업용 메모리 원장이다. 외부 실행기·DB·OS 클립보드에는 접근하지 않는다.
export class HandoffSession {
  #plan: HandoffPlan;
  #blocked = false;
  #used = 0;
  readonly #previews = new Map<Provider, Preview>();
  readonly #pending = new Map<Provider, Ticket>();
  readonly #expired = new Set<Provider>();
  readonly #answers = new Map<string, Imported>();

  // 저장된 합성 사건을 대조할 때만 기록 당시의 ID를 적용한다.
  readonly #nextId: () => string;
  constructor(plan: HandoffPlan, nextId: () => string = randomUUID) {
    this.#plan = snapshot(plan);
    this.#nextId = nextId;
  }
  get used() { return this.#used; }
  get mode() { return this.#plan.mode; }

  // 기존 권한과 미결 연결은 폐기하되 시도 수와 확인된 사용자 입력은 유지한다.
  revise(next: HandoffPlan) {
    const current = this.#plan;
    const plan = snapshot(next);
    if (plan.projectId !== current.projectId || plan.taskId !== current.taskId ||
        plan.revision <= current.revision || plan.maxAttempts !== current.maxAttempts) throw new HandoffError("scope");
    this.#plan = plan;
    this.#previews.clear();
    this.#pending.clear();
    this.#expired.clear();
  }

  // 대역으로 확인된 위험은 차단만 추가한다. 유리한 대역으로 사용자 확인을 대신할 수 없다.
  observeRisk(provider: Provider, evidence: SyntheticEvidence) {
    const checks = localPolicy(provider, evidence).checks;
    const expected = this.#plan.targets[provider].alias;
    // 부분 갱신에서 명시적으로 미확인으로 바뀐 값도 기존 확인을 무효화한다.
    if (checks.some(check => check.state === "fail" ||
        (check.state === "unknown" && check.field !== "alias" && Object.hasOwn(evidence, check.field))) ||
        evidence.userConfirmed === false ||
        (evidence.alias !== undefined && evidence.alias !== expected) ||
        (evidence.approvedAlias !== undefined && evidence.approvedAlias !== expected)) {
      this.#blocked = true;
      this.#pending.clear();
      this.#previews.clear();
    }
  }

  preview(provider: Provider, stepId: string, fields: readonly Field[], replyTo?: string): Preview {
    if (!id(stepId) || (provider !== "codex" && provider !== "claude")) throw new HandoffError("scope");
    if (this.#pending.has(provider)) throw new HandoffError("pending");
    const { projectId, taskId, revision, inputVersion, writer, targets, data } = this.#plan;
    const { alias, allowed } = targets[provider];
    const reply = replyTo !== undefined ? this.#answers.get(replyTo) : undefined;
    const own = [...this.#answers.values()].filter(({ ticket }) =>
      ticket.revision === revision && ticket.provider === provider);
    if (replyTo !== undefined && (!reply || !own.length || reply.ticket.provider === provider ||
        reply.ticket.revision !== revision || reply.ticket.inputVersion !== inputVersion)) throw new HandoffError("reshare");
    if (own.some(({ ticket }) => ticket.stepId === stepId)) {
      throw new HandoffError("duplicate");
    }
    const text = excerpt(data, allowed, fields, reply?.text);
    const draft: Preview = Object.freeze({
      projectId, taskId, revision, inputVersion, provider, alias, stepId, previewId: this.#nextId(),
      role: provider === writer ? "writer" : "reviewer", fields: Object.freeze([...fields]),
      text, maxBytes: handoffBytes, notice: clipboardNotice, ...(reply && { replyTo: reply.ticket.attemptId }),
    });
    this.#previews.set(provider, draft);
    return draft;
  }

  issue(preview: Preview, confirmation: Confirmation): Ticket {
    if (this.#blocked) throw new HandoffError("risk");
    const draft = this.#previews.get(preview?.provider);
    if (!draft || !same(draft, preview) || preview.text !== draft.text || preview.replyTo !== draft.replyTo ||
        preview.maxBytes !== draft.maxBytes || preview.notice !== draft.notice ||
        !Array.isArray(preview.fields) || preview.fields.length !== draft.fields.length ||
        draft.fields.some((field, index) => preview.fields[index] !== field)) throw new HandoffError("preview");
    if (confirmation?.previewId !== draft.previewId || confirmation.reviewed !== true ||
        confirmation.subscriptionOnly !== true || (draft.replyTo && confirmation.reshare !== true)) {
      throw new HandoffError("consent");
    }
    const { projectId, taskId, revision, inputVersion, provider, alias, role, stepId, previewId } = draft;
    const pending = this.#pending.get(provider);
    if (pending) {
      this.#expired.delete(provider);
      return pending;
    }
    if (this.used >= this.#plan.maxAttempts) throw new HandoffError("limit");
    const ticket = Object.freeze({
      projectId, taskId, revision, inputVersion, provider, alias, role, stepId, previewId, attemptId: this.#nextId(),
    });
    this.#pending.set(provider, ticket);
    this.#used++;
    return ticket;
  }

  // 미결 시도 자체는 보존한다. 복구 전 승인에 사용했던 발췌 ID는 폐기한다.
  expire(ticket: Ticket) {
    const current = this.#current(ticket, true);
    const provider = current.provider;
    const previewId = this.#nextId();
    const preview = Object.freeze({ ...this.#previews.get(provider)!, previewId });
    const reserved = Object.freeze({ ...current, previewId });
    this.#previews.set(provider, preview);
    this.#pending.set(provider, reserved);
    this.#expired.add(provider);
    return { ticket: reserved, preview };
  }

  #current(ticket: Ticket, allowExpired = false) {
    if (this.#blocked) throw new HandoffError("risk");
    const pending = this.#pending.get(ticket?.provider);
    if (!pending || !same(pending, ticket) || pending.attemptId !== ticket.attemptId) throw new HandoffError("scope");
    if (!allowExpired && this.#expired.has(pending.provider)) throw new HandoffError("consent");
    return pending;
  }

  view(ticket: Ticket) {
    const current = this.#current(ticket);
    const draft = this.#previews.get(current.provider)!;
    return Object.freeze({
      mode: this.mode, status: "waiting_handoff", label: "사용자 인계 대기", external,
      ticket: current, text: draft.text, notice: draft.notice, maxBytes: draft.maxBytes, confirmation: "user_reported",
    } as const);
  }

  copyText(ticket: Ticket, action: "copy") {
    if (action !== "copy") throw new HandoffError("consent");
    return this.view(ticket).text;
  }

  cancel(ticket: Ticket) {
    const current = this.#current(ticket, true);
    this.#expired.delete(current.provider);
    this.#pending.delete(current.provider);
    this.#previews.delete(current.provider);
  }

  paste(ticket: Ticket, text: unknown, action: "paste"): Imported {
    if (action !== "paste") throw new HandoffError("consent");
    if (this.#answers.has(ticket?.attemptId)) throw new HandoffError("duplicate");
    const current = this.#current(ticket);
    const answer: Imported = Object.freeze({
      ticket: current, mode: this.mode, source: "user", origin: "user_input",
      label: unverified, text: checkedText(text), external,
    });
    this.#answers.set(current.attemptId, answer);
    this.cancel(current);
    return answer;
  }

  // 이력에는 반입 원문과 계정 정보를 싣지 않는다.
  history() {
    return [...this.#answers.values()].map(({ ticket, mode, source, origin, label, external }) =>
      ({ ticket, mode, source, origin, label, external }));
  }
}
