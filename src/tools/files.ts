import { createHash } from "node:crypto";
import { createRequire } from "node:module";

export const fileLimit = 1024 * 1024;
type Reason = "blocked" | "conflict" | "uncertain";

export class FileBoundaryError extends Error {
  readonly code: Reason;

  constructor(code: Reason = "blocked") {
    super({
      blocked: "파일 종류와 크기 또는 허용 폴더를 확인하세요.",
      conflict: "같은 이름이 있습니다. 다른 이름으로 다시 승인하세요.",
      uncertain: "새 파일의 기록 결과를 확인할 수 없습니다. 재생성하지 마세요.",
    }[code]);
    this.code = code;
  }
}

function requireSafe(condition: unknown): asserts condition {
  if (!condition) throw new FileBoundaryError();
}

// 경로·사용자 이름·문서 내용이 네이티브 오류와 함께 UI나 원장으로 흐르지 않게 한다.
function guarded<T>(action: () => T): T {
  try {
    return action();
  } catch (error) {
    if (error instanceof FileBoundaryError) throw error;
    throw new FileBoundaryError();
  }
}

function component(part: string) {
  return part.length > 0 && part.length <= 255 && part === part.normalize("NFKC") && part === part.trim() &&
    !part.endsWith(".") && !/[<>:"/\\|?*~\p{C}]/u.test(part) &&
    !/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[0-9]|LPT[0-9]) *(?:\.|$)/i.test(part);
}

// 등록 파일은 루트 바로 아래의 정규화가 모호하지 않은 두 형식으로 한정한다.
export function allowedName(name: unknown): name is string {
  return typeof name === "string" && name.length <= 120 && component(name) &&
    /^[a-zA-Z0-9가-힣_-][a-zA-Z0-9가-힣_ .()-]*\.(?:md|csv)$/i.test(name) && !name.includes("..");
}

function checkedRoot(path: string) {
  requireSafe(typeof path === "string" && /^[a-zA-Z]:\\/.test(path) && path.length < 30000 &&
    path.slice(3).split("\\").every(component));
  return path[0]!.toUpperCase() + path.slice(1);
}

