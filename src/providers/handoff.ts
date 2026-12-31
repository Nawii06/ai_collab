import { readBudget, verifyBudget, won, type BudgetInput } from "../core/budget.ts";
import type { ManualFinding } from "../core/manual.ts";

// 02의 합성 인계문과 사용자 반입문 각각에 적용한다. 사람의 응답 대기에는 시한을 두지 않는다.
export const handoffBytes = 4096;
export const clipboardNotice = "복사하면 운영체제의 클립보드 기록이나 동기화에 내용이 남을 수 있습니다.";
export const unverified = "사용자 입력 · 출처 미검증";

const errors = {
  scope: "인계 대상이나 작업 범위가 일치하지 않습니다.",
  preview: "현재 대상과 발췌문을 다시 확인하세요.",
  consent: "발췌문과 구독 내 사용 여부를 직접 확인해야 합니다.",
  risk: "비용, 신원 또는 권한 조건을 다시 확인해야 합니다.",
  pending: "해당 제공자에게 발행한 인계문이 대기 중입니다.",
  limit: "이 작업의 시도 상한에 도달했습니다.",
  duplicate: "이미 반입한 시도입니다.",
  text: "비어 있거나 안전하게 표시할 수 없는 텍스트입니다.",
  size: "인계 텍스트가 UTF-8 크기 제한을 초과합니다.",
  fields: "공유할 수 없는 항목입니다.",
  reshare: "재공유할 원자료와 수치를 확인하세요.",
};
export class HandoffError extends Error {
  readonly code: keyof typeof errors;
  constructor(code: keyof typeof errors) {
    super(errors[code]);
    this.code = code;
  }
}

export function checkedText(value: unknown): string {
  if (typeof value !== "string") throw new HandoffError("text");
  if (value.length > handoffBytes || Buffer.byteLength(value, "utf8") > handoffBytes) throw new HandoffError("size");
  // 본문을 명령으로 해석하거나 오염된 문자를 조용히 잘라서 수용하지 않는다.
  if (!value.trim() || /\r(?!\n)|[\ud800-\udfff]/u.test(value) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(value)) {
    throw new HandoffError("text");
  }
  return value.replaceAll("\r\n", "\n");
}

export type HandoffData =
  | (Readonly<{ kind: "budget" }> & BudgetInput)
  | Readonly<{ kind: "notice"; original: string; extension: string; approved: boolean }>;
export type Field = "applicants" | "cancelled" | "unitPrice" | "original" | "extension" | "approved"
  | "eligible" | "amount" | "deadline" | "objection";

function date(value: string) {
  const parts = typeof value === "string" && /^([1-9]|1[0-2])월 ([1-9]|[12]\d|3[01])일$/u.exec(value);
  if (!parts || Number(parts[2]) > new Date(Date.UTC(2000, Number(parts[1]), 0)).getUTCDate()) {
    throw new HandoffError("fields");
  }
  return value;
}

// 데이터와 외부 표시용 필드 모두 허용 목록으로 투영한다. 원문·내부 ID·기타 속성은 복사하지 않는다.
export function cleanData(data: HandoffData): HandoffData {
  if (data?.kind === "budget") return Object.freeze({ kind: "budget", ...readBudget(data) });
  if (data?.kind === "notice" && typeof data.approved === "boolean") {
    return Object.freeze({
      kind: "notice", original: date(data.original), extension: date(data.extension), approved: data.approved,
    });
  }
  throw new HandoffError("fields");
}

// 합성 형식 전체가 맞아야 의견으로 분류한다. 불일치한 수치·지시문 자체를 공유하지 않는다.
export function findingFor(data: HandoffData, reply: string): ManualFinding {
  const value = reply.trim();
  if (data.kind === "notice") {
    for (const title of [data.original, data.extension]) {
      for (const body of [data.original, data.extension]) {
        if ((title === body && value === title) || value === `제목 ${title}\n본문 ${body}`) {
          return title === data.extension && body === title ? "match" : "disagree";
        }
      }
    }
    return "invalid";
  }
  const { eligible, amount } = verifyBudget(data);
  if (value === `${eligible}명, ${won(amount)}` || value === `${eligible}명, ${amount}원`) return "match";
  return /^(?:0|[1-9]\d{0,6})명, (?:0|[1-9]\d{0,14}|[1-9]\d{0,2}(?:,\d{3}){1,4})원$/u.test(value)
    ? "disagree" : "invalid";
}

function publicFacts(data: HandoffData, reply?: string): Partial<Record<Field, string>> {
  if (reply !== undefined) {
    const finding = findingFor(data, reply);
    if (finding === "invalid" || (data.kind === "notice" && !data.approved)) throw new HandoffError("reshare");
    if (finding === "disagree") return {
      objection: data.kind === "budget"
        ? "검산 불일치 · 취소분을 제외하고 원자료로 다시 계산하세요."
        : "기한 불일치 · 승인된 변경 공지로 제목과 본문 기한을 다시 확인하세요.",
    };
  }
  if (data.kind === "notice") {
    if (reply === undefined) return {
      original: `최초 기한 ${data.original}`, extension: `변경 기한 ${data.extension}`,
      approved: data.approved ? "변경 승인 확인" : "변경 효력 미확인",
    };
    return { deadline: `확인 기한 ${data.extension}` };
  }
  if (reply === undefined) return {
    applicants: `신청 ${data.applicants}명`, cancelled: `취소 ${data.cancelled}명`, unitPrice: `단가 ${won(data.unitPrice)}`,
  };
  // 상대에게는 사용자 본문을 연결하지 않는다. 원자료와 일치하는 한 쌍만 새로 구성한다.
  const { eligible, amount } = verifyBudget(data);
  return { eligible: `대상 ${eligible}명`, amount: `금액 ${won(amount)}` };
}

export function excerpt(data: HandoffData, allowed: readonly Field[], fields: readonly Field[], reply?: string) {
  const facts = publicFacts(data, reply);
  if (!Array.isArray(fields) || !fields.length || fields.length !== new Set(fields).size) throw new HandoffError("fields");
  if (facts.objection && (fields.length !== 1 || fields[0] !== "objection")) throw new HandoffError("reshare");
  const lines = Array.from(fields, (field: Field) => {
    if (typeof field !== "string" || !allowed.includes(field) || !Object.hasOwn(facts, field)) {
      throw new HandoffError("fields");
    }
    return facts[field];
  });
  return checkedText(lines.join("\n"));
}
