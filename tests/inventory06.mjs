import assert from "node:assert/strict";
import { checkCopy, read } from "../scripts/release/common.mjs";
import { allowed, audit } from "../scripts/release/package.mjs";

checkCopy();
assert.equal(new Set(allowed.map(p => p.toLowerCase())).size, allowed.length);
let rejected = 0;
function refuse(path, data = "합성 자료") {
  assert.throws(() => audit(path, Buffer.from(data)));
  rejected++;
}
for (const path of ["room.sqlite", ".env", "settings.json", "auth.json", "profile.json", "진단.log", "codex.exe",
  "claude.exe", "AGENTS.md", "prompts/06-release.md", "node_modules/openai/package.json", "dist/providers/trial.js",
  "dist/providers/process.js", "dist/providers/cli.js", "../notes.csv"]) refuse("resources/app/" + path);
for (const content of ["", "demo@example.invalid", "FAKE_TOKEN_06", "TEST-USER-0005", "node:child_process", "node:https", "fetch("]) {
  refuse("resources/app/dist/main/index.js", content);
}
const native = read("build/stage/resources/app/node_modules/@koromix/koffi-win32-x64/win32_x64/koffi.node");
native.writeUInt16LE(0x14c, native.readUInt32LE(60) + 4);
refuse("resources/app/node_modules/@koromix/koffi-win32-x64/win32_x64/koffi.node", native);
console.log("T06-A · 합성 금지 파일·본문·빈 파일·다른 아키텍처", rejected, "건 차단");