// Win32 경로 문자열을 다시 해석하지 않고, NT 파일 시스템 핸들 아래 한 이름씩 연다.
// import 시에는 네이티브 모듈을 로드하지 않는다. 지원하지 않는 환경에서는 쓰기도 중단한다.
function bindFiles() {
  requireSafe(process.platform === "win32" && process.arch === "x64");
  const k: typeof import("koffi") = createRequire(import.meta.url)("koffi");
  requireSafe(k.version === "3.6.0");
  const win = k.load("kernel32.dll");
  const unicode = k.struct({ Length: "uint16_t", MaximumLength: "uint16_t", Buffer: "str16" });
  const attrs = k.struct({
    Length: "uint32_t", RootDirectory: "uintptr_t", ObjectName: k.pointer(unicode),
    Attributes: "uint32_t", SecurityDescriptor: "void *", SecurityQualityOfService: "void *",
  });
  const open = k.load("ntdll.dll").func("__stdcall", "NtCreateFile", "uint32_t", [
    "void *", "uint32_t", k.pointer(attrs), "void *", "void *",
    "uint32_t", "uint32_t", "uint32_t", "uint32_t", "void *", "uint32_t",
  ]);
  const acl = k.load("advapi32.dll");
  const restricted = acl.func("int __stdcall IsTokenRestricted(intptr_t token)");
  const tokenInfo = acl.func("int __stdcall GetTokenInformation(intptr_t token, int kind, void *data, uint32_t size, void *needed)");
  const initAcl = acl.func("int __stdcall InitializeAcl(void *acl, uint32_t size, uint32_t revision)");
  const allow = acl.func("int __stdcall AddAccessAllowedAceEx(void *acl, uint32_t revision, uint32_t flags, uint32_t mask, uintptr_t sid)");
  const init = acl.func("int __stdcall InitializeSecurityDescriptor(void *sd, uint32_t revision)");
  const owner = acl.func("int __stdcall SetSecurityDescriptorOwner(void *sd, uintptr_t sid, int implicit)");
  const dacl = acl.func("int __stdcall SetSecurityDescriptorDacl(void *sd, int present, void *acl, int implicit)");
  const protect = acl.func("int __stdcall SetSecurityDescriptorControl(void *sd, uint16_t mask, uint16_t value)");
  const pack = acl.func("int __stdcall MakeSelfRelativeSD(void *absolute, void *relative, void *size)");
  // 새 대상의 생성 요청에만 보호된 DACL을 넣는다. 기존 파일·폴더의 권한은 바꾸지 않는다.
  function privateCreate(directory: boolean, create: (descriptor: Buffer) => number) {
    const token = -4; // GetCurrentProcessToken 의사 핸들. OS 접근 검사 외에는 사용하지 않는다.
    // 별도 제한 SID가 필요한 프로세스는 전용 ACL로 재접근할 수 없으므로 만들기 전에 멈춘다.
    requireSafe(!restricted(token));
    const info = Buffer.alloc(96); // TOKEN_USER + SECURITY_MAX_SID_SIZE
    const access = Buffer.alloc(192);
    const absolute = Buffer.alloc(40);
    const descriptor = Buffer.alloc(320);
    const size = Buffer.alloc(4);
    try {
      requireSafe(tokenInfo(token, 1, info, info.length, size));
      const user = info.readBigUInt64LE();
      const system = Buffer.from("010100000000000512000000", "hex"); // S-1-5-18
      const flags = directory ? 3 : 0; // OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE
      requireSafe(user && initAcl(access, access.length, 2) &&
        allow(access, 2, flags, 0x1f01ff, user) && allow(access, 2, flags, 0x1f01ff, k.address(system)));
      requireSafe(init(absolute, 1) && owner(absolute, user, 0) && dacl(absolute, 1, access, 0) &&
        protect(absolute, 0x1000, 0x1000)); // SE_DACL_PROTECTED
      size.writeUInt32LE(descriptor.length);
      requireSafe(pack(absolute, descriptor, size));
      return create(descriptor);
    } finally {
      info.fill(0);
      access.fill(0);
      absolute.fill(0);
      descriptor.fill(0);
    }
  }
  return {
    open, privateCreate, attrSize: k.sizeof(attrs),
    drive: win.func("uint32_t __stdcall QueryDosDeviceW(str16 name, void *path, uint32_t size)"),
    info: win.func("int __stdcall GetFileInformationByHandle(uintptr_t file, void *data)"),
    fileId: win.func("int __stdcall GetFileInformationByHandleEx(uintptr_t file, int kind, void *data, uint32_t size)"),
    volume: win.func("int __stdcall GetVolumeInformationByHandleW(uintptr_t file, void *name, uint32_t len, void *serial, void *maxLength, void *flags, void *system, uint32_t size)"),
    path: win.func("uint32_t __stdcall GetFinalPathNameByHandleW(uintptr_t file, void *path, uint32_t size, uint32_t flags)"),
    read: win.func("int __stdcall ReadFile(uintptr_t file, void *data, uint32_t size, void *count, void *reserved)"),
    write: win.func("int __stdcall WriteFile(uintptr_t file, void *data, uint32_t size, void *count, void *reserved)"),
    flush: win.func("int __stdcall FlushFileBuffers(uintptr_t file)"),
    close: win.func("int __stdcall CloseHandle(uintptr_t file)"),
  };
}

let binding: ReturnType<typeof bindFiles> | undefined;
function native() {
  return binding ??= bindFiles();
}

type Access = "directory" | "new-directory" | "read" | "create";

function openChild(parent: bigint, name: string, access: Access) {
  const api = native();
  const directory = access === "directory" || access === "new-directory";
  const create = access === "create" || access === "new-directory";
  const result = Buffer.alloc(8);
  const io = Buffer.alloc(16);
  const bytes = name.length * 2;
  const attrs = {
    Length: api.attrSize, RootDirectory: parent,
    ObjectName: { Length: bytes, MaximumLength: bytes + 2, Buffer: name },
    Attributes: 0x1040, // OBJ_DONT_REPARSE | OBJ_CASE_INSENSITIVE
    SecurityQualityOfService: null,
  };
  const rights = 0x100080 | (directory ? 0x20 : create ? 2 : 1); // SYNCHRONIZE, READ_ATTRIBUTES, TRAVERSE / DATA
  const options = 0x200020 | (directory ? 1 : 0x40); // OPEN_REPARSE_POINT, SYNCHRONOUS_IO_NONALERT
  // 모든 부모는 삭제 공유 없이 유지한다. 파일은 새로 만들 때 공유 없음, 읽을 때 쓰기·삭제 공유 없음.
  const issue = (security: Buffer | null) => api.open(result, rights, { ...attrs, SecurityDescriptor: security },
    io, null, create ? 0x80 : 0,
    directory ? 3 : create ? 0 : 1, create ? 2 : 1, options, null, 0);
  const status = create ? api.privateCreate(directory, issue) : issue(null);
  if (access === "read" && status === 0xc0000034) return null; // STATUS_OBJECT_NAME_NOT_FOUND
  if (create && status === 0xc0000035) throw new FileBoundaryError("conflict");
  requireSafe(status === 0);
  return result.readBigUInt64LE();
}

