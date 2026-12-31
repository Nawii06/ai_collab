import { sampleA } from "./core/budget.ts";
import { HandoffSession } from "./core/handoff.ts";

// 사용자 선택·확인과 답변 붙여넣기를 전부 합성 자료로 재현한다. 외부 입력은 받지 않는다.
export function demoHandoff() {
  const room = new HandoffSession({
    mode: "handoff", projectId: "local-demo", taskId: "budget", revision: 1, inputVersion: "A",
    maxAttempts: 2, writer: "codex", data: { kind: "budget", ...sampleA },
    targets: {
      codex: { alias: "A", allowed: ["applicants", "cancelled", "unitPrice"] },
      claude: { alias: "B", allowed: ["applicants", "cancelled"] },
    },
  });
  const draft = room.preview("codex", "draft", ["applicants", "cancelled", "unitPrice"]);
  const review = room.preview("claude", "review", ["applicants", "cancelled"]);
  const lines = ["[합성 인계 예제] 실제 클립보드와 외부 서비스에 접근하지 않습니다.", draft.notice];
  for (const item of [draft, review]) {
    const ticket = room.issue(item, { previewId: item.previewId, reviewed: true, subscriptionOnly: true });
    const pending = room.view(ticket);
    lines.push(`[${ticket.provider === "codex" ? "GPT" : "Claude"} · ${pending.label}] ${pending.text.replaceAll("\n", " · ")}`);
    const reply = room.paste(ticket, ticket.provider === "codex" ? "9명, 18000000원" : "취소 1명 확인", "paste");
    lines.push(`[${reply.label}] 합성 답변 반입`);
  }
  lines.push(`발행 ${room.used}건 · 사용자 입력 ${room.history().length}건 · 외부 전송 횟수·계정·비용·취소 여부 확인 불가`);
  return lines.join("\n");
}

if (import.meta.main) {
  if (process.argv.length !== 2) {
    console.error("합성 인계 예제는 추가 인수를 받지 않습니다.");
    process.exitCode = 1;
  } else console.log(demoHandoff());
}
