import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { CleanupFailure, CleanupIssue, CliFailure } from "../../src/providers/failure.ts";
import type { CliStream } from "../../src/providers/stream.ts";

// 설치본 시험은 빌드한 검사기, 모의 시험은 소스의 같은 검사기를 사용한다.
// 이 수신기는 실행 파일·계정·입력 문자열을 받지 않는다.
export async function receiveEmptyRefresh(
  child: ChildProcessWithoutNullStreams, stream: CliStream,
  errors: { CliFailure: typeof CliFailure; CleanupFailure: typeof CleanupFailure },
  stop: (closed: Promise<number | null>) => Promise<void>,
) {
  const { CliFailure: Failure, CleanupFailure: Cleanup } = errors;
  let bytes = 0;
  let line = false;
  let ended = false;
  let beforeExit: boolean | undefined;
  let first: CliFailure | undefined;
  let stopping: Promise<readonly CleanupIssue[]> | undefined;
  const closed = new Promise<number | null>(resolve => child.once("close", code => {
    ended = true;
    resolve(code);
  }));
  let signal!: () => void;
  const interrupted = new Promise<void>(resolve => { signal = resolve; });
  function reject(error: CliFailure) {
    if (first || ended) return;
    first = Failure.copy(error);
    stream.discard();
    signal();
    // 문자열이나 후속 출력을 기다리지 않는다. 종료 실패도 최초 진단과 분리한다.
    stopping = (async (): Promise<readonly CleanupIssue[]> => {
      try { await stop(closed); return []; }
      catch (error) {
        return new Cleanup(error instanceof Cleanup ? error.issues : ["unknown"]).issues;
      }
    })();
  }
  const fail = () => reject(new Failure("process"));
  const timer = setTimeout(() => reject(new Failure("timeout")), 8000);
  for (const source of [child, child.stdin, child.stdout, child.stderr]) source.on("error", fail);
  child.stderr.on("data", (chunk: Buffer) => {
    if (chunk.length) reject(Failure.unexpected("stderr"));
    chunk.fill(0);
  });
  child.stdout.on("data", (chunk: Buffer) => {
    try {
      if (first || ended || !chunk.length) return;
      if (line) return reject(Failure.unexpected("stdout"));
      const lf = chunk.indexOf(10);
      const length = lf < 0 ? chunk.length : lf + 1;
      bytes += length;
      if (bytes > 16384) return reject(new Failure("overflow"));
      if (lf >= 0) beforeExit = child.exitCode === null && child.signalCode === null;
      // 같은 조각의 뒤쪽 쓰레기가 앞선 시각 거부를 덮지 않도록 첫 줄부터 검사한다.
      stream.write(chunk.subarray(0, length));
      if (lf < 0) return;
      line = true;
      const trace = stream.claudeTrace;
      if (!trace.timedRefresh || trace.stage !== "none" || trace.result || length !== chunk.length) {
        reject(Failure.unexpected("stdout"));
      }
    } catch (error) {
      reject(error instanceof Failure ? error : new Failure("malformed"));
    } finally {
      chunk.fill(0);
    }
  });
  try {
    try { child.stdin.end(); } catch { fail(); }
    const exit = await Promise.race([closed, interrupted]);
    if (first) {
      const issues = await stopping ?? ["unknown"];
      // 실제 종료 도우미가 트리와 close 모두를 같은 제한 시간 안에 확인한다.
      const cleanup = ended ? issues : new Cleanup([...issues, "close_timeout"]).issues;
      return { failure: first, beforeExit, cleanup };
    }
    if (exit !== 0) return { failure: new Failure("exit"), cleanup: [] };
    if (!line) return { failure: new Failure("incomplete"), cleanup: [] };
    try { stream.finish(0); }
    catch (error) {
      if (error instanceof Failure && error.origin === "missing_init") return { beforeExit, cleanup: [] };
      return { failure: error instanceof Failure ? Failure.copy(error) : new Failure("malformed"), cleanup: [] };
    }
    // 첫 갱신만으로 정상 모델 응답을 얻을 수 없다.
    return { failure: Failure.unexpected("stdout"), cleanup: [] };
  } finally {
    clearTimeout(timer);
    stream.discard();
  }
}
