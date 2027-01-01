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

async function open(phase, prior) {
  const proc = launch([script, dir, phase, prior ?? "start"], ["ignore", "pipe", "inherit"]);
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
    if (prior) {
      const proof = output.match(/^REPLAY_CHECK:.*$/gm) ?? [];
      assert.deepEqual(proof, ["REPLAY_CHECK:" + prior + ":0:0"], phase + " 복구 구간 계측 누락");
    }
    if (phase === "verify") {
      assert.equal(code, 0);
      assert.ok(output.includes("T04-C PASS"));
    } else {
      if (phase === "reserved") assert.ok(output.includes("T05-B PASS"));
      assert.ok(interrupted, phase + " 중단 지점에 이르지 못했습니다.");
      assert.notEqual(code, 0);
    }
  } finally {
    clearTimeout(timer);
  }
}

try {
  const existing = [
    "hold-locked", "recover-hold", "idle-marks", "expired-wait", "cancel-exception", "batch-cost",
    "torn-run", "torn-slot", "abort-null", "locked-copy",
    "response-write", "lost-cleanup", "recover-run", "window-close", "clock-answer", "bad-answer",
    "close-pause", "close-cancel", "close-risk", "both-clock", "recover-clock", "driver-risk",
    "multi", "late", "clock", "ignore", "review", "fence-cancel", "fence-risk", "cancel", "risk",
    "copy", "reserved", "manual", "running", "approval",
  ];
  const comparison = [
    "compare-reserved", "compare-first", "compare-revised", "compare-reviewed",
    "compare-complete", "compare-swapped", "compare-expired", "compare-revoked",
  ];
  const faults = [
    "fault-compare-codex", "fault-compare-claude", "fault-compare-cancel", "fault-compare-origin",
    "fault-compare-first-one", "fault-compare-first-all", "fault-compare-reviewed-one", "fault-compare-reviewed-all",
  ];
  const progress = ["progress-first", "progress-revised", "progress-pending", "progress-retry"];
  assert.equal(existing.length, 36);
  assert.equal(comparison.length, 8);
  assert.equal(faults.length, 8);
  assert.equal(progress.length, 4);
  const points = [...progress, ...comparison, ...faults, ...existing];
  assert.equal(new Set(points).size, points.length);
  for (const [i, phase] of [...points, "verify"].entries()) await open(phase, points[i - 1]);
  console.log(`08-1 강제 종료 기존 ${existing.length}곳 + 문서 비교 ${comparison.length}곳 + 복합 장애 ${faults.length}곳 + 검토 진전 ${progress.length}곳 PASS · ${points.length}곳 복구 중 대역 요청·실행기 진입 각 0건`);
} finally {
  const target = realpathSync(dir);
  assert.equal(target, dir);
  assert.equal(dirname(target), root);
  assert.match(basename(target), /^ai-collab-restart-[a-z0-9]{6}$/i);
  rmSync(target, { recursive: true, maxRetries: 8, retryDelay: 200 });
}
