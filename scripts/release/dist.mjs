import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { checkCopy, electron, pkg, read, runtimeHash, save, sha, zipName } from "./common.mjs";
import { stage, allowed, inspectPE } from "./package.mjs";
import { archive, setup } from "./compiler.mjs";
import { usage } from "./guide.mjs";

const meta = checkCopy();
assert.ok(!existsSync("release") && !existsSync("build/stage"), "새 빌드 사본이 필요합니다.");
assert.equal(sha(read("build/" + zipName)), runtimeHash);
const stem = "AI-Collab-" + pkg.version + "-win-x64-" + meta.source.slice(0, 12);
const file = stem + "-Setup.exe";
mkdirSync("build/stage");
stage("build/stage");
console.log("런타임·앱·네이티브 허용 파일", allowed.length, "개 검사 완료");
archive();
setup("build/" + file);
const binary = read("build/" + file);
assert.ok(inspectPE(binary));
const items = read("build/inventory.tsv");
const payload = read("build/payload.zip");
assert.ok(binary.indexOf(items) > 0 && binary.indexOf(payload) > 0);
const report = {
  file, version: pkg.version, arch: "x64", bytes: binary.length, sha256: sha(binary),
  signature: "unsigned", scope: "current-user", head: meta.head, source: meta.source,
  lock: sha(read("package-lock.json")), electron, runtimeHash, koffi: pkg.dependencies.koffi,
  payloadFiles: allowed.length, inventory: sha(items), payload: sha(payload),
  autoLaunch: false, autoUpdate: false, modes: ["mock", "handoff"], live: "BLOCKED",
};
mkdirSync("release");
save("release/" + file, binary);
save("release/inventory.tsv", items);
save("release/build.json", JSON.stringify(report, null, 2) + "\n");
save("release/README.md", usage(report));
save("release/SHA256SUMS.txt", [file, "inventory.tsv", "build.json"].map(
  name => sha(read("release/" + name)) + "  " + name + "\n").join(""));
console.log("로컬 설치 후보", file, report.bytes, "바이트 · 서명 없음 · 현재 사용자");
console.log(report.sha256);
