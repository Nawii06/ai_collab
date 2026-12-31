import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  copyAgreed, copyGrant, sameTask, toolRef, validTarget,
  type CopyPreview, type CopyState, type ToolInputs, type ToolRef, type ToolView,
} from "../core/tools.ts";
import type { Snapshot } from "../core/room.ts";
import type { SqliteStore } from "../storage/sqlite.ts";
import { copyFingerprint, copyLifetime, type CopyLedger, type Ticket } from "../storage/copies.ts";
import { VirtualTools } from "../tools/connectors.ts";
import { allowedName, FileBoundaryError, fileLimit } from "../tools/files.ts";
import { renderCopy } from "../tools/formats.ts";
import { digest, sourceBytes, sourceName, TemporaryFiles, type Workspaces } from "../tools/workspace.ts";

type CopyWindow = { ticket: Ticket; deadline: number; lastMono: number; lastWall: number };

function expired(window: CopyWindow, lastAt: number) {
  const { ticket, deadline } = window;
  const wall = Date.now();
  const mono = performance.now();
  if (!Number.isSafeInteger(wall) || !Number.isSafeInteger(lastAt) || lastAt < ticket.expires - copyLifetime ||
      wall >= ticket.expires || wall < lastAt || wall < window.lastWall ||
      !Number.isFinite(mono) || mono < window.lastMono || mono >= deadline) return true;
  window.lastMono = mono;
  window.lastWall = wall;
  return false;
}
const failed = () => new Error("현재 검토 결과와 권한, 등록된 합성 자료를 확인하세요.");
function requireValid(ok: unknown): asserts ok { if (!ok) throw failed(); }

type Owner = { ref: ToolRef; agreed: boolean; event: string; grantId: string | undefined };
function current(snapshot: Snapshot): Owner {
  const work = snapshot.current ?? snapshot.handoff;
  requireValid(work && !snapshot.storageError && !snapshot.executionBlocked);
  const ref = toolRef(work);
  requireValid(ref.projectId === snapshot.projectId && work.attempts.every(a =>
    !["reserved", "uncertain"].includes(a.status)));
  const event = work.events.at(-1)?.eventId;
  requireValid(event);
  return { ref, agreed: copyAgreed(work), event, grantId: copyGrant(work) };
}

function preview(t: Ticket, target: string, text: string): CopyPreview {
  const { id, format, name, bytes, expires, fingerprint } = t;
  return { id, format, name, bytes, expires, fingerprint, state: "pending", target, text };
}

const messages: Partial<Record<CopyState, string>> = {
  saved: "새 사본 1개를 저장하고 길이와 내용을 확인했습니다.",
  conflict: "동일한 이름이 있습니다. 사본 번호를 변경한 뒤 새로 승인하세요.",
  expired: "확인 기한이 지났습니다. 다시 미리보기를 요청하세요.",
  cancelled: "이번 사본 요청을 취소했습니다.",
  declined: "이번 사본 저장을 거절했습니다.",
  blocked: "자료나 대상이 변경되어 저장을 차단했습니다.",
  uncertain: "저장 결과 미확정 · 다시 쓰지 말고 대상을 대조하세요.",
  failed: "저장에 실패했습니다. 기존 검토 결과는 유지됩니다.",
};

export class ToolDesk {
  readonly #store: SqliteStore;
  readonly #ledger: CopyLedger;
  readonly #snapshot: () => Snapshot;
  readonly #files: Workspaces;
  readonly #virtual: VirtualTools;
  #pending: CopyWindow & { view: CopyPreview; event: string; offeredAt: number } | undefined;
  #owner: string | undefined;

  constructor(store: SqliteStore, snapshot: () => Snapshot, files: Workspaces = new TemporaryFiles(),
    virtual = new VirtualTools()) {
    this.#store = store;
    this.#ledger = store.copies;
    this.#snapshot = snapshot;
    this.#files = files;
    this.#virtual = virtual;
    this.#recover();
  }

