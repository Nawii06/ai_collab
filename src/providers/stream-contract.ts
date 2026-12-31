import type { Provider } from "../core/contracts.ts";

// 합성 응답 판독과 연구용 실행기가 공유하는 값이다. 실행 파일과 계정은 조회하지 않는다.
export const checkedVersions = Object.freeze({ codex: "0.180.0-alpha.5.1", claude: "2.1.356" });
export const fixedModels = Object.freeze({
  codex: Object.freeze({ model: "gpt-6.3-astra", effort: "ultra" }),
  claude: Object.freeze({ model: "claude-opus-5-6", effort: "medium" }),
});
export const limits = Object.freeze({ timeoutMs: 120_000, bytes: 4 * 1024 * 1024 });

export type Command = Readonly<{
  provider: Provider;
  purpose: "auth" | "model";
  executable: string;
  args: readonly string[];
  input: string;
}>;
export type Output = (channel: "stdout" | "stderr", chunk: Uint8Array) => void;
