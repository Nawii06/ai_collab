import { createRequire } from "node:module";
import { CliFailure } from "./failure.ts";

// FILETIME은 1601년부터 100ns 단위다. Number로 먼저 바꾸면 밀리초 경계에서 반올림될 수 있다.
const epoch = 116_444_736_000_000_000n;
export function fileTimeMillis(ticks: bigint) {
  if (typeof ticks !== "bigint" || ticks < epoch) throw CliFailure.unexpected("utc_clock");
  const ms = (ticks - epoch) / 10_000n;
  if (ms > 253_402_300_799_999n) throw CliFailure.unexpected("utc_clock");
  return Number(ms);
}

// 사용자 입력·검색 경로·명령행에서 라이브러리나 함수 이름을 받지 않는다.
// 모의 실행, 계정 조회 및 기본 준비 안내에서는 네이티브 모듈을 로드하지 않는다.
function bindUtc() {
  if (process.platform !== "win32" || process.arch !== "x64") throw CliFailure.unexpected("utc_clock");
  const koffi: typeof import("koffi") = createRequire(import.meta.url)("koffi");
  if (koffi.version !== "3.6.0") throw CliFailure.unexpected("utc_clock");
  return koffi.load("kernel32.dll").func("void __stdcall GetSystemTimePreciseAsFileTime(void *ft)");
}

let readFileTime: ReturnType<typeof bindUtc> | undefined;
export const windowsUtc = {
  now(): number {
    const bytes = Buffer.alloc(8);
    try {
      readFileTime ??= bindUtc();
      readFileTime(bytes);
      return fileTimeMillis(bytes.readBigUInt64LE());
    } catch {
      throw CliFailure.unexpected("utc_clock");
    } finally {
      bytes.fill(0);
    }
  },
};
