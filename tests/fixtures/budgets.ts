import type { BudgetInput } from "../../src/core/budget.ts";

export const budgetA = { applicants: 10, cancelled: 1, unitPrice: 2_000_000 };
export const budgetB = { applicants: 7, cancelled: 2, unitPrice: 300_000 };

export const invalidBudgets: [string, BudgetInput, RegExp][] = [
  ["취소 초과", { ...budgetA, cancelled: 11 }, /취소 인원이 신청 인원보다/],
  ["음수 신청", { ...budgetA, applicants: -1 }, /신청 인원/],
  ["소수 신청", { ...budgetA, applicants: 1.5 }, /신청 인원/],
  ["음수 취소", { ...budgetA, cancelled: -1 }, /취소 인원/],
  ["소수 취소", { ...budgetA, cancelled: 0.5 }, /취소 인원/],
  ["음수 단가", { ...budgetA, unitPrice: -1 }, /단가/],
  ["단가 0", { ...budgetA, unitPrice: 0 }, /단가/],
  ["전원 취소와 단가 0", { ...budgetA, cancelled: 10, unitPrice: 0 }, /단가/],
  ["소수 단가", { ...budgetA, unitPrice: 2.5 }, /단가/],
  ["인원 범위 초과", { ...budgetA, applicants: 2 ** 53 }, /신청 인원/],
  ["단가 범위 초과", { ...budgetA, unitPrice: 2 ** 53 }, /단가/],
  ["합계 범위 초과", { ...budgetA, unitPrice: Number.MAX_SAFE_INTEGER }, /예산/],
  ["초안만 범위 초과", { applicants: 2, cancelled: 1, unitPrice: 2 ** 52 }, /예산/],
];
