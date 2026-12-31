import { setTimeout as delay } from "node:timers/promises";
import type { Provider } from "../core/contracts.ts";
import { CleanupFailure, CliFailure, MemoryQuotaWarning } from "./failure.ts";
import { CliStream, discardedSignal, type MemoryContract } from "./stream.ts";
import { limits, type Command, type Output } from "./stream-contract.ts";

export type Script = Readonly<{
  chunks: readonly { channel: "stdout" | "stderr"; data: string | Uint8Array }[];
  waitMs?: number;
  exitCode: number | null;
}>;

export type PairHooks = Readonly<{
  risk: (reason: "cost" | "expired" | "identity" | "quota" | "quotaWarning" | "isolation" | "protocol") => void;
  interval: (start: number, end: number) => void;
  beforeStart?: () => void;
  entered?: () => void;
}>;

function sharedRisk(error: CliFailure) {
  switch (error.code) {
    case "billing": case "subscription_unknown": return "cost";
    case "expired": return "expired";
    case "account_unknown": case "account_changed": return "identity";
    case "limit": return error instanceof MemoryQuotaWarning ? "quotaWarning" : "quota";
    case "tool": return "isolation";
  }
}

type Options = { strictModelOutput: true } |
  { memoryControls: true; hooks: PairHooks | undefined; contract?: MemoryContract };

// 지연·실패·중단을 포함해 프로세스 경계만 대체한다. 요청 본문은 기록하지 않는다.
export class MockProcess {
  readonly mode = "mock";
  readonly strictModelOutput: boolean;
  readonly #respond: (command: Command) => Script;
  readonly #memoryControls: boolean | MemoryContract;
  readonly #hooks: PairHooks | undefined;
  active = 0;
  peak = 0;
  authChecks = 0;
  modelCalls = 0;

  constructor(respond: (command: Command) => Script, options?: Options) {
    this.#respond = respond;
    this.strictModelOutput = !!options && "strictModelOutput" in options && options.strictModelOutput === true;
    this.#memoryControls = options && "memoryControls" in options && options.memoryControls === true
      ? options.contract ?? true : false;
    this.#hooks = options && "hooks" in options ? options.hooks : undefined;
  }

