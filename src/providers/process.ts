import type { Mode, Provider } from "../core/contracts.ts";
import { classifyCodexStderr } from "./codex-stderr.ts";
import { CleanupFailure, CliFailure } from "./failure.ts";
import { readAuth, type AuthReading } from "./readiness.ts";
import { CliStream } from "./stream.ts";
import { windowsUtc } from "./windows-utc.ts";
import { claudeIsolation, claudeModelOptions, codexIsolation, codexModelOptions } from "./isolation.ts";

export type Command = Readonly<{
  provider: Provider;
  purpose: "auth" | "model";
  executable: string;
  args: readonly string[];
  input: string;
}>;
export type Output = (channel: "stdout" | "stderr", chunk: Uint8Array) => void;
export type ProcessEvents = Readonly<{
  interrupt(error: CliFailure): void;
  closed(exitCode: number | null): void;
}>;

export interface ProcessDriver {
  readonly mode: Mode;
  // 모의 시험에서도 실연동 중단 규칙을 적용할 수 있다. live에서는 항상 적용한다.
  readonly strictModelOutput?: boolean;
  // 병렬 요청도 함께 멈출 수 있도록 원문 없이 첫 위험을 즉시 알린다.
  onRisk?(failure: CliFailure, provider: Provider): void;
  onCleanupFailure?(failure: CleanupFailure, provider: Provider, purpose: Command["purpose"]): void;
  onClaudeTrace?(trace: CliStream["claudeTrace"]): void;
  // 취소해도 해당 실행기의 정리가 끝난 뒤에만 반환한다.
  run(command: Command, signal: AbortSignal, output: Output, events?: ProcessEvents): Promise<number | null>;
}

export function cliArgs(provider: Provider, purpose: Command["purpose"]): readonly string[] {
  if (purpose === "auth") {
    return provider === "codex"
      ? ["login", "status", ...codexIsolation()]
      : [...claudeIsolation(), "auth", "status", "--json"];
  }
  return provider === "codex"
    ? ["exec", "--json", "--sandbox", "read-only", "--ignore-user-config",
      "--ephemeral", ...codexIsolation("exec"), ...codexModelOptions(), "-"]
    : ["-p", "--output-format", "stream-json", "--verbose", ...claudeIsolation(),
      "--disable-slash-commands", "--no-session-persistence", ...claudeModelOptions()];
}

export const limits = Object.freeze({ timeoutMs: 120_000, bytes: 4 * 1024 * 1024 });
export type Limits = Readonly<{ timeoutMs: number; bytes: number }>;
type Response = ({ purpose: "auth" } & AuthReading) | { purpose: "model"; text: string };

// 같은 조각에 여러 신호가 있을 때에도 먼저 나온 사유로 분류한다.
function checkRisk(stderr: string) {
  const first = /(billing|credits?|payment.required|결제|과금|크레딧)|(rate.limit|quota|usage.limit|\b429\b|한도)|(unauthorized|authentication.failed|expired|not logged in|\b401\b|만료)/i.exec(stderr);
  if (first) throw new CliFailure(first[1] ? "billing" : first[2] ? "limit" : "expired", undefined, "stderr");
}

function checkDiagnostics(stderr: string) {
  checkRisk(stderr);
  // 정상 종료 코드와 결과가 있어도 미분류 진단은 성공의 근거로 삼지 않는다.
  if (/error|fatal|fail|api[ _-]?key|오류|실패/i.test(stderr) ||
      stderr.split(/\r?\n/).some(line => line.trim() && !/^\s*(info|debug):/i.test(line))) {
    throw new CliFailure("provider_error", undefined, "stderr");
  }
}