  // 재시작은 별도 읽기 대조만 한다. 의도만 있고 쓰기 시작 전이면 실행하지 않는다.
  #recover() {
    for (const { ticket, state, lastAt } of this.#ledger.records()) {
      if (state === "pending") this.#ledger.move(ticket, state, "expired");
      else if (state === "intent") this.#ledger.move(ticket, state, "failed");
      else if (state === "writing") {
        if (Date.now() < lastAt) continue; // 시각이 복구되기 전에는 결과를 확정하지 않는다.
        let matched = false;
        try { this.#readVerified(ticket); matched = true; } catch { /* 없거나 부분 기록이면 미확정 */ }
        this.#ledger.move(ticket, state, matched ? "matched" : "uncertain");
      }
    }
  }

  #readVerified(t: Ticket) {
    const space = this.#ledger.space(t.taskId);
    requireValid(space?.fileId === t.fileId && space.version === t.version &&
      (t.subject === "budget" || t.subject === "budgetB") && validTarget(t.subject, t.format, t.name));
    const vault = this.#files.open(t.fileId);
    this.#ledger.verifyTarget(t, join(vault.outputRoot, t.name));
    const data = vault.inspect(t.name, t.stamp);
    requireValid(data && data.length <= fileLimit && data.length === t.bytes && digest(data) === t.contentHash &&
      data.equals(Buffer.from(renderCopy(t.subject, t.format, t.mode, t.agreed))));
    return data.toString("utf8");
  }

  #end(state: "expired" | "blocked" | "cancelled" | "declined" | "conflict") {
    const pending = this.#pending;
    this.#pending = undefined;
    if (pending) this.#ledger.move(pending.ticket, "pending", state);
  }

  reset() {
    this.#virtual.clear();
    this.#owner = undefined;
    // 메모리 승인은 먼저 지운다. 디스크 오류가 있어도 작업 전환을 방해하지 않는다.
    try { this.#end("cancelled"); } catch { /* 남은 pending은 재시작 시 만료 */ }
  }

  #authorize(input: ToolRef) {
    const owner = current(this.#snapshot());
    const ref = owner.ref;
    requireValid(sameTask(input, ref) && this.#store.selected() === ref.projectId);
    const persisted = ref.mode === "mock" ? this.#store.latest(ref.projectId) : this.#store.latestManual(ref.projectId);
    requireValid(persisted && isDeepStrictEqual(toolRef(persisted), ref) && copyAgreed(persisted) === owner.agreed &&
      persisted.events.at(-1)?.eventId === owner.event && copyGrant(persisted) === owner.grantId);
    if (this.#owner !== owner.event) {
      this.reset();
      this.#owner = owner.event;
    }
    return owner;
  }

  #view(ref: ToolRef, message?: string, content?: string): ToolView {
    const space = this.#ledger.space(ref.taskId);
    let files: ToolView["files"];
    if (space) {
      try {
        const vault = this.#files.open(space.fileId);
        files = { fileId: space.fileId, version: space.version,
          input: join(vault.inputRoot, sourceName), output: vault.outputRoot };
      } catch { message ??= "등록된 임시 폴더를 확인할 수 없습니다. 재생성하지 않습니다."; }
    }
    const copies = this.#ledger.records(ref.taskId).map(({ ticket: t, state, consumed }) =>
      ({ id: t.id, name: t.name, bytes: t.bytes, format: t.format, state, consumed }));
    return { copies, connectors: this.#virtual.list(), ...(files && { files }),
      ...(this.#pending && { pending: { ...this.#pending.view } }), ...(message && { message }), ...(content && { content }) };
  }

  #input(ref: ToolRef, fileId: string) {
    const space = this.#ledger.space(ref.taskId);
    requireValid(space && fileId === space.fileId);
    const vault = this.#files.open(fileId);
    requireValid(vault.sourceStamp(sourceName) === space.stamp);
    const data = vault.read(sourceName);
    requireValid(data.length <= fileLimit && vault.sourceStamp(sourceName) === space.stamp &&
      data.equals(sourceBytes(ref.subject)) && digest(data) === space.version);
    return { space, data, vault };
  }

  #offer(owner: Owner, input: ToolInputs["previewCopy"]) {
    this.#end("cancelled");
    const { ref, event, agreed, grantId } = owner;
    const { name, format, fileId } = input;
    requireValid((ref.subject === "budget" || ref.subject === "budgetB") &&
      allowedName(name) && validTarget(ref.subject, format, name));
    const { space, vault } = this.#input(ref, fileId);
    const stamp = vault.plan(name);
    const body = renderCopy(ref.subject, format, ref.mode, agreed);
    const bytes = Buffer.byteLength(body);
    requireValid(bytes > 0 && bytes <= fileLimit);
    const id = randomUUID();
    const target = join(vault.outputRoot, name);
    const lastMono = performance.now();
    const deadline = lastMono + copyLifetime;
    requireValid(Number.isFinite(lastMono) && lastMono >= 0 && deadline <= Number.MAX_SAFE_INTEGER);
    const fixed = { ...ref, id, name, format, fileId, version: space.version, stamp, agreed,
      contentHash: digest(body), bytes, expires: Date.now() + copyLifetime, eventId: event, targetHash: digest(target),
      ...(grantId && { grantId }) };
    const ticket = { ...fixed, fingerprint: copyFingerprint(fixed, space.stamp) };
    const offeredAt = this.#ledger.offer(ticket);
    this.#pending = { ticket, view: preview(ticket, target, body), event, deadline, offeredAt, lastMono, lastWall: offeredAt };
    if (this.#ledger.records(ref.taskId).some(r => r.ticket.name === name &&
      ["uncertain", "writing", "intent"].includes(r.state))) {
      this.#end("blocked");
      return this.#view(ref, "이 이름에 미확정 기록이 있습니다. 자동으로 재생성하지 않습니다.");
    }
    try {
      if (vault.exists(name, stamp)) {
        this.#end("conflict");
        return this.#view(ref, messages.conflict);
      }
    } catch {
      this.#end("blocked");
      return this.#view(ref, messages.blocked);
    }
    return this.#view(ref);
  }

  #decide(owner: Owner, input: ToolInputs["decideCopy"]) {
    const { ref, agreed, event } = owner;
    const pending = this.#pending;
    requireValid(pending && pending.ticket.id === input.id);
    const { ticket: t } = pending;
    const finish = (state: "expired" | "blocked" | "cancelled" | "declined") => {
      this.#end(state);
      return this.#view(ref, messages[state]);
    };
    if (!sameTask(t, ref) || event !== pending.event || t.fingerprint !== input.fingerprint) return finish("blocked");
    if (input.choice === "decline") return finish("declined");
    if (input.choice === "cancel") return finish("cancelled");
    requireValid(input.choice === "save" && (ref.subject === "budget" || ref.subject === "budgetB"));
    const body = Buffer.from(renderCopy(ref.subject, t.format, ref.mode, agreed));
    let vault, sourceStamp;
    try {
      const checked = this.#input(ref, t.fileId);
      vault = checked.vault;
      sourceStamp = checked.space.stamp;
      requireValid(vault.plan(t.name) === t.stamp && digest(body) === t.contentHash && body.length === t.bytes &&
        body.length <= fileLimit && t.eventId === event && t.agreed === agreed);
      this.#ledger.verifyTarget(t, join(vault.outputRoot, t.name));
    } catch { return finish("blocked"); }

    if (expired(pending, pending.offeredAt)) return finish("expired");
    this.#pending = undefined;
    const intentAt = this.#ledger.move(t, "pending", "intent");
    if (intentAt < pending.lastWall || expired(pending, intentAt)) {
      this.#ledger.move(t, "intent", "failed");
      return this.#view(ref, messages.expired);
    }
    const writingAt = this.#ledger.move(t, "intent", "writing");
    if (!Number.isSafeInteger(writingAt) || writingAt < pending.lastWall) {
      this.#ledger.move(t, "writing", "failed");
      return this.#view(ref, messages.expired);
    }
    const state = this.#ledger.withWriting(t, join(vault.outputRoot, t.name), pending.offeredAt, intentAt, writingAt,
      (): CopyState => {
        const latest = this.#authorize(ref);
        requireValid(latest.event === event && latest.grantId === owner.grantId && latest.agreed === agreed);
        if (expired(pending, writingAt)) return "failed";
        let refused = false;
        try {
          vault.write(t.name, t.stamp, body, { name: sourceName, stamp: sourceStamp }, () => {
            // 원본 읽기와 상위 폴더 고정도 승인 유효기간을 소비한다.
            refused = true;
            const final = this.#authorize(ref);
            requireValid(final.event === event && final.grantId === owner.grantId && final.agreed === agreed &&
              !expired(pending, writingAt));
            refused = false;
          });
          return "saved";
        } catch (e) {
          if (refused) return "failed";
          return e instanceof FileBoundaryError && e.code === "conflict" ? "conflict" : "uncertain";
        }
      });
    let result = state;
    if (state === "saved") {
      try { this.#readVerified(t); } catch { result = "uncertain"; }
    }
    this.#ledger.move(t, "writing", result);
    return this.#view(ref, messages[result === "failed" ? "expired" : result]);
  }

  // 메인에서 검증한 도구별 요청만 처리한다. 경로나 임의 본문은 입력받지 않는다.
  execute<K extends keyof ToolInputs>(operation: K, input: ToolInputs[K]): ToolView {
    const owner = this.#authorize(input);
    const { ref } = owner;
    if (this.#pending && expired(this.#pending, this.#pending.offeredAt)) {
      this.#end("expired");
      if (operation === "decideCopy") return this.#view(ref, messages.expired);
    }
    try {
      switch (operation) {
        case "status": return this.#view(ref);
        case "prepareFiles": {
          requireValid(ref.subject === "budget" || ref.subject === "budgetB");
          if (!this.#ledger.space(ref.taskId)) this.#ledger.register(ref, this.#files.create(ref.subject));
          return this.#view(ref, "입력과 출력을 서로 다른 임시 폴더에 준비했습니다.");
        }
        case "readSource": {
          const { data } = this.#input(ref, (input as ToolInputs["readSource"]).fileId);
          return this.#view(ref, "등록된 합성 원본과 일치합니다.", data.toString("utf8"));
        }
        case "previewCopy": return this.#offer(owner, input as ToolInputs["previewCopy"]);
        case "decideCopy": return this.#decide(owner, input as ToolInputs["decideCopy"]);
        case "readCopy": {
          const item = this.#ledger.records(ref.taskId).find(r => r.ticket.id === (input as ToolInputs["readCopy"]).id);
          requireValid(item && (item.state === "saved" || item.state === "matched"));
          return this.#view(ref, "저장한 사본과 일치합니다.", this.#readVerified(item.ticket));
        }
        case "setConnector": {
          const { service, permission } = input as ToolInputs["setConnector"];
          this.#virtual.configure(service, permission);
          return this.#view(ref, "선택한 서비스의 모의 권한만 변경했습니다.");
        }
        case "runConnector": {
          const { service, action } = input as ToolInputs["runConnector"];
          return this.#view(ref, "가상 자료만 사용했습니다.", this.#virtual.run(service, action));
        }
        default: throw failed();
      }
    } catch {
      if (operation === "previewCopy" || operation === "decideCopy" || operation === "readSource") this.#end("blocked");
      return this.#view(ref, operation === "runConnector" || operation === "setConnector"
        ? "서비스별 모의 권한과 가상 자료를 확인하세요." : "자료 또는 승인 검증에 실패했습니다. 기존 결과를 대조하세요.");
    }
  }
}
