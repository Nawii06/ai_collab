import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { prepareRecordedTransfer, syntheticTransfer } from "../src/qualification/transfer.ts";

const pair = ["codex-app-server", "claude-sdk", 3] as const;
const proofs = () => syntheticTransfer(...pair);
const create = (db: DatabaseSync) => prepareRecordedTransfer(...pair, db, "create");
type Check = ReturnType<typeof create>;
type Result = ReturnType<Check>;
function recover(db: DatabaseSync) {
  return prepareRecordedTransfer(...pair, db, "restore")(proofs, () => 20);
}

function frozen(r: Result, cause: string, storage = "PASS", cleanup = "PASS") {
  assert.deepEqual([r.status, r.actual, r.sent, r.firstStop, r.journal, r.cleanup, r.durable],
    ["BLOCKED", "BLOCKED", 0, cause, storage, cleanup, true]);
  assert.doesNotMatch(JSON.stringify(r), /FAKE_SECRET/);
}

function exercise(callback: (db: DatabaseSync, check: Check) => void) {
  const db = new DatabaseSync(":memory:");
  try {
    const check = create(db);
    const initial = check(proofs, () => 10);
    assert.deepEqual([initial.status, initial.firstStop, initial.sent, initial.actual], ["PASS", null, 0, "BLOCKED"]);
    callback(db, check);
    assert.equal(db.isTransaction, false);
    assert.equal(db.prepare("PRAGMA query_only").get()?.query_only, 0);
  } finally { db.close(); }
}

for (const phase of ["잠금 획득", "승인 기록"]) {
  for (const fault of ["expired", "clock", "revoked", "reentry"]) {
    test("BUG-106 | " + phase + " 직후 " + fault + " 발생 시 정상 확정 철회 및 재시작 동결", () => {
      exercise((db, check) => {
        let tick = 11, changed = false;
        let evidence = proofs();
        function change() {
          if (!changed) {
            changed = true;
            if (fault === "expired") tick = 100;
            if (fault === "clock") tick = 9;
            if (fault === "revoked") {
              evidence = proofs();
              evidence.toClaude.receiver.state = "FAKE_SECRET";
            }
            if (fault === "reentry") {
              const nested = check(proofs, () => 11);
              assert.deepEqual([nested.firstStop, nested.sent, nested.status], ["reentry", 0, "BLOCKED"]);
            }
          }
          return 0;
        }
        if (phase === "잠금 획득") {
          const exec = db.exec.bind(db);
          db.exec = sql => {
            exec(sql);
            if (sql === "BEGIN IMMEDIATE") change();
          };
        } else {
          db.function("change", change);
          db.exec("CREATE TEMP TRIGGER edge AFTER UPDATE ON transfer_plan BEGIN SELECT change(); END");
        }
        const cause = fault === "expired" ? "revoked" : fault;
        const result = check(() => evidence, () => tick);
        assert.ok(changed);
        frozen(result, cause);
        if (fault === "expired") assert.equal(result.detail, "toClaude.sender.time");
        if (fault === "revoked") assert.equal(result.detail, "toClaude.receiver");
        const saved = db.prepare("SELECT state FROM transfer_events ORDER BY seq").all();
        assert.deepEqual(saved.map(r => r.state), ["active", "active", fault === "clock" ? "clock" : "revoked"]);
        assert.doesNotMatch(JSON.stringify(db.prepare("SELECT * FROM transfer_stop").all()), /FAKE_SECRET/);
        frozen(check(proofs, () => 20), cause);
        frozen(recover(db), cause);
      });
    });
  }
}

test("BUG-106 | 허용 기한 내 최종 관측 시각만 전진하면 그 시각으로 한 번만 확정", () => {
  exercise((db, check) => {
    let tick = 11;
    db.function("advance", () => { tick = 12; return 0; });
    db.exec("CREATE TEMP TRIGGER edge AFTER UPDATE ON transfer_plan BEGIN SELECT advance(); END");
    const result = check(proofs, () => tick);
    assert.deepEqual([result.status, result.sent], ["PASS", 0]);
    const saved = db.prepare("SELECT tick FROM transfer_events ORDER BY seq").all();
    assert.deepEqual(saved.map(r => r.tick), [0, 10, 12]);
    frozen(check(proofs, () => 11), "clock");
    frozen(recover(db), "clock");
  });
});

test("BUG-106 | 시각이 계속 바뀌면 무제한 반복 없이 중지하고 시간 위험을 보존", () => {
  exercise((db, check) => {
    let tick = 10;
    frozen(check(proofs, () => ++tick), "clock");
    assert.ok(tick < 20);
    frozen(recover(db), "clock");
  });
});

test("BUG-106 | 시각·증거 재조회 없이 고정값만 제공한 기록형 호출을 거부", () => {
  exercise((db, check) => {
    frozen(Reflect.apply(check, null, [proofs(), 11]), "revoked");
    frozen(recover(db), "revoked");
  });
});

test("BUG-106 | 최종 확인 함수가 같은 연결로 계획을 변경하지 못하도록 차단", () => {
  exercise((db, check) => {
    let locked = 0, blocked = 0;
    const result = check(() => {
      if (db.isTransaction && ++locked === 2) {
        try { db.exec("DELETE FROM transfer_plan"); } catch { blocked++; }
      }
      return proofs();
    }, () => 11);
    assert.deepEqual([blocked, result.status, result.sent], [1, "PASS", 0]);
    assert.equal(db.prepare("SELECT seq FROM transfer_plan").get()?.seq, 3);
    frozen(recover(db), "restart");
  });
});

