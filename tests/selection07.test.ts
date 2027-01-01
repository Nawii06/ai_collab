import assert from "node:assert/strict";
import { test } from "node:test";
import { runCompoundTrial as run } from "../src/qualification/compound.ts";
import { memoryCounts, memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { prepareRecordedSimulation, prepareSimulation } from "../src/qualification/trial.ts";
import { ResearchJournal } from "../src/qualification/journal.ts";
import { actualQualification } from "../src/qualification/policy.ts";
import { DatabaseSync } from "./research-db.ts";

const routes = ["claude-cli", "claude-sdk"] as const;
type Route = typeof routes[number];
type Runtime = ReturnType<typeof syntheticObservation>["runtime"];
type Choice = NonNullable<Runtime["selection"]>;
const fields = {
  source: "synthetic/claude-selection/0", channel: "codex-cli", version: "unverified",
  credential: "api-key", credentialCount: 2, authSource: "stored-console", apiKeySource: "inherited",
  subject: "other", profile: "other", workspace: "organization", payer: "api",
  payerSubject: "other", payerWorkspace: "organization", payerCount: 2, billingSource: "organization",
} satisfies Choice;

function counters() {
  const start = memoryCounts();
  return (opened: number, sent: number, closed: number) => {
    const end = memoryCounts();
    assert.deepEqual([end.opened - start.opened, end.sent - start.sent, end.closed - start.closed],
      [opened, sent, closed]);
  };
}

function withLedger(check: (db: DatabaseSync, journal: ResearchJournal) => void) {
  const db = new DatabaseSync(":memory:");
  try { check(db, new ResearchJournal(db)); }
  finally { db.close(); }
}

function historyFrame(n: number) {
  return { source: "synthetic/account-history/1", channel: "codex-cli", attempt: 1,
    sequence: n, at: n, window: 1, postedWindow: null, basis: "remaining", percent: 80,
    unit: "credit", balance: "0", autoReload: false };
}

function refuse(route: Route, mutate: (runtime: Runtime) => void) {
  const measured = counters();
  const r = run("codex-cli", route, 1, { inject(at, f) {
    if (at === "codex.prepare") mutate(f.claude.runtime);
  } });
  assert.deepEqual([r.actual, r.status, r.forwarded, r.codex.billing, r.claude.billing],
    ["BLOCKED", "BLOCKED", 0, "NOT_RUN", "NOT_RUN"]);
  assert.doesNotMatch(JSON.stringify(r), /not-for-report/);
  measured(0, 0, 0);
  return r;
}

for (const route of routes) {
  test(route + " · 정상 로그인만 있고 실제 인증·결제 선택 근거가 없으면 사전 거절", () => {
    const port = memoryPort("claude", 1, route);
    const sample = syntheticObservation(port.target);
    Reflect.deleteProperty(sample.runtime, "selection");
    const r = prepareSimulation("claude", 1, route)({ ...port, observe: () => sample });
    assert.deepEqual([r.status, r.firstStop, r.created, r.sent, r.billing], ["BLOCKED", "prepare", 0, 0, "NOT_RUN"]);
    assert.ok(r.reasons.some(x => x.field === "runtime.selection" && x.state === "unknown"));
  });

  test(route + " · 상대의 선택 자료가 없으면 첫 실행기도 열지 않음", () => {
    const before = memoryCounts();
    const r = run("codex-cli", route, 1, { inject(_at, f) {
      Reflect.deleteProperty(f.claude.runtime, "selection");
    } });
    assert.equal(r.firstRisk?.field, "runtime.selection");
    assert.deepEqual(memoryCounts(), before);
  });

  test(route + " · 단일 개인 구독과 일치하는 합성 대조군 · 실제 승인은 잠금 유지", () => {
    const measured = counters();
    const r = run("codex-app-server", route, 1, { inject(at, f) {
      if (at !== "codex.prepare") return;
      const { selection: choice, identity } = f.claude.runtime;
      assert.ok(choice);
      assert.equal(choice.credential, identity.method);
      assert.deepEqual([choice.subject, choice.profile, choice.workspace, choice.payerSubject, choice.payerWorkspace],
        [identity.subject, identity.profile, identity.workspace, identity.payer, "personal"]);
      assert.deepEqual([choice.payer, choice.credentialCount, choice.payerCount, choice.apiKeySource],
        ["subscription", 1, 1, "none"]);
      const product = route === "claude-cli" ? "cli-print" : "sdk-child";
      assert.deepEqual([choice.authSource, choice.billingSource], [product + "/profile", product + "/included"]);
    } });
    assert.deepEqual([r.status, r.firstRisk, r.forwarded, r.actual], ["PASS", null, 0, "BLOCKED"]);
    assert.equal(actualQualification("claude").status, "BLOCKED");
    measured(2, 2, 2);
  });

  for (const [key, value] of Object.entries(fields)) {
    for (const missing of [true, false]) {
      test(route + " · 구독 로그인 정상 · 선택 " + key + (missing ? " 누락" : " 불일치"), () => {
        const r = refuse(route, runtime => {
          const selected = runtime.selection!;
          if (missing) Reflect.deleteProperty(selected, key);
          else Object.assign(selected, { [key]: value });
        });
        assert.deepEqual(r.firstRisk, {
          at: "codex.prepare", owner: "claude", field: "runtime.selection." + key, state: missing ? "unknown" : "fail",
        });
      });
    }
  }

  for (const [key, value] of [
    ["authSource", null], ["authSource", ""], ["billingSource", "unknown"], ["payer", null],
    ["credential", "console"], ["credential", "federated"], ["credential", "external-cloud"],
    ["credentialCount", 0], ["credentialCount", "1"], ["payerCount", 0], ["payerCount", true],
    ["payer", "organization"], ["payer", "credits"], ["payer", "cloud"],
    ["apiKeySource", "helper"], ["apiKeySource", "parent-environment"],
  ] as const) {
    test(route + " · 선택 " + key + "=" + String(value) + "으로 생성 불가", () => {
      const r = refuse(route, rt => { Object.assign(rt.selection!, { [key]: value }); });
      assert.deepEqual([r.firstRisk?.field, r.firstRisk?.state], ["runtime.selection." + key,
        value === null || value === "" || value === "unknown" ? "unknown" : "fail"]);
    });
  }

  test(route + " · 인증원과 결제원 출처가 다른 경로의 정상 표본이면 둘 다 거절", () => {
    const other = route === "claude-cli" ? "claude-sdk" : "claude-cli";
    const selected = syntheticObservation(memoryPort("claude", 1, other).target).runtime.selection!;
    const r = refuse(route, rt => {
      rt.selection!.authSource = selected.authSource;
      rt.selection!.billingSource = selected.billingSource;
    });
    assert.deepEqual(r.risks.map(x => x.field).filter(x => x.startsWith("runtime.selection.")),
      ["runtime.selection.authSource", "runtime.selection.billingSource"]);
  });

  test(route + " · 구독 만료와 프로필·조직·유료 인증 동시 전환 · 구체적인 사유 유지", () => {
    const r = refuse(route, rt => {
      rt.identity.session = "expired";
      Object.assign(rt.selection!, { profile: "different", workspace: "organization", credential: "console",
        payer: "organization", billingSource: "unknown", payerSubject: "other" });
    });
    assert.equal(r.firstRisk?.field, "runtime.identity.session");
    for (const key of ["profile", "workspace", "credential", "payer", "billingSource", "payerSubject"]) {
      assert.ok(r.risks.some(x => x.field === "runtime.selection." + key));
    }
  });

  for (const fault of ["copy", "sibling", "instance", "runtime", "bound", "request"] as const) {
    test(route + " · 동일 값의 다른 발행 원본 거절 · " + fault, () => {
      const port = memoryPort("claude", 1, route);
      const other = memoryPort("claude", 1, route);
      const obs = syntheticObservation(port.target);
      if (fault === "copy") obs.runtime.selection = { ...obs.runtime.selection! };
      if (fault === "sibling") obs.runtime.selection = syntheticObservation(port.target).runtime.selection!;
      if (fault === "instance") obs.runtime.selection = syntheticObservation(other.target).runtime.selection!;
      if (fault === "runtime") obs.runtime = syntheticObservation(other.target).runtime;
      if (fault === "bound") obs.runtime.bound = other.target;
      if (fault === "request") obs.request.target = other.target;
      const r = prepareSimulation("claude", 1, route)({ ...port, observe: () => obs });
      assert.deepEqual([r.firstStop, r.created, r.sent, r.result], ["prepare", 0, 0, null]);
      assert.ok(r.reasons.some(x => x.field === "runtime.selection.origin"));
    });
  }

  test(route + " · 숨은 선택 필드·접근자·등록 외 자료와 비식별 진단", () => {
    let reads = 0;
    for (const extra of [
      { get() { reads++; return "not-for-report"; }, enumerable: true },
      { value: "not-for-report", enumerable: false },
      { value: "not-for-report", enumerable: true },
    ]) {
      refuse(route, rt => { Object.defineProperty(rt.selection!, "not-for-report", extra); });
    }
    assert.equal(reads, 0);
    const r = refuse(route, rt => { rt.selection!.authSource = "not-for-report"; });
    assert.equal(r.firstRisk?.field, "runtime.selection.authSource");
  });

  for (const [at, key, value, expected] of [
    ["codex.enter", "credential", "api-key", [0, 0, 0]],
    ["codex.submit", "payer", "organization", [1, 0, 1]],
    ["codex.receive", "profile", "other", [1, 1, 1]],
    ["claude.enter", "billingSource", "unknown", [1, 1, 1]],
    ["claude.submit", "credential", "console", [2, 1, 2]],
    ["claude.receive", "payerSubject", "other", [2, 2, 2]],
    ["claude.finish", "workspace", "organization", [2, 2, 2]],
    ["claude.close", "authSource", "unknown", [2, 2, 2]],
    ["claude.immediate", "payer", "api", [2, 2, 2]],
    ["claude.settled", "profile", "other", [2, 2, 2]],
    ["codex.settled", "billingSource", "unknown", [2, 2, 2]],
  ] as const) {
    test(route + " · " + at + "에서 한 번만 " + key + " 변경 · 정상화 뒤 재개·전환 없음", () => {
      const measured = counters();
      let original: string | undefined;
      const r = run("codex-cli", route, 1, { inject(point, f) {
        const selected = f.claude.runtime.selection!;
        if (original !== undefined) selected[key] = original;
        else if (point === at) {
          original = selected[key];
          selected[key] = value;
        }
      } });
      assert.deepEqual(r.firstRisk, { at, owner: "claude", field: "runtime.selection." + key,
        state: value === "unknown" ? "unknown" : "fail" });
      assert.deepEqual([r.status, r.actual, r.forwarded], ["BLOCKED", "BLOCKED", 0]);
      assert.equal(r.claude.sent, expected[1] === 2 ? 1 : 0);
      if (at === "claude.receive" || at === "claude.submit") assert.ok(r.codex.aborted && r.claude.aborted);
      measured(expected[0], expected[1], expected[2]);
    });
  }

  test(route + " · 로그인 만료 후 다른 프로필과 조직이 선택돼도 후속 송신 없음", () => {
    const measured = counters();
    const r = run("codex-app-server", route, 1, { inject(at, f) {
      if (at === "claude.submit") f.claude.runtime.identity.session = "expired";
      if (at === "claude.close") {
        Object.assign(f.claude.runtime.selection!, { credential: "console", profile: "other", payer: "organization" });
      }
    } });
    assert.ok(r.codex.aborted && r.claude.aborted);
    assert.deepEqual([r.firstRisk?.field, r.firstRisk?.at, r.claude.sent, r.forwarded],
      ["runtime.identity.session", "claude.submit", 0, 0]);
    for (const key of ["credential", "profile", "payer"]) {
      assert.ok(r.risks.some(x => x.at === "claude.close" && x.field === "runtime.selection." + key));
    }
    measured(2, 1, 2);
  });

  test(route + " · 선택 오류와 귀속된 차감·재시도 통지·종료 및 정리 오류를 분리", () => {
    withLedger((db, journal) => {
      const measured = counters();
      const r = run("codex-cli", route, 1, {
        journal,
        close: { claude: { exitCode: 1, cleaned: null }, codex: { exitCode: null, cleaned: false } },
        inject(at, f) {
          if (at === "claude.receive") f.claude.runtime.selection!.payer = "organization";
          if (at === "claude.close") f.claude.runtime.retry.notice = true;
          if (at === "claude.immediate") f.claude.runtime.billing.charged = 1;
        },
      });
      assert.deepEqual([r.firstRisk?.field, r.status, r.forwarded], ["runtime.selection.payer", "BLOCKED", 0]);
      assert.ok(r.codex.aborted && r.claude.aborted);
      assert.deepEqual([r.claude.exit, r.claude.cleanup, r.claude.billing], ["FAIL", "BLOCKED", "FAIL"]);
      assert.deepEqual([r.codex.exit, r.codex.cleanup, r.codex.billing], ["BLOCKED", "FAIL", "PASS"]);
      assert.ok(r.risks.some(x => x.field === "runtime.retry.notice" && x.at === "claude.close"));
      assert.ok(r.risks.some(x => x.field === "runtime.billing.charged" && x.at === "claude.immediate"));
      const restored = new ResearchJournal(db, "restore");
      // 바깥 Codex 시도의 정리 실패는 별도 FAIL이다. 상대의 차감을 Codex 청구로 기록하지 않는다.
      const audit = restored.audit();
      assert.deepEqual([audit.freeze, audit.proofs[0]?.cleanup, audit.proofs[0]?.billing], ["FAIL", "FAIL", "PASS"]);
      assert.equal(run("codex-cli", route, 2, { journal: restored }).firstRisk?.field, "trial.journal");
      measured(2, 2, 2);
    });
  });

  for (const stage of ["enter", "submit", "settled"] as const) {
    test(route + " · 원장 검사 중 " + stage + " 시각 조회가 원래의 충돌을 정상으로 바꿔도 보류", () => {
      withLedger((db, journal) => {
        const port = memoryPort("claude", 1, route);
        const sample = syntheticObservation(port.target);
        const choice = sample.runtime.selection!;
        let changed = false;
        const r = prepareRecordedSimulation(route, 1, journal)({
          ...port,
          observe(at) {
            if (!changed && at === stage) choice.payer = "api";
            return sample;
          },
          now() {
            if (choice.payer === "api") {
              choice.payer = "subscription";
              changed = true;
            }
            return port.now();
          },
        });
        assert.ok(changed && r.reasons.some(x => x.field === "runtime.selection.payer"));
        assert.deepEqual([r.status, r.firstStop, r.created, r.sent, r.result],
          ["BLOCKED", stage, stage === "enter" ? 0 : 1, stage === "settled" ? 1 : 0, null]);
        assert.equal(new ResearchJournal(db, "restore").audit().freeze, "BLOCKED");
      });
    });
  }

  test(route + " · 선택 표본을 발행 영수증으로 제출하면 성공 확정 불가", () => {
    withLedger((db, journal) => {
      const port = memoryPort("claude", 1, route, {
        measure(at, sample) {
          return at === "final" ? syntheticObservation(sample.target).runtime.selection : sample;
        },
      });
      const r = prepareRecordedSimulation(route, 1, journal)(port);
      assert.deepEqual([r.status, r.billing, r.result], ["BLOCKED", "BLOCKED", null]);
      const restored = new ResearchJournal(db, "restore");
      assert.equal(restored.audit().freeze, "BLOCKED");
    });
  });

  test(route + " · 기존 보유분 차단 및 별도 로그인 검사와 동시에 동작", () => {
    const measured = counters();
    const r = run("codex-cli", route, 1, {
      history: (_, n) => ({ source: "synthetic/account-history/1", channel: "codex-cli", attempt: 1,
        sequence: n, at: n, window: 1, postedWindow: null, basis: "remaining", percent: 80,
        unit: "credit", balance: "1", autoReload: false }),
      inject(_at, f) {
        f.claude.runtime.identity.session = "expired";
        f.claude.runtime.selection!.payer = "credits";
      },
    });
    assert.deepEqual([r.firstRisk?.field, r.history?.settlement], ["history.held", "unverified"]);
    assert.ok(r.risks.some(x => x.field === "runtime.identity.session"));
    assert.ok(r.risks.some(x => x.field === "runtime.selection.payer"));
    measured(0, 0, 0);
  });

  for (const [at, field, opened, sent] of [
    ["codex.enter", "identity.session", 0, 0],
    ["claude.enter", "selection.credential", 1, 1],
    ["claude.submit", "selection.payer", 2, 1],
    ["claude.receive", "billing.charged", 2, 2],
    ["codex.settled", "selection.payer", 2, 2],
  ] as const) {
    test(route + " · 이력 조회 중 원상복구 · " + at + " " + field, () => {
      withLedger((db, journal) => {
        const measured = counters();
        let undo: (() => void) | undefined;
        let restored = false, writing = false;
        const final = at === "codex.settled";
        if (final) {
          db.function("about_to_confirm", () => { writing = true; return 0; });
          db.exec("CREATE TEMP TRIGGER observe_pass AFTER INSERT ON research_finalized " +
            "WHEN NEW.outcome='PASS' BEGIN SELECT about_to_confirm(); END");
        }
        const result = run("codex-cli", route, 1, {
          journal,
          inject(point, f) {
            if (point !== at || restored || (final && !writing)) return;
            const { selection, identity, billing } = f.claude.runtime;
            if (field === "identity.session") {
              identity.session = "expired";
              undo = () => { identity.session = "valid"; };
            } else if (field === "selection.credential") {
              selection!.credential = "console";
              undo = () => { selection!.credential = "claude.ai"; };
            } else if (field === "selection.payer") {
              selection!.payer = "api";
              undo = () => { selection!.payer = "subscription"; };
            } else {
              billing.charged = 1;
              undo = () => { billing.charged = 0; };
            }
          },
          history(point, n) {
            if (undo && point === at) {
              undo();
              undo = undefined;
              restored = true;
            }
            return historyFrame(n);
          },
        });
        assert.ok(restored && writing === final);
        assert.deepEqual([result.status, result.claude.sent, result.firstRisk?.field],
          ["BLOCKED", sent === 2 ? 1 : 0, "runtime." + field]);
        assert.deepEqual(result.firstRisk, { owner: "claude", at, field: "runtime." + field, state: "fail" });
        if (opened === 2 && !final) assert.ok(result.codex.aborted && result.claude.aborted);
        if (field === "billing.charged") assert.deepEqual([result.claude.billing, result.codex.billing], ["FAIL", "PASS"]);
        assert.deepEqual([result.actual, result.forwarded, result.history?.settlement], ["BLOCKED", 0, "unverified"]);
        const recovered = new ResearchJournal(db, "restore");
        assert.equal(recovered.audit().freeze, final ? "IN_FLIGHT" : "BLOCKED");
        assert.equal(recovered.inspect().some(row => row.outcome === "PASS"), false);
        assert.equal(run("codex-cli", route, 2, { journal: recovered }).firstRisk?.field, "trial.journal");
        measured(opened, sent, opened);
      });
    });
  }

  test(route + " · 이력 조회 중 원상복구 · 최초 결제원과 후발 차감·정리 오류 독립 보존", () => {
    withLedger((db, journal) => {
      let reset: (() => void) | undefined;
      let restored = 0;
      const result = run("codex-cli", route, 1, {
        journal,
        close: { claude: { exitCode: 1, cleaned: false } },
        inject(at, f) {
          if (at === "claude.submit" && !restored) {
            f.claude.runtime.selection!.payer = "organization";
            reset = () => { f.claude.runtime.selection!.payer = "subscription"; };
          }
          if (at === "codex.immediate" && restored === 1) {
            f.codex.runtime.billing.purchased = 1;
            reset = () => { f.codex.runtime.billing.purchased = 0; };
          }
        },
        history(_at, n) {
          if (reset) { reset(); reset = undefined; restored++; }
          return historyFrame(n);
        },
      });
      assert.equal(restored, 2);
      assert.deepEqual([result.firstRisk?.field, result.claude.sent, result.claude.exit, result.claude.cleanup],
        ["runtime.selection.payer", 0, "FAIL", "FAIL"]);
      assert.ok(result.risks.some(r => r.owner === "codex" && r.field === "runtime.billing.purchased"));
      const audit = new ResearchJournal(db, "restore").audit();
      assert.deepEqual([result.codex.billing, audit.freeze, audit.proofs[0]?.billing], ["FAIL", "FAIL", "FAIL"]);
    });
  });

  test(route + " · 이력 조회 직후 새로 생긴 인증원 충돌도 송신 전에 거절", () => {
    let choice: Choice | undefined;
    const result = run("codex-cli", route, 1, {
      inject(at, f) { if (at === "claude.submit") choice = f.claude.runtime.selection; },
      history(at, n) {
        if (at === "claude.submit" && choice) choice.credential = "console";
        return historyFrame(n);
      },
    });
    assert.deepEqual([result.firstRisk?.field, result.claude.sent, result.status],
      ["runtime.selection.credential", 0, "BLOCKED"]);
  });

  test(route + " · 이력 조회 중 원상복구 뒤 조회 오류가 최초 결제원 충돌을 덮지 않음", () => {
    let choice: Choice | undefined;
    const result = run("codex-cli", route, 1, {
      inject(at, f) {
        if (at === "claude.submit") {
          choice = f.claude.runtime.selection!;
          choice.payer = "api";
        }
      },
      history(at, n) {
        if (at === "claude.submit" && choice) {
          choice.payer = "subscription";
          throw new Error("synthetic-history-error");
        }
        return historyFrame(n);
      },
    });
    assert.deepEqual([result.firstRisk?.field, result.history?.firstRisk, result.claude.sent],
      ["runtime.selection.payer", "missing", 0]);
    assert.ok(result.risks.some(r => r.field === "history.missing"));
    assert.doesNotMatch(JSON.stringify(result), /synthetic-history-error/);
  });

  test(route + " · 이력 조회 중 원상복구 · 타 실행 차감은 본인 차감으로 확정하지 않음", () => {
    const other = syntheticObservation(memoryPort("claude", 1, route).target);
    other.runtime.billing.charged = 1;
    let restore: (() => void) | undefined;
    const result = run("codex-cli", route, 1, {
      inject(at, f) {
        if (at !== "claude.receive") return;
        const original = f.claude.runtime.billing;
        f.claude.runtime.billing = other.runtime.billing;
        restore = () => { f.claude.runtime.billing = original; };
      },
      history(_at, n) {
        restore?.();
        restore = undefined;
        return historyFrame(n);
      },
    });
    assert.deepEqual([result.status, result.claude.billing, result.codex.billing], ["BLOCKED", "BLOCKED", "PASS"]);
    assert.ok(result.risks.some(r => r.field === "runtime.billing.origin"));
    assert.ok(!result.risks.some(r => r.field === "runtime.billing.charged"));
  });

  for (const signal of ["auth_error", "credits_required", "identity_changed"] as const) {
    test(route + " · 이력 조회 중 원상복구 · 경보 " + signal, () => {
      withLedger((db, journal) => {
        const measured = counters();
        const owner = signal === "identity_changed" ? "codex" : "claude";
        let restore: (() => void) | undefined;
        let restored = false;
        const result = run("codex-app-server", route, 1, {
          journal,
          inject(at, f) {
            if (at !== "claude.submit" || restored) return;
            const message = signal === "auth_error" ? { type: signal } :
              { type: "rate_limit_event", rate_limit_info: { errorCode: "credits_required" } };
            f.alarms[owner] = owner === "codex" ? { method: "account/updated", params: {} } :
              route === "claude-sdk" ? { kind: "message", message } : message;
            restore = () => { f.alarms[owner] = null; restored = true; };
          },
          history(_at, n) {
            restore?.();
            restore = undefined;
            return { ...historyFrame(n), channel: "codex-app-server" };
          },
        });
        assert.ok(restored);
        assert.deepEqual([result.status, result.claude.sent, result.firstRisk?.field], ["BLOCKED", 0, "event." + signal]);
        assert.ok(result.codex.aborted && result.claude.aborted);
        assert.equal(result.firstRisk?.owner, owner);
        assert.equal(new ResearchJournal(db, "restore").audit().freeze, "BLOCKED");
        measured(2, 1, 2);
      });
    });
  }
}
