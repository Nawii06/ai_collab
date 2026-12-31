import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { extract } from "@electron-internal/extract-zip";
import { checkCopy, directory, electron, files, read, runtimeHash, save, sha, zipName } from "./common.mjs";

checkCopy();
// npm ci에서 설치 훅을 끈다. 패키지에 포함된 체크섬과 일치하는 기존 배포 ZIP만 사용한다.
assert.equal(JSON.parse(read("node_modules/electron/checksums.json"))[zipName], runtimeHash);
const cache = join(process.env.LOCALAPPDATA, "electron", "Cache");
directory(cache);
const zip = readdirSync(cache).filter(key => /^[a-f0-9]{64}$/.test(key))
  .map(key => join(cache, key, zipName)).find(file => existsSync(file) && sha(read(file)) === runtimeHash);
assert.ok(zip, "검증된 Electron x64 캐시가 없습니다. 외부 다운로드를 중단합니다.");
mkdirSync("build");
const local = resolve("build", zipName);
save(local, read(zip));
assert.equal(sha(read(local)), runtimeHash);
const dir = resolve("node_modules/electron/dist");
mkdirSync(dir);
await extract(local, { dir });
assert.equal(read(join(dir, "version")).toString().trim(), electron);
save("node_modules/electron/path.txt", "electron.exe");
save("build/runtime.json", JSON.stringify(Object.fromEntries(files(dir).map(name => [name, sha(read(join(dir, name)))]))));
console.log("오프라인 Electron", electron, "x64 원본 ZIP 일치", runtimeHash);
