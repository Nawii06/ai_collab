import assert from "node:assert/strict";
import { lstatSync, mkdirSync, readdirSync, renameSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { directory, read, root, save, sha } from "./release/common.mjs";

// 07-2 전용. 일반 빌드와 출력·진입점·의존성 목록을 공유하지 않는다.
const checkOnly = process.argv.length === 3 && process.argv[2] === "--check";
assert.ok(checkOnly || process.argv.length === 2, "연구 빌드는 실행 옵션을 받지 않습니다.");
const output = "research-dist";
const names = [
  "core/budget", "core/contracts",
  "providers/local-policy", "providers/mock-policy", "providers/mock-protocol", "providers/mock-records",
  ...["billing", "diagnose", "journal", "memory", "observation", "observed-events", "observed-usage", "policy", "protocol", "records",
    "research", "routes", "transfer", "trial", "runtime", "compound", "usage-history", "settlement"].map(name => "qualification/" + name),
];
const inputs = new Set(names.map(name => resolve("src", name + ".ts")));
const buildInputs = ["tsconfig.json", "package.json", "package-lock.json", "scripts/research-build.mjs",
  "scripts/research-diagnostic.mjs",
  ...names.map(name => "src/" + name + ".ts")].sort();
const inputDigest = () => sha(JSON.stringify(buildInputs.map(name => [name, sha(read(name))])));
const expected = new Set(names.map(name => resolve(output, name + ".js")));
const folders = new Set([...expected].map(file => dirname(file)));
const mark = js => "// AI-Collab 07-2 offline " + sha(js) + "\n" + js;

// 확인 전용 부모는 빌드와 동일한 입력을 읽되 연구 모듈과 컴파일러를 실행하지 않는다.
// 자식은 기존의 진단 파일·산출물 읽기 권한만 갖고 입력 지문 하나를 받은 뒤 통로를 닫는다.
async function verifyCurrent() {
  const { fork } = await import("node:child_process");
  const { once } = await import("node:events");
  const outputDigest = () => {
    inspectOutput(resolve(output));
    return sha(JSON.stringify([...expected].map(file => sha(read(file)))));
  };
  const before = inputDigest(), bundle = outputDigest();
  const diagnostic = "scripts/research-diagnostic.mjs";
  const child = fork(diagnostic, ["build"], {
    cwd: root, env: {}, windowsHide: true, timeout: 20_000, stdio: ["ignore", "pipe", "ignore", "ipc"],
    execArgv: ["--permission", "--allow-fs-read=" + diagnostic, "--allow-fs-read=" + output],
  });
  const closed = once(child, "close");
  let text = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => { text += chunk; });
  child.send(before);
  const [code] = await closed;
  assert.equal(before, inputDigest());
  assert.equal(bundle, outputDigest());
  if (code === 2) {
    writeSync(2, "07-2 연구 산출물 · 최신성 불일치 · 모듈 로드 전 차단\n");
    return 1;
  }
  assert.ok(code === 0 || code === 1);
  assert.ok(text.length > 0);
  writeSync(1, "07-2 연구 산출물 · 현재 소스와 빌드 입력 일치 · 재빌드 없이 대조 완료\n" + text);
  return code;
}
if (checkOnly) {
  try { process.exit(await verifyCurrent()); }
  catch {
    writeSync(2, "07-2 연구 산출물 · 최신성 확인 실패 · 진단 결과 차단\n");
    process.exit(1);
  }
}
const ts = (await import("typescript")).default;
const original = inputDigest();
if (lstatSync(output, { throwIfNoEntry: false })) inspectOutput(resolve(output));
const sources = new Map();

