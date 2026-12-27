import { setTimeout as delay } from "node:timers/promises";
import type { Command, Output, ProcessDriver } from "./process.ts";

export type Script = Readonly<{
  chunks: readonly { channel: "stdout" | "stderr"; data: string | Uint8Array }[];
  waitMs?: number;
  exitCode: number | null;
}>;

// 지연·실패·중단을 포함해 프로세스 경계만 대체한다. 요청 본문은 기록하지 않는다.
export class MockProcess implements ProcessDriver {
  readonly mode = "mock";
  readonly strictModelOutput: boolean;
  readonly #respond: (command: Command) => Script;
  active = 0;
  peak = 0;
  authChecks = 0;
  modelCalls = 0;

  constructor(respond: (command: Command) => Script, options?: { strictModelOutput: true }) {
    this.#respond = respond;
    this.strictModelOutput = options?.strictModelOutput === true;
  }

  async run(command: Command, signal: AbortSignal, output: Output): Promise<number | null> {
    if (signal.aborted) return null;
    this.active++;
    this.peak = Math.max(this.peak, this.active);
    if (command.purpose === "auth") this.authChecks++;
    else this.modelCalls++;
    try {
      const script = this.#respond(command);
      if (script.waitMs) await delay(script.waitMs, undefined, { signal });
      for (const chunk of script.chunks) {
        if (signal.aborted) return null;
        output(chunk.channel, typeof chunk.data === "string" ? Buffer.from(chunk.data) : chunk.data);
      }
      return script.exitCode;
    } finally {
      this.active--;
    }
  }
}
