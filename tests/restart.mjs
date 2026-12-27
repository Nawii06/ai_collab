// 이 시험이 생성한 임시 사용자 데이터 폴더와 자식 프로세스만 사용한다.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { launch } from "../scripts/electron.mjs";

const root = realpathSync(tmpdir());
const dir = mkdtempSync(join(root, "ai-collab-restart-"));
const script = join(import.meta.dirname, "restart.e2e.mjs");

async function open(phase) {
  const proc = launch([script, dir, phase], ["ignore", "pipe", "inherit"]);
  const timer = setTimeout(() => proc.kill(), 30_000);
  let output = "";
  let interrupted = false;
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", chunk => {
    process.stdout.write(chunk);
    output += chunk;
    if (!interrupted && phase !== "verify" && output.includes("READY_TO_INTERRUPT:" + phase)) {
      // 정상 종료 이벤트나 정리 코드 없이 메인 프로세스를 종료한다.
      interrupted = proc.kill();
    }
  });
  try {
    const [code] = await once(proc, "close");
    if (phase === "verify") {
      assert.equal(code, 0);
      assert.ok(output.includes("T04-C PASS"));
    } else {
      assert.ok(interrupted, phase + " 중단 지점에 이르지 못했습니다.");
      assert.notEqual(code, 0);
    }
  } finally {
    clearTimeout(timer);
  }
}

try {
  await open("running");
  await open("approval");
  await open("verify");
} finally {
  const target = realpathSync(dir);
  assert.equal(target, dir);
  assert.equal(dirname(target), root);
  assert.match(basename(target), /^ai-collab-restart-[a-z0-9]{6}$/i);
  rmSync(target, { recursive: true, maxRetries: 8, retryDelay: 200 });
}
