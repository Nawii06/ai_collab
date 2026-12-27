import { readBudget, won } from "../core/budget.ts";
import type { Provider, Workflow } from "../core/contracts.ts";
import { MockProcess } from "./mock-process.ts";
import { execute } from "./process.ts";

export const sample = Object.freeze({ applicants: 10, cancelled: 1, unitPrice: 2_000_000 });

// 사용자 요청은 화면에만 남긴다. 02의 두 스트림 형식을 합성 예산 A로 재현한다.
export async function mockAnswer(
  provider: Provider, role: "writer" | "reviewer", workflow: Workflow,
  fail: boolean, signal: AbortSignal,
): Promise<string> {
  const driver = new MockProcess(({ input }) => {
    if (fail) return { chunks: [], exitCode: 1 };
    const { applicants, cancelled, unitPrice } = readBudget(JSON.parse(input));
    const eligible = applicants - cancelled;
    const text = role === "writer"
      ? `초안은 신청자 전원 기준입니다. ${applicants}명 × ${won(unitPrice)} = ${won(applicants * unitPrice)}`
      : workflow === "review"
        ? `초안에 취소 ${cancelled}명이 포함됐습니다. 지급 대상은 ${eligible}명입니다.`
        : `취소 ${cancelled}명 제외 시 ${eligible}명 × ${won(unitPrice)} = ${won(eligible * unitPrice)}입니다.`;
    const rows = provider === "codex"
      ? [{ type: "item.completed", item: { type: "agent_message", text } }, { type: "turn.completed" }]
      : [{ type: "result", subtype: "success", is_error: false, result: text }];
    return {
      chunks: rows.map(row => ({ channel: "stdout", data: JSON.stringify(row) + "\n" })),
      exitCode: 0,
    };
  });
  const reply = await execute(driver, {
    provider, purpose: "model", executable: "mock", input: JSON.stringify(sample),
  }, signal);
  if (reply.purpose !== "model") throw new Error("모의 응답을 확인할 수 없습니다.");
  return reply.text;
}