function describe(handle: bigint, expected: string, directory: boolean) {
  const api = native();
  const info = Buffer.alloc(52); // BY_HANDLE_FILE_INFORMATION
  requireSafe(api.info(handle, info));
  const attributes = info.readUInt32LE(0);
  requireSafe(!(attributes & (0x400 | 0x1000 | 0x40000 | 0x400000)) && !!(attributes & 0x10) === directory);
  if (!directory) {
    requireSafe(info.readUInt32LE(40) === 1 && info.readUInt32LE(32) === 0 && info.readUInt32LE(36) <= fileLimit);
  }
  const path = Buffer.alloc((expected.length + 6) * 2);
  const length = api.path(handle, path, path.length / 2, 0);
  requireSafe(length && length < path.length / 2 && path.toString("utf16le", 0, length * 2) === "\\\\?\\" + expected);
  // 볼륨 번호·128비트 파일 ID·생성 시각을 함께 대조해 같은 이름으로 바뀐 폴더도 거부한다.
  const key = Buffer.alloc(24); // FILE_ID_INFO
  requireSafe(api.fileId(handle, 18, key, key.length) && key.subarray(8).some(b => b !== 0));
  const identity = [key, info.subarray(4, 12)];
  return {
    id: Buffer.concat(identity).toString("hex"), size: info.readUInt32LE(36),
    written: info.readBigUInt64LE(20),
  };
}

function pinned<T>(root: string, action: (directory: bigint, identity: string) => T) {
  const api = native();
  const volume = Buffer.alloc(8192);
  requireSafe(api.drive(root.slice(0, 2), volume, volume.length / 2));
  const device = volume.toString("utf16le").split("\0")[0]!;
  // 공유 드라이브·SUBST·장치 별칭을 경로 탐색 전에 제외한다.
  requireSafe(/^\\Device\\HarddiskVolume[0-9]+$/.test(device));
  const handles: bigint[] = [];
  const stamp = createHash("sha256").update(root).update(device);
  let parent = 0n;
  let path = root.slice(0, 3);
  try {
    for (const part of [device + "\\", ...root.slice(3).split("\\")]) {
      if (parent) path += (path.endsWith("\\") ? "" : "\\") + part;
      const handle = openChild(parent, part, "directory");
      requireSafe(handle);
      handles.push(handle);
      if (!parent) {
        const flags = Buffer.alloc(4);
        requireSafe(api.volume(handle, null, 0, null, null, flags, null, 0) &&
          (flags.readUInt32LE() & 0x08)); // FILE_PERSISTENT_ACLS
      }
      stamp.update(describe(handle, path, true).id);
      parent = handle;
    }
    return action(parent, stamp.digest("hex"));
  } finally {
    let closed = true;
    for (const handle of handles.reverse()) if (!api.close(handle)) closed = false;
    requireSafe(closed);
  }
}

// 입력·출력 전용 루트 자체도 부모 핸들 아래에서 새로 만들고 합성 자료 등록까지 고정한다.
export function createWorkRoots<T>(base: string, id: string, initialize: (input: string, output: string) => T): T {
  const root = checkedRoot(base);
  requireSafe(typeof id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id));
  return guarded(() => pinned(root, parent => {
    function make(suffix: "in" | "out", then: (path: string) => T): T {
      const name = "ai-collab-" + id + "-" + suffix;
      const path = root + "\\" + name;
      const handle = openChild(parent, name, "new-directory");
      requireSafe(handle);
      try {
        describe(handle, path, true);
        return then(path);
      } finally {
        requireSafe(native().close(handle));
      }
    }
    return make("in", input => make("out", output => initialize(input, output)));
  }));
}

type Source = { data: Buffer; id: string; size: number; written: bigint };

function readOne<T>(parent: bigint, root: string, name: string, consume: (source: Source) => T) {
  const handle = openChild(parent, name, "read");
  if (!handle) return null;
  try {
    const full = root + "\\" + name;
    const { id, size, written } = describe(handle, full, false);
    const data = Buffer.alloc(size);
    const count = Buffer.alloc(4);
    if (size) requireSafe(native().read(handle, data, size, count, null) && count.readUInt32LE() === size);
    const after = describe(handle, full, false);
    requireSafe(after.id === id && after.size === size && after.written === written);
    return consume({ data, id, size, written });
  } finally {
    requireSafe(native().close(handle));
  }
}

