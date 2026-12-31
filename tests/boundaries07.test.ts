import assert from "node:assert/strict";
import { DatabaseSync } from "./research-db.ts";
import { test } from "node:test";
import { packet, sampleEvents } from "../src/qualification/protocol.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { memoryPort } from "../src/qualification/memory.ts";
import { routes } from "../src/qualification/routes.ts";
import { prepareRecordedSimulation, prepareSimulation, type Checkpoint } from "../src/qualification/trial.ts";

const candidates = ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const;

test("BUG-096 | 발급 후 전면 쓰기 실패에도 재시작한 원장은 과거 승인을 사용할 수 없다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const run = prepareRecordedSimulation("codex-cli", 1, new ResearchJournal(db));
    db.exec("PRAGMA query_only=ON");
    const r = run(memoryPort("codex"));
    assert.deepEqual([r.status, r.created, r.firstStop], ["BLOCKED", 0, "journal"]);
    db.exec("PRAGMA query_only=OFF");
    const recovered = new ResearchJournal(db, "restore");
    const again = prepareRecordedSimulation("codex-cli", 1, recovered)(memoryPort("codex"));
    assert.deepEqual([again.status, again.created, again.firstStop], ["BLOCKED", 0, "journal"]);
    for (const next of candidates) assert.throws(() => recovered.claim(next, 2));
  } finally { db.close(); }
});

test("BUG-096 | 승인 발급 실패 뒤 DB가 정상화돼도 기존 실행 함수에서 자동으로 발급하지 않는다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const journal = new ResearchJournal(db);
    db.exec("PRAGMA query_only=ON");
    const denied = prepareRecordedSimulation("claude-cli", 1, journal);
    db.exec("PRAGMA query_only=OFF");
    const r = denied(memoryPort("claude"));
    assert.deepEqual([r.status, r.created, r.firstStop], ["BLOCKED", 0, "journal"]);
  } finally { db.close(); }
});

for (const fault of ["ticket", "reading", "stale", "charge", "unchanged"]) {
  test("BUG-093 | 최종 관측의 단계·일련번호·시각과 누적 차감 독립 대조 · " + fault, () => {
    let saved: unknown;
    const port = memoryPort("claude", 1, undefined, { includedDelta: fault === "unchanged" ? 0 : 1, measure(stage, row) {
      if (stage === "immediate") saved = row.ticket;
      if (fault === "unchanged") return row;
      if (stage !== "final") return row;
      if (fault === "reading") return { ...row, reading: 2 };
      if (fault === "ticket") return { ...row, ticket: saved };
      if (fault === "stale") return { ...row, at: 11 };
      return { ...row, ticket: saved, at: 10, purchase: 1 };
    } });
    const r = prepareSimulation("claude", 1)(port);
    assert.equal(r.verification, "PASS");
    assert.equal(r.status, fault === "charge" ? "FAIL" : fault === "unchanged" ? "PASS" : "BLOCKED");
    assert.equal(r.usage?.included, fault === "unchanged" ? 0 : null);
    if (fault === "charge") assert.deepEqual(r.usage?.violations, ["purchase"]);
  });
}

for (const channel of candidates) {
  const provider = routes[channel].provider;
  test("BUG-097 | " + channel + " 같은 경로·승인 번호라도 이전 실행 응답은 거부", () => {
    let old: unknown[] = [];
    const previous = memoryPort(provider, 1, channel, { events(replies) { old = [...replies]; return replies; } });
    assert.equal(prepareSimulation(provider, 1, channel)(previous).status, "PASS");
    const port = memoryPort(provider, 1, channel, { events(replies) {
      return old.map(event => ({ ...event as object, binding: (replies[0] as { binding: unknown }).binding }));
    } });
    const report = prepareSimulation(provider, 1, channel)(port);
    assert.deepEqual([report.sent, report.verification, report.result], [1, "NOT_RUN", null]);
  });
  test("BUG-093 | " + channel + " 사전 측정값 복사로 사후 정산 불가", () => {
    let old: unknown;
    const port = memoryPort(provider, 1, channel, { measure(stage, row) {
      if (stage === "before") { old = row; return row; }
      return { ...old as object };
    } });
    const report = prepareSimulation(provider, 1, channel)(port);
    assert.deepEqual([report.sent, report.billing, report.result], [1, "BLOCKED", null]);
  });
  const peer = candidates.find(c => c !== channel && routes[c].provider === provider)!;
  test("BUG-097 | " + channel + " 타 경로 사건의 실행 표식만 바꾼 경우도 거부", () => {
    const other = memoryPort(provider, 1, peer);
    const port = memoryPort(provider, 1, channel, { events(replies) {
      const { request, binding } = replies[0] as { request: symbol; binding: unknown };
      return sampleEvents(provider, 1, { people: 9, amount: 18_000_000, cancelled: 1 })
        .map(row => ({ ...packet(other.binding, request, row), binding }));
    } });
    const report = prepareSimulation(provider, 1, channel)(port);
    assert.deepEqual([report.sent, report.received, report.firstStop, report.result], [1, 1, "invalid_event", null]);
  });
  for (const swap of ["runner", "events"]) {
    test("BUG-097 | " + channel + " 같은 공급사 다른 경로 " + swap + " 혼입 거부", () => {
      let wrongOpens = 0;
      const other = memoryPort(provider, 1, peer, { onOpen() { wrongOpens++; } });
      const port = memoryPort(provider, 1, channel, {
        events(replies) {
          const { request } = replies[0] as { request: symbol };
          return sampleEvents(provider, 1, { people: 9, amount: 18_000_000, cancelled: 1 })
            .map(row => packet(other.binding, request, row));
        },
      });
      const report = prepareSimulation(provider, 1, channel)(swap === "runner" ? { ...port, open: other.open } : port);
      assert.equal(wrongOpens, 0);
      assert.deepEqual([report.sent, report.result], [swap === "runner" ? 0 : 1, null]);
      assert.notEqual(report.status, "PASS");
    });
  }
}

