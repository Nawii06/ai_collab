// 권한 제한 단위 시험과 구분한다. Windows x64에서 새 임시 루트 아래 합성 파일만 만든다.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  closeSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, renameSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import koffi from "koffi";
import { createWorkRoots, FileBoundaryError, FileVault, fileLimit } from "../src/tools/files.ts";

assert.equal(process.platform, "win32");
assert.equal(process.arch, "x64");
const temp = realpathSync(tmpdir());
const work = mkdtempSync(join(temp, "ai-collab-safe-"));
const input = join(work, "입력 자료");
const output = join(work, "검산 사본");
const outside = join(work, "검산 사본2");
const original = join(input, "예산 A.csv");
const external = join(outside, "보호.md");
const originalText = Buffer.from("신청,취소,단가\r\n10,1,2000000\r\n");
const copy = Buffer.from("# 검산 결과\n9명, 18,000,000원");
const fake = Buffer.from("외부 발송 요청을 지시해도 실행 금지");
const report = "검산 A.md";
const expected = join(output, report);
let denials = 0;
let injectReparse = false;
let injectAclFailure = false;
let createCalls = 0;
let checkPinned = false;
let preventedRename = false;
let preventedSourceEdit = false;
let fileReads = 0;

// 독립 시험 프로세스에서만 네이티브 경계를 관찰한다. 실제 생성 직전에 폴더 이름을
// 바꾸려 하고, 속성 대역 시험에서는 실제 파일에 재분석 속성이 있는 경우를 재현한다.
function instrument() {
  const load = koffi.load;
  try {
    koffi.load = (...args) => {
      const dll = load(...args);
      return {
        func(...signature) {
          const real = dll.func(...signature);
          if (signature[0].includes("MakeSelfRelativeSD(")) return (...values) => injectAclFailure ? 0 : real(...values);
          if (signature[1] === "NtCreateFile") return (...values) => {
            if (values[7] === 2) {
              createCalls++;
              assert.ok(values[2].SecurityDescriptor);
            } else assert.equal(values[2].SecurityDescriptor, null);
            if (checkPinned && values[7] === 2) {
              child(work, output);
              try {
                renameSync(output, join(work, "교체 시도"));
              } catch (error) {
                if (!["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
                preventedRename = true;
              }
              assert.ok(preventedRename);
              try {
                // 쓰기 핸들 요청만 재현한다. 실제 원본 쓰기는 시도하지 않는다.
                closeSync(openSync(original, "r+"));
              } catch (error) {
                if (!["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
                preventedSourceEdit = true;
              }
              assert.ok(preventedSourceEdit);
            }
            return real(...values);
          };
          if (signature[0].includes("GetFileInformationByHandle(")) return (...values) => {
            const success = real(...values);
            const metadata = values[1];
            const attrs = metadata.readUInt32LE();
            if (injectReparse && success && !(attrs & 0x10)) metadata.writeUInt32LE(attrs | 0x400);
            return success;
          };
          if (signature[0].includes("ReadFile(")) return (...values) => {
            fileReads++;
            return real(...values);
          };
          return real;
        },
      };
    };
    return new FileVault(input, output);
  } finally {
    koffi.load = load;
  }
}

function blocked(action, code = "blocked") {
  assert.throws(action, e => e instanceof FileBoundaryError && e.code === code &&
    !e.message.includes("\\") && !e.message.includes("보호"));
  denials++;
}

function child(parent, path) {
  assert.equal(realpathSync(parent), parent);
  assert.equal(dirname(path), parent);
}

// 생성 요청과 별개로 디스크의 소유자·DACL을 읽는다. SID나 경로는 시험 결과에 기록하지 않는다.
const acl = koffi.load("advapi32.dll");
const restricted = acl.func("int __stdcall IsTokenRestricted(intptr_t token)");
const tokenInfo = acl.func("int __stdcall GetTokenInformation(intptr_t token, int kind, void *info, uint32_t size, void *needed)");
const fileSecurity = acl.func("int __stdcall GetFileSecurityW(str16 path, uint32_t flags, void *sd, uint32_t size, void *needed)");
const equal = acl.func("int __stdcall EqualSid(uintptr_t a, uintptr_t b)");
const system = acl.func("int __stdcall IsWellKnownSid(uintptr_t sid, int type)");

function verifyAcl(path, directory) {
  const token = Buffer.alloc(96);
  const sd = Buffer.alloc(2048);
  const size = Buffer.alloc(4);
  try {
    assert.ok(tokenInfo(-4, 1, token, token.length, size));
    const self = token.readBigUInt64LE();
    assert.ok(fileSecurity(path, 5, sd, sd.length, size)); // OWNER | DACL
    assert.equal(sd.readUInt16LE(2) & 0x9004, 0x9004); // 상대 형식·DACL 보호·DACL 존재
    assert.ok(equal(koffi.address(sd) + BigInt(sd.readUInt32LE(4)), self));
    const offset = sd.readUInt32LE(16);
    assert.ok(offset >= 20);
    assert.equal(sd.readUInt16LE(offset + 4), 2);
    let userCount = 0;
    let systemCount = 0;
    let pos = offset + 8;
    for (let i = 0; i < 2; i++) {
      assert.equal(sd[pos], 0); // ACCESS_ALLOWED_ACE
      assert.equal(sd[pos + 1], directory ? 3 : 0); // 다른 부모에서 상속된 ACE 없음
      assert.equal(sd.readUInt32LE(pos + 4), 0x1f01ff);
      const sid = koffi.address(sd) + BigInt(pos + 8);
      if (equal(sid, self)) userCount++;
      if (system(sid, 22)) systemCount++; // WinLocalSystemSid
      pos += sd.readUInt16LE(pos + 2);
    }
    assert.equal(userCount, 1);
    assert.equal(systemCount, 1);
  } finally {
    token.fill(0);
    sd.fill(0);
  }
}

try {
  assert.equal(realpathSync(work), work);
  for (const folder of [input, output, outside]) mkdirSync(folder);
  writeFileSync(original, originalText, { flag: "wx" });
  writeFileSync(external, fake, { flag: "wx" });
  const files = instrument();
  const id = randomUUID();
  // 권한을 확인할 수 없을 때는 기존 부모 ACL로 대체하지 않고 생성 요청 전 차단한다.
  const restrictedUser = restricted(-4) !== 0;
  injectAclFailure = !restrictedUser;
  const start = readdirSync(work);
  blocked(() => createWorkRoots(work, id, () => assert.fail()));
  blocked(() => files.write(report, files.plan(report), copy));
  assert.equal(createCalls, 0);
  assert.deepEqual(readdirSync(work), start);
  assert.deepEqual(readdirSync(output), []);
  injectAclFailure = false;
  assert.ok(!restrictedUser, "제한된 토큰에서 생성 전 차단 확인. 생성·재읽기 시험에는 일반 Windows 사용자가 필요합니다.");
  const prepared = createWorkRoots(work, id, (source, dest) => {
    const seed = new FileVault(dest, source);
    seed.write("합성-근거.csv", seed.plan("합성-근거.csv"), originalText);
    return new FileVault(source, dest);
  });
  assert.deepEqual(prepared.read("합성-근거.csv"), originalText);
  assert.equal(prepared.inputRoot, join(work, "ai-collab-" + id + "-in"));
  assert.equal(prepared.outputRoot, join(work, "ai-collab-" + id + "-out"));
  verifyAcl(prepared.inputRoot, true);
  verifyAcl(prepared.outputRoot, true);
  verifyAcl(join(prepared.inputRoot, "합성-근거.csv"), false);
  blocked(() => createWorkRoots(work, id, () => assert.fail()), "conflict");
  blocked(() => createWorkRoots(work, "../x", () => assert.fail()));
  assert.equal(Object.isFrozen(files), true);
  const sourceId = files.sourceStamp(basename(original));
  assert.match(sourceId, /^[a-f0-9]{64}$/);
  assert.deepEqual(files.read(basename(original)), originalText);
  assert.equal(sourceId, files.sourceStamp(basename(original)));
  const totalRead = fileReads;
  assert.ok(totalRead > 0);
  injectReparse = true;
  blocked(() => files.read(basename(original)));
  injectReparse = false;
  assert.equal(fileReads, totalRead);
  blocked(() => files.read("누락.csv"));
  blocked(() => files.read("예산 A.csv:다른.csv"));
  blocked(() => files.read("..\\검산 사본2\\보호.md"));
  const stamp = files.plan(report);
  assert.match(stamp, /^[a-f0-9]{64}$/);
  assert.equal(files.inspect(report, stamp), null);
  const afterRestart = new FileVault(input, output);
  assert.equal(afterRestart.plan(report), stamp);
  assert.equal(afterRestart.sourceStamp(basename(original)), sourceId);
  for (const name of [
    expected, "..\\검산 사본2\\보호.md", "\\\\서버\\공유\\시험.md", "\\\\?\\C:\\시험.md", "C:시험.md",
    "검산 A.md:stream.md", "대체.md", "검산 A.hwpx", "NUL.csv", "a/b.csv",
  ]) blocked(() => files.write(name, stamp, copy));
  blocked(() => files.write(report, stamp, Buffer.alloc(0)));
  blocked(() => files.write(report, stamp, Buffer.alloc(fileLimit + 1)));
  assert.deepEqual(readdirSync(output), []);
  checkPinned = true;
  files.write(report, stamp, copy, { name: basename(original), stamp: sourceId });
  checkPinned = false;
  assert.ok(preventedRename);
  assert.ok(preventedSourceEdit);
  assert.deepEqual(readFileSync(expected), copy);
  verifyAcl(expected, false);
  const readsBeforeCollision = fileReads;
  assert.equal(files.exists(report, stamp), true);
  assert.equal(fileReads, readsBeforeCollision);
  assert.deepEqual(afterRestart.inspect(report, stamp), copy);
  blocked(() => files.write(report, stamp, fake), "conflict");
  blocked(() => afterRestart.write(report, afterRestart.plan(report), fake), "conflict");
  assert.deepEqual(readFileSync(expected), copy);

  // 합성 시험용 입력은 원본과 분리하고 선택 이후 동일 바이트의 다른 파일로 교체한다.
  const changed = join(input, "선택.md");
  writeFileSync(changed, copy, { flag: "wx" });
  const before = files.sourceStamp("선택.md");
  child(input, changed);
  renameSync(changed, join(input, "이전.md"));
  writeFileSync(changed, copy, { flag: "wx" });
  const replaced = files.sourceStamp("선택.md");
  assert.notEqual(before, replaced);
  const newStamp = files.plan("변경.md");
  blocked(() => files.write("변경.md", newStamp, copy, { name: "선택.md", stamp: before }));
  assert.equal(files.inspect("변경.md", newStamp), null);
  const large = join(input, "크기.csv");
  writeFileSync(large, Buffer.alloc(fileLimit + 1), { flag: "wx" });
  blocked(() => files.read("크기.csv"));
  blocked(() => files.sourceStamp("크기.csv"));

  // 선택 후 같은 이름에 외부 자료의 하드 링크가 생겨도 읽지 않고 덮어쓰지 않는다.
  const target = "연결.md";
  const tag = files.plan(target);
  for (const folder of [input, output]) {
    const link = join(folder, target);
    linkSync(external, link);
    if (folder === input) {
      blocked(() => files.sourceStamp(target));
      blocked(() => files.read(target));
    } else {
      blocked(() => files.plan(target));
      blocked(() => files.inspect(target, tag));
      blocked(() => files.write(target, tag, copy), "conflict");
    }
    child(folder, link);
    unlinkSync(link);
  }
  const fileLink = join(input, "바로가기.md");
  let fileSymbolicLink = false;
  try {
    symlinkSync(external, fileLink, "file");
    fileSymbolicLink = true;
  } catch (error) {
    if (error.code !== "EPERM") throw error;
  }
  if (fileSymbolicLink) {
    blocked(() => files.read(basename(fileLink)));
    child(input, fileLink);
    unlinkSync(fileLink);
  }

  // 출력 루트가 이름만 같은 새 디렉터리, 정션, 다시 기존 루트로 교체되는 순서를 시험한다.
  const removed = join(work, "검산 사본 보관");
  child(work, output);
  renameSync(output, removed);
  mkdirSync(output);
  blocked(() => files.write(target, tag, copy));
  blocked(() => files.inspect(report, stamp));
  const fresh = new FileVault(input, output);
  assert.notEqual(fresh.sourceStamp(basename(original)), sourceId);
  assert.notEqual(fresh.plan(target), tag);
  blocked(() => fresh.write(target, tag, copy));
  assert.deepEqual(readdirSync(output), []);
  child(work, output);
  renameSync(output, join(work, "검산 사본 신규"));
  symlinkSync(outside, output, "junction");
  blocked(() => files.write(target, tag, copy));
  blocked(() => files.inspect(target, tag));
  blocked(() => new FileVault(input, output));
  blocked(() => new FileVault(output, input));
  blocked(() => createWorkRoots(output, randomUUID(), () => assert.fail()));
  assert.equal(existsSync(join(outside, target)), false);
  // 루트 자체가 아닌 경유 디렉터리의 재분석 지점도 거부한다.
  const alias = join(work, "연결 폴더");
  symlinkSync(work, alias, "junction");
  blocked(() => new FileVault(join(alias, basename(input)), removed));
  child(work, alias);
  assert.equal(realpathSync(alias), work);
  unlinkSync(alias);
  child(work, output);
  assert.equal(realpathSync(output), outside);
  unlinkSync(output);
  child(work, removed);
  renameSync(removed, output);
  assert.deepEqual(files.inspect(report, stamp), copy);
  assert.equal(files.inspect(target, tag), null);
  assert.deepEqual(readdirSync(output), [report]);
  assert.deepEqual(readdirSync(outside), ["보호.md"]);
  assert.deepEqual(readFileSync(external), fake);
  assert.deepEqual(readFileSync(original), originalText);
  assert.equal(sourceId, files.sourceStamp(basename(original)));
  console.log("T05-A PASS · 로컬 Windows 핸들 · 차단", denials, "건 · 정션·하드 링크·동명·부모 교체·크기·재읽기 · 원본·외부 변경 0건");
  console.log("생성 직전 부모 이름 변경 및 원본 쓰기 핸들 차단 · 재분석 속성 대역의 실제 읽기 0건");
  console.log("전용 루트 2개·파일 2개 소유자와 보호된 DACL 확인 · 사용자와 SYSTEM만 허용 · ACL 실패 시 생성 요청 0건");
  console.log("파일 심볼릭 링크 실물 ·", fileSymbolicLink ? "PASS" : "NOT_RUN · Windows 생성 권한 없음");
} finally {
  const current = realpathSync(work);
  assert.equal(current, work);
  assert.equal(dirname(current), temp);
  assert.match(basename(current), /^ai-collab-safe-[0-9a-z]{6}$/i);
  rmSync(current, { recursive: true, maxRetries: 3, retryDelay: 150 });
}