function token(identity: string, name: string) {
  requireSafe(allowedName(name));
  return createHash("sha256").update(identity).update(name).digest("hex");
}

export class FileVault {
  readonly inputRoot: string;
  readonly outputRoot: string;
  readonly #input: string;
  readonly #output: string;

  constructor(inputRoot: string, outputRoot: string) {
    this.inputRoot = checkedRoot(inputRoot);
    this.outputRoot = checkedRoot(outputRoot);
    const source = this.inputRoot.toLowerCase() + "\\";
    const destination = this.outputRoot.toLowerCase() + "\\";
    requireSafe(!source.startsWith(destination) && !destination.startsWith(source));
    this.#input = guarded(() => pinned(this.inputRoot, (_, id) => id));
    this.#output = guarded(() => pinned(this.outputRoot, (_, id) => id));
    Object.freeze(this);
  }

  #source<T>(name: string, use: (file: Source) => T) {
    requireSafe(allowedName(name));
    return guarded(() => pinned(this.inputRoot, (dir, id) => {
      requireSafe(id === this.#input);
      const contents = readOne(dir, this.inputRoot, name, use);
      requireSafe(contents !== null);
      return contents;
    }));
  }

  read(name: string): Buffer {
    return this.#source(name, file => file.data);
  }

  sourceStamp(name: string): string {
    return this.#source(name, file => this.#signature(name, file));
  }

  #signature(name: string, { id, size, written, data }: Source) {
    // 등록한 두 루트의 신원을 묶어 미리보기 전의 출력 루트 교체도 거부한다.
    const description = JSON.stringify([this.#input, this.#output, name, id, size, written.toString()]);
    return createHash("sha256").update(description).update(data).digest("hex");
  }

  #target(name: string) {
    requireSafe(allowedName(name));
    return guarded(() => pinned(this.outputRoot, (dir, id) => {
      requireSafe(id === this.#output);
      const handle = openChild(dir, name, "read");
      if (handle) {
        try {
          describe(handle, this.outputRoot + "\\" + name, false);
        } finally {
          requireSafe(native().close(handle));
        }
      }
      return { stamp: token(id, name), exists: !!handle };
    }));
  }

  plan(name: string): string {
    return this.#target(name).stamp;
  }

  exists(name: string, stamp: string): boolean {
    // 동명 충돌은 메타데이터만으로 확인한다. 기존 파일 본문을 읽지 않는다.
    const target = this.#target(name);
    requireSafe(target.stamp === stamp);
    return target.exists;
  }

  inspect(name: string, stamp: string): Buffer | null {
    requireSafe(allowedName(name));
    return guarded(() => pinned(this.outputRoot, (dir, id) => {
      requireSafe(id === this.#output && token(id, name) === stamp);
      return readOne(dir, this.outputRoot, name, file => file.data);
    }));
  }

  write(name: string, stamp: string, bytes: Buffer, source?: { name: string; stamp: string }, beforeCreate?: () => void): void {
    requireSafe(allowedName(name) && Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= fileLimit);
    let created = false;
    const save = () => pinned(this.outputRoot, (dir, id) => {
      requireSafe(id === this.#output && token(id, name) === stamp);
      beforeCreate?.();
      const handle = openChild(dir, name, "create");
      requireSafe(handle);
      created = true;
      try {
        const full = this.outputRoot + "\\" + name;
        const before = describe(handle, full, false);
        requireSafe(before.size === 0);
        const count = Buffer.alloc(4);
        requireSafe(native().write(handle, bytes, bytes.length, count, null) && count.readUInt32LE() === bytes.length);
        requireSafe(native().flush(handle));
        const after = describe(handle, full, false);
        requireSafe(after.id === before.id && after.size === bytes.length);
      } finally {
        requireSafe(native().close(handle));
      }
    });
    try {
      // 실제 결과 저장은 원본도 쓰기·삭제 공유 없이 잡은 채로 진행한다.
      // 아직 입력 파일 자체가 없는 합성 원본 최초 생성만 이 인자를 생략한다.
      if (!source) guarded(save);
      else this.#source(source.name, file => {
        requireSafe(this.#signature(source.name, file) === source.stamp);
        save();
      });
    } catch (error) {
      if (created) throw new FileBoundaryError("uncertain");
      throw error;
    }
  }
}
