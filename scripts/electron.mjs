import { spawn } from "node:child_process";
import { resolve } from "node:path";

// 개발 앱과 복구 시험 모두 편집기의 Node 실행 모드나 계정 설정을 전달하지 않는다.
export function launch(args, stdio = "inherit") {
  const root = resolve(import.meta.dirname, "..");
  const env = {};
  for (const key of ["SystemRoot", "WINDIR", "SystemDrive", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return spawn(resolve(root, "node_modules/electron/dist/electron.exe"), args, { cwd: root, env, shell: false, stdio });
}
