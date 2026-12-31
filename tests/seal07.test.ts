import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync as Unmanaged } from "node:sqlite";
import { DatabaseSync } from "./research-db.ts";
import { ResearchJournal, type Lease } from "../src/qualification/journal.ts";
import { memoryCounts, memoryPort } from "../src/qualification/memory.ts";
import { routes } from "../src/qualification/routes.ts";
import { prepareRecordedTransfer } from "../src/qualification/transfer.ts";
import { prepareRecordedSimulation, prepareSimulation } from "../src/qualification/trial.ts";

const candidates = ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const;
const denied = /연구 시도 원장/;
const success = { response: "PASS", terminal: "PASS", exit: "PASS", cleanup: "PASS",
  verification: "PASS", billing: "PASS" } as const;

for (const channel of candidates) {
  const provider = routes[channel].provider;
  for (const change of ["expired", "backward", "revoked", "nested"]) {
    test("BUG-117 | " + channel + " 최종 확인 행 작성 중 " + change, () => {
      const db = new DatabaseSync(":memory:");
      try {
        const journal = new ResearchJournal(db);
        const issue = journal.issue.bind(journal);
        let handle: Lease | undefined;
        journal.issue = (route, attempt) => {
          const claim = issue(route, attempt);
          return () => handle = claim();
        };
        const port = memoryPort(provider, 1, channel);
        let triggered = 0, rejected = false;
        db.function("finishEdge", () => {
          triggered++;
          if (change === "nested" && handle) {
            try { handle.finish("PASS", success, () => true); } catch { rejected = true; }
          }
          return 0;
        });
        db.exec(`CREATE TEMP TRIGGER edge AFTER INSERT ON research_finalized
          WHEN NEW.outcome='PASS' BEGIN SELECT finishEdge(); END`);
        const r = prepareRecordedSimulation(channel, 1, journal)({ ...port,
          observe: at => triggered && change === "revoked" ? null : port.observe(at),
          now: () => triggered && change === "expired" ? 100 : triggered && change === "backward" ? 9 : port.now(),
        });
        assert.deepEqual([triggered, rejected, db.isTransaction, r.sent], [1, change === "nested", false, 1]);
        const restored = new ResearchJournal(db, "restore");
        const { freeze, proofs } = restored.audit();
        assert.deepEqual([r.status, !!r.result, freeze, proofs.length], ["BLOCKED", false, "IN_FLIGHT", 0]);
        for (const next of candidates) assert.throws(() => restored.issue(next, 2), denied);
      } finally { db.close(); }
    });
  }

  for (const recorded of [true, false]) {
    for (const phase of ["enter", "submit", "settled"] as const) {
      for (const fault of ["expired", "backward"]) {
        test("BUG-118 | " + channel + " 마지막 관측 도중 " + phase + "/" + recorded + "/" + fault, () => {
          const db = new DatabaseSync(":memory:");
          try {
            const base = memoryCounts();
            const port = memoryPort(provider, 1, channel);
            const journal = new ResearchJournal(db);
            const run = recorded ? prepareRecordedSimulation(channel, 1, journal) : prepareSimulation(provider, 1, channel);
            let changed = false, samples = 0;
            const r = run({ ...port, observe(stage) {
              if (stage === phase && (!recorded || db.isTransaction) && ++samples === (recorded ? 3 : 2)) changed = true;
              return port.observe(stage);
            }, now: () => !changed ? port.now() : fault === "expired" ? 100 : 9 });
            const end = memoryCounts();
            assert.ok(changed);
            assert.deepEqual([r.firstStop, r.status, r.result, end.opened - base.opened, end.sent - base.sent],
              [phase, "BLOCKED", null, phase === "enter" ? 0 : 1, phase === "settled" ? 1 : 0]);
            assert.ok(r.reasons.some(reason => reason.field === "clock"));
            if (recorded) assert.notEqual(new ResearchJournal(db, "restore").audit().freeze, null);
          } finally { db.close(); }
        });
      }
    }
  }
}

