import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { prepareRecordedTransfer, syntheticTransfer } from "../src/qualification/transfer.ts";

const pair = ["codex-cli", "claude-cli", 1] as const;
const proofs = () => syntheticTransfer(...pair);
function recorded(...args: Parameters<typeof prepareRecordedTransfer>) {
  const check = prepareRecordedTransfer(...args);
  return (evidence: unknown, now: number) => check(() => evidence, () => now);
}
const create = (db: DatabaseSync) => recorded(...pair, db, "create");
const restore = (db: DatabaseSync) => recorded(...pair, db, "restore");

function frozen(report: ReturnType<ReturnType<typeof create>>, field: string) {
  assert.deepEqual([report.status, report.actual, report.sent, report.reasons[0]?.field],
    ["BLOCKED", "BLOCKED", 0, field]);
  assert.doesNotMatch(JSON.stringify(report), /FAKE_SECRET/);
}

for (const direction of ["toClaude", "toCodex"] as const) {
  for (const party of ["sender", "receiver", "user"] as const) {
    test(`BUG-098 | ${direction}.${party} 철회·기한 변경 시 두 방향 동결 및 재시작 후 재사용 거절`, () => {
      for (const action of ["withdraw", "extend", "expired"] as const) {
        const db = new DatabaseSync(":memory:");
        try {
          const evidence = proofs();
          const selected = evidence[direction][party];
          selected.expires = 15;
          const check = create(db);
          assert.equal(check(evidence, 10).status, "PASS");
          const windows = Object.values(evidence).flatMap(set =>
            Object.values(set).map(({ issued, expires }) => ({ issued, expires })));
          assert.equal(db.prepare("SELECT windows FROM transfer_plan").get()?.windows, JSON.stringify(windows));
          if (action === "withdraw") selected.state = "FAKE_SECRET";
          if (action === "extend") selected.expires = 16;
          frozen(check(evidence, action === "expired" ? 15 : 11),
            direction + "." + party + (action === "withdraw" ? "" : ".time"));
          frozen(check(proofs(), 16), "revoked");
          frozen(restore(db)(proofs(), 17), "revoked");
          frozen(create(db)(proofs(), 18), "journal");
          assert.doesNotMatch(JSON.stringify(db.prepare("SELECT * FROM transfer_events").all()), /FAKE_SECRET/);
        } finally { db.close(); }
      }
    });
  }
}

test("BUG-098 | 시각 역전·오류는 마지막 정상 시각과 함께 남고 재시작 후에도 복구 불가", () => {
  for (const now of [9, -1, NaN, Infinity, 10.5]) {
    const db = new DatabaseSync(":memory:");
    try {
      const check = create(db);
      assert.equal(check(proofs(), 10).status, "PASS");
      frozen(check(proofs(), now), "clock");
      frozen(check(proofs(), 12), "clock");
      frozen(restore(db)(proofs(), 13), "clock");
      assert.equal(db.prepare("SELECT tick FROM transfer_plan").get()?.tick, 10);
    } finally { db.close(); }
  }
});

test("BUG-098 | 네 경로 조합에서 재시작하면 정상 이력도 새 승인 필요, 이전 연결 무효화", () => {
  for (const sender of ["codex-cli", "codex-app-server"] as const) {
    for (const receiver of ["claude-cli", "claude-sdk"] as const) {
      const uri = "file:transfer-98?mode=memory&cache=shared";
      const first = new DatabaseSync(uri);
      const other = new DatabaseSync(uri);
      try {
        assert.equal(first.location(), null);
        const evidence = syntheticTransfer(sender, receiver, 1);
        const check = recorded(sender, receiver, 1, first, "create");
        for (const tick of [1, 1, 10]) assert.equal(check(evidence, tick).status, "PASS");
        frozen(recorded(sender, receiver, 2, other, "restore")(evidence, 11), "journal");
        frozen(recorded(sender, receiver, 1, other, "restore")(evidence, 11), "restart");
        frozen(check(evidence, 12), "journal");
        frozen(recorded(sender, receiver, 1, first, "restore")(evidence, 13), "restart");
      } finally { first.close(); other.close(); }
    }
  }
});