test("BUG-097 | 증거에 묶인 실행 규격도 네 경로별로 독립", () => {
  const protocols = candidates.map(channel => memoryPort(routes[channel].provider, 1, channel).target.protocol);
  assert.equal(new Set(protocols).size, 4);
});

for (const change of ["expired", "clock", "revoked"]) {
  test("BUG-094 | PASS 확정 직전 상태 변경 시 COMMIT 거부 및 재시작 동결 · " + change, () => {
    const db = new DatabaseSync(":memory:");
    try {
      const journal = new ResearchJournal(db);
      const port = memoryPort("claude", 1, "claude-sdk");
      let final = false;
      db.function("alterScope", () => { final = true; return 0; });
      db.exec("CREATE TEMP TRIGGER edge AFTER UPDATE ON research_attempts WHEN NEW.outcome='PASS' BEGIN SELECT alterScope(); END");
      const report = prepareRecordedSimulation("claude-sdk", 1, journal)({ ...port,
        observe: at => final && change === "revoked" ? null : port.observe(at),
        now: () => final && change !== "revoked" ? (change === "expired" ? 100 : 9) : port.now(),
      });
      assert.ok(final);
      assert.deepEqual([report.status, report.firstStop, report.result], ["BLOCKED", "settled", null]);
      const restored = new ResearchJournal(db, "restore");
      assert.equal(restored.inspect().at(-1)?.outcome, "IN_FLIGHT");
      for (const next of candidates) assert.throws(() => restored.claim(next, 2));
    } finally { db.close(); }
  });
}

for (const phase of ["enter", "submit", "settled"] as const) {
  for (const tick of [9, 100]) {
    test("BUG-094 | 원장 최종 대조 중 " + phase + (tick === 9 ? " 시계 역전" : " 만료"), () => {
      const db = new DatabaseSync(":memory:");
      try {
        const journal = new ResearchJournal(db);
        const port = memoryPort("codex");
        let current: Checkpoint = "prepare";
        let changed = false;
        const guard = journal.assertReserved.bind(journal);
        journal.assertReserved = (route, attempt) => {
          guard(route, attempt);
          if (current === phase) changed = true;
        };
        const r = prepareRecordedSimulation("codex-cli", 1, journal)({ ...port,
          observe(at) { current = at; return port.observe(at); },
          now: () => changed ? tick : port.now(),
        });
        assert.deepEqual([r.created, r.sent, r.status, r.result],
          [phase === "enter" ? 0 : 1, phase === "settled" ? 1 : 0, "BLOCKED", null]);
        assert.notEqual(new ResearchJournal(db).inspect().at(-1)?.outcome, "PASS");
      } finally { db.close(); }
    });
  }
}

for (const stage of ["enter", "submit"]) {
  test("BUG-094 | " + stage + " 실제 진입까지 두 번째 연결의 쓰기 차단", () => {
    const key = "file:final-" + stage + "?mode=memory&cache=shared";
    const db = new DatabaseSync(key);
    const second = new DatabaseSync(key);
    try {
      assert.equal(db.location(), null);
      let locked = false;
      function race() {
        try { second.exec("DELETE FROM research_attempts"); }
        catch (e) { locked = e instanceof Error && /locked|busy/i.test(e.message); }
      }
      const port = memoryPort("codex", 1, undefined, {
        onOpen() { if (stage === "enter") race(); },
        *events(replies) { if (stage === "submit") race(); yield* replies; },
      });
      const r = prepareRecordedSimulation("codex-cli", 1, new ResearchJournal(db))(port);
      assert.deepEqual([locked, r.status, r.sent], [true, "PASS", 1]);
    } finally { second.close(); db.close(); }
  });
}
