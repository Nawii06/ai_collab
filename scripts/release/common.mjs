import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "../..");
assert.equal(process.cwd(), root);
export const sha = bytes => createHash("sha256").update(bytes).digest("hex");
export function regular(file) {
  const stat = lstatSync(file);
  assert.ok(stat.isFile() && stat.nlink === 1 && !stat.isSymbolicLink() &&
    realpathSync.native(file).toLowerCase() === resolve(file).toLowerCase(), "일반 파일만 빌드할 수 있습니다.");
  return stat;
}
export function directory(dir) {
  const stat = lstatSync(dir);
  assert.ok(stat.isDirectory() && !stat.isSymbolicLink() &&
    realpathSync.native(dir).toLowerCase() === resolve(dir).toLowerCase(), "연결된 폴더 사용 금지");
}
export function files(dir, prefix = "") {
  directory(dir);
  const list = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    assert.ok(!item.isSymbolicLink(), "링크는 지원하지 않습니다.");
    const full = join(dir, item.name);
    if (item.isDirectory()) list.push(...files(full, prefix + item.name + "/"));
    else {
      regular(full);
      list.push(prefix + item.name);
    }
  }
  return list.sort();
}
export function save(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  directory(dirname(file));
  writeFileSync(file, data, { flag: "wx" });
}
export function read(file) { regular(file); return readFileSync(file); }
export function sourceFiles() {
  const paths = ["package.json", "package-lock.json", "tsconfig.json", "tsconfig.build.json",
    "checks/verify.mjs", "checks/collab.mjs"];
  for (const [dir, pattern] of [
    ["src", /\.(?:tsx?|cts|css|html)$/], ["tests", /\.(?:ts|mjs|cs)$/],
    ["scripts", /\.(?:mjs|cs|manifest)$/],
  ]) {
    for (const name of files(dir)) {
      if (pattern.test(name) && /^[a-z0-9][a-z0-9._/-]+$/i.test(name) && !name.includes("/.")) paths.push(dir + "/" + name);
    }
  }
  return paths.sort();
}
export function identify() {
  const lines = sourceFiles().map(name => sha(read(name)) + "  " + name);
  return sha(lines.join("\n"));
}
export function checkCopy() {
  assert.ok(process.platform === "win32" && process.arch === "x64" &&
    /^ai06-[a-z0-9]{6}$/i.test(basename(root)) && basename(dirname(root)) === "build",
    "원본에서는 실행하지 않습니다. npm run copy:win으로 만든 새 사본을 사용하세요.");
  const meta = JSON.parse(read(".local-build06.json"));
  assert.ok(/^[a-f0-9]{7,40}$/.test(meta.head) && meta.name === basename(root) &&
    meta.source === identify(), "빌드 기준이 달라졌습니다. 새 사본을 준비하세요.");
  return meta;
}
export const pkg = JSON.parse(read("package.json"));
assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
export const electron = pkg.devDependencies.electron;
assert.equal(electron, "45.8.2");
assert.equal(pkg.dependencies.koffi, "3.6.0");
export const zipName = "electron-v" + electron + "-win32-x64.zip";
export const runtimeHash = "995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3";
