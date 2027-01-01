// 연구 빌드 전용 파일 DB 시험. 부모가 만든 새 임시 경로에서만 시험 자식을 강제 종료한다.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const stages = [
  "prepare", "enter", "receive", "settled", "update",
  "before-commit-pass", "after-commit-pass", "before-commit-fail", "after-commit-fail",
  "claim-failure", "claim-readonly", "transfer-revoked", "transfer-clock",
  "claim-quarantine", "claim-replaced", "proof-lost", "proof-changed",
  "transfer-fail-revoked", "transfer-fail-clock",
  "intent-committed", "intent-failure", "reentrant-open", "lease-other", "blocked-commit",
  "last-revoke", "meter-copy", "proof-phase", "transfer-final", "transfer-begin",
  "proof-pending",
  "finalized-revoked", "finalized-nested", "observe-expired", "other-open", "previous-packet",
  "proof-received", "transfer-ack-revoked", "transfer-ack-clock", "transfer-ack-fallback",
  "replace-enter", "replace-submit", "replace-settled", "transfer-replace", "nested-enter", "nested-submit",
  "observation-grant", "observation-retry", "observation-result", "observation-meter",
  "compound-isolation", "compound-quota", "compound-before-peer", "compound-during",
  "compound-concurrent", "compound-auth", "compound-final-share", "compound-final-auth",
  "decision-pre", "decision-aggregate", "decision-wrong", "decision-late",
  "decision-cancel", "decision-lost", "decision-altered", "decision-writing",
  "decision-unacked", "decision-gap", "decision-dual", "decision-foreign", "compound-poststop",
  "compound-history-held", "compound-history-negative", "compound-history-gap",
  "compound-history-restored", "compound-final-history",
  "compound-selection-key", "compound-selection-source", "compound-selection-payer",
  "compound-selection-expiry", "compound-selection-profile", "compound-final-selection",
  "settlement-before-pending", "settlement-after-pending", "settlement-before-debit", "settlement-after-debit",
  "settlement-before-correction", "settlement-after-correction", "settlement-before-conflict", "settlement-after-conflict",
  "compound-restore-cli-enter", "compound-restore-cli-submit", "compound-restore-cli-receive", "compound-restore-cli-final",
  "compound-restore-sdk-enter", "compound-restore-sdk-submit", "compound-restore-sdk-receive", "compound-restore-sdk-final",
  "compound-restore-cli-alarm", "compound-restore-sdk-alarm",
];
assert.equal(stages.length, 99);
assert.equal(new Set(stages).size, stages.length);
const name = /^ai-collab-07-[a-z0-9]{6}$/i;
const worker = join(import.meta.dirname, "restart07-child.mjs");

// 부모는 승인된 소스와 빌드 입력의 지문만 읽는다. 산출물을 실행하거나 DB를 열지 않는다.
const modules = [
  "core/budget", "core/contracts",
  "providers/local-policy", "providers/mock-policy", "providers/mock-protocol", "providers/mock-records",
  ...["billing", "diagnose", "journal", "memory", "observation", "observed-events", "observed-usage", "policy", "protocol", "records",
    "research", "routes", "transfer", "trial", "runtime", "compound", "usage-history", "settlement"].map(name => "qualification/" + name),
];
const inputs = ["tsconfig.json", "package.json", "package-lock.json", "scripts/research-build.mjs",
  "scripts/research-diagnostic.mjs",
  ...modules.map(name => "src/" + name + ".ts")].sort();
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
function inputDigest() {
  return sha(JSON.stringify(inputs.map(name => {
    const path = resolve(import.meta.dirname, "..", name);
    const stat = lstatSync(path);
    assert.ok(stat.isFile() && stat.nlink === 1 && !stat.isSymbolicLink() &&
      realpathSync.native(path).toLowerCase() === path.toLowerCase());
    return [name, sha(readFileSync(path))];
  })));
}

