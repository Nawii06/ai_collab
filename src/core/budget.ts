export type BudgetInput = Readonly<{
  applicants: number;
  cancelled: number;
  unitPrice: number;
}>;

export type BudgetResult = Readonly<{
  eligible: number;
  amount: number;
  reduction: number;
}>;

function integer(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} 값은 0 이상의 안전한 정수여야 합니다.`);
  }
  return value;
}

// 입력을 복사하면서 예산에 필요한 세 값만 남긴다.
export function readBudget(input: unknown): BudgetInput {
  if (typeof input !== "object" || input === null ||
      !("applicants" in input && "cancelled" in input && "unitPrice" in input)) {
    throw new RangeError("신청 인원, 취소 인원, 단가가 모두 필요합니다.");
  }
  const applicants = integer(input.applicants, "신청 인원");
  const cancelled = integer(input.cancelled, "취소 인원");
  const unitPrice = integer(input.unitPrice, "단가");
  if (unitPrice === 0) throw new RangeError("단가는 양의 정수여야 합니다.");
  if (cancelled > applicants) {
    throw new RangeError("취소 인원이 신청 인원보다 많습니다.");
  }
  // 음수가 없으므로 가장 큰 금액인 초안이 안전하면 수정액과 감소액도 안전하다.
  if (!Number.isSafeInteger(applicants * unitPrice)) {
    throw new RangeError("예산이 안전한 정수 범위를 초과합니다.");
  }
  return { applicants, cancelled, unitPrice };
}

export function verifyBudget(input: BudgetInput): BudgetResult {
  const { applicants, cancelled, unitPrice } = readBudget(input);
  const eligible = applicants - cancelled;
  return { eligible, amount: eligible * unitPrice, reduction: cancelled * unitPrice };
}

export function won(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

export const sampleA: BudgetInput = Object.freeze({ applicants: 10, cancelled: 1, unitPrice: 2_000_000 });

export function isSampleA(input: BudgetInput): boolean {
  return input.applicants === sampleA.applicants && input.cancelled === sampleA.cancelled &&
    input.unitPrice === sampleA.unitPrice;
}
