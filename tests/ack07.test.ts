import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { prepareRecordedTransfer, syntheticTransfer } from "../src/qualification/transfer.ts";

const pair = ["codex-cli", "claude-sdk", 7] as const;
const current = () => syntheticTransfer(...pair);
type Inspect = ReturnType<typeof prepareRecordedTransfer>;
type Report = ReturnType<Inspect>;
const verdict = (r: Report) =>
  [r.status, r.firstStop, r.detail, r.journal, r.cleanup, r.durable, r.sent, r.actual];

function exercise(run: (db: DatabaseSync, inspect: Inspect, proofs: ReturnType<typeof current>) => void,
  setup: (proofs: ReturnType<typeof current>) => void = () => {}) {
  const db = new DatabaseSync(":memory:");
  try {
    const proofs = current();
    setup(proofs);
    const inspect = prepareRecordedTransfer(...pair, db, "create");
    assert.equal(inspect(() => proofs, () => 10).status, "PASS");
    run(db, inspect, proofs);
    assert.equal(db.isTransaction, false);
    assert.equal(db.prepare("PRAGMA query_only").get()?.query_only, 0);
  } finally { db.close(); }
}

function verify(db: DatabaseSync, inspect: Inspect, result: Report, cause: string, detail: string, journal = "PASS") {
  const expected = ["BLOCKED", cause, detail, journal, "PASS", true, 0, "BLOCKED"];
  assert.deepEqual(verdict(result), expected);
  const unexpected = () => { throw new Error("재관측 금지"); };
  assert.deepEqual(verdict(inspect(unexpected, unexpected)), expected);
  for (let i = 0; i < 2; i++) {
    const restored = prepareRecordedTransfer(...pair, db, "restore")(unexpected, unexpected);
    assert.deepEqual(verdict(restored), expected);
  }
  assert.doesNotMatch(JSON.stringify([result, db.prepare("SELECT * FROM transfer_stop_evidence").all()]), /FAKE_SECRET/);
}

function finalWindow(db: DatabaseSync) {
  return db.isTransaction && db.prepare("SELECT seq FROM transfer_plan").get()?.seq === 3;
}

for (const direction of ["toClaude", "toCodex"] as const) {
  for (const party of ["sender", "receiver", "user"] as const) {
    test("BUG-118 | 공유 확정 직전 마지막 관측 중 개별 기한 도달 · " + direction + "." + party, () => {
      exercise((db, inspect, proofs) => {
        let tick = 11, reads = 0;
        const r = inspect(() => {
          if (finalWindow(db) && ++reads === 2) tick = 12;
          return proofs;
        }, () => tick);
        assert.equal(tick, 12);
        verify(db, inspect, r, "revoked", direction + "." + party + ".time");
      }, proofs => { proofs[direction][party].expires = 12; });
    });
  }
}

for (const tickEnd of [10, 12, NaN]) {
  test("BUG-118 | 마지막 공유 관측 중 시각 변경 · " + tickEnd, () => {
    exercise((db, inspect, proofs) => {
      let tick = 11, reads = 0;
      const result = inspect(() => {
        if (finalWindow(db) && ++reads === 2) tick = tickEnd;
        return proofs;
      }, () => tick);
      assert.ok(Object.is(tick, tickEnd));
      if (tickEnd === 12) {
        assert.equal(result.status, "PASS");
        assert.equal(db.prepare("SELECT tick FROM transfer_plan").get()?.tick, 12);
        verify(db, inspect, inspect(current, () => 11), "clock", "clock");
      } else verify(db, inspect, result, "clock", "clock");
    });
  });
}

for (const stage of ["first", "last", "observe"]) {
  test("P2 | 공유 시계와 승인 관측 예외를 구분하고 원시 오류를 제외 · " + stage, () => {
    exercise((db, inspect, proofs) => {
      let hit = false;
      const result = inspect(() => {
        if (stage === "observe") { hit = true; throw new Error("FAKE_SECRET"); }
        return proofs;
      }, () => {
        if (stage === "first" || finalWindow(db)) { hit = true; throw new Error("FAKE_SECRET"); }
        return 11;
      });
      assert.ok(hit);
      if (stage === "observe") verify(db, inspect, result, "revoked", "schema");
      else verify(db, inspect, result, "clock", "clock");
    });
  });
}

for (const cause of ["revoked", "clock", "reentry"]) {
  for (const fallback of [false, true]) {
    test("BUG-122 | 공유 중단 COMMIT 반환 유실 뒤 원인·저장·정리 판정 일치 · " + cause +
        (fallback ? " 보조" : " 본문"), () => {
      exercise((db, inspect, proofs) => {
        if (fallback) db.exec("CREATE TEMP TRIGGER fault BEFORE INSERT ON transfer_events BEGIN SELECT RAISE(ABORT,'FAKE_SECRET'); END");
        const exec = db.exec.bind(db);
        let lost = false;
        db.exec = sql => {
          exec(sql);
          if (sql === "COMMIT" && !lost) {
            lost = true;
            throw new Error("FAKE_SECRET");
          }
        };
        if (cause === "revoked") proofs.toCodex.user.state = "FAKE_SECRET";
        const result = inspect(() => {
          if (cause === "reentry") inspect(current, () => 11);
          return proofs;
        }, () => cause === "clock" ? 9 : 11);
        assert.ok(lost);
        verify(db, inspect, result, cause, cause === "revoked" ? "toCodex.user" : cause, fallback ? "FAIL" : "PASS");
        assert.equal(db.prepare("SELECT count(*) AS n FROM transfer_events").get()?.n, fallback ? 2 : 3);
      });
    });
  }
}

test("BUG-122 | 공유 COMMIT 응답 유실 후 중단 증거가 손상되면 보존 확정 거부", () => {
  exercise((db, inspect, proofs) => {
    const exec = db.exec.bind(db);
    let lost = false;
    db.exec = sql => {
      exec(sql);
      if (sql === "COMMIT" && !lost) {
        lost = true;
        exec("DELETE FROM transfer_stop_evidence");
        throw new Error("FAKE_SECRET");
      }
    };
    proofs.toClaude.receiver.state = "withdrawn";
    const result = inspect(() => proofs, () => 11);
    assert.ok(lost);
    assert.deepEqual(verdict(result), ["BLOCKED", "revoked", "toClaude.receiver", "FAIL", "PASS", false, 0, "BLOCKED"]);
    assert.equal(prepareRecordedTransfer(...pair, db, "restore")(current, () => 11).firstStop, "journal");
  });
});
