// 일반 빌드의 잠금 안내는 실행기·프로필·동의 처리 모듈을 불러오지 않는다.
import { localPolicy } from "./providers/local-policy.ts";

export function checkLive(args: readonly string[]) {
  const targets = [localPolicy("codex"), localPolicy("claude")];
  return {
    exitCode: args.length === 0 ? 0 : 1,
    text: [
      "[일반 빌드 · 실연동 보류] CLI 실행·계정 조회·외부 요청 0건, 모델 요청 시도 0건.",
      "계정·구독·한도·추가 차감 차단·자동 제어 자격을 조회하지 않습니다.",
      ...targets.map(({ alias, checks }) =>
        `[${alias}] 미확인 항목 — ${checks.filter(c => c.state === "unknown").map(c => c.label).join(", ")}`),
      "일반 빌드에서는 실행 인수, 환경 설정 또는 사용자 동의로 잠금을 해제할 수 없습니다.",
    ].join("\n"),
  };
}

if (import.meta.main) {
  const result = checkLive(process.argv.slice(2));
  console.log(result.text);
  process.exitCode = result.exitCode;
}