test("BUG-098 | 재진입으로 판정 중 철회해도 원장과 재시작 거절 일치", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const check = create(db);
    const observed = new Proxy(proofs(), {
      getPrototypeOf(target) {
        frozen(check(null, 10), "reentry");
        return Reflect.getPrototypeOf(target);
      },
    });
    frozen(check(observed, 10), "revoked");
    frozen(restore(db)(proofs(), 11), "reentry");
  } finally { db.close(); }
});

test("BUG-098 | 보조 계획·첫 사건·마지막 사건 소실 또는 변형은 기존 연결과 복원 양쪽 차단", () => {
  for (const sql of [
    "DELETE FROM transfer_plan",
    "DELETE FROM transfer_events WHERE seq=1",
    "DELETE FROM transfer_events WHERE seq=2",
    "UPDATE transfer_plan SET tick=2",
    "UPDATE transfer_events SET scope='FAKE_SECRET' WHERE seq=1",
    "UPDATE transfer_events SET state='clock' WHERE seq=2",
  ]) {
    const db = new DatabaseSync(":memory:");
    try {
      const check = create(db);
      assert.equal(check(proofs(), 10).status, "PASS");
      db.exec(sql);
      frozen(check(proofs(), 11), "journal");
      frozen(restore(db)(proofs(), 12), "journal");
    } finally { db.close(); }
  }
});

test("BUG-098 | 철회 기록 실패·무시·동시 변경은 원자적 취소 후 원래 승인 동결", () => {
  for (const body of [
    "SELECT RAISE(IGNORE)", "SELECT RAISE(ABORT,'FAKE_SECRET')",
    "DELETE FROM transfer_plan", "DELETE FROM transfer_events WHERE seq=1",
  ]) {
    const db = new DatabaseSync(":memory:");
    try {
      const check = create(db);
      assert.equal(check(proofs(), 10).status, "PASS");
      db.exec(`CREATE TRIGGER fail BEFORE INSERT ON transfer_events BEGIN ${body}; END`);
      const initial = check(null, 11);
      frozen(initial, "schema");
      assert.deepEqual([initial.firstStop, initial.journal, initial.cleanup], ["revoked", "FAIL", "PASS"]);
      assert.ok(initial.reasons.some(reason => reason.field === "journal"));
      assert.equal(db.isTransaction, false);
      assert.equal(db.prepare("SELECT seq FROM transfer_plan").get()?.seq, 2);
      db.exec("DROP TRIGGER fail");
      frozen(check(proofs(), 12), "revoked");
      const recovered = restore(db)(proofs(), 13);
      frozen(recovered, "revoked");
      assert.deepEqual([recovered.firstStop, recovered.journal, recovered.cleanup], ["revoked", "FAIL", "PASS"]);
    } finally { db.close(); }
  }
});

test("BUG-098 | SIWC·미등록 동작·원장 누락·기존 DB·호출자 트랜잭션 침범 거부", () => {
  const db = new DatabaseSync(":memory:");
  try {
    frozen(recorded("siwc", "claude-cli", 1, db, "create")(proofs(), 10), "pair");
    frozen(recorded(...pair, db, "other" as never)(proofs(), 10), "journal");
    frozen(restore(db)(proofs(), 10), "journal");
    db.exec("BEGIN");
    frozen(create(db)(proofs(), 10), "journal");
    assert.equal(db.isTransaction, true);
    db.exec("ROLLBACK");
    assert.deepEqual(db.prepare("SELECT name FROM sqlite_schema").all(), []);
    db.exec("CREATE TABLE unrelated (v INTEGER)");
    frozen(create(db)(proofs(), 10), "journal");
    assert.equal(db.prepare("SELECT name FROM sqlite_schema").get()?.name, "unrelated");
    db.exec("DROP TABLE unrelated");
    frozen(create(db)(proofs(), 10), "journal");
  } finally { db.close(); }
});