for (const phase of ["enter", "submit", "settled"]) {
  test("P2 | 시각 조회 예외를 구분하고 예외 본문을 남기지 않음 · " + phase, () => {
    const port = memoryPort("codex");
    let at = "";
    const r = prepareSimulation("codex", 1)({ ...port, observe(stage) {
      at = stage;
      return port.observe(stage);
    }, now() {
      if (at === phase) throw new Error("FAKE_SECRET");
      return port.now();
    } });
    assert.equal(r.status, "BLOCKED");
    assert.equal(r.firstStop, phase);
    assert.ok(r.reasons.some(reason => reason.field === "clock" && reason.state === "unknown"));
    assert.doesNotMatch(JSON.stringify(r), /FAKE_SECRET/);
  });
}

test("P2 | 연결 소유자가 변경한 SQLite 권한을 해제하지 않는다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const journal = new ResearchJournal(db);
    db.setAuthorizer(code => code === 9 ? 1 : 0);
    const result = prepareRecordedSimulation("codex-cli", 1, journal)(memoryPort("codex"));
    assert.throws(() => db.prepare("DELETE FROM research_finalized WHERE 0"), /authorized/);
    assert.deepEqual([result.status, result.created, result.sent], ["BLOCKED", 0, 0]);
  } finally { db.close(); }
});

test("P2 | 외부 SQLite 연결은 설정·원장을 변경하지 않고 단독·공유 모두 거부", () => {
  const db = new Unmanaged(":memory:");
  try {
    db.setAuthorizer(code => code === 9 ? 1 : 0);
    assert.throws(() => new ResearchJournal(db), denied);
    const inspect = prepareRecordedTransfer("codex-cli", "claude-cli", 1, db, "create");
    assert.equal(inspect(() => null, () => 10).firstStop, "journal");
    assert.deepEqual(db.prepare("SELECT name FROM sqlite_schema").all(), []);
    assert.equal(db.prepare("PRAGMA application_id").get()?.application_id, 0);
    db.exec("CREATE TABLE unrelated (id INTEGER)");
    assert.throws(() => db.prepare("DELETE FROM unrelated"), /authorized/);
  } finally { db.close(); }
});

test("BUG-117 | 최종 행을 쓴 뒤 권한을 잃어도 검사 도중 다른 연결로 성공 확정 불가", () => {
  const uri = "file:final-cursor-07?mode=memory&cache=shared";
  const db = new DatabaseSync(uri);
  const peer = new DatabaseSync(uri);
  try {
    assert.equal(db.location(), null);
    const journal = new ResearchJournal(db);
    const reset = db.setAuthorizer.bind(db);
    const port = memoryPort("codex");
    let inserted = false, attempted = false, rejected = false;
    db.function("lateEdge", () => { inserted = true; return 0; });
    db.exec("CREATE TEMP TRIGGER edge AFTER INSERT ON research_finalized BEGIN SELECT lateEdge(); END");
    const r = prepareRecordedSimulation("codex-cli", 1, journal)({ ...port, observe(stage) {
      if (inserted && !attempted && stage === "settled") {
        attempted = true;
        reset(null);
        try { db.exec("COMMIT"); } catch { rejected = db.isTransaction; }
      }
      return port.observe(stage);
    } });
    assert.deepEqual([attempted, rejected, r.status, r.result, db.isTransaction], [true, true, "BLOCKED", null, false]);
    assert.equal(peer.prepare("SELECT COUNT(*) AS n FROM research_finalized").get()?.n, 0);
    assert.throws(() => new ResearchJournal(peer, "restore"), denied);
  } finally { peer.close(); db.close(); }
});

