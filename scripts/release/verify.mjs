import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { checkCopy, pkg, read, sha, electron, runtimeHash } from "./common.mjs";
import { inventory, allowed, inspectPE } from "./package.mjs";
import { run } from "./compiler.mjs";
import { usage } from "./guide.mjs";

const meta = checkCopy();
const report = JSON.parse(read("release/build.json"));
assert.equal(read("release/README.md").toString(), usage(report));
const name = "AI-Collab-" + pkg.version + "-win-x64-" + meta.source.slice(0, 12) + "-Setup.exe";
assert.deepEqual(readdirSync("release").filter(item => /\.exe$/i.test(item)), [name]);
const exe = "release/" + name;
const bytes = read(exe);
const items = Buffer.from(inventory("build/stage"));
const archive = read("build/payload.zip");
assert.deepEqual(report, {
  file: name, version: pkg.version, arch: "x64", bytes: bytes.length, sha256: sha(bytes),
  signature: "unsigned", scope: "current-user", head: meta.head, source: meta.source,
  lock: sha(read("package-lock.json")), electron, runtimeHash, koffi: pkg.dependencies.koffi,
  payloadFiles: allowed.length, inventory: sha(items), payload: sha(archive),
  autoLaunch: false, autoUpdate: false, modes: ["mock", "handoff"], live: "BLOCKED",
});
assert.ok(inspectPE(bytes) && bytes.equals(read("build/" + name)));
assert.ok(bytes.indexOf(items) > 0 && bytes.indexOf(archive) > 0 && items.equals(read("release/inventory.tsv"))
  && items.equals(read("build/inventory.tsv")));
assert.equal(read("release/SHA256SUMS.txt").toString(), [name, "inventory.tsv", "build.json"].map(
  file => sha(read("release/" + file)) + "  " + file + "\n").join(""));
run(exe, ["/verify"]);
run(exe, ["/unknown"], 2);
console.log("T06-A PASS · EXE x64 · 서명 없음 · ZIP 전체", allowed.length, "개 해시·크기 일치 · 무인 설치 인수 거절");
