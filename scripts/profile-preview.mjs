// 모의 실행 전용. Node 권한 모델에서 자식 프로세스와 파일 쓰기를 허용하지 않는다.
import { preferencePreview } from "../src/providers/preferences.ts";
import { runMockTrial } from "../src/providers/trial.ts";
import { simulate } from "../tests/fixtures/cli.ts";
import { ready } from "../tests/fixtures/readiness.ts";

async function main() {
  if (process.argv.length !== 2 || process.stdin.isTTY || !process.permission ||
      process.permission.has("child") || process.permission.has("fs.write")) throw Error();
  let text = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) {
    text += chunk;
    if (text.length > 512) throw Error();
  }
  let codex = 0;
  const preview = preferencePreview(text, command => {
    if (command.provider === "codex" && command.purpose === "model") codex++;
    return simulate(command);
  });
  const result = await runMockTrial(preview.driver, ready);
  if (result.mode !== "mock" || result.status !== "completed" || codex !== 2 || result.modelCalls !== 4) throw Error();
  console.log("[모의 전용] 개발 프로필의 허용된 설정만 이번 예산 검산에서 사용했습니다.");
  console.log("Codex 모델 후보", preview.model ?? "기본값", "· 추론 강도 후보", preview.effort ?? "기본값");
  console.log("고정 지침", preview.instructionCount + "개 · GPT 모의 요청 " + codex + "건에 적용");
  console.log("검산 결과", result.result.eligible + "명 ·", result.result.amount.toLocaleString("ko-KR") + "원");
  console.log("실제 CLI·계정 조회·모델 호출 0건 · 모델 지원과 구독 적용 여부 미확인");
  console.log("원본·전용 프로필 변경 없음 · 승인이나 설정을 다음 작업에 저장하지 않습니다.");
}

main().catch(() => {
  console.error("모의 적용 보류 · 로컬 설정 형식과 실행 환경을 확인하세요. 실제 요청은 보내지 않습니다.");
  process.exitCode = 1;
});
