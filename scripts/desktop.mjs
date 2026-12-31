import { launch } from "./electron.mjs";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

// Windows 개발용 진입점. Electron CLI의 누락 바이너리 자동 다운로드를 피한다.
const root = resolve(import.meta.dirname, "..");
const executable = resolve(root, "node_modules/electron/dist/electron.exe");
if (!existsSync(executable)) {
  console.error("로컬 Electron이 없습니다. 설치 단계에서 node node_modules/electron/install.js를 실행하세요.");
  process.exit(1);
}
const test = process.argv[2] === "test";
const args = [resolve(root, test ? "tests/room.e2e.mjs" : "dist/main/index.js")];
if (!test && process.argv[2] === "--local-smoke") args.push("--local-smoke");
if (test && process.argv.includes("--capture")) args.push("--capture");
const scale = process.argv.find(arg => arg === "--scale=1.25" || arg === "--scale=1.5");
if (test && scale) {
  args.unshift("--force-device-scale-factor=" + scale.slice(8));
  args.push(scale);
}

const child = launch(args);
child.on("error", () => console.error("Windows용 Electron을 실행할 수 없습니다."));
child.on("close", code => { process.exitCode = code ?? 1; });
