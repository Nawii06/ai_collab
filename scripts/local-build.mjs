import { lstatSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

// tsc는 오래된 파일을 지우지 않는다. 낯선 파일이나 링크를 발견하면 삭제 없이 중단한다.
const root = resolve(import.meta.dirname, "../dist");
const expected = new Set([
  "demo.js", "handoff-demo.js", "check-live.js", "preload/index.cjs", "storage/sqlite.js", "storage/ledger.js",
  "renderer/index.html", "renderer/style.css", "renderer/app.js",
  "storage/copies.js", "core/tools.js", "main/tools.js", "main/tool-ipc.js",
  "tools/files.js", "tools/formats.js", "tools/connectors.js", "tools/workspace.js",
  ...["budget", "collaboration", "comparison", "contracts", "handoff", "manual", "review-progress", "room", "room-state", "task"].map(n => "core/" + n + ".js"),
  ...["index", "ipc", "manual", "session", "window"].map(n => "main/" + n + ".js"),
  ...["handoff", "local-policy", "mock", "room-mock", "mock-process", "stream", "stream-contract", "failure", "codex-stderr",
    "claude-plugins", "claude-startup", "claude-subtype", "pair-policy", "mock-policy", "mock-protocol", "mock-records"].map(n => "providers/" + n + ".js"),
]);
const dirs = new Set(["core", "main", "preload", "providers", "renderer", "storage", "tools"]);
const missing = new Set(expected);
const invalid = () => {
  throw new Error("일반 빌드의 dist에 허용되지 않은 파일 또는 링크가 있습니다. 기존 산출물을 별도로 보관한 뒤 다시 빌드하세요.");
};
function inspect(directory, prefix) {
  for (const name of readdirSync(directory)) {
    const relative = prefix + name;
    const path = resolve(directory, name);
    const info = lstatSync(path);
    if (info.isDirectory() && dirs.has(relative)) inspect(path, relative + "/");
    else if (!info.isFile() || info.nlink !== 1 || !missing.delete(relative)) invalid();
  }
}

const dir = lstatSync(root, { throwIfNoEntry: false });
if (dir) {
  if (!dir.isDirectory()) invalid();
  inspect(root, "");
}
if (process.argv[2] === "--verify") {
  if (missing.size) throw new Error("일반 빌드 파일 누락 · " + [...missing].join(", "));
  console.log(`일반 빌드 허용 목록 ${expected.size}개 일치 · 연구용 실행기 제외`);
}
