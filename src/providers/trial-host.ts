import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, rmdirSync } from "node:fs";
import { win32 as path } from "node:path";
import { fileURLToPath } from "node:url";
import type { Provider } from "../core/contracts.ts";
import { CliFailure } from "./failure.ts";
import { checkedVersions, fixedModels } from "./isolation.ts";
import type { UsageCheck } from "./readiness.ts";
import type { VerifiedSetup } from "./trial.ts";
import type { WindowsTrust } from "./windows.ts";

function requireCheck(ok: unknown): asserts ok {
  if (!ok) throw new CliFailure("denied");
}

// 각 작업의 명시적 화면 확인을 별도로 받는다. 명령행·환경·저장된 확인값을 사용하지 않는다.
export async function confirmTrialUsage(ask: (question: string) => Promise<string>): Promise<UsageCheck> {
  const gpt = await ask("동일한 ChatGPT 계정에서 한도 남음·보유 크레딧 없음·자동 충전 꺼짐을 직접 확인했다면 'GPT 확인'을 입력하세요. ");
  if (gpt !== "GPT 확인") throw new CliFailure("subscription_unknown");
  const claude = await ask("동일한 Claude 계정에서 Opus 5.6·Medium 구독 선택 가능, 세션·주간 한도 남음, 사용 크레딧과 자동 재충전 꺼짐을 직접 확인했다면 'Claude 확인'을 입력하세요. ");
  if (claude !== "Claude 확인") throw new CliFailure("subscription_unknown");
  return provider => provider === "codex" ? { provider, autoReload: "off" } : {
    provider, ...fixedModels.claude, autoReload: "off", fiveHour: "available", weekly: "available", usageCredits: "off",
  };
}

export function canonicalBinary(reported: string, canonical: string) {
  // Windows의 명령 검색 결과는 드라이브 문자 등의 대소문자가 다를 수 있다.
  // 링크·짧은 이름·다른 경로는 허용하지 않고 실제 경로와 서명을 다시 대조한다.
  requireCheck(path.isAbsolute(reported) && path.normalize(reported) === reported &&
    reported.toLowerCase() === canonical.toLowerCase());
  return canonical;
}

function pin(file: string, hash: string) {
  const info = lstatSync(file, { bigint: true });
  requireCheck(info.isFile() && !info.isSymbolicLink() && realpathSync.native(file) === file);
  requireCheck(createHash("sha256").update(readFileSync(file)).digest("hex").toUpperCase() === hash);
  return () => {
    const next = lstatSync(file, { bigint: true });
    requireCheck(next.dev === info.dev && next.ino === info.ino && next.mtimeNs === info.mtimeNs &&
      next.ctimeNs === info.ctimeNs && next.size === info.size && realpathSync.native(file) === file);
  };
}

// 고정한 Windows 도우미가 서명·ACL·관리 정책·버전·빈 홈 시험에 성공해야 경로를 받는다.
// 도우미는 모델을 호출하지 않으며 어떤 경로나 설정도 사용자 인수로 받지 않는다.
export function openTrialHost() {
  requireCheck(process.platform === "win32" && !("CI" in process.env));
  const script = fileURLToPath(new URL("../../scripts/isolation.ps1", import.meta.url));
  const shell = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
  requireCheck(realpathSync.native(shell).toLowerCase() === shell.toLowerCase());
  const result = spawnSync(shell, ["-NoProfile", "-NonInteractive", "-File", script, "trial-host"], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: false, windowsHide: true,
    maxBuffer: 32_768, timeout: 120_000,
  });
  requireCheck(!result.error && result.status === 0 && !result.stderr);
  const receipt = JSON.parse(result.stdout);
  const { systemRoot, workRoot, base, codexHash, claudeHash } = receipt;
  requireCheck(systemRoot === "C:\\Windows" && /^C:\\ai-collab-private-[a-f0-9]{32}$/.test(workRoot) &&
    realpathSync.native(workRoot) === workRoot);
  const root = lstatSync(workRoot, { bigint: true });
  requireCheck(root.isDirectory() && !root.isSymbolicLink());
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    const current = lstatSync(workRoot, { bigint: true });
    requireCheck(current.dev === root.dev && current.ino === root.ino && realpathSync.native(workRoot) === workRoot);
    rmdirSync(workRoot); // 자기 소유의 빈 폴더만 회수한다.
  }
  try {
    requireCheck(path.basename(base) === "AI-Collab-CLI" && realpathSync.native(base) === base);
    const codex = canonicalBinary(receipt.codex, realpathSync.native(receipt.codex));
    const claude = canonicalBinary(receipt.claude, realpathSync.native(receipt.claude));
    const verify = { codex: pin(codex, codexHash), claude: pin(claude, claudeHash) };
    const trust: WindowsTrust = {
      systemRoot, workRoot, executables: { codex, claude },
      profiles: { codex: path.join(base, "codex"), claude: path.join(base, "claude") },
    };
    let usage: UsageCheck | undefined;
    let started = false;
    const setup: VerifiedSetup = {
      trust,
      async confirm(ask) {
        requireCheck(!started && !closed);
        started = true;
        usage = await confirmTrialUsage(ask);
      },
      usage: provider => closed ? undefined : usage?.(provider),
      inspect(provider: Provider) {
        requireCheck(!closed && usage);
        verify[provider]();
        const executable = trust.executables[provider];
        // 도우미의 격리 시험과 직접 확인을 통과했다. 실행 시 전용 홈·계정·한도는 다시 검사한다.
        return {
          provider, executable, trustedPath: executable, version: checkedVersions[provider],
          helpVerified: true, workspaceIsolated: true, gitVerified: true, environmentClean: true,
          instructionsDisabled: true, hooksDisabled: true, mcpDisabled: true, pluginsDisabled: true,
          toolsRestricted: true, subscription: "confirmed", quota: "available", billing: "blocked",
        };
      },
    };
    return { setup, close };
  } catch (error) {
    close();
    throw error;
  }
}
