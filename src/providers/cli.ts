import { randomUUID } from "node:crypto";
import type { Invocation, Provider, Runner, RunnerMode, WorkEvent } from "../core/contracts.ts";
import { CliFailure } from "./failure.ts";
import { execute, type ProcessDriver } from "./process.ts";
import {
  blockedReason, blockMessages, preflightBlock, signedOutDetail, type AuthReading, type BlockCode, type Profile,
} from "./readiness.ts";

export type Inspect = (provider: Provider) => Profile;
export type CliEvent = WorkEvent & { readonly mode: RunnerMode };

export class Blocked extends Error {
  readonly code: BlockCode;
  readonly provider: Provider;

  constructor(provider: Provider, code: BlockCode, source?: AuthReading["signedOutSource"]) {
    super(blockMessages[code] + (provider === "claude" && code === "signed_out" ? signedOutDetail(source) : ""));
    this.code = code;
    this.provider = provider;
  }
}

export function inspectProfile(provider: Provider, inspect: Inspect) {
  const profile = { ...inspect(provider) };
  if (profile.provider !== provider) throw new CliFailure("denied");
  const reason = preflightBlock(profile);
  if (reason) throw new Blocked(provider, reason);
  if (!profile.executable) throw new Blocked(provider, "not_installed");
  return { ...profile, executable: profile.executable };
}

// 인증과 최종 확인을 분리해 병렬 요청 양쪽의 실행 조건을 전송 전에 모두 검사한다.
export async function prepareRunner(
  driver: ProcessDriver, inspect: Inspect, job: Invocation, signal: AbortSignal,
): Promise<() => Runner> {
  const { provider, input, taskId, attemptId, role } = job;
  const initial = inspectProfile(provider, inspect);
  const { executable } = initial;
  const status = await execute(driver, { provider, purpose: "auth", executable, input: "" }, signal);
  if (status.purpose !== "auth") throw new CliFailure("denied");
  const reason = blockedReason({ ...initial, auth: status.auth });
  if (reason) throw new Blocked(provider, reason, status.signedOutSource);
  let consumed = false;

  const runner: Runner = {
    async *run(request, cancel): AsyncGenerator<CliEvent> {
      if (consumed || request.taskId !== taskId || request.attemptId !== attemptId ||
          request.provider !== provider || request.role !== role || request.input !== input ||
          cancel !== signal) throw new CliFailure("denied");
      consumed = true;
      const reply = await execute(driver, { provider, purpose: "model", executable, input }, cancel);
      if (cancel.aborted) throw new CliFailure("cancelled");
      if (reply.purpose !== "model") throw new CliFailure("denied");
      yield {
        taskId, attemptId, source: provider, mode: driver.mode,
        at: new Date().toISOString(), eventId: randomUUID(), seq: 0,
        kind: "result", summary: reply.text,
      };
    },
  };
  return () => {
    if (signal.aborted) throw new CliFailure("cancelled");
    const current = inspectProfile(provider, inspect);
    if (current.executable !== executable || current.version !== initial.version) {
      throw new CliFailure("denied");
    }
    return runner;
  };
}
