import assert from "node:assert/strict";
import { join } from "node:path";
import { files, pkg, read, save, sha } from "./common.mjs";

// NPM 폴더와 dist를 통째로 포함하지 않는다. 개발 명령·시험·연구 실행기·기본 앱은 대상에서 제외한다.
const runtime = [
  "AI-Collab.exe", "LICENSE", "LICENSES.chromium.html", "chrome_100_percent.pak",
  "chrome_200_percent.pak", "d3dcompiler_47.dll", "dxcompiler.dll", "electron_wer.dll", "ffmpeg.dll",
  "icudtl.dat", "resources.pak", "snapshot_blob.bin", "v8_context_snapshot.bin", "vk_swiftshader.dll",
  "vk_swiftshader_icd.json", "vulkan-1.dll", "locales/en-US.pak", "locales/ko.pak",
];
const js = (dir, names) => names.split(" ").map(n => "dist/" + dir + "/" + n + ".js");
const app = [
  ...js("core", "budget collaboration comparison handoff room room-state tools"),
  ...js("main", "index ipc manual session window tools tool-ipc"),
  ...js("providers", "handoff local-policy room-mock mock-process stream stream-contract failure codex-stderr claude-plugins claude-startup claude-subtype pair-policy mock-policy mock-protocol mock-records"),
  ...js("storage", "copies ledger sqlite"), ...js("tools", "files workspace connectors formats"),
  "dist/preload/index.cjs", "dist/renderer/index.html", "dist/renderer/app.js", "dist/renderer/style.css",
  "node_modules/koffi/index.cjs", "node_modules/koffi/src/koffi/index.cjs", "node_modules/koffi/src/koffi/src/static.cjs",
  "node_modules/koffi/LICENSE.txt", "node_modules/@koromix/koffi-win32-x64/index.js",
  "node_modules/@koromix/koffi-win32-x64/win32_x64/koffi.node",
];
const special = {
  "package.json": { name: "ai-collab-local", productName: "AI 협업실", version: pkg.version,
    private: true, type: "module", main: "dist/main/index.js" },
  "node_modules/koffi/package.json": { name: "koffi", version: pkg.dependencies.koffi, main: "index.cjs" },
  "node_modules/@koromix/koffi-win32-x64/package.json": {
    name: "@koromix/koffi-win32-x64", version: pkg.dependencies.koffi, main: "index.js",
  },
};
const notices = ["react", "react-dom", "scheduler"];
const prefix = "resources/app/";
export const allowed = [
  ...runtime, ...[...app, ...Object.keys(special)].map(f => prefix + f),
  ...notices.map(module => "resources/LICENSE-" + module + ".txt"),
].sort();

export function inspectPE(bytes) {
  assert.equal(bytes.toString("ascii", 0, 2), "MZ");
  const pe = bytes.readUInt32LE(60);
  assert.equal(bytes.readUInt32LE(pe), 0x4550);
  assert.equal(bytes.readUInt16LE(pe + 4), 0x8664, "Windows x64가 아닙니다.");
  assert.equal(bytes.readUInt16LE(pe + 24), 0x20b);
  // 미서명 빌드에서는 PE 인증서 테이블이 비어 있어야 한다. 외부 인증서 조회를 하지 않는다.
  return bytes.readBigUInt64LE(pe + 24 + 112 + 8 * 4) === 0n;
}

// 고정된 Electron 45.8.2의 V1 구성에서만 Node 단독 실행·NODE_OPTIONS·Node 디버깅을 끈다.
function fuse(bytes, checkOnly) {
  const mark = "dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX";
  const index = bytes.indexOf(mark);
  assert.ok(index > 0 && index === bytes.lastIndexOf(mark) && inspectPE(bytes));
  const wire = index + mark.length;
  assert.equal(bytes[wire], 1);
  assert.equal(bytes[wire + 1], 9);
  const flags = bytes.subarray(wire + 2, wire + 11);
  assert.equal(flags.toString(), checkOnly ? "000000011" : "101100011");
  if (!checkOnly) for (const i of [0, 2, 3]) flags[i] = 48;
}

const privateMarker = /demo@example\.invalid|FAKE_TOKEN|TEST-(?:USER|TOKEN)-0005|synthetic-private|미공유-01234|BEGIN (?:RSA )?PRIVATE KEY|sk-(?:proj-|ant-)[\w-]{10}|[a-z]:\\Users\\/i;
const unsafeCode = /node:(?:child_process|net|tls|https?|dgram|dns|worker_threads)\b|(?:^|[^\w])(?:fetch|WebSocket|XMLHttpRequest|eval)\s*\(|api\.(?:openai|anthropic)\.|autoUpdater|openExternal\s*\(/;
export function audit(name, bytes) {
  assert.ok(bytes.length > 0 && allowed.includes(name), "패키지 허용 목록 위반");
  if (name === "AI-Collab.exe") fuse(bytes, true);
  if (name.endsWith(".node")) inspectPE(bytes);
  if (name.startsWith(prefix) && !name.endsWith(".node")) {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    assert.ok(!privateMarker.test(text), "패키지 금지 표식");
    if (name.startsWith(prefix + "dist/")) assert.ok(!unsafeCode.test(text), "외부 실행 또는 통신 경로");
  }
}

export function inventory(dir) {
  const names = files(dir);
  assert.deepEqual(names, allowed);
  return names.map(name => {
    const bytes = read(join(dir, name));
    audit(name, bytes);
    return [sha(bytes), bytes.length, name].join("\t") + "\n";
  }).join("");
}

export function stage(dir) {
  const hashes = JSON.parse(read("build/runtime.json"));
  for (const name of runtime) {
    const input = name === "AI-Collab.exe" ? "electron.exe" : name;
    const data = read(join("node_modules/electron/dist", input));
    assert.equal(sha(data), hashes[input]);
    if (name === "AI-Collab.exe") fuse(data, false);
    save(join(dir, name), data);
  }
  for (const name of app) save(join(dir, prefix, name), read(name));
  for (const [name, config] of Object.entries(special)) save(join(dir, prefix, name), JSON.stringify(config));
  for (const module of notices) save(join(dir, "resources/LICENSE-" + module + ".txt"), read("node_modules/" + module + "/LICENSE"));
  save("build/inventory.tsv", inventory(dir));
}
