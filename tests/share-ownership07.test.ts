import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { prepareRecordedTransfer, syntheticTransfer } from "../src/qualification/transfer.ts";

const pair = ["codex-app-server", "claude-sdk", 4] as const;
const current = () => syntheticTransfer(...pair);
const create = (db: DatabaseSync) => prepareRecordedTransfer(...pair, db, "create");
const restore = (db: DatabaseSync) => prepareRecordedTransfer(...pair, db, "restore")(current, () => 13);

function exercise(callback: (db: DatabaseSync, inspect: ReturnType<typeof create>) => void) {
  const db = new DatabaseSync(":memory:");
  try {
    const inspect = create(db);
    assert.equal(inspect(current, () => 10).status, "PASS");
    callback(db, inspect);
    assert.equal(db.isTransaction, false);
    assert.equal(db.prepare("PRAGMA query_only").get()?.query_only, 0);
  } finally { db.close(); }
}

for (const action of ["COMMIT", "ROLLBACK", "RELEASE pending_share", "PRAGMA query_only=OFF", "PREPARED", "RESET_AUTHORIZER"]) {
  test("BUG-111 | 공유 확정 중 동일 연결 거래 제어를 가로채고 외부 검사도 동결 · " + action, () => {
    exercise((db, inspect) => {
      const prepared = db.prepare("COMMIT");
      let attempted = false, entered = false;
      const report = inspect(() => {
        if (!attempted && db.isTransaction && db.prepare("SELECT seq FROM transfer_plan").get()?.seq === 3) {
          attempted = true;
          try {
            if (action === "PREPARED") prepared.run();
            else if (action === "RESET_AUTHORIZER") db.setAuthorizer(null);
            else db.exec(action);
            entered = true;
          } catch { /* 관측자가 거절을 감춰도 성공으로 확정하지 않는다. */ }
        }
        return current();
      }, () => 11);
      assert.deepEqual([attempted, entered, report.status, report.sent], [true, false, "BLOCKED", 0]);
      assert.equal(db.prepare("SELECT seq FROM transfer_plan").get()?.seq, 2);
      const recovered = restore(db);
      assert.deepEqual([recovered.status, recovered.firstStop, recovered.journal], ["BLOCKED", "journal", "FAIL"]);
    });
  });
}

for (const outcome of ["missing", "lost-ack"]) {
  test("BUG-111 | 공유 승인 커밋 미수행과 응답 유실은 재개 없이 동결 · " + outcome, () => {
    exercise((db, inspect) => {
      let interrupted = false;
      const raw = db.exec.bind(db);
      db.exec = sql => {
        if (sql !== "COMMIT" || interrupted) return raw(sql);
        interrupted = true;
        if (outcome === "missing") return;
        raw(sql);
        throw new Error("FAKE_SECRET");
      };
      const result = inspect(current, () => 11);
      assert.ok(interrupted);
      assert.deepEqual([result.status, result.firstStop, result.journal, result.durable, result.sent],
        ["BLOCKED", "journal", "FAIL", true, 0]);
      assert.equal(db.prepare("SELECT seq FROM transfer_plan").get()?.seq, outcome === "missing" ? 2 : 3);
      const recovered = restore(db);
      assert.deepEqual([recovered.firstStop, recovered.journal, recovered.durable], ["journal", "FAIL", true]);
    });
  });
}

test("BUG-112 | 시각 조회 도중 같은 승인 객체가 정상 값으로 뒤바뀌어도 먼저 본 철회를 보존", () => {
  exercise((db, inspect) => {
    const evidence = current();
    evidence.toClaude.user.state = "withdrawn";
    const report = inspect(() => evidence, () => {
      evidence.toClaude.user.state = "pass";
      return 11;
    });
    assert.deepEqual([report.status, report.firstStop, report.detail], ["BLOCKED", "revoked", "toClaude.user"]);
    assert.equal(restore(db).firstStop, "revoked");
  });
});

for (const direction of ["toClaude", "toCodex"] as const) {
  for (const party of ["sender", "receiver", "user"] as const) {
    test("BUG-112 | 마지막 시각 조회 중 새 스냅숏에서 철회 · " + direction + "." + party, () => {
      exercise((db, inspect) => {
        let source = current(), changed = false;
        const report = inspect(() => source, () => {
          if (!changed && db.isTransaction && db.prepare("SELECT seq FROM transfer_plan").get()?.seq === 3) {
            changed = true;
            source = current();
            source[direction][party].state = "FAKE_SECRET";
          }
          return 11;
        });
        assert.ok(changed);
        assert.deepEqual([report.status, report.firstStop, report.detail, report.sent, report.durable],
          ["BLOCKED", "revoked", direction + "." + party, 0, true]);
        assert.equal(db.prepare("SELECT state FROM transfer_plan").get()?.state, "revoked");
        assert.doesNotMatch(JSON.stringify(report), /FAKE_SECRET/);
        assert.equal(restore(db).detail, report.detail);
      });
    });
  }
}

for (const action of ["BEGIN IMMEDIATE", "PRAGMA query_only=ON", "PRAGMA query_only=OFF"]) {
  for (const timing of ["before", "after"]) {
    test("BUG-116 | 공유 검사 거래 시작·설정 전환 경계에서 예외 발생 · " + action + " " + timing, () => {
      exercise((db, inspect) => {
        let thrown = false;
        const exec = db.exec.bind(db);
        db.exec = sql => {
          if (sql !== action || thrown) return exec(sql);
          thrown = true;
          if (timing === "after") exec(sql);
          throw new Error("FAKE_SECRET");
        };
        const result = inspect(current, () => 11);
        assert.ok(thrown);
        assert.equal(db.isTransaction, false);
        assert.equal(db.prepare("PRAGMA query_only").get()?.query_only, 0);
        assert.deepEqual([result.status, result.journal, result.cleanup, result.durable, result.sent],
          ["BLOCKED", "FAIL", action.endsWith("OFF") ? "FAIL" : "PASS", true, 0]);
        const recovered = restore(db);
        assert.deepEqual([recovered.firstStop, recovered.cleanup, recovered.durable], ["journal", result.cleanup, true]);
        assert.doesNotMatch(JSON.stringify(result), /FAKE_SECRET/);
      });
    });
  }
}

for (const row of ["clock", "revoked", "restart", "reentry", "detail", "fallback"]) {
  test("P2 | 공유 동결 최초 원인과 세부 항목·정리 결과 변조 거절 · " + row, () => {
    exercise((db, inspect) => {
      if (row === "fallback") db.exec("CREATE TEMP TRIGGER failed BEFORE INSERT ON transfer_events BEGIN SELECT RAISE(IGNORE); END");
      const source = current();
      if (row === "revoked" || row === "detail" || row === "fallback") source.toCodex.user.state = "revoked";
      const denied = row === "restart" ? restore(db) : inspect(() => {
        if (row === "reentry") inspect(current, () => 11);
        return source;
      }, () => row === "clock" ? 9 : 11);
      assert.equal(denied.status, "BLOCKED");
      const mutation = row === "fallback" ? "cleanup='FAIL'" :
        row === "revoked" ? "detail='clock'" : "detail='toClaude.receiver'";
      db.exec("UPDATE transfer_stop SET " + mutation);
      const result = restore(db);
      assert.deepEqual([result.status, result.firstStop, result.durable, result.sent], ["BLOCKED", "journal", false, 0]);
    });
  });
}