for (const cause of ["revoked", "clock"]) {
  for (const failure of ["INSERT", "COMMIT", "ROLLBACK"]) {
    test("BUG-107 | " + cause + " 원인과 " + failure + " 오류를 분리하고 재시작 후에도 보존", () => {
      exercise((db, check) => {
        if (failure === "COMMIT") {
          db.exec(`PRAGMA foreign_keys = ON;
            CREATE TABLE source(id INTEGER PRIMARY KEY);
            CREATE TABLE delayed(ref INTEGER REFERENCES source(id) DEFERRABLE INITIALLY DEFERRED);
            CREATE TEMP TRIGGER fault AFTER INSERT ON transfer_events BEGIN INSERT INTO delayed VALUES (1); END`);
        } else {
          db.exec("CREATE TEMP TRIGGER fault BEFORE INSERT ON transfer_events BEGIN SELECT RAISE(ABORT,'FAKE_SECRET'); END");
        }
        if (failure === "ROLLBACK") {
          const exec = db.exec.bind(db);
          db.exec = sql => {
            exec(sql);
            if (sql === "ROLLBACK") throw new Error("FAKE_SECRET");
          };
        }
        const source = proofs();
        if (cause === "revoked") source.toCodex.user.state = "FAKE_SECRET";
        const result = check(() => source, () => cause === "clock" ? 9 : 11);
        const cleanup = failure === "ROLLBACK" ? "FAIL" : "PASS";
        frozen(result, cause, "FAIL", cleanup);
        assert.equal(db.isTransaction, false);
        assert.equal(db.prepare("SELECT seq FROM transfer_plan").get()?.seq, 2);
        assert.deepEqual(result.reasons.filter(r => ["journal", "cleanup"].includes(r.field)).map(r => r.field),
          failure === "ROLLBACK" ? ["journal", "cleanup"] : ["journal"]);
        db.exec("DROP TRIGGER fault");
        frozen(check(proofs, () => 25), cause, "FAIL", cleanup);
        for (let i = 0; i < 2; i++) {
          const restored = recover(db);
          frozen(restored, cause, "FAIL", cleanup);
          assert.equal(restored.detail, cause === "clock" ? "clock" : "toCodex.user");
        }
        assert.doesNotMatch(JSON.stringify(db.prepare("SELECT * FROM transfer_stop").all()), /FAKE_SECRET/);
      });
    });
  }
}

test("BUG-107 | 재진입 신호와 원장 예외 중복 시 재진입을 최초 중단 원인으로 복구", () => {
  exercise((db, check) => {
    db.function("interrupt", () => { check(proofs, () => 11); return 0; });
    db.exec("CREATE TEMP TRIGGER edge BEFORE INSERT ON transfer_events BEGIN SELECT interrupt(); SELECT RAISE(ABORT,'FAKE_SECRET'); END");
    frozen(check(proofs, () => 11), "reentry", "FAIL");
    db.exec("DROP TRIGGER edge");
    frozen(recover(db), "reentry", "FAIL");
  });
});

test("BUG-107 | 일시적인 롤백 진입 실패도 원인과 별도로 남기고 보유한 트랜잭션만 정리", () => {
  exercise((db, check) => {
    db.exec("CREATE TEMP TRIGGER fault BEFORE INSERT ON transfer_events BEGIN SELECT RAISE(ABORT,'FAKE_SECRET'); END");
    const exec = db.exec.bind(db);
    let rollbacks = 0, reads = 0;
    db.exec = sql => {
      if (sql === "ROLLBACK" && ++rollbacks === 1) throw new Error("FAKE_SECRET");
      exec(sql);
    };
    frozen(check(() => { reads++; return null; }, () => 11), "revoked", "FAIL", "FAIL");
    assert.deepEqual([db.isTransaction, rollbacks, reads], [false, 2, 1]);
    db.exec("DROP TRIGGER fault");
    frozen(recover(db), "revoked", "FAIL", "FAIL");
  });
});

test("BUG-107 | 별도 동결 행 유실 뒤 이전 승인 재활성화 거부", () => {
  exercise((db, check) => {
    db.exec("CREATE TEMP TRIGGER fail BEFORE INSERT ON transfer_events BEGIN SELECT RAISE(IGNORE); END");
    frozen(check(() => null, () => 11), "revoked", "FAIL");
    db.exec("DROP TRIGGER fail; DELETE FROM transfer_stop");
    const restored = recover(db);
    assert.deepEqual([restored.status, restored.firstStop, restored.durable], ["BLOCKED", "journal", false]);
  });
});

test("BUG-107 | 전체 쓰기 거부 중인 원인 저장은 미확인으로 표시하고 복원 중 이전 승인 폐기", () => {
  exercise((db, check) => {
    db.exec("PRAGMA query_only=ON");
    const initial = check(() => null, () => 11);
    assert.deepEqual([initial.status, initial.firstStop, initial.journal, initial.durable], ["BLOCKED", "revoked", "FAIL", false]);
    db.exec("PRAGMA query_only=OFF");
    assert.equal(check(proofs, () => 12).status, "BLOCKED");
    frozen(recover(db), "restart");
  });
});
