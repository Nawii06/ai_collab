import type { Provider } from "../../src/core/contracts.ts";
import type { Readiness } from "../../src/providers/readiness.ts";

// 시험 전용 합성 상태. 디스크나 실제 계정에서 값을 가져오지 않는다.
export function ready(provider: Provider): Readiness {
  const executable = "C:\\TestTools\\" + provider + ".exe";
  return {
    provider, executable, trustedPath: executable, version: "1.2.3", helpVerified: true,
    workspaceIsolated: true, gitVerified: true, environmentClean: true,
    instructionsDisabled: true, hooksDisabled: true, mcpDisabled: true,
    pluginsDisabled: true, toolsRestricted: true,
    auth: "subscription", subscription: "confirmed", quota: "available", billing: "blocked",
  };
}
