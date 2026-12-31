import { sampleA, won, type BudgetInput } from "./core/budget.ts";
import { BudgetTask } from "./core/task.ts";
import { mockClaude, mockCodex } from "./providers/mock.ts";

export async function runDemo(input: BudgetInput = sampleA): Promise<BudgetTask> {
  const work = new BudgetTask();
  await work.run(input, { codex: mockCodex, claude: mockClaude });
  return work;
}

export function formatDemo(work: BudgetTask): string {
  const lines = [`[모의 실행] AI 협업실 · 프로젝트 ${work.task.projectId} · 작업 ${work.task.taskId} · 요청 v${work.task.revision}`];
  for (const event of work.events) {
    const participant = event.source === "codex" ? "Codex 작성자" : "Claude Code 검토자";
    lines.push(`[${participant} · 시도 ${event.attemptId}] ${event.summary}`);
  }
  if (work.result) {
    const { eligible, amount, reduction } = work.result;
    const correction = work.events.some(e => e.kind === "objection");
    const change = correction ? `취소자 제외로 초안 대비 ${won(reduction)} 감소` : "초안과 금액 동일";
    lines.push(`[코드 검산] 지급 대상 ${eligible}명, 지급 예정액 ${won(amount)}, ${change}`);
    lines.push("[완료] 실제 지급과 외부 전송은 하지 않았습니다.");
  } else if (work.status === "cancelled") {
    lines.push("[취소] 이전 응답을 보존했습니다.");
  } else {
    lines.push(`[실패] ${work.error ?? "검산 결과가 없습니다."}`);
  }
  return lines.join("\n");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length !== 0 && (args.length !== 3 || !args.every(arg => /^\d+$/.test(arg)))) {
    console.error("[모의 실행 실패] npm run demo -- 신청인원 취소인원 단가 · 인원은 0 이상, 단가는 양의 정수만 허용합니다.");
    process.exitCode = 1;
  } else {
    const input = args.length === 0 ? sampleA : {
      applicants: Number(args[0]), cancelled: Number(args[1]), unitPrice: Number(args[2]),
    };
    const work = await runDemo(input);
    console.log(formatDemo(work));
    if (work.status !== "completed") process.exitCode = 1;
  }
}