// 컴파일러가 허용 목록 밖의 실행 모듈을 따라가기 전에 원본의 정적 의존성을 검사한다.
for (const path of inputs) {
  const source = ts.createSourceFile(path, read(path).toString("utf8"), ts.ScriptTarget.Latest, true);
  assert.equal(source.referencedFiles.length, 0, "추가 파일 참조를 허용하지 않습니다.");
  function inspect(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      const spec = node.moduleSpecifier;
      assert.ok(ts.isStringLiteral(spec) && spec.text.startsWith(".") &&
        inputs.has(resolve(dirname(path), spec.text)), "연구용 순수 계약 외의 의존성입니다.");
    }
    if (ts.isIdentifier(node) && node.text === "process") {
      const parent = node.parent;
      assert.ok(path === resolve("src/qualification/diagnose.ts") && ts.isPropertyAccessExpression(parent) &&
        parent.expression === node && ["argv", "exitCode"].includes(parent.name.text),
        "진단 인수와 종료 코드 외의 프로세스 접근을 허용하지 않습니다.");
    }
    assert.ok(!ts.isImportEqualsDeclaration(node) && node.kind !== ts.SyntaxKind.ImportKeyword &&
      !(ts.isIdentifier(node) && /^(?:globalThis|global|require|eval|Function|fetch|WebSocket|XMLHttpRequest)$/.test(node.text)),
      "연구 코드의 동적 실행·외부 접근을 허용하지 않습니다.");
    ts.forEachChild(node, inspect);
  }
  inspect(source);
  sources.set(path, source.text);
}

// 메모리에서 먼저 형 검사와 출력을 완료한다. 설정이나 링크로 쓰기 경로를 바꿀 수 없다.
const config = ts.convertCompilerOptionsFromJson(JSON.parse(read("tsconfig.json")).compilerOptions, root);
assert.equal(config.errors.length, 0);
const options = { ...config.options, rootDir: resolve("src"), outDir: resolve(output), noEmitOnError: true };
const host = ts.createCompilerHost(options);
const readFile = host.readFile;
host.readFile = path => sources.get(resolve(path)) ?? readFile(path);
const program = ts.createProgram([...inputs], options, host);
const compiled = new Map();
const result = program.emit(undefined, (file, js) => {
  const path = resolve(file);
  assert.ok(expected.has(path) && !compiled.has(path), "예상하지 않은 연구 빌드 산출물입니다.");
  compiled.set(path, js);
});
if (result.emitSkipped) {
  console.error(ts.formatDiagnostics(result.diagnostics, host));
  throw new Error("연구 빌드 형 검사에 실패했습니다.");
}
assert.equal(compiled.size, expected.size, "연구 빌드 산출물이 누락됐습니다.");
// 소스가 바뀐 채 단독 복구 시험을 실행하거나 서로 다른 빌드를 섞는 실수를 검출한다.
// 동일 출력 폴더에 추가 파일을 두지 않고 기존 파일의 본문 검증도 유지한다.
assert.equal(inputDigest(), original, "컴파일 도중 연구 입력이 바뀌었습니다.");
const outputs = names.map(name => name + ".js").sort();
const digest = sha(JSON.stringify([original, ...outputs.map(name => [name, sha(compiled.get(resolve(output, name)))])]));
for (const [path, js] of compiled) compiled.set(path, mark("// AI-Collab 07-2 receipt " + digest + "\n" + js));

function inspectOutput(dir) {
  directory(dir);
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (folders.has(path)) inspectOutput(path);
    else {
      assert.ok(expected.has(path), "연구 빌드 폴더에 다른 자료가 있어 삭제 없이 중단합니다.");
      const js = read(path).toString("utf8");
      assert.ok(js === mark(js.slice(js.indexOf("\n") + 1)), "출처 불명 또는 변경된 파일을 보존하고 중단합니다.");
    }
  }
}
for (const dir of [resolve(output), ...folders]) {
  if (!lstatSync(dir, { throwIfNoEntry: false })) mkdirSync(dir);
  directory(dir);
}
inspectOutput(resolve(output));
for (const [file, js] of compiled) {
  if (!lstatSync(file, { throwIfNoEntry: false })) save(file, js);
  else if (read(file).toString("utf8") !== js) {
    save(file + ".tmp", js);
    renameSync(file + ".tmp", file);
  }
}
inspectOutput(resolve(output));
for (const [file, js] of compiled) assert.ok(read(file).toString("utf8") === js, "연구 빌드 재대조 실패");
assert.equal(inputDigest(), original, "출력 중 연구 입력이 바뀌었습니다.");
console.log("07-2 무전송 연구 빌드 허용 목록 " + compiled.size + "개 일치 · 일반 앱 및 실제 실행기 제외");
