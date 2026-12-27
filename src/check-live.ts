import { won } from "./core/budget.ts";
import { disclosure, runLiveTrial, type VerifiedSetup } from "./providers/trial.ts";
import { openTrialHost } from "./providers/trial-host.ts";
import { checkProfileLayout } from "./providers/windows.ts";

export async function checkLive(
  args: readonly string[], setup?: VerifiedSetup,
): Promise<{ text: string; exitCode: number }> {
  if (args.length === 0) {
    return {
      exitCode: 0,
      text: [
        "[준비 안내 · 실연동 보류] CLI 실행, 계정 조회, 모델 요청은 모두 0건입니다.",
        "Codex와 Claude Code 각각의 설치 경로·버전·지원 옵션 및 격리 설정을 먼저 검증해야 합니다.",
        "구독 로그인, 한도, 추가 과금 차단 상태는 확인하지 않았습니다.",
        "npm run test:isolation은 서명된 CLI와 빈 시험 프로필로만 격리를 검사합니다.",
        "npm run check:profile은 개인 Codex의 모델·추론 강도와 허용된 지침을 모의로만 적용합니다.",
        "npm run check:subscription은 별도 동의 후 두 전용 계정과 Codex 모델 목록·한도·크레딧을 조회합니다.",
        "두 자동 충전 설정과 Claude 모델·세션·주간 한도·사용 크레딧은 공식 화면에서 직접 확인하세요.",
        "실사용 설정이 검증된 경우에도 계정 조회와 모델 요청은 각각 동의를 받습니다.",
        "별도 승인을 받은 실제 시험의 범위",
        disclosure,
        "승인과 검증 전에는 npm test 또는 npm run demo로 모의 실행을 사용하세요.",
      ].join("\n"),
    };
  }
  // 일반 진입점이나 사용자 인수로 신뢰 설정을 대신할 수 없다.
  const report = await runLiveTrial(args, setup);
  if (report.status !== "completed") {
    return { exitCode: 1, text: `[실연동 보류] ${report.message} 모델 요청 시도 ${report.modelCalls}건.` };
  }
  return {
    exitCode: 0,
    text: `[실제 응답 검산] ${report.result.eligible}명, ${won(report.result.amount)}. ` +
      `첫 두 모델 프로세스 중첩 ${report.overlapMs}ms · 제공자별 2건. ` +
      "사용량과 크레딧 변동을 대조하기 전까지 실사용 판정은 보류합니다.",
  };
}

async function main(args: string[]) {
  const verifyOnly = args.length === 1 && args[0] === "--check-host";
  const live = args.length === 1 && args[0] === "--live" &&
    process.stdin.isTTY && process.stdout.isTTY && !("CI" in process.env);
  let host: ReturnType<typeof openTrialHost> | undefined;
  try {
    if (verifyOnly || live) {
      host = openTrialHost();
      await checkProfileLayout(host.setup.trust);
    }
    if (verifyOnly) {
      console.log("서명·설치 파일·전용 경로·빈 홈 격리 확인 · 계정 조회와 모델 요청 0건");
      return;
    }
    const result = await checkLive(args, host?.setup);
    console.log(result.text);
    process.exitCode = result.exitCode;
  } finally {
    host?.close();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch(() => {
    console.error("[실연동 보류] Windows 시험 환경의 검증 또는 임시 폴더 회수에 실패했습니다. 재실행 전 상태를 확인하세요.");
    process.exitCode = 1;
  });
}
