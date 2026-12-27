import type { Mode, Provider } from "../core/contracts.ts";
import { CliFailure } from "./failure.ts";
import { parseAuth, type AuthState } from "./readiness.ts";
import { CliStream } from "./stream.ts";
import { claudeIsolation, claudeModelOptions, codexIsolation, codexModelOptions } from "./isolation.ts";

export type Command = Readonly<{
  provider: Provider;
  purpose: "auth" | "model";
  executable: string;
  args: readonly string[];
  input: string;
}>;
export type Output = (channel: "stdout" | "stderr", chunk: Uint8Array) => void;

export interface ProcessDriver {
  readonly mode: Mode;
  // 취소해도 해당 실행기의 정리가 끝난 뒤에만 반환한다.
  run(command: Command, signal: AbortSignal, output: Output): Promise<number | null>;
}

export function cliArgs(provider: Provider, purpose: Command["purpose"]): readonly string[] {
  if (purpose === "auth") {
    return provider === "codex"
      ? ["login", "status", ...codexIsolation()]
      : [...claudeIsolation(), "auth", "status", "--json"];
  }
  return provider === "codex"
    ? ["exec", "--json", "--sandbox", "read-only", "--ignore-user-config",
      "--ephemeral", ...codexIsolation(), ...codexModelOptions(), "-"]
    : ["-p", "--output-format", "stream-json", "--verbose", ...claudeIsolation(),
      "--disable-slash-commands", "--no-session-persistence", ...claudeModelOptions()];
}

export const limits = Object.freeze({ timeoutMs: 120_000, bytes: 4 * 1024 * 1024 });
export type Limits = Readonly<{ timeoutMs: number; bytes: number }>;
type Response = { purpose: "auth"; auth: AuthState } | { purpose: "model"; text: string };

function checkDiagnostics(stderr: string) {
  if (/billing|credits?|payment.required|결제|과금|크레딧/i.test(stderr)) throw new CliFailure("billing");
  if (/rate.limit|quota|usage.limit|\b429\b|한도/i.test(stderr)) throw new CliFailure("limit");
  if (/unauthorized|authentication.failed|expired|not logged in|\b401\b|만료/i.test(stderr)) {
    throw new CliFailure("expired");
  }
  // 정상 종료 코드와 결과가 있어도 미분류 진단은 성공의 근거로 삼지 않는다.
  if (/error|fatal|fail|api[ _-]?key|오류|실패/i.test(stderr) ||
      stderr.split(/\r?\n/).some(line => line.trim() && !/^\s*(info|debug):/i.test(line))) {
    throw new CliFailure("provider_error");
  }
}

export async function execute(
  driver: ProcessDriver,
  request: Omit<Command, "args">,
  signal: AbortSignal,
  cap: Limits = limits,
): Promise<Response> {
  if (signal.aborted) throw new CliFailure("cancelled");
  if (!Number.isSafeInteger(cap.timeoutMs) || cap.timeoutMs <= 0 || cap.timeoutMs > limits.timeoutMs ||
      !Number.isSafeInteger(cap.bytes) || cap.bytes <= 0 || cap.bytes > limits.bytes) {
    throw new CliFailure("denied");
  }
  const { provider, purpose } = request;
  const command = { ...request, args: cliArgs(provider, purpose) };
  const stream = new CliStream(provider);
  const controller = new AbortController();
  const stderr: Buffer[] = [];
  const authOutput: Buffer[] = [];
  let bytes = 0;
  let closed = false;
  let failure: CliFailure | undefined;
  function stop(error: CliFailure) {
    if (failure || closed) return;
    failure = error;
    controller.abort();
  }
  const cancel = () => stop(new CliFailure("cancelled"));
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => stop(new CliFailure("timeout")), cap.timeoutMs);
  const output: Output = (channel, chunk) => {
    if (closed || failure) return;
    bytes += chunk.byteLength;
    if (bytes > cap.bytes) return stop(new CliFailure("overflow"));
    try {
      if (channel === "stderr") stderr.push(Buffer.from(chunk));
      else if (purpose === "auth") authOutput.push(Buffer.from(chunk));
      else stream.write(chunk);
    } catch (error) {
      stop(error instanceof CliFailure ? error : new CliFailure("malformed"));
    }
  };

  try {
    const exitCode = await driver.run(command, controller.signal, output);
    closed = true;
    if (failure) throw failure;
    const decode = (chunks: Buffer[]) => {
      const bytes = Buffer.concat(chunks);
      try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch { throw new CliFailure("malformed"); }
      finally { bytes.fill(0); }
    };
    const diagnostics = decode(stderr);
    if (purpose === "auth") {
      const auth = parseAuth(provider, exitCode, decode(authOutput), diagnostics);
      return { purpose, auth };
    }
    checkDiagnostics(diagnostics);
    return { purpose, text: stream.finish(exitCode) };
  } catch (error) {
    if (error instanceof CliFailure && error.code === "cleanup") throw error;
    throw failure ?? (error instanceof CliFailure ? error : new CliFailure("process"));
  } finally {
    closed = true;
    for (const chunk of authOutput) chunk.fill(0);
    for (const chunk of stderr) chunk.fill(0);
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