function isRisk(error: CliFailure) {
  return ["billing", "limit", "expired", "tool", "model_unavailable", "subscription_unknown",
    "account_changed", "account_unknown", "denied"].includes(error.code);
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
  const strict = purpose === "model" && (driver.mode === "live" || driver.strictModelOutput === true);
  const stream = new CliStream(provider, strict, driver.mode === "live" ? windowsUtc.now : Date.now);
  const controller = new AbortController();
  const stderr: Buffer[] = [];
  const authOutput: Buffer[] = [];
  const diagnosticDecoder = new TextDecoder("utf-8", { fatal: true });
  let tail = "";
  let bytes = 0;
  let closed = false;
  let failure: CliFailure | undefined;
  let pending: { exitCode: number | null; text: string } | undefined;
  function checkModelDiagnostic(chunk?: Uint8Array) {
    let text: string;
    try { text = diagnosticDecoder.decode(chunk, { stream: chunk !== undefined }); }
    catch { throw new CliFailure("malformed", undefined, "stderr"); }
    const part = tail + text;
    if (strict) {
      try {
        checkRisk(part);
        const diagnostic = part.trimStart();
        if (!diagnostic) return;
        if (provider !== "codex") throw CliFailure.unexpected("stderr");
        throw new CliFailure("unexpected", undefined, "stderr", classifyCodexStderr(diagnostic, stream.codexStage));
      } finally {
        // Node의 RegExp.input·캡처가 원문을 참조하지 않게 중단 알림 전에 빈 입력으로 교체한다.
        /^$/.test("");
      }
    }
    // 모의 진단에서만 분할된 위험 문구의 앞부분을 대조한다.
    checkRisk(part);
    tail = part.slice(-64);
  }
  function stop(error: CliFailure) {
    if (failure || closed) return;
    failure = error;
    pending = undefined;
    stream.discard();
    controller.abort();
    if (purpose === "model" && (isRisk(error) || (strict && error.code !== "cancelled"))) {
      try { driver.onRisk?.(CliFailure.copy(error), provider); }
      catch { /* 알림 실패가 최초 실행 오류를 덮지 않게 한다. */ }
    }
  }
  const cancel = () => stop(new CliFailure("cancelled"));
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => stop(new CliFailure("timeout")), cap.timeoutMs);
  const output: Output = (channel, chunk) => {
    if (closed || failure) return;
    bytes += chunk.byteLength;
    if (bytes > cap.bytes) return stop(new CliFailure("overflow"));
    try {
      if (channel === "stderr") {
        if (purpose === "model") checkModelDiagnostic(chunk);
        if (strict) return; // 실연동 모델의 표준 오류는 검사 후 누적하지 않는다.
        stderr.push(Buffer.from(chunk));
      }
      else if (purpose === "auth") authOutput.push(Buffer.from(chunk));
      else stream.write(chunk);
    } catch (error) {
      stop(error instanceof CliFailure ? error : new CliFailure("malformed"));
    }
  };

  // 마지막 개행이 없는 사건과 비정상 종료도 작업 폴더 회수 전에 판독한다.
  // 성공한 본문은 실행기와 격리 경로 검증까지 끝나야 반환할 수 있다.
  function finishModel(exitCode: number | null) {
    if (!strict || failure || closed) return;
    if (pending) return stop(CliFailure.unexpected("internal"));
    try {
      checkModelDiagnostic();
      pending = { exitCode, text: stream.finish(exitCode) };
    } catch (error) {
      stop(error instanceof CliFailure ? error : new CliFailure("malformed"));
    }
  }

  try {
    const exitCode = await driver.run(command, controller.signal, output, { interrupt: stop, closed: finishModel });
    if (strict && !pending) finishModel(exitCode);
    if (failure) throw failure;
    if (strict) {
      if (!pending || pending.exitCode !== exitCode) throw CliFailure.unexpected("internal");
      return { purpose: "model", text: pending.text };
    }
    const decode = (chunks: Buffer[]) => {
      const bytes = Buffer.concat(chunks);
      try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch { throw new CliFailure("malformed"); }
      finally { bytes.fill(0); }
    };
    const diagnostics = decode(stderr);
    if (purpose === "auth") {
      return { purpose, ...readAuth(provider, exitCode, decode(authOutput), diagnostics) };
    }
    checkDiagnostics(diagnostics);
    return { purpose, text: stream.finish(exitCode) };
  } catch (error) {
    if (error instanceof CliFailure) {
      if (error.code === "cleanup") {
        const prior = error instanceof CleanupFailure ? error.primary : undefined;
        const cleanup = new CleanupFailure(error instanceof CleanupFailure ? error.issues : ["unknown"], failure ?? prior);
        // 최초 신호로 중단한 뒤에 정리 결과를 별도로 알린다. 통지 오류로 정리 실패를 지우지 않는다.
        stop(cleanup.primary ?? cleanup);
        try { driver.onCleanupFailure?.(new CleanupFailure(cleanup.issues, cleanup.primary), provider, purpose); }
        catch { /* 진단 경로를 신뢰하지 않는다. */ }
        throw cleanup;
      }
      stop(error);
    }
    throw failure ?? (error instanceof CliFailure ? error : new CliFailure("process"));
  } finally {
    closed = true;
    pending = undefined;
    stream.discard();
    for (const chunk of authOutput) chunk.fill(0);
    for (const chunk of stderr) chunk.fill(0);
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    if (strict && provider === "claude") {
      try { driver.onClaudeTrace?.(stream.claudeTrace); }
      catch { /* 종료 후 진단 실패로 원래 판정을 바꾸지 않는다. */ }
    }
  }
}