// 중단 직전에도 대역의 생성·송신·종료 계수를 부모가 대조한다.
// 과거 응답 시험에서 최초 정상 대조와 변형 시험은 각각 한 번 실행된다.
function interruptedCounts(stage) {
  if (/^compound-restore-(cli|sdk)-enter$/.test(stage)) return "0:0:0";
  if (/^compound-restore-(cli|sdk)-(submit|alarm)$/.test(stage)) return "2:1:2";
  if (["compound-isolation", "compound-quota", "compound-history-held",
    "compound-selection-key", "compound-selection-source"].includes(stage)) return "0:0:0";
  if (["compound-before-peer", "compound-history-negative",
    "compound-selection-payer", "compound-selection-expiry"].includes(stage)) return "2:1:2";
  if (stage === "compound-during") return "2:2:0";
  if (stage.startsWith("compound-")) return "2:2:2";
  if (stage === "observation-grant") return "0:0:0";
  if (stage === "observation-retry") return "1:1:0";
  if (/^(transfer-|claim-|intent-)/.test(stage) ||
      ["prepare", "enter", "reentrant-open", "lease-other", "other-open", "replace-enter", "nested-enter"].includes(stage)) return "0:0:0";
  if (stage === "receive") return "1:1:0";
  if (["observe-expired", "replace-submit", "nested-submit"].includes(stage)) return "1:0:1";
  if (stage === "previous-packet") return "2:2:2";
  return "1:1:1";
}

async function run(dir, stage, verify) {
  assert.equal(inputDigest(), originalInput, "시험 도중 연구 입력이 바뀌었습니다.");
  const child = spawn(process.execPath, [
    "--permission", "--allow-fs-read=" + worker,
    "--allow-fs-read=" + resolve(import.meta.dirname, "../research-dist"),
    "--allow-fs-read=" + dir, "--allow-fs-write=" + dir, worker, stage, verify ? "verify" : "interrupt", originalInput,
  ], { cwd: dir, env: { TEMP: dir, TMP: dir }, stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  const timer = setTimeout(() => child.kill(), 20_000);
  let text = "", stopped = false;
  const expectedReady = "READY:" + stage + ":" + interruptedCounts(stage) + "\n";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", value => {
    text += value;
    if (!verify && text === expectedReady) stopped = child.kill();
  });
  try {
    const [code] = await once(child, "close");
    if (verify) {
      assert.equal(code, 0);
      if (stage === "control") {
        assert.equal(text, "CONTROL:3:3:3\n");
        return;
      }
      const expected = stage === "after-commit-pass" ? 1 : 0;
      assert.equal(text, "RECOVERED:" + stage + ":0:0:0:" + [expected, expected, expected].join(":") + "\n");
    } else {
      assert.equal(text, expectedReady);
      assert.ok(stopped);
      assert.notEqual(code, 0);
    }
  } finally { clearTimeout(timer); }
}

assert.equal(process.argv.length, 2, "복구 시험 부모는 실행 인수를 받지 않습니다.");
const originalInput = inputDigest();
const temp = realpathSync(tmpdir());
const dir = mkdtempSync(join(temp, "ai-collab-07-"));
const original = lstatSync(dir, { bigint: true });
try {
  await run(dir, "control", true);
  console.log("T07-A 대조 PASS · 입력 지문 불일치 확인 · 단독·공용·공유 검사 중 대역 각각 생성·송신·종료 1건 검출");
  for (const stage of stages) {
    await run(dir, stage, false);
    await run(dir, stage, true);
    const result = stage.startsWith("transfer-") ? "공유 승인 재사용 거부 · 판정상 전달 0건 · 대역 생성·송신·종료 각 0건" :
      stage.startsWith("settlement-") ? "원판정과 정산 이력 보존 · 4경로 동결 · 대역 생성·송신·종료 각 0건" :
      stage.startsWith("intent-") || stage.startsWith("proof-") || stage === "claim-quarantine" ||
        ["decision-altered", "decision-lost", "decision-unacked", "decision-gap", "decision-dual"].includes(stage)
        ? "미완료 또는 손상 원장 복원 거절 · 생성 및 요청 0건" :
      stage === "after-commit-pass" ? "확정 유지 · 중복 0건 · 새 합성 승인 1건 통과" :
        "동결 · 실행 후보 4경로 생성 및 요청 0건";
    console.log("T07-A", stage, "강제 종료 후 복구 PASS ·", result);
  }
  assert.equal(inputDigest(), originalInput, "시험 중 입력이 변경되었습니다.");
} finally {
  const current = lstatSync(dir, { bigint: true });
  assert.ok(name.test(basename(dir)) && realpathSync(dir) === dir && dirname(dir) === temp &&
    current.isDirectory() && !current.isSymbolicLink() && current.ino === original.ino && current.dev === original.dev);
  rmSync(dir, { recursive: true, maxRetries: 6, retryDelay: 150 });
}
