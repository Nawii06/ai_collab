// 현재 작업 트리·산출물에 쓰지 않는다. 새 임시 경로에 작은 합성 소스와 빌드를 한 벌씩 만든다.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

assert.equal(process.argv.length, 2);
const root = resolve(import.meta.dirname, "..");
const temp = realpathSync(tmpdir());
const dir = mkdtempSync(join(temp, "ai-collab-current-"));
const original = lstatSync(dir, { bigint: true });
const build = "scripts/research-build.mjs", entry = "scripts/research-diagnostic.mjs";
const shared = ["core/budget", "core/contracts", "providers/local-policy", "providers/mock-policy",
  "providers/mock-protocol", "providers/mock-records"];
const names = [...shared, ...["billing", "diagnose", "journal", "memory", "observation", "observed-events",
  "observed-usage", "policy", "protocol", "records", "research", "routes", "transfer", "trial", "runtime",
  "compound", "usage-history", "settlement"].map(file => "qualification/" + file)];
const inputs = ["tsconfig.json", "package.json", "package-lock.json", build, entry,
  ...names.map(name => "src/" + name + ".ts")].sort();
const outputs = names.map(name => name + ".js").sort();
const sha = value => createHash("sha256").update(value).digest("hex");
const read = file => readFileSync(join(dir, file), "utf8");
function create(file, text) {
  const target = join(dir, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text, { flag: "wx" });
}
function run(args, code, pattern) {
  const result = spawnSync(process.execPath, args, { cwd: dir, env: {}, windowsHide: true, encoding: "utf8", timeout: 15_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, code, result.stderr);
  assert.match(result.stdout + result.stderr, pattern);
  if (code) assert.doesNotMatch(result.stdout, /MOCK_OK|재빌드 없이 대조 완료/);
  else assert.match(result.stdout, /MOCK_OK/);
}
function change(path, next, verify) {
  const before = read(path);
  writeFileSync(join(dir, path), next);
  try { verify(); }
  finally { writeFileSync(join(dir, path), before); }
}
const check = () => run([build, "--check"], 0, /현재 소스와 빌드 입력 일치/);
const stale = () => run([build, "--check"], 1, /최신성 불일치 · 모듈 로드 전 차단/);
const reject = () => run([build, "--check"], 1, /최신성 확인 실패/);
const shaWithStamp = text => "// AI-Collab 07-2 offline " + sha(text) + "\n" + text;
const tagged = (receipt, body) => shaWithStamp("// AI-Collab 07-2 receipt " + receipt + "\n" + body);

try {
  for (const name of [build, entry, "scripts/release/common.mjs"]) create(name, readFileSync(join(root, name)));
  create("package.json", JSON.stringify({
    version: "0.1.0", type: "module", devDependencies: { electron: "45.8.2" }, dependencies: { koffi: "3.6.0" },
  }));
  create("tsconfig.json", "{}");
  create("package-lock.json", "{}");
  const diagnosis = "export function diagnose() { return { text: 'MOCK_OK', exitCode: 0 }; }\n";
  for (const name of names) create("src/" + name + ".ts", name === "qualification/diagnose" ? diagnosis : "export {};\n");
  const body = name => name === "qualification/diagnose.js" ? diagnosis : "export {};\n";
  const input = sha(JSON.stringify(inputs.map(path => [path, sha(read(path))])));
  const receipt = sha(JSON.stringify([input, ...outputs.map(name => [name, sha(body(name))])]));
  for (const name of outputs) create("research-dist/" + name, tagged(receipt, body(name)));
  const outputImage = () => outputs.map(name => sha(read("research-dist/" + name)));
  const frozen = outputImage();
  check();
  const diag = ["--permission", "--allow-fs-read=" + entry];
  run([...diag, "--allow-fs-read=research-dist", entry, "build"], 1, /check:research:current/);
  run([build, "--check", "--live"], 1, /실행 옵션/);
  const source = [...diag, "--allow-fs-read=src/qualification",
    ...shared.map(file => "--allow-fs-read=src/" + file + ".ts"), entry, "source"];
  change("src/qualification/trial.ts", "// changed\n", () => {
    stale();
    run(source, 0, /소스 직접 진단 · 연구 산출물 최신성 미판정/);
  });
  for (const path of ["src/core/budget.ts", "src/qualification/usage-history.ts", "src/qualification/runtime.ts",
    "src/qualification/settlement.ts",
    "tsconfig.json", "package.json", "package-lock.json", build, entry]) {
    change(path, read(path) + "\n", stale);
  }
  // 단일 파일 해시를 다시 쓴 변경본과 다른 빌드에서 가져온 온전한 파일도 거절한다.
  const target = "research-dist/qualification/diagnose.js";
  change(target, read(target) + "// changed\n", reject);
  change(target, tagged(receipt, diagnosis + "// changed\n"), stale);
  change(target, tagged("0".repeat(64), diagnosis), reject);
  assert.deepEqual(outputImage(), frozen);
  check();
  create("research-dist/unknown.js", "export {};\n");
  reject();
  assert.deepEqual(outputImage(), frozen);
  console.log("07-2 최신성 PASS · 일치 2회 · 입력 변경 10종 · 산출물 이상 4종 · 단독 및 추가 인수 거절 · 소스판 분리");
} finally {
  const current = lstatSync(dir, { bigint: true });
  assert.ok(/^ai-collab-current-[a-z0-9]{6}$/i.test(basename(dir)) &&
    realpathSync(dir) === dir && dirname(dir) === temp && current.isDirectory() && !current.isSymbolicLink() &&
    current.ino === original.ino && current.dev === original.dev);
  rmSync(dir, { recursive: true, maxRetries: 6, retryDelay: 150 });
}
