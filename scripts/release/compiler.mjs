import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkCopy, pkg, read, regular, save } from "./common.mjs";

const compiler = join(process.env.SystemRoot, "Microsoft.NET/Framework64/v4.0.30319/csc.exe");
export function run(program, args, expected = 0) {
  regularExecutable(program);
  const result = spawnSync(resolve(program), args, {
    windowsHide: true, shell: false, stdio: "inherit", timeout: 180000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, expected, "설치 도구 실행 결과 불일치");
}
function regularExecutable(program) {
  if (program === compiler) assert.ok(existsSync(program));
  else regular(program);
}
function compile(out, args) {
  assert.ok(!existsSync(out), "이전 도구와 섞이지 않도록 새 사본에서만 빌드하세요.");
  run(compiler, ["/nologo", "/codepage:65001", "/optimize+", "/platform:x64", "/warnaserror+",
    "/reference:System.IO.Compression.dll", "/out:" + resolve(out), ...args]);
}
export function archive() {
  checkCopy();
  compile("build/pack.exe", ["/target:exe", resolve("scripts/release/Pack.cs")]);
  run("build/pack.exe", []);
}
export function setup(out, testing = false) {
  const { source } = checkCopy();
  assert.ok(read("scripts/release/setup.manifest").toString().includes('version="' + pkg.version + '.0" processorArchitecture="amd64"'));
  if (!testing) save("build/Version.cs", [
    "using System.Reflection;",
    '[assembly: AssemblyVersion("' + pkg.version + '.0")]',
    '[assembly: AssemblyFileVersion("' + pkg.version + '.0")]',
    '[assembly: AssemblyInformationalVersion("' + pkg.version + '")]',
    'internal static class BuildInfo { public const string Version = "' + pkg.version +
      '"; public const string Id = "' + source + '"; }',
  ].join("\n"));
  compile(out, [
    ...testing ? ["/target:exe", "/main:SetupTest", resolve("tests/setup06.cs")] : ["/target:winexe"],
    "/win32manifest:" + resolve("scripts/release/setup.manifest"), "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll",
    "/resource:" + resolve("build/payload.zip") + ",payload.zip", "/resource:" + resolve("build/inventory.tsv") + ",inventory.tsv",
    resolve("scripts/release/Setup.cs"), resolve("build/Version.cs"),
  ]);
}
