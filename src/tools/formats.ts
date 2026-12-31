import { verifyBudget, won } from "../core/budget.ts";
import { evidenceFor } from "../core/collaboration.ts";

export type CopyFormat = "md" | "csv";

const prefix = "텍스트 · ";
const rule = '공백과 제어 문자 뒤의 수식 시작 기호도 검사해 셀 맨 앞에 "텍스트 · "를 붙입니다.';

// 구조용 인용과 수식 방지를 분리한다. 정규화는 검사에만 쓰고 실제 문자와 줄바꿈은 보존한다.
export function csvCell(value: string | number): string {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value !== "string" || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value)) {
    throw new Error("CSV에 안전하게 기록할 수 없는 값입니다.");
  }
  const normalized = value.normalize("NFKC");
  const formula = /^[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cf}]*[=+@−-]/u.test(normalized);
  const text = formula ? prefix + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

// 두 형식의 미리보기와 저장에는 같은 문자열을 쓴다. 요청·답변 본문은 인수로 받지 않는다.
export function renderCopy(
  subject: "budget" | "budgetB", format: CopyFormat, mode: "mock" | "handoff", agreed: boolean,
): string {
  if ((subject !== "budget" && subject !== "budgetB") || (format !== "md" && format !== "csv") ||
      (mode !== "mock" && mode !== "handoff") || typeof agreed !== "boolean") {
    throw new Error("합성 예산과 사본 형식을 확인하세요.");
  }
  const data = evidenceFor(subject);
  if (data.type !== "budget") throw new Error("예산 근거가 없습니다.");
  const { applicants, cancelled, unitPrice } = data;
  const { eligible, amount, reduction } = verifyBudget(data);
  const label = subject === "budget" ? "합성 예산 A" : "합성 예산 B";
  const source = mode === "mock" ? "모의 자동 협업" : "사용자 인계 · 반입 출처 미검증";
  const decision = agreed ? "두 검토 결과 일치" : "미합의 · 사용자 선택";
  const basis = `신청 ${applicants}명 중 취소 ${cancelled}명 제외`;
  const calculation = `${eligible}명 × ${won(unitPrice)} = ${won(amount)}`;
  const limits = "실제 명단·계정·과금 미확인 · 앱의 실제 지급·발송 없음";

  if (format === "md") {
    return [
      "# " + label + " 검산 결과", "",
      `**지급 대상 ${eligible}명 · 지급 예정액 ${won(amount)}**`, "",
      "- 검산 근거 · " + basis + " · " + calculation,
      "- 신청 총액 대비 감소액 · " + won(reduction),
      "- 검토 방식 · " + source + " · " + decision,
      "- 확인 범위 · " + limits, "",
    ].join("\r\n");
  }

  const headings = ["자료", "신청 인원", "취소 인원", "단가(원)", "지급 대상(명)", "지급 예정액(원)",
    "감소액(원)", "검산 근거", "검토 방식", "검토 결과", "확인 범위", "CSV 변환 규칙"];
  const row = [label, applicants, cancelled, unitPrice, eligible, amount, reduction,
    basis + "\r\n" + calculation, source, decision, limits, rule];
  return [headings, row].map(fields => fields.map(csvCell).join(",") + "\r\n").join("");
}