for (const channel of ["claude-cli", "claude-sdk"] as const) {
  test("BUG-121 | " + channel + " 최대 길이의 유효한 분할 응답을 복구", () => {
    const db = new DatabaseSync(":memory:");
    try {
      const length = channel === "claude-sdk" ? 5 : 64;
      const port = memoryPort("claude", 1, channel, {
        events([start], wrap) {
          const list = [start];
          const base = { provider: "claude", attempt: 1, message: 1 };
          while (list.length < length - 4) list.push(wrap({ ...base, type: "delta", seq: list.length + 1, block: 0 }));
          const parts = [{ people: 9 }, { amount: 18_000_000 }, { cancelled: 1 }];
          parts.forEach((answer, block) => {
            list.push(wrap({ ...base, type: "assistant", block, seq: list.length + 1, answer }));
          });
          list.push(wrap({ provider: "claude", attempt: 1, type: "result", seq: length, subtype: "success",
            is_error: false, answer: { people: 9, amount: 18_000_000, cancelled: 1 } }));
          return list;
        },
      });
      const report = prepareRecordedSimulation(channel, 1, new ResearchJournal(db))(port);
      assert.deepEqual([report.status, report.received], ["PASS", length]);
      assert.equal(new ResearchJournal(db, "restore").audit().freeze, null);
    } finally { db.close(); }
  });
}

test("BUG-121 | SDK의 세 블록 완성 뒤 중복 필드 오류도 판정과 원장에 동일하게 남긴다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const port = memoryPort("claude", 1, "claude-sdk", {
      events([start], wrap) {
        const parts = [{ people: 9 }, { cancelled: 1 }, { amount: 18_000_000 }, { people: 9 }];
        return [start, ...parts.map((answer, block) => wrap({
          provider: "claude", attempt: 1, type: "assistant", message: 1, seq: block + 2, block, answer,
        }))];
      },
    });
    const r = prepareRecordedSimulation("claude-sdk", 1, new ResearchJournal(db))(port);
    assert.deepEqual([r.firstStop, r.received, r.response, r.status], ["invalid_answer", 5, "FAIL", "FAIL"]);
    const audit = new ResearchJournal(db, "restore").audit();
    assert.deepEqual([audit.freeze, audit.proofs[0]?.response], ["FAIL", "FAIL"]);
  } finally { db.close(); }
});

for (const channel of candidates) {
  const provider = routes[channel].provider;
  const impossible = provider === "codex" ? 4 : channel === "claude-sdk" ? 6 : 65;
  for (const fault of ["complete", "incomplete", "answer", "error"]) {
    test("BUG-121 | " + channel + " 경로별 수신 단계 모순 · " + fault, () => {
      const db = new DatabaseSync(":memory:");
      try {
        const journal = new ResearchJournal(db);
        const report = prepareRecordedSimulation(channel, 1, journal)(memoryPort(provider, 1, channel, {
          events(items) {
            return fault === "complete" ? items : fault === "error" ? [...items, items[0]] :
              items.slice(0, fault === "incomplete" ? 1 : 2);
          },
        }));
        const expected = fault === "complete" ? "PASS" : fault === "error" ? "FAIL" : "BLOCKED";
        assert.equal(report.status, expected);
        assert.equal(journal.inspect().at(-1)?.outcome, expected);
        const row = db.prepare("SELECT verdict FROM research_events WHERE outcome=?").get(expected);
        const proof = JSON.parse(String(row?.verdict));
        proof.phase.received = fault === "error" ? 2 : fault === "complete" ? impossible :
          channel === "claude-cli" ? 1 : impossible - 1;
        if (fault === "incomplete" && channel === "claude-cli") proof.phase.received = 65;
        assert.equal(db.prepare("UPDATE research_proofs SET phase=?").run(JSON.stringify(proof.phase)).changes, 1);
        assert.equal(db.prepare("UPDATE research_events SET verdict=? WHERE outcome=?")
          .run(JSON.stringify(proof), expected).changes, 1);
        assert.throws(() => new ResearchJournal(db, "restore"), denied);
      } finally { db.close(); }
    });
  }
}
