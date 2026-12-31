import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evidenceFor } from "../core/collaboration.ts";
import type { Subject } from "../core/room.ts";
import type { Space } from "../storage/copies.ts";
import { createWorkRoots, FileVault } from "./files.ts";

export const digest = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
export const sourceName = "합성-근거.csv";

export function sourceBytes(subject: Subject) {
  const data = evidenceFor(subject);
  if (data.type !== "budget") throw new Error("합성 예산을 선택하세요.");
  const body = ["신청,취소,단가", [data.applicants, data.cancelled, data.unitPrice].join(","), ""];
  return Buffer.from(body.join("\r\n"), "utf8");
}

export type Vault = Pick<FileVault, "read" | "write" | "plan" | "exists" | "inspect" | "sourceStamp" | "inputRoot" | "outputRoot">;
export interface Workspaces {
  create(subject: Subject): Space;
  open(id: string): Vault;
}

// 루트 선택은 메인 전용이다. 앱 데이터와 입력·출력을 분리하고 별칭만 SQLite에 보존한다.
export class TemporaryFiles implements Workspaces {
  readonly #base: string;
  constructor(base = tmpdir()) { this.#base = base; }

  #roots(id: string) {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) ||
        !/^[A-Za-z]:\\/.test(this.#base)) {
      throw new Error("안전한 로컬 임시 폴더가 필요합니다.");
    }
    return { input: join(this.#base, "ai-collab-" + id + "-in"), output: join(this.#base, "ai-collab-" + id + "-out") };
  }

  create(subject: Subject): Space {
    const bytes = sourceBytes(subject);
    const fileId = randomUUID();
    return createWorkRoots(this.#base, fileId, (input, output) => {
      // 새 빈 폴더에 합성 원본 하나만 배타적으로 준비한다. 등록 이후에는 읽기만 제공한다.
      const seed = new FileVault(output, input);
      seed.write(sourceName, seed.plan(sourceName), bytes);
      return { fileId, version: digest(bytes), stamp: this.open(fileId).sourceStamp(sourceName) };
    });
  }

  open(id: string) {
    const { input, output } = this.#roots(id);
    return new FileVault(input, output);
  }
}