  // 일반 앱의 합성 모델 전용 경로다. 실행 파일·인수·인증 명령을 입력받지 않는다.
  async readModel(provider: Provider, input: string, signal: AbortSignal): Promise<string> {
    if (signal.aborted) throw new CliFailure("cancelled");
    const stream = new CliStream(provider, this.strictModelOutput, Date.now, this.#memoryControls);
    const controller = new AbortController();
    const cancel = () => controller.abort(new CliFailure("cancelled"));
    signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => controller.abort(new CliFailure("timeout")), limits.timeoutMs);
    let bytes = 0;
    let returned = false;
    let missingExit = false;
    let first: CliFailure | undefined;
    let shared = false;
    let discarding = false;
    let skipLine = false;
    let pending = "";
    const decoder = new TextDecoder("utf-8", { fatal: true });
    // 호출자가 두 실행기를 동기 취소해도 취소·정리 오류로 최초 신호를 대체하지 않는다.
    const reject = (error: unknown) => {
      const cause = error instanceof CleanupFailure && error.primary ? error.primary : error;
      if (first) {
        // 원래 시도의 최초 오류는 불변이다. 정리 단계에서만 드러난 공통 위험도 철회에 반영한다.
        const additional = cause instanceof CliFailure && sharedRisk(cause);
        if (additional && !shared) {
          shared = true;
          this.#hooks?.risk(additional);
        }
        return first;
      }
      first = cause instanceof CliFailure ? CliFailure.copy(cause) : new CliFailure("process");
      if (first.code !== "cancelled" && (first.code !== "exit" || error instanceof CleanupFailure)) {
        const risk = sharedRisk(first);
        shared = !!risk;
        this.#hooks?.risk(risk ?? "protocol");
      }
      return first;
    };
    // 종료 정리 중에도 청크 경계를 사건 경계로 간주하지 않는다. 같은 요청의 바이트
    // 상한 안에서 미완성 한 줄만 임시 보관하고 LF 또는 실제 종료에서 판정해 지운다.
    const inspect = (part?: Uint8Array) => {
      if (!this.#memoryControls || shared || bytes > limits.bytes) return;
      const end = !part || part.at(-1) === 10;
      if (skipLine) {
        if (end) skipLine = false;
        return;
      }
      try { pending += decoder.decode(part, { stream: !end }); }
      catch {
        pending = "";
        skipLine = !end;
        return;
      }
      if (!end) return;
      const extra = discardedSignal(provider, pending, this.#memoryControls);
      pending = "";
      if (extra && sharedRisk(extra)) reject(extra);
    };
    try {
      const code = await this.run({ provider, purpose: "model", executable: "mock", args: [], input },
        controller.signal, (channel, chunk) => {
          // 취소 후 도착한 대역의 제어 신호도 검사한다. 취소 상태에서는 답을 반환하지 않는다.
          if (!this.#memoryControls) controller.signal.throwIfAborted();
          let offset = 0;
          const next = () => {
            const from = offset;
            const lf = chunk.indexOf(10, from);
            offset = lf < 0 ? chunk.length : lf + 1;
            return chunk.subarray(from, offset);
          };
          try {
            bytes += chunk.byteLength;
            if (bytes > limits.bytes) throw new CliFailure("overflow");
            // 합성 프로토콜은 표준 출력만 사용한다. 진단이 섞이면 결과를 채택하지 않는다.
            if (channel !== "stdout") throw new CliFailure("provider_error", undefined, "stderr");
            // 이미 폐기한 스트림의 정리 중 들어온 조각은 첫 줄부터 위험 신호만 검사한다.
            if (this.#memoryControls && discarding) throw first ?? controller.signal.reason;
            if (!this.#memoryControls) stream.write(chunk);
            // 한 줄의 잘못된 UTF-8도 다른 줄의 독립적인 위험 신호를 가리지 않는다.
            else while (offset < chunk.length) stream.write(next());
          } catch (error) {
            // 먼저 동기 중단한다. 이미 취소된 예약의 늦은 본문은 형식 오류로 승격하지 않는다.
            const cause = controller.signal.aborted && !(error instanceof CliFailure && sharedRisk(error))
              ? controller.signal.reason : reject(error);
            if (this.#memoryControls && bytes <= limits.bytes) {
              if (!discarding && offset && chunk[offset - 1] !== 10) skipLine = true;
              discarding = true;
              if (channel === "stdout") while (!shared && offset < chunk.length) inspect(next());
            }
            throw cause;
          }
          controller.signal.throwIfAborted();
        });
      returned = true;
      missingExit = !!this.#memoryControls && !Number.isSafeInteger(code);
      if (first) throw first;
      controller.signal.throwIfAborted();
      return stream.finish(code);
    } catch (error) {
      if (discarding) inspect();
      // 실행기 정리 중 예외가 발생하면 반환 코드가 없어도 개행 없는 마지막 사건은 검사한다.
      // 강제 실패로 닫으므로 이 경로에서는 답을 채택할 수 없다.
      if (this.#memoryControls && !first && bytes > 0 && (!returned || controller.signal.aborted)) {
        try { stream.finish(1); }
        catch (last) {
          // 취소로 끊긴 일반 본문은 폐기하고 이미 완성된 공통 위험만 추가로 반영한다.
          if (last instanceof CliFailure && last.code !== "exit" &&
              (!controller.signal.aborted || sharedRisk(last))) reject(last);
        }
      }
      if (error instanceof CleanupFailure) throw new CleanupFailure(error.issues, reject(error));
      // 취소 요청과 종료 확인은 별개다. 대역이 명시적으로 취소를 확인하기 전에
      // 일반 예외나 실행 오류를 던지면 정리 실패를 최초 사유와 별개로 보존한다.
      const unconfirmed = this.#memoryControls && !returned && controller.signal.aborted &&
        (!first || error !== first) && error !== controller.signal.reason &&
        !(error instanceof CliFailure && (sharedRisk(error) || error.code === "exit" || error.code === "cancelled"));
      if ((missingExit || unconfirmed) && !(error instanceof CliFailure && error.code === "cleanup")) {
        throw new CleanupFailure(["close_timeout"], reject(unconfirmed ? controller.signal.reason : error));
      }
      if (error instanceof CliFailure && error.code === "cleanup") {
        throw new CleanupFailure(["unknown"], reject(error));
      }
      if (error instanceof CliFailure && sharedRisk(error)) throw reject(error);
      throw reject(controller.signal.aborted ? controller.signal.reason : error);
    } finally {
      pending = "";
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      stream.discard();
    }
  }

  async run(command: Command, signal: AbortSignal, output: Output): Promise<number | null> {
    // 대역이 실행 전 취소를 직접 확인한 경우다. 실행기에서 돌아온 null은 종료 확인으로 쓰지 않는다.
    if (this.#memoryControls) signal.throwIfAborted();
    if (signal.aborted) return null;
    if (this.#hooks && command.purpose === "model") {
      this.#hooks.beforeStart?.();
      signal.throwIfAborted();
    }
    this.active++;
    this.peak = Math.max(this.peak, this.active);
    if (command.purpose === "auth") this.authChecks++;
    else this.modelCalls++;
    let start: number | undefined;
    try {
      if (this.#hooks && command.purpose === "model") {
        start = performance.now();
        this.#hooks.entered?.();
        signal.throwIfAborted();
      }
      const script = this.#respond(command);
      if (script.waitMs) {
        try { await delay(script.waitMs, undefined, { signal }); }
        catch (error) {
          // 이 대역이 시작한 타이머에서 정확히 같은 취소 사유가 확인된 경우만 인정한다.
          if (this.#memoryControls && signal.aborted && error instanceof Error &&
              error.name === "AbortError" && error.cause === signal.reason) throw signal.reason;
          throw error;
        }
      }
      for (const chunk of script.chunks) {
        if (this.#memoryControls) signal.throwIfAborted();
        if (signal.aborted) return null;
        output(chunk.channel, typeof chunk.data === "string" ? Buffer.from(chunk.data) : chunk.data);
      }
      return script.exitCode;
    } finally {
      try {
        if (start !== undefined) this.#hooks?.interval(start, performance.now());
      } finally {
        this.active--;
      }
    }
  }
}
