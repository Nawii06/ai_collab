// 새 프로세스 하나에서만 사용하는 07-2 진단 입구. 실제 실행 모드·프로필을 받지 않는다.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { registerHooks } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [, , mode, ...extra] = process.argv;
if ((mode !== "source" && mode !== "build") || extra.length) {
  console.error("무전송 진단은 인수·파일·실행 요청을 받지 않습니다.");
  process.exit(1);
}
const src = mode === "source";
const name = src ? "src" : "research-dist";
const ext = src ? ".ts" : ".js";
const shared = ["core/budget", "core/contracts", "providers/local-policy", "providers/mock-policy",
  "providers/mock-protocol", "providers/mock-records"];
const names = [...shared, ...["billing", "diagnose", "journal", "memory", "observation", "observed-events", "observed-usage", "policy", "protocol", "records",
  "research", "routes", "transfer", "trial", "runtime", "compound", "usage-history", "settlement"].map(file => "qualification/" + file)];
const allowed = ["scripts/research-diagnostic.mjs", ...(src ?
  ["src/qualification", ...shared.map(file => "src/" + file + ext)] : ["research-dist"])];
const args = ["--permission", ...allowed.map(file => "--allow-fs-read=" + file)];
assert.deepEqual(process.execArgv, args, "진단 프로세스 권한 범위 불일치");
assert.ok(process.permission && ["fs.write", "child", "worker", "addons", "net"]
  .every(key => !process.permission.has(key)), "진단 권한 확인 실패");

const root = resolve(import.meta.dirname, "..");
assert.equal(process.cwd().toLowerCase(), root.toLowerCase());
let input;
if (!src) {
  assert.ok(process.connected, "빌드 진단은 check:research:current로 실행하세요.");
  [input] = await once(process, "message");
  process.disconnect();
  assert.ok(typeof input === "string" && /^[a-f0-9]{64}$/.test(input));
}
const modules = new Map();
const sha = value => createHash("sha256").update(value).digest("hex");
const outputs = [];
let receipt;
for (const path of names.map(id => id + ext).sort()) {
  const file = resolve(root, name, path);
  const stat = lstatSync(file);
  assert.ok(stat.isFile() && stat.nlink === 1 && !stat.isSymbolicLink() &&
    realpathSync.native(file).toLowerCase() === file.toLowerCase(), "연결되었거나 확인할 수 없는 모듈");
  const text = readFileSync(file, "utf8");
  if (!src) {
    const stamp = /^\/\/ AI-Collab 07-2 offline ([a-f0-9]{64})\n\/\/ AI-Collab 07-2 receipt ([a-f0-9]{64})\n/.exec(text);
    assert.ok(stamp, "연구 산출물의 확인 정보가 없습니다.");
    assert.equal(sha(text.slice(text.indexOf("\n") + 1)), stamp[1]);
    outputs.push([path, sha(text.slice(stamp[0].length))]);
    receipt ??= stamp[2];
    assert.equal(receipt, stamp[2], "서로 다른 연구 빌드가 섞여 있습니다.");
  }
  modules.set(pathToFileURL(file).href, text);
}
// 단일 파일과 묶음 표식이 모두 유효해도 입력이 달라졌다면 모듈을 불러오지 않는다.
if (!src && sha(JSON.stringify([input, ...outputs])) !== receipt) process.exit(2);

// Node의 파일 권한과 별도로 허용한 모듈의 바이트만 로드한다. 통신과 내장 모듈 우회도 닫는다.
const deny = "연구 진단의 외부 모듈 접근을 차단했습니다.";
registerHooks({
  resolve(specifier, context, next) {
    assert.ok(specifier.startsWith("./") || specifier.startsWith("../"), deny);
    const mod = next(specifier, context);
    assert.ok(modules.has(mod.url), deny);
    return mod;
  },
  load(url) {
    assert.ok(modules.has(url), deny);
    return { shortCircuit: true, format: src ? "module-typescript" : "module", source: modules.get(url) };
  },
});
for (const key of ["fetch", "WebSocket", "EventSource", "WebTransport", "XMLHttpRequest"]) {
  Object.defineProperty(globalThis, key, { value: undefined, writable: false, configurable: false });
  assert.equal(globalThis[key], undefined);
}
Object.defineProperty(process, "getBuiltinModule", { value: undefined, writable: false, configurable: false });
assert.equal(process.getBuiltinModule, undefined);
// 존재하지 않는 합성 표식으로 해석기 거절을 확인한다. 운영체제·서비스 호출은 없다.
await assert.rejects(import("synthetic:forbidden"), error => error.message === deny);
const { diagnose } = await import("../" + name + "/qualification/diagnose" + ext);
const result = diagnose([]);
if (src) console.log("07-2 소스 직접 진단 · 연구 산출물 최신성 미판정");
console.log(result.text);
process.exitCode = result.exitCode;
