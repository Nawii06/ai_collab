// Windows 전용. isolation.ps1에서 서명·게시자·관리 정책을 확인한 뒤에만 호출한다.
// 대화형 로그인과 읽기 전용 비교만 제공하며 모델 실행 경로가 없다.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, join, parse } from "node:path";
import { checkAccount } from "../dist/providers/account.js";
import { closeUnconfirmed } from "../dist/providers/failure.js";
import { checkedVersions, fixedModels, matchesCliVersion, subscriptionLogin } from "../dist/providers/isolation.js";
import { execute } from "../dist/providers/process.js";
import { signedOutDetail } from "../dist/providers/readiness.js";
import { checkProfileLayout, isolatedEnv, loginEnv, windowsAccountDriver, windowsDriver, windowsSubscriptionDriver } from "../dist/providers/windows.js";

function requireSafe(ok) {
  if (!ok) throw Error("격리 확인 실패");
}
function folder(dir, create = false) {
  if (create) {
    try { mkdirSync(dir); } catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  const entry = lstatSync(dir, { bigint: true });
  requireSafe(entry.isDirectory() && !entry.isSymbolicLink() && realpathSync.native(dir) === dir);
  return entry;
}

async function diagnose(action, provider, trust) {
  const login = action === "login-" + provider;
  const executable = trust.executables[provider];
  const home = trust.profiles[provider];
  folder(home, login);
  folder(join(home, provider === "codex" ? ".codex" : ".claude"), login);
  await checkProfileLayout(trust, provider);
  const options = {
    cwd: trust.workRoot, shell: false,
    env: isolatedEnv(provider, trust.systemRoot, home, trust.workRoot),
  };
  const version = spawnSync(executable, ["--version"], {
    ...options, windowsHide: true, timeout: 12000, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 4096,
  });
  if (version.error || version.status !== 0 || version.stderr !== "" || !matchesCliVersion(provider, version.stdout)) {
    console.error(provider, "승인 버전 확인 실패 · 기준", checkedVersions[provider]);
    process.exitCode = 1;
    return;
  }
  await checkProfileLayout(trust, provider);
  const status = await execute(windowsDriver(trust), { provider, executable, purpose: "auth", input: "" },
    AbortSignal.timeout(20000), { timeoutMs: 15000, bytes: 65536 });
  if (login && status.auth === "signed_out") {
    requireSafe(process.stdin.isTTY && process.stdout.isTTY);
    console.log(provider, "공식 구독 로그인 · API 키 또는 추가 결제를 선택하지 마세요.");
    // 브라우저는 로그인 명령보다 오래 실행될 수 있어 단기 작업 폴더를 공유하지 않는다.
    const env = loginEnv(provider, trust.systemRoot, home, trust.workRoot);
    folder(env.LOCALAPPDATA, true);
    folder(env.TEMP, true);
    await checkProfileLayout(trust, provider);
    const child = spawnSync(executable, subscriptionLogin(provider), { ...options, env, stdio: "inherit" });
    requireSafe(child.status === 0);
    await checkProfileLayout(trust, provider);
    console.log(provider, "로그인 절차 종료 · 계정 대조는 따로 진행합니다.");
    return;
  }
  if (status.auth !== "subscription") {
    console.log(provider, status.auth === "signed_out"
      ? "전용 프로필 로그인 필요" + signedOutDetail(status.signedOutSource) : "구독 인증 방식 확인 불가");
    process.exitCode = 1;
    return;
  }
  if (login) {
    console.log(provider, "이미 구독 로그인됨 · 기존 로그인을 유지합니다.");
    return;
  }
  const audit = action === "subscription";
  await checkAccount(audit ? windowsSubscriptionDriver(trust) : windowsAccountDriver(trust),
    { provider, executable, version: checkedVersions[provider] },
    AbortSignal.timeout(35000));
  console.log(provider, "구독 인증 · 계정과 작업 공간 연속 2회 일치");
  if (audit) {
    const { model, effort } = fixedModels[provider];
    console.log(model, effort, provider === "codex"
      ? "목록 확인 · 한도 남음 · 보유 크레딧 없음 · 자동 충전은 직접 확인"
      : "적용 예정 · 모델 선택 가능 여부와 5시간·주간 잔여량, 사용 크레딧·자동 재충전은 직접 확인");
  }
}

async function main() {
  const [action, ...paths] = process.argv.slice(2);
  requireSafe(process.platform === "win32" && paths.length === 5 && !("CI" in process.env) &&
    ["accounts", "subscription", "check-codex", "check-claude", "login-codex", "login-claude"].includes(action));
  const [systemRoot, codex, claude, local, parent] = paths.map(p => realpathSync.native(p));
  const volume = parse(systemRoot).root;
  requireSafe(/^[A-Z]:\\$/i.test(volume) && /^[A-Z]:\\/i.test(local));
  const base = join(local, "AI-Collab-CLI");
  folder(base, action.startsWith("login-"));
  const profiles = { codex: join(base, "codex"), claude: join(base, "claude") };
  requireSafe(dirname(parent) === volume && /^ai-collab-private-[a-f0-9]{32}$/.test(basename(parent)));
  const workRoot = mkdtempSync(join(parent, "ai-collab-check-"));
  const owned = folder(workRoot);
  let canRemove = true;
  try {
    for (const provider of ["codex", "claude"]) {
      if (action !== "accounts" && action !== "subscription" && action !== "login-" + provider && action !== "check-" + provider) continue;
      try {
        await diagnose(action, provider, { profiles, workRoot, systemRoot, executables: { codex, claude } });
      } catch (error) {
        const reasons = {
          ENOENT: "전용 프로필 없음", account_changed: "계정 변경 감지",
          account_unknown: "계정 또는 작업 공간을 확인할 수 없음",
          model_unavailable: "지정한 모델 또는 추론 강도를 확인할 수 없음",
          subscription_unknown: "구독 한도 또는 크레딧 상태 불명",
          limit: "구독 한도 소진", billing: "추가 크레딧 차감 가능",
          denied: "자동 설정 또는 실행 격리 확인 필요", cleanup: "작업 폴더 회수 확인 필요",
        };
        console.error(provider, Object.hasOwn(reasons, error.code) ? reasons[error.code] : "준비 조건 미충족");
        process.exitCode = 1;
        if (closeUnconfirmed(error)) {
          canRemove = false;
          break;
        }
      }
    }
  } finally {
    if (canRemove) {
      const current = folder(workRoot);
      requireSafe(current.ino === owned.ino && current.dev === owned.dev && dirname(workRoot) === parent &&
        /^ai-collab-check-[a-z0-9]{6}$/i.test(basename(workRoot)));
      rmSync(workRoot, { recursive: true, maxRetries: 3, retryDelay: 150 });
    }
  }
  console.log("모델 호출 0건 · 과금 조건은 별도 확인 필요 · 실연동 보류");
}
main().catch(() => {
  console.error("전용 프로필 또는 격리 경로 확인 필요 · 모델 실행 보류");
  process.exitCode = 1;
});
