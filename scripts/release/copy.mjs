import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { basename, join } from "node:path";
import { checkCopy, directory, identify, read, save, sha, sourceFiles } from "./common.mjs";

if (process.argv[2] === "--check") {
  console.log("빌드 사본 대조", checkCopy().source);
} else {
  assert.ok(!existsSync(".local-build06.json") && !existsSync("build/.git"));
  if (!existsSync("build")) mkdirSync("build");
  directory("build");
  const dir = mkdtempSync("build/ai06-");
  const head = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  const source = identify();
  const list = sourceFiles();
  for (const file of list) {
    const target = join(dir, file);
    const bytes = read(file);
    save(target, bytes);
    assert.equal(sha(read(target)), sha(bytes));
  }
  assert.equal(identify(), source);
  save(join(dir, ".local-build06.json"), JSON.stringify({ name: basename(dir), head, source }));
  console.log("소스·시험 사본", list.length, "개 · 기준", head, source);
  console.log(dir.replaceAll("\\", "/"));
}
