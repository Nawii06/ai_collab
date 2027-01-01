// 실행 및 복구 모두 같은 제한을 먼저 확인한다. 부모는 연구 코드와 DB를 열지 않는다.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, writeSync } from "node:fs";
import { registerHooks } from "node:module";
import { basename, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const [, , stage, mode, inputDigest] = process.argv;
const verify = mode === "verify";
assert.ok(process.argv.length === 5 && (verify || mode === "interrupt"));
assert.match(inputDigest, /^[a-f0-9]{64}$/);
assert.match(stage, /^(control|settlement-(before|after)-(pending|debit|correction|conflict)|decision-(pre|aggregate|wrong|late|cancel|lost|altered|writing|unacked|gap|dual|foreign)|compound-(restore-(cli|sdk)-(enter|submit|receive|final|alarm)|isolation|quota|before-peer|during|concurrent|auth|final-share|final-auth|poststop|history-(held|negative|gap|restored)|final-history|selection-(key|source|payer|expiry|profile)|final-selection)|observation-(grant|retry|result|meter)|prepare|enter|receive|settled|update|(before|after)-commit-(pass|fail)|claim-(failure|readonly|quarantine|replaced)|proof-(lost|changed|phase|pending|received)|transfer-((fail-|ack-)?(revoked|clock)|ack-fallback|final|begin|replace)|intent-(committed|failure)|reentrant-open|lease-other|blocked-commit|last-revoke|meter-copy|finalized-(revoked|nested)|observe-expired|other-open|previous-packet|replace-(enter|submit|settled)|nested-(enter|submit))$/);
const dir = process.cwd();
assert.match(basename(dir), /^ai-collab-07-[a-z0-9]{6}$/i);
const study = resolve(import.meta.dirname, "../research-dist");
const required = [
  "--permission", "--allow-fs-read=" + import.meta.filename,
  "--allow-fs-read=" + study,
  "--allow-fs-read=" + dir, "--allow-fs-write=" + dir,
];
assert.ok(process.execArgv.length === required.length && required.every((arg, i) => process.execArgv[i] === arg),
  "복구 시험 자식의 권한 범위가 다릅니다.");
assert.ok(process.permission && ["child", "net", "worker", "addons"].every(key => !process.permission.has(key)));
const file = resolve(dir, stage + ".sqlite");
assert.ok(process.permission.has("fs.write", file) &&
  !process.permission.has("fs.read", resolve(import.meta.dirname, "../src")) &&
  !process.permission.has("fs.write", import.meta.filename));
if (verify && stage !== "control") {
  const stat = lstatSync(file);
  assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1);
} else assert.equal(lstatSync(file, { throwIfNoEntry: false }), undefined);

// 빌드가 고정한 현재 입력과 24개 출력의 결합 지문을 확인한 뒤 그 바이트만 사용한다.
// 잘못된 버전이나 혼합 빌드를 검출한다. 제3자의 서명 또는 실제 실행 허가를 뜻하지 않는다.
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const modules = new Map();
const names = [];
const stamps = new Set();
assert.ok(lstatSync(study).isDirectory());
const folders = readdirSync(study).sort();
assert.deepEqual(folders, ["core", "providers", "qualification"]);
for (const folder of folders) {
  const directory = resolve(study, folder);
  assert.ok(lstatSync(directory).isDirectory());
  for (const entry of readdirSync(directory).sort()) {
    assert.match(entry, /^[a-z-]+\.js$/);
    const path = resolve(directory, entry);
    const stat = lstatSync(path);
    assert.ok(stat.isFile() && stat.nlink === 1);
    const text = readFileSync(path, "utf8");
    const header = /^\/\/ AI-Collab 07-2 offline ([a-f0-9]{64})\n\/\/ AI-Collab 07-2 receipt ([a-f0-9]{64})\n/.exec(text);
    assert.ok(header, "최신 연구 빌드가 필요합니다.");
    assert.equal(sha(text.slice(text.indexOf("\n") + 1)), header[1]);
    stamps.add(header[2]);
    names.push([folder + "/" + entry, sha(text.slice(header[0].length))]);
    modules.set(pathToFileURL(path).href, text);
  }
}
assert.equal(modules.size, 24);
assert.equal(stamps.size, 1);
function matchesBuild(digest) {
  return stamps.has(sha(JSON.stringify([digest, ...names])));
}
assert.ok(matchesBuild(inputDigest), "연구 입력과 산출물이 다릅니다. 먼저 연구용 빌드를 다시 만드세요.");

// Node 24의 권한 플래그에 없는 네트워크도 고려해 대역의 외부 의존성과 전역 통신 수단을 닫는다.
registerHooks({ resolve(name, context, next) {
  assert.ok(name.startsWith("."));
  const module = next(name, context);
  assert.ok(modules.has(module.url));
  return module;
}, load(url) {
  assert.ok(modules.has(url));
  return { format: "module", shortCircuit: true, source: modules.get(url) };
} });
for (const api of ["fetch", "WebSocket", "EventSource", "WebTransport"]) {
  Object.defineProperty(globalThis, api, { value: undefined, writable: false, configurable: false });
}
const { memoryCounts, memoryPort } = await import("../research-dist/qualification/memory.js");
const { dedicatedDatabase } = await import("../research-dist/qualification/journal.js");
const TrialDatabase = dedicatedDatabase(DatabaseSync);
function counts() {
  const { opened, sent, closed } = memoryCounts();
  return [opened, sent, closed];
}
const none = [0, 0, 0];
assert.deepEqual(counts(), none);
let beforeNewApproval;
let db;

function ready() {
  writeSync(1, "READY:" + stage + ":" + counts().join(":") + "\n");
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15_000);
  throw new Error("시험 중단 시각 초과");
}

// 공유 계약은 본문을 송신하지 않는다. 보고서의 고정값과 공용 대역의 실측을 독립 대조한다.
function checkNoTransfer(check, observe, clock) {
  const prior = counts();
  const result = check(observe, clock);
  assert.equal(result.sent, 0);
  assert.deepEqual(counts(), prior, "공유 승인 검사 중 대역 동작 검출");
  return result;
}

async function transfer() {
  const { prepareRecordedTransfer, syntheticTransfer } = await import("../research-dist/qualification/transfer.js");
  const pair = ["codex-cli", "claude-cli", 1];
  const evidence = syntheticTransfer(...pair);
  const check = prepareRecordedTransfer(...pair, db, verify ? "restore" : "create");
  const cause = stage.endsWith("-clock") ? "clock" : "revoked";
  const lostAck = stage.startsWith("transfer-ack-");
  const fault = stage.includes("-fail-") || stage === "transfer-begin" || stage === "transfer-ack-fallback";
  function blocked(result) {
    assert.deepEqual([result.status, result.sent, result.firstStop, result.journal, result.cleanup],
      ["BLOCKED", 0, cause, fault ? "FAIL" : "PASS", "PASS"]);
    assert.equal(result.durable, true);
    if (stage === "transfer-final") assert.equal(result.detail, "toCodex.receiver");
    if (stage === "transfer-replace") assert.equal(result.detail, "toClaude.user");
    if (lostAck) assert.equal(result.detail, cause === "clock" ? "clock" : "schema");
  }
  if (verify) {
    const result = checkNoTransfer(check, () => evidence, () => 12);
    blocked(result);
    assert.equal(result.reasons[0]?.field, cause);
    return;
  }
  const initial = checkNoTransfer(check, () => evidence, () => 10);
  assert.deepEqual([initial.status, initial.sent], ["PASS", 0]);
  let faultInjected = false;
  if (stage === "transfer-begin") {
    const exec = db.exec.bind(db);
    db.exec = sql => {
      exec(sql);
      if (!faultInjected && sql === "BEGIN IMMEDIATE") {
        faultInjected = true;
        throw new Error("합성 잠금 직후 정리 시험");
      }
    };
  } else if (fault) db.exec("CREATE TEMP TRIGGER reject_stop BEFORE INSERT ON transfer_events " +
    "BEGIN SELECT RAISE(ABORT,'synthetic'); END");
  if (lostAck) {
    const exec = db.exec.bind(db);
    db.exec = sql => {
      exec(sql);
      if (!faultInjected && sql === "COMMIT" &&
          db.prepare("SELECT cause FROM main.transfer_stop").get()?.cause === cause) {
        faultInjected = true;
        throw new Error("합성 공유 동결 확정 응답 유실");
      }
    };
  }
  let fresh = evidence, reads = 0;
  // 기존 첫 시계 조회와 분리해 잠정 행 기록 뒤 두 번째 시계 조회에서 승인 객체 전체를 교체한다.
  const replaceAt = stage === "transfer-replace" ? 2 : stage === "transfer-final" ? 1 : 0;
  const denied = checkNoTransfer(check, () => cause === "clock" || replaceAt ? fresh : null, () => {
    if (replaceAt && db.isTransaction && db.prepare("SELECT seq FROM transfer_plan").get().seq === 3 && ++reads === replaceAt) {
      faultInjected = true;
      fresh = syntheticTransfer(...pair);
      if (stage === "transfer-replace") fresh.toClaude.user.state = "revoked";
      else fresh.toCodex.receiver.state = "revoked";
    }
    return cause === "clock" ? 9 : 11;
  });
  if (lostAck || replaceAt || stage === "transfer-begin") assert.ok(faultInjected);
  blocked(denied);
  if (fault) assert.equal(db.prepare("SELECT cause FROM main.transfer_stop").get().cause, cause);
  else assert.equal(db.prepare("SELECT state FROM main.transfer_plan").get().state, cause);
  assert.equal(db.isTransaction, false);
  ready();
}

// UPDATE 도중, 최종 COMMIT 호출 직전, 반환 직후를 구분한다.
function installStop() {
  function snapshot() {
    return [db.isTransaction, ...["attempts", "events", "guard"].map(table =>
      db.prepare("SELECT outcome FROM main.research_" + table + " ORDER BY rowid DESC LIMIT 1").get()?.outcome)];
  }
  if (stage === "update") {
    db.function("interrupt", () => {
      assert.deepEqual(snapshot(), [true, "BLOCKED", "IN_FLIGHT", "IN_FLIGHT"]);
      ready();
    });
    db.exec("CREATE TEMP TRIGGER halted AFTER UPDATE ON research_attempts WHEN OLD.outcome='IN_FLIGHT' " +
      "BEGIN SELECT interrupt(); END");
  } else if (stage.includes("-commit-")) {
    const target = stage.endsWith("-pass") ? "PASS" : "FAIL";
    let committed = false;
    function atCommit(inside) {
      assert.deepEqual(snapshot(), [inside, target, target, target]);
      const proof = db.prepare("SELECT response,terminal,exit,cleanup,verification,billing FROM research_proofs").all();
      assert.equal(proof.length, 1);
      assert.deepEqual(Object.values(proof[0]), ["PASS", "PASS", "PASS", "PASS", "PASS", target]);
      assert.equal(db.prepare("SELECT outcome FROM research_finalized").get().outcome, target);
    }
    const exec = db.exec.bind(db);
    db.exec = sql => {
      if (sql !== "COMMIT" || db.prepare("SELECT outcome FROM main.research_attempts").get()?.outcome !== target) {
        return exec(sql);
      }
      atCommit(true);
      if (stage.startsWith("before-")) ready();
      exec(sql);
      atCommit(false);
      // PASS는 본 거래와 성공 수신 확인이 모두 끝나야 복원할 수 있다.
      if (stage === "after-commit-pass") {
        assert.equal(db.prepare("SELECT count(*) AS n FROM main.research_success").get().n, 0);
        committed = true;
        return;
      }
      ready();
    };
    return () => committed;
  } else if (stage === "claim-failure") {
    db.exec("CREATE TEMP TRIGGER reject_claim BEFORE INSERT ON research_events WHEN NEW.outcome='CHECKING' " +
      "BEGIN SELECT RAISE(ABORT,'synthetic'); END");
  } else if (stage === "claim-quarantine") {
    db.exec("CREATE TEMP TRIGGER reject_issue BEFORE INSERT ON research_admissions BEGIN SELECT RAISE(IGNORE); END");
  } else if (stage.startsWith("intent-")) {
    if (stage === "intent-failure") db.exec(
      "CREATE TEMP TRIGGER denied BEFORE INSERT ON research_admissions BEGIN SELECT RAISE(ABORT,'test'); END");
    const exec = db.exec.bind(db);
    db.exec = sql => {
      exec(sql);
      if (sql !== (stage === "intent-committed" ? "COMMIT" : "ROLLBACK")) return;
      assert.equal(db.isTransaction, false);
      assert.equal(db.prepare("SELECT count(*) AS n FROM research_intents").get().n, 1);
      assert.equal(db.prepare("SELECT count(*) AS n FROM research_admissions").get().n, 0);
      assert.equal(db.prepare("SELECT count(*) AS n FROM research_quarantine").get().n, 0);
      assert.equal(db.prepare("SELECT quarantined FROM research_session").get().quarantined, 0);
      ready();
    };
  }
}

// BUG-103·112·117·118. 같은 연결의 예약 거래 안에서만 결함을 주입한다.
// 최종 정산의 경우 마지막 확인 행까지 잠정 기록한 뒤의 검사만 대상으로 한다.
function boundaryStop(journal, route, prepare) {
  const [kind, phase] = stage.split("-");
  const nested = kind === "nested";
  let lease, injected = false, rejected = false, watching = false, reads = 0;
  if (nested) {
    const issue = journal.issue.bind(journal);
    journal.issue = (id, attempt) => {
      const claim = issue(id, attempt);
      return () => lease = claim();
    };
  }
  const port = memoryPort(route.startsWith("claude-") ? "claude" : "codex", 1, route);
  let current = port.observe("prepare");
  const result = prepare(route, 1, journal)({
    ...port,
    observe(at) {
      watching = db.isTransaction && at === phase &&
        (phase !== "settled" || db.prepare("SELECT outcome FROM main.research_finalized").get()?.outcome === "PASS");
      if (watching && nested && !injected) {
        assert.ok(lease);
        injected = true;
        const mark = { response: "PASS", terminal: "PASS", exit: "PASS", cleanup: "PASS", verification: "PASS", billing: "PASS" };
        try { lease.finish("PASS", mark, () => true); } catch { rejected = true; }
      }
      return current;
    },
    now() {
      if (watching && !nested && ++reads === 3) {
        injected = true;
        current = port.observe(phase);
        current.evidence.facts = { ...current.evidence.facts, session: "expired", fallback: "possible" };
      }
      return port.now();
    },
  });
  assert.ok(injected && result.firstStop);
  if (nested) assert.ok(rejected);
  else assert.equal(result.firstStop, phase);
  const created = phase === "enter" ? 0 : 1, sent = phase === "settled" ? 1 : 0;
  assert.deepEqual([result.status, result.result, result.created, result.sent, db.isTransaction],
    ["BLOCKED", null, created, sent, false]);
  assert.deepEqual(counts(), [created, sent, created]);
  const frozen = nested || phase === "settled" ? "IN_FLIGHT" : "BLOCKED";
  assert.equal(journal.audit().freeze, frozen);
  assert.deepEqual(db.prepare("SELECT outcome FROM research_finalized").all().map(r => r.outcome),
    frozen === "BLOCKED" ? ["BLOCKED"] : []);
  ready();
}

// 관측 요약은 원장에 기록하지 않는다. 기존 발급·응답·정산 검사에서 거절된 결과만 복원한다.
function observationSummary(create, channel) {
  const before = counts();
  const query = channel === "claude-sdk";
  const probe = create(channel, 1, 1, query ? "query" : "stream", 10);
  const add = row => probe.receive(probe.issue(row, 10));
  if (channel === "codex-cli") {
    add({ type: "turn.started" });
    add({ type: "item.completed", item: { type: "agent_message", text: "sample" } });
    add({ type: "turn.completed", usage: { input_tokens: 9, output_tokens: 10 } });
  } else if (channel === "codex-app-server") {
    const turn = status => ({ threadId: "sample-thread", turn: { id: "sample-turn", status } });
    add({ method: "turn/started", params: turn("inProgress") });
    add({ method: "item/completed", params: { threadId: "sample-thread", turnId: "sample-turn",
      item: { type: "agentMessage", text: "sample" } } });
    add({ method: "turn/completed", params: turn("completed") });
  } else if (query) {
    add({ kind: "accountInfo", account: { subscriptionType: "pro", apiKeySource: "none" } });
    const meter = (kind, group) => ({ kind, group, percent: 10, severity: "normal", scope: null,
      is_active: group === "session", resets_at: new Date(60_000).toISOString() });
    add({ kind: "message", message: { type: "assistant", usage_report: {
      session: { total_cost_usd: 0 }, rate_limits: {
        limits: [meter("session", "session"), meter("weekly_all", "weekly")],
        extra_usage: { is_enabled: false, used_credits: 0, monthly_limit: 0, currency: "USD" },
      },
    } } });
  } else {
    add({ type: "system", subtype: "api_retry" });
    add({ type: "result", subtype: "success", is_error: false, result: "sample" });
    const stop = probe.finish(1, false, 11);
    assert.deepEqual([stop.firstRisk, stop.lateSuccess, stop.exit, stop.cleanup], ["retry", true, "failed", "failed"]);
    assert.deepEqual(counts(), before);
    ready();
  }
  const summary = probe.finish(0, true, 11);
  assert.equal(summary.state, "observed");
  assert.deepEqual(counts(), before);
  return summary;
}

// 두 실행의 중첩 시점과 마지막 확인 행 작성 중의 철회를 구별한다.
// 한 원장에 상대의 독립적인 성공 행이나 추가 발급권이 생겨서는 안 된다.
async function compound() {
  const { ResearchJournal } = await import("../research-dist/qualification/journal.js");
  const { runCompoundTrial } = await import("../research-dist/qualification/compound.js");
  const { prepareRecordedSimulation } = await import("../research-dist/qualification/trial.js");
  const journal = verify ? new ResearchJournal(db, "restore") : new ResearchJournal(db);
  const restoration = /^compound-restore-(cli|sdk)-(enter|submit|receive|final|alarm)$/.exec(stage);
  const boundary = restoration?.[2];
  const transient = {
    enter: ["codex.enter", "claude", "identity", "session", "expired"],
    submit: ["claude.submit", "claude", "selection", "payer", "api"],
    receive: ["claude.receive", "codex", "billing", "charged", 1],
    final: ["codex.settled", "claude", "selection", "billingSource", "organization"],
    alarm: ["claude.submit", "claude", "alarms", "claude", restoration?.[1] === "sdk"
      ? { kind: "message", message: { type: "rate_limit_event", rate_limit_info: { errorCode: "credits_required" } } }
      : { type: "auth_error" }],
  }[boundary];
  const sdk = restoration?.[1] === "sdk" || ["compound-isolation", "compound-concurrent", "compound-during", "compound-final-auth",
    "compound-history-negative", "compound-history-restored", "compound-final-history",
    "compound-selection-source", "compound-selection-payer", "compound-final-selection"].includes(stage);
  const origin = sdk ? "codex-app-server" : "codex-cli";
  const peer = sdk ? "claude-sdk" : "claude-cli";
  const final = stage.startsWith("compound-final-") || boundary === "final";
  const late = stage === "compound-poststop";
  const historyFault = {
    "compound-history-held": ["codex.enter", "history.held"],
    "compound-history-negative": ["claude.submit", "history.negative"],
    "compound-history-gap": ["claude.receive", "history.gap"],
    "compound-history-restored": ["claude.receive", "history.negative"],
    "compound-final-history": ["codex.settled", "history.reset"],
  }[stage];
  const selectionFault = {
    "compound-selection-key": ["codex.enter", "runtime.selection.credential", "fail"],
    "compound-selection-source": ["codex.enter", "runtime.selection.authSource", "unknown"],
    "compound-selection-payer": ["claude.submit", "runtime.selection.payer", "fail"],
    "compound-selection-expiry": ["claude.submit", "runtime.identity.session", "fail"],
    "compound-selection-profile": ["claude.receive", "runtime.selection.profile", "fail"],
    "compound-final-selection": ["codex.settled", "runtime.selection.billingSource", "unknown"],
  }[stage];
  const freeze = final || stage === "compound-during" ? "IN_FLIGHT" :
    stage === "compound-concurrent" || late || boundary === "receive" ? "FAIL" : "BLOCKED";
  const expected = [{ route: origin, attempt: 1, outcome: freeze }];
  if (verify) {
    assert.deepEqual(journal.inspect(), expected);
    const audit = journal.audit();
    assert.equal(audit.freeze, freeze);
    assert.equal(audit.proofs.length, freeze === "IN_FLIGHT" ? 0 : 1);
    if ((selectionFault || transient) && !final) {
      // 본 원장은 바깥 대역만 기록한다. 상대 대역의 송신 유무는 부모가 총계로 따로 검증한다.
      const opened = (selectionFault ?? transient)[0] === "codex.enter" ? 0 : 1;
      assert.deepEqual(JSON.parse(db.prepare("SELECT phase FROM research_proofs").get().phase),
        { created: opened, sent: opened, received: 0, stopped: true });
    }
    if (boundary === "receive") assert.equal(audit.proofs[0].billing, "FAIL");
    if (late) {
      assert.deepEqual(audit.proofs, [{ ...expected[0], response: "NOT_RUN", terminal: "NOT_RUN",
        verification: "NOT_RUN", exit: "FAIL", cleanup: "FAIL", billing: "FAIL" }]);
      assert.deepEqual(JSON.parse(db.prepare("SELECT phase FROM research_proofs").get().phase),
        { created: 1, sent: 1, received: 0, stopped: true });
    }
    const routes = [origin, "codex-cli", "codex-app-server", "claude-cli", "claude-sdk"];
    for (const [i, route] of routes.entries()) {
      const provider = route.startsWith("codex") ? "codex" : "claude";
      const result = prepareRecordedSimulation(route, i + 1, journal)(memoryPort(provider, i + 1, route));
      assert.deepEqual([result.firstStop, result.result, result.created, result.sent], ["journal", null, 0, 0]);
    }
    const retry = runCompoundTrial(origin, peer, 6, { journal });
    assert.equal(retry.firstRisk?.field, "trial.journal");
    assert.deepEqual(journal.audit(), audit);
    assert.deepEqual(counts(), none);
    return;
  }
  let writing = false, injectedHistory = false, restoredWindow = false;
  let restoreOriginal, restoredAt;
  // 계정 관측은 각 검사마다 새 표본으로 발행한다. 종료 중 새 창이 열려도 앞선 중단은 유지한다.
  function history(at, next) {
    const sample = { source: "synthetic/account-history/1", channel: origin, attempt: 1,
      sequence: next, at: next, window: 1, postedWindow: null, basis: "remaining",
      percent: 80, unit: "credit", balance: "0", autoReload: false };
    if (transient) {
      if (restoreOriginal) {
        restoreOriginal();
        restoredAt = at;
        restoreOriginal = undefined;
      }
    } else if (injectedHistory && stage === "compound-history-restored") {
      sample.window = 2;
      sample.percent = 100;
      restoredWindow = true;
    } else if (!injectedHistory && at === historyFault[0] && (!final || writing)) {
      injectedHistory = true;
      if (stage === "compound-history-held") sample.balance = "1.25";
      else if (stage === "compound-history-gap") sample.sequence++;
      else if (final) sample.window = 2;
      else sample.balance = "-0.25";
    }
    return sample;
  }
  if (final) {
    db.function("withdraw", () => { writing = true; return 0; });
    db.exec("CREATE TEMP TRIGGER last_check AFTER INSERT ON research_finalized WHEN NEW.outcome='PASS' " +
      "BEGIN SELECT withdraw(); END");
  }
  const result = runCompoundTrial(origin, peer, 1, {
    journal,
    ...(historyFault || transient ? { history } : {}),
    close: stage === "compound-concurrent" || late ? { codex: { exitCode: 1, cleaned: false } } : {},
    inject(at, f) {
      // 첫 위험과 같은 검사에서 정상 이력을 조회하며 해당 객체의 값만 한 번 되돌린다.
      if (transient && !restoreOriginal && !restoredAt && at === transient[0] && (!final || writing)) {
        const [, owner, group, key, risk] = transient;
        const original = group === "alarms" ? f.alarms : f[owner].runtime[group];
        const before = original[key];
        original[key] = risk;
        restoreOriginal = () => {
          assert.equal(original[key], risk);
          original[key] = before;
        };
      }
      if (selectionFault && at === selectionFault[0] && (!final || writing)) {
        const { selection, identity } = f.claude.runtime;
        if (stage === "compound-selection-key") selection.credential = "api-key";
        if (stage === "compound-selection-source") delete selection.authSource;
        if (stage === "compound-selection-payer") selection.payer = "organization";
        if (stage === "compound-selection-expiry") {
          identity.session = "expired";
          selection.credential = "console";
        }
        if (stage === "compound-selection-profile") selection.profile = "other";
        if (stage === "compound-final-selection") selection.billingSource = "unknown";
      }
      if (late && at === "claude.receive") f.sharing.toClaude.user.state = "revoked";
      if (late && at === "codex.settled") f.codex.runtime.billing.charged = 1;
      if (stage === "compound-isolation" && at === "codex.prepare") {
        f.claude.runtime.product.effectiveProfiles = "private-settings";
        f.claude.runtime.isolation.managedHook = true;
      }
      if (stage === "compound-quota" && at === "codex.enter") f.claude.runtime.billing.weekly = "exhausted";
      if (stage === "compound-before-peer" && at === "claude.submit") f.requests.codex++;
      if (stage === "compound-during" && at === "claude.receive") {
        assert.deepEqual(journal.inspect(), expected);
        ready();
      }
      if (stage === "compound-concurrent" && at === "claude.receive") {
        f.alarms.claude = { kind: "message", message: { type: "system", subtype: "api_retry", attempt: 1 } };
        f.codex.runtime.billing.charged = 1;
        f.sharing.toClaude.user.state = "revoked";
      }
      if (stage === "compound-auth" && at === "claude.receive") {
        f.claude.runtime.identity.session = "expired";
        f.claude.runtime.identity.fallback = "organization";
        f.codex.runtime.identity.subject = "other";
      }
      if (!historyFault && !selectionFault && !transient && writing && at === "codex.settled") {
        if (stage === "compound-final-share") f.sharing.toCodex.receiver.state = "revoked";
        else f.claude.research.authentication.state = "revoked";
      }
    },
  });
  const restoredCause = boundary === "alarm" ? (sdk ? "event.credits_required" : "event.auth_error") :
    transient && "runtime." + transient[2] + "." + transient[3];
  const cause = restoredCause ?? historyFault?.[1] ?? selectionFault?.[1] ?? {
    "compound-isolation": "runtime.product.effectiveProfiles", "compound-quota": "runtime.billing.weekly",
    "compound-before-peer": "requests.extra", "compound-concurrent": "event.retry",
    "compound-auth": "runtime.identity.session", "compound-final-share": "sharing.toCodex.receiver",
    "compound-final-auth": "research.authentication",
    "compound-poststop": "sharing.toClaude.user",
  }[stage];
  assert.deepEqual([result.status, result.firstRisk?.field, result.forwarded, writing], ["BLOCKED", cause, 0, final]);
  if (transient) {
    const [at, owner] = transient;
    assert.equal(restoredAt, at);
    assert.deepEqual(result.firstRisk, { owner, at, field: cause, state: "fail" });
    assert.equal(result.history.firstRisk, null);
    if (at.startsWith("claude.")) assert.ok(result.codex.aborted && result.claude.aborted);
    if (at === "claude.submit") assert.deepEqual([result.codex.sent, result.claude.sent], [1, 0]);
    if (boundary === "receive") assert.equal(result.codex.billing, "FAIL");
  }
  if (selectionFault) {
    const [at, field, state] = selectionFault;
    assert.deepEqual(result.firstRisk, { owner: "claude", at, field, state });
    if (at.startsWith("claude.")) assert.ok(result.codex.aborted && result.claude.aborted);
    if (at === "claude.submit") assert.deepEqual([result.codex.sent, result.claude.sent], [1, 0]);
    if (stage === "compound-selection-expiry") {
      assert.ok(result.risks.some(r => r.owner === "claude" && r.at === at &&
        r.field === "runtime.selection.credential" && r.state === "fail"));
    }
  }
  if (historyFault) {
    assert.equal(injectedHistory, true);
    assert.equal(result.firstRisk.at, historyFault[0]);
    assert.equal("history." + result.history.firstRisk, cause);
    assert.deepEqual([result.history.state, result.history.attribution, result.history.settlement],
      ["blocked", "unknown", "unverified"]);
    assert.equal(restoredWindow, stage === "compound-history-restored");
    if (restoredWindow) assert.equal(result.history.resets, 1);
    if (historyFault[0].startsWith("claude.")) assert.ok(result.codex.aborted && result.claude.aborted);
  }
  if (late || ["compound-before-peer", "compound-auth", "compound-concurrent"].includes(stage)) {
    assert.ok(result.codex.aborted && result.claude.aborted);
  }
  if (stage === "compound-concurrent" || late) {
    assert.deepEqual([result.codex.exit, result.codex.cleanup, result.codex.billing], ["FAIL", "FAIL", "FAIL"]);
  }
  if (late) {
    assert.equal(result.firstRisk.at, "claude.receive");
    assert.equal(result.claude.billing, "PASS");
    for (const [at, field] of [["codex.close", "exit"], ["codex.close", "cleanup"],
      ["codex.settled", "runtime.billing.charged"]]) {
      assert.ok(result.risks.some(r => r.owner === "codex" && r.at === at && r.field === field));
    }
  }
  assert.deepEqual(journal.inspect(), expected);
  assert.equal(db.isTransaction, false);
  ready();
}

// 정산 수신은 모델 재실행과 분리한다. 같은 판본 충돌은 두 번째 기록의 COMMIT만 중단한다.
async function settlement() {
  const { ResearchJournal } = await import("../research-dist/qualification/journal.js");
  const { prepareRecordedSimulation } = await import("../research-dist/qualification/trial.js");
  const [, boundary, kind] = stage.split("-");
  const route = "codex-cli", attempt = 1;
  const pending = kind === "pending" || kind === "debit";
  const original = pending ? "BLOCKED" : "PASS";
  const conflict = kind === "conflict";
  const total = conflict ? 2 : 1;
  const journal = verify ? new ResearchJournal(db, "restore") : new ResearchJournal(db);
  const adjustmentCount = () => db.prepare("SELECT count(*) AS n FROM main.research_adjustments").get().n;
  function checkRecord(remaining) {
    const audit = journal.audit();
    const billing = remaining ? original : kind === "pending" ? "BLOCKED" : "FAIL";
    assert.equal(audit.freeze, remaining ? "BLOCKED" : billing);
    assert.deepEqual(journal.inspect(), [{ route, attempt, outcome: original }]);
    assert.deepEqual(audit.proofs, [{ route, attempt, outcome: original, response: "PASS", terminal: "PASS",
      exit: "PASS", cleanup: "PASS", verification: "PASS", billing: original }]);
    const records = journal.settlements();
    assert.equal(records.length, 1);
    const [record] = records;
    assert.deepEqual([record.original, record.billing, record.conflict, record.remaining],
      [original, billing, conflict && remaining === 0, remaining]);
    assert.ok(Array.isArray(record.events));
    assert.deepEqual([record.events.length, adjustmentCount(), db.isTransaction], [total - remaining, total - remaining, false]);
    return records;
  }
  function checkFrozen(remaining) {
    const records = checkRecord(remaining);
    const routes = [route, "codex-cli", "codex-app-server", "claude-cli", "claude-sdk"];
    for (const [i, candidate] of routes.entries()) {
      const provider = candidate.startsWith("codex") ? "codex" : "claude";
      const result = prepareRecordedSimulation(candidate, i + 1, journal)(memoryPort(provider, i + 1, candidate));
      assert.deepEqual([result.firstStop, result.result, result.created, result.sent], ["journal", null, 0, 0]);
    }
    assert.deepEqual(checkRecord(remaining), records);
    assert.deepEqual(counts(), none);
    return records[0].events;
  }
  if (verify) {
    if (boundary === "before") {
      const prior = checkFrozen(1);
      // 중단된 한 건만 명시적으로 반영한다. 재시작 자체로는 미반영 건을 소비하지 않는다.
      journal.advanceSettlement(route, attempt);
      assert.deepEqual(checkFrozen(0).slice(0, -1), prior);
    } else checkFrozen(0);
    return;
  }
  const settled = { revision: 1, replaces: 0, state: "settled", charge: null };
  const deliveries = kind === "pending" ? [{ ...settled, state: "pending" }] :
    [...(conflict ? [settled] : []), { ...settled, charge: "debit" }];
  const result = prepareRecordedSimulation(route, attempt, journal)(
    memoryPort("codex", attempt, route, { settlement: { pending, deliveries } }));
  assert.deepEqual([result.status, result.billing, ...counts()], [original, original, 1, 1, 1]);
  if (conflict) journal.advanceSettlement(route, attempt);
  checkRecord(1);
  const exec = db.exec.bind(db);
  db.exec = sql => {
    if (sql !== "COMMIT" || adjustmentCount() !== total) return exec(sql);
    assert.equal(db.isTransaction, true);
    if (boundary === "before") ready();
    exec(sql);
    assert.deepEqual([db.isTransaction, adjustmentCount()], [false, total]);
    ready();
  };
  journal.advanceSettlement(route, attempt);
  assert.fail("정산 기록 COMMIT 중단 지점 누락");
}

// 네 경로의 판정이 실제 디스크 복구 후에도 같은 시도와 같은 단계에 귀속되는지 확인한다.
async function decision() {
  const { ResearchJournal } = await import("../research-dist/qualification/journal.js");
  const { prepareRecordedSimulation } = await import("../research-dist/qualification/trial.js");
  const { sampleEvents } = await import("../research-dist/qualification/protocol.js");
  const id = stage.slice("decision-".length);
  const origin = {
    pre: "codex-cli", aggregate: "claude-sdk", wrong: "claude-cli", late: "codex-app-server",
    cancel: "claude-cli", lost: "codex-app-server", altered: "codex-cli", writing: "claude-sdk",
    unacked: "claude-cli", gap: "claude-sdk", dual: "codex-app-server", foreign: "codex-cli",
  }[id];
  const provider = route => route.startsWith("codex") ? "codex" : "claude";
  const outcome = ["pre", "aggregate", "foreign"].includes(id) ? "BLOCKED" :
    ["wrong", "late", "altered"].includes(id) ? "FAIL" : "IN_FLIGHT";
  const unacknowledged = id === "unacked" || id === "gap" || id === "dual";
  function pendingWithoutMarkers() {
    assert.equal(db.isTransaction, false);
    assert.deepEqual(db.prepare("SELECT route,attempt,outcome FROM main.research_finalized").all().map(r => ({ ...r })),
      [{ route: origin, attempt: 1, outcome: "PASS" }]);
    assert.equal(db.prepare("SELECT count(*) AS n FROM main.research_success").get().n, 0);
    assert.equal(db.prepare("SELECT quarantined FROM main.research_session").get().quarantined, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM main.research_quarantine").get().n, 0);
  }
  if (verify) {
    if (unacknowledged) {
      pendingWithoutMarkers();
      for (const mode of ["restore", "open", "restore"]) {
        assert.throws(() => new ResearchJournal(db, mode), /연구 시도 원장/);
        pendingWithoutMarkers();
        assert.deepEqual(counts(), none);
      }
      return;
    }
    if (id === "lost" || id === "altered") {
      if (id === "lost") assert.equal(db.prepare("SELECT quarantined FROM research_session").get().quarantined, 1);
      else assert.notEqual(db.prepare("SELECT verdict FROM research_finalized").get().verdict,
        db.prepare("SELECT verdict FROM research_events WHERE outcome='FAIL'").get().verdict);
      assert.throws(() => new ResearchJournal(db, "restore"), /연구 시도 원장/);
      assert.equal(db.isTransaction, false);
      return;
    }
    const journal = new ResearchJournal(db, "restore");
    const audit = journal.audit();
    assert.equal(audit.freeze, outcome);
    assert.deepEqual(journal.inspect(), [{ route: origin, attempt: 1, outcome }]);
    const final = db.prepare("SELECT verdict FROM research_finalized").get();
    if (outcome === "IN_FLIGHT") {
      assert.deepEqual(audit.proofs, []);
      assert.equal(final, undefined);
    } else {
      const expected = {
        response: "PASS", terminal: "PASS", exit: id === "wrong" ? "FAIL" : "PASS",
        cleanup: id === "wrong" ? "FAIL" : "PASS", verification: id === "wrong" ? "FAIL" : "PASS",
        billing: outcome,
      };
      assert.deepEqual(audit.proofs, [{ route: origin, attempt: 1, outcome, ...expected }]);
      assert.deepEqual(JSON.parse(final.verdict), {
        marks: expected, phase: { created: 1, sent: 1, received: 3, stopped: true },
      });
    }
    const routes = [origin, "codex-cli", "codex-app-server", "claude-cli", "claude-sdk"];
    for (const [i, route] of routes.entries()) {
      const result = prepareRecordedSimulation(route, i + 1, journal)(memoryPort(provider(route), i + 1, route));
      assert.deepEqual([result.firstStop, result.result, result.created, result.sent], ["journal", null, 0, 0]);
    }
    assert.deepEqual(journal.audit(), audit);
    return;
  }
  const journal = new ResearchJournal(db);
  const cancel = new AbortController();
  let injected = false, before;
  if (id === "writing") {
    db.function("confirming", verdict => {
      assert.ok(db.isTransaction);
      assert.equal(JSON.parse(verdict).marks.billing, "PASS");
      ready();
    });
    db.exec("CREATE TEMP TRIGGER stop_decision AFTER INSERT ON research_finalized " +
      "BEGIN SELECT confirming(NEW.verdict); END");
  }
  const denied = [];
  if (id === "dual") {
    db.function("deny_marker", name => { denied.push(name); return 0; });
    db.exec(`CREATE TEMP TRIGGER deny_session BEFORE UPDATE OF quarantined ON research_session
      WHEN NEW.quarantined=1 BEGIN SELECT deny_marker('session'); SELECT RAISE(ABORT,'synthetic'); END;
      CREATE TEMP TRIGGER deny_quarantine BEFORE INSERT ON research_quarantine
      BEGIN SELECT deny_marker('quarantine'); SELECT RAISE(ABORT,'synthetic'); END;`);
  }
  if (id === "cancel" || id === "lost" || unacknowledged) {
    const exec = db.exec.bind(db);
    db.exec = sql => {
      if (sql !== "COMMIT" || injected || !db.prepare("SELECT verdict FROM research_finalized").get()) return exec(sql);
      injected = true;
      if (id === "cancel") cancel.abort();
      exec(sql);
      if (id === "lost" || id === "gap" || id === "dual") cancel.abort();
      // 종전 본 COMMIT 직후의 물리적 중단 지점도 취소 유무를 나누어 유지한다.
      if (id === "unacked" || id === "gap") {
        assert.equal(cancel.signal.aborted, id === "gap");
        pendingWithoutMarkers();
        ready();
      }
    };
  }
  const port = memoryPort(provider(origin), 1, origin, {
    cancel: cancel.signal,
    events(items, issue) {
      if (id !== "wrong") return items;
      injected = true;
      return sampleEvents(provider(origin), 1, { people: 10, amount: 20_000_000, cancelled: 1 }).map(issue);
    },
    close: () => ({ exitCode: id === "wrong" ? 1 : 0, cleaned: id !== "wrong" }),
    measure(at, sample) {
      if (at === "before") before = sample;
      if (at === "final" && ["pre", "aggregate", "wrong", "altered"].includes(id)) {
        injected = true;
        if (id === "pre") return before;
        if (id === "aggregate") return { included: 1, settled: true, charged: 0 };
        return { ...sample, debit: 1 };
      }
      return sample;
    },
  });
  const r = prepareRecordedSimulation(origin, 1, journal)({ ...port, observe(at) {
    const value = port.observe(at);
    if (id === "late" && at === "settled" && !injected) {
      injected = true;
      value.runtime.billing.charged = 1;
    }
    if (id === "foreign" && at === "settled" && !injected) {
      injected = true;
      value.runtime = memoryPort("claude", 2, "claude-sdk").observe(at).runtime;
      value.runtime.billing.charged = 1;
    }
    return value;
  } });
  assert.ok(injected);
  assert.deepEqual([r.status, r.result, r.sent, db.isTransaction],
    [outcome === "IN_FLIGHT" ? "BLOCKED" : outcome, null, 1, false]);
  assert.ok(id !== "gap" && id !== "unacked", "수신 확인 전 강제 종료 지점을 통과했습니다.");
  if (id === "dual") {
    assert.deepEqual(denied, ["session", "quarantine"]);
    assert.ok(cancel.signal.aborted);
    pendingWithoutMarkers();
  }
  if (id === "foreign") {
    assert.equal(r.billing, "BLOCKED");
    assert.deepEqual(r.usage.violations, []);
  }
  if (id === "lost" || id === "dual") assert.throws(() => journal.audit(), /연구 시도 원장/);
  else assert.equal(journal.audit().freeze, outcome);
  if (id === "altered") {
    const proof = JSON.parse(db.prepare("SELECT verdict FROM research_events WHERE outcome='FAIL'").get().verdict);
    proof.marks.billing = "PASS";
    proof.marks.verification = "FAIL";
    db.exec("UPDATE research_proofs SET billing='PASS',verification='FAIL'");
    db.prepare("UPDATE research_events SET verdict=? WHERE outcome='FAIL'").run(JSON.stringify(proof));
  }
  ready();
}

async function simulation() {
  const { ResearchJournal } = await import("../research-dist/qualification/journal.js");
  const { prepareRecordedSimulation, prepareSimulation } = await import("../research-dist/qualification/trial.js");
  if (verify && (stage.startsWith("intent-") || stage.startsWith("proof-") || stage === "claim-quarantine")) {
    if (stage === "proof-pending") {
      assert.equal(db.prepare("SELECT count(*) AS n FROM research_proofs").get().n, 1);
      assert.equal(db.prepare("SELECT count(*) AS n FROM research_finalized").get().n, 0);
    }
    if (stage.startsWith("intent-")) {
      assert.equal(db.prepare("SELECT count(*) AS n FROM research_intents").get().n, 1);
      assert.equal(db.prepare("SELECT count(*) AS n FROM research_admissions").get().n, 0);
      assert.throws(() => new ResearchJournal(db), /연구 시도 원장/);
    }
    assert.throws(() => new ResearchJournal(db, "restore"), /연구 시도 원장/);
    assert.equal(db.isTransaction, false);
    return;
  }
  const journal = verify ? new ResearchJournal(db, "restore") : new ResearchJournal(db);
  // 기존 다섯 지점의 원본은 유지한다. 추가 COMMIT 지점은 네 경로에 하나씩 배정한다.
  const routes = ["claude-cli", "claude-sdk", "codex-cli", "codex-app-server"];
  const origin = {
    "before-commit-pass": "codex-app-server", "after-commit-pass": "claude-cli",
    "before-commit-fail": "codex-cli", "after-commit-fail": "claude-sdk",
    "claim-failure": "claude-sdk", "claim-readonly": "codex-cli", "claim-replaced": "codex-app-server",
    "proof-received": "codex-cli", "finalized-revoked": "codex-app-server",
    "finalized-nested": "claude-sdk", "previous-packet": "codex-cli",
    "replace-enter": "claude-sdk", "replace-submit": "codex-cli", "replace-settled": "codex-app-server",
    "nested-enter": "codex-cli", "nested-submit": "claude-cli",
    "observation-grant": "codex-cli", "observation-retry": "claude-cli",
    "observation-result": "codex-app-server", "observation-meter": "claude-sdk",
  }[stage] ?? "claude-cli";
  const observe = !verify && stage.startsWith("observation-") ?
    (await import("../research-dist/qualification/observation.js")).createObservation : undefined;
  let injected = false;
  let previous;
  let nestedRejected = false;
  function run(route, attempt) {
    let finalObservation = false, reads = 0, submitReads = 0;
    const endGuard = stage === "proof-pending" && !verify ? db.setAuthorizer.bind(db) : null;
    const provider = route.startsWith("claude-") ? "claude" : "codex";
    const port = memoryPort(provider, attempt, route, {
      onOpen(signal) {
        if (!verify && stage === "reentrant-open" && !injected) {
          injected = true;
          assert.throws(() => port.open(signal));
          ready();
        }
        if (!verify && stage === "other-open" && !injected) {
          injected = true;
          const other = memoryPort(provider, attempt, route);
          try { other.open(signal); } catch { nestedRejected = true; }
        }
      },
      events(packets) {
        if (observe && (stage === "observation-result" || stage === "observation-retry")) {
          injected = true;
          return [observationSummary(observe, route), ...packets];
        }
        if (verify || stage !== "previous-packet") return packets;
        const { request, binding } = packets[0];
        injected = true;
        return previous.map(event => ({ ...event, request, binding }));
      },
      measure(at, sample) {
        if (observe && stage === "observation-meter" && at === "final") {
          injected = true;
          return observationSummary(observe, route);
        }
        if (!verify && stage === "meter-copy" && at === "final") {
          injected = true;
          return { ...sample };
        }
        return !verify && stage.endsWith("-fail") && at === "final" ? { ...sample, debit: 1 } : sample;
      },
    });
    const execute = prepareRecordedSimulation(route, attempt, journal);
    if (!verify && stage === "claim-readonly") db.exec("PRAGMA query_only=ON");
    if (!verify && stage === "claim-replaced") {
      const replacement = new TrialDatabase(file);
      try {
        const revived = new ResearchJournal(replacement, "restore");
        assert.equal(revived.audit().freeze, "ISSUED");
      } finally { replacement.close(); }
    }
    return execute({
      ...port,
      now() {
        if (stage === "last-revoke" && finalObservation && ++reads === 2) injected = true;
        if (!verify && stage === "observe-expired" && injected) return 100;
        return port.now();
      },
      observe(at) {
        if (observe && stage === "observation-grant" && at === "prepare") {
          injected = true;
          return observationSummary(observe, route);
        }
        if (!verify && at === stage) ready();
        if (!verify && stage === "observe-expired" && at === "submit" && db.isTransaction && ++submitReads === 3) {
          injected = true;
        }
        finalObservation = !verify && at === "settled" && db.isTransaction;
        if (finalObservation && endGuard) {
          // 시험 DB의 잠정 기록만 남은 채 연결이 끝나고 정리 기회 없이 종료되는 경우.
          endGuard(null);
          db.exec("COMMIT");
          assert.equal(db.isTransaction, false);
          ready();
        }
        if (finalObservation && stage === "blocked-commit" && !injected) {
          injected = true;
          assert.throws(() => db.exec("COMMIT"));
          assert.equal(db.isTransaction, true);
          ready();
        }
        if (finalObservation && (stage === "last-revoke" || stage === "finalized-revoked") && injected) return null;
        const obs = port.observe(at);
        if (!verify && stage === "update" && at === "receive") {
          obs.evidence.facts = { ...obs.evidence.facts, session: "expired", quota: "exhausted" };
        }
        return obs;
      },
    });
  }
  if (!verify) {
    if (stage.startsWith("replace-") || stage.startsWith("nested-")) {
      boundaryStop(journal, origin, prepareRecordedSimulation);
    }
    const committed = installStop();
    if (stage.startsWith("finalized-")) {
      let active;
      const issue = journal.issue.bind(journal);
      journal.issue = (route, attempt) => {
        const grant = issue(route, attempt);
        return () => active = grant();
      };
      db.function("changed", () => {
        injected = true;
        if (stage === "finalized-nested" && active) {
          try { active.finish("PASS", {}, () => true); } catch { nestedRejected = true; }
        }
        return 0;
      });
      db.exec("CREATE TEMP TRIGGER late_change AFTER INSERT ON research_finalized " +
        "WHEN NEW.outcome='PASS' BEGIN SELECT changed(); END");
    }
    if (stage === "previous-packet") {
      // 과거 패킷은 같은 프로세스에서만 보유한다. 임시 DB에는 판정만 남는다.
      const prior = prepareSimulation("codex", 1, origin)(memoryPort("codex", 1, origin, {
        events(packets) { previous = packets; return packets; },
      }));
      assert.equal(prior.status, "PASS");
      assert.equal(previous.length, 3);
      assert.deepEqual(counts(), [1, 1, 1]);
    }
    if (stage === "lease-other") {
      const issue = journal.issue.bind(journal);
      journal.issue = () => issue(origin, 1);
      const denied = run("codex-cli", 1);
      assert.deepEqual([denied.firstStop, denied.sent, denied.result], ["journal", 0, null]);
      assert.deepEqual(journal.inspect(), [{ route: origin, attempt: 1, outcome: "CHECKING" }]);
      ready();
    }
    const result = run(origin, 1);
    if (stage === "after-commit-pass") {
      assert.ok(committed());
      assert.deepEqual([result.status, result.sent, db.isTransaction], ["PASS", 1, false]);
      assert.deepEqual(db.prepare("SELECT route,attempt FROM main.research_success").all().map(r => ({ ...r })),
        [{ route: origin, attempt: 1 }]);
      ready();
    }
    if (stage.startsWith("finalized-")) {
      assert.ok(injected);
      if (stage === "finalized-nested") assert.ok(nestedRejected);
      assert.deepEqual([result.status, result.result, result.sent, db.isTransaction], ["BLOCKED", null, 1, false]);
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM research_finalized").get().n, 0);
      assert.equal(journal.audit().freeze, "IN_FLIGHT");
      ready();
    }
    if (["other-open", "observe-expired", "previous-packet", "observation-grant", "observation-result"].includes(stage)) {
      assert.ok(injected);
      if (stage === "other-open") assert.ok(nestedRejected);
      const expected = {
        "other-open": ["BLOCKED", "open", 0, 0, 0],
        "observe-expired": ["BLOCKED", "submit", 1, 0, 0],
        "previous-packet": ["FAIL", "invalid_event", 1, 1, 1],
        "observation-result": ["FAIL", "invalid_event", 1, 1, 1],
        "observation-grant": ["BLOCKED", "prepare", 0, 0, 0],
      }[stage];
      assert.deepEqual([result.status, result.firstStop, result.created, result.sent, result.received], expected);
      assert.equal(result.result, null);
      assert.equal(db.isTransaction, false);
      assert.equal(journal.audit().freeze, result.status);
      ready();
    }
    if (stage === "last-revoke" || stage === "meter-copy" || stage === "observation-meter") {
      assert.ok(injected);
      assert.deepEqual([result.status, result.firstStop, result.result, result.sent, db.isTransaction],
        ["BLOCKED", stage === "last-revoke" ? "settled" : "billing", null, 1, false]);
      assert.equal(journal.audit().freeze, stage === "last-revoke" ? "IN_FLIGHT" : "BLOCKED");
      ready();
    }
    if (stage.startsWith("claim-")) {
      assert.equal(result.firstStop, "journal");
      assert.equal(db.isTransaction, false);
      if (stage === "claim-quarantine") {
        assert.equal(db.prepare("SELECT quarantined FROM research_session").get().quarantined, 1);
        assert.equal(db.prepare("DELETE FROM research_quarantine").run().changes, 1);
      } else {
        assert.equal(db.prepare("SELECT count(*) AS n FROM main.research_admissions").get().n, 1);
        if (stage === "claim-replaced") assert.throws(() => journal.inspect(), /연구 시도 원장/);
        else assert.deepEqual(journal.inspect(), []);
      }
      ready();
    }
    if (stage.startsWith("proof-")) {
      assert.equal(result.status, "PASS");
      assert.equal(journal.audit().proofs[0]?.billing, "PASS");
      if (stage === "proof-phase" || stage === "proof-received") {
        // 사건과 판정 양쪽을 바꿔도 단계·경로 계약과 모순되면 복원을 거절해야 한다.
        const [key, from, to] = stage === "proof-phase" ? ["sent", 1, 0] : ["received", 3, 4];
        const phase = () => JSON.parse(db.prepare("SELECT phase FROM research_proofs").get().phase);
        assert.equal(phase()[key], from);
        const edit = ['"' + key + '":' + from, '"' + key + '":' + to];
        assert.equal(db.prepare("UPDATE research_proofs SET phase=replace(phase,?,?)").run(...edit).changes, 1);
        assert.equal(db.prepare("UPDATE research_events SET verdict=replace(verdict,?,?) WHERE outcome='PASS'")
          .run(...edit).changes, 1);
        assert.equal(phase()[key], to);
        assert.deepEqual(JSON.parse(db.prepare("SELECT verdict FROM research_events WHERE outcome='PASS'").get().verdict).phase,
          phase());
      } else {
        const sql = stage === "proof-changed" ? "UPDATE research_proofs SET billing='BLOCKED'" : "DELETE FROM research_proofs";
        assert.equal(db.prepare(sql).run().changes, 1);
      }
      assert.equal(db.isTransaction, false);
      ready();
    }
    throw new Error("강제 종료 지점 누락");
  }

  const outcome = stage === "prepare" || stage === "lease-other" ? "CHECKING" :
    ["meter-copy", "other-open", "observe-expired", "replace-enter", "replace-submit",
      "observation-grant", "observation-meter"].includes(stage) ? "BLOCKED" :
    stage === "after-commit-pass" ? "PASS" :
    ["after-commit-fail", "previous-packet", "observation-result"].includes(stage) ? "FAIL" : "IN_FLIGHT";
  const expected = stage.startsWith("claim-") ? [] : [{ route: origin, attempt: 1, outcome }];
  assert.deepEqual(journal.inspect(), expected);
  const audit = journal.audit();
  assert.equal(audit.freeze, stage.startsWith("claim-") ? "ISSUED" : outcome === "PASS" ? null : outcome);
  const marks = {
    "other-open": ["NOT_RUN", "NOT_RUN", "NOT_RUN", "NOT_RUN", "NOT_RUN", "NOT_RUN"],
    "replace-enter": ["NOT_RUN", "NOT_RUN", "NOT_RUN", "NOT_RUN", "NOT_RUN", "NOT_RUN"],
    "replace-submit": ["NOT_RUN", "NOT_RUN", "PASS", "PASS", "NOT_RUN", "NOT_RUN"],
    "observe-expired": ["NOT_RUN", "NOT_RUN", "PASS", "PASS", "NOT_RUN", "NOT_RUN"],
    "previous-packet": ["NOT_RUN", "FAIL", "PASS", "PASS", "NOT_RUN", "PASS"],
    "observation-result": ["NOT_RUN", "FAIL", "PASS", "PASS", "NOT_RUN", "PASS"],
    "observation-grant": ["NOT_RUN", "NOT_RUN", "NOT_RUN", "NOT_RUN", "NOT_RUN", "NOT_RUN"],
  }[stage] ?? ["PASS", "PASS", "PASS", "PASS", "PASS", outcome];
  const [response, terminal, exit, cleanup, verification, billing] = marks;
  assert.deepEqual(audit.proofs, ["PASS", "FAIL", "BLOCKED"].includes(outcome) ? [{
    route: origin, attempt: 1, outcome, response, terminal, exit, cleanup, verification, billing,
  }] : []);
  // 동일한 승인 번호와, 별도 번호를 가진 네 후보 모두에 대해 생성·전송을 직접 계측한다.
  const blocked = outcome === "PASS" ? [origin] : [origin, ...routes];
  for (const [index, route] of blocked.entries()) {
    const result = run(route, index + 1);
    assert.deepEqual([result.firstStop, result.result, result.created, result.sent], ["journal", null, 0, 0]);
  }
  assert.deepEqual(journal.inspect(), expected);
  assert.deepEqual(journal.audit(), audit);
  assert.deepEqual(counts(), none);
  if (outcome === "PASS") {
    beforeNewApproval = counts();
    const fresh = run(origin, 2);
    assert.deepEqual([fresh.status, fresh.created, fresh.sent, ...counts()], ["PASS", 1, 1, 1, 1, 1]);
    assert.deepEqual(journal.inspect(), [...expected, { route: origin, attempt: 2, outcome: "PASS" }]);
  }
}

if (stage === "control") {
  assert.ok(verify);
  assert.equal(matchesBuild(sha(inputDigest)), false);
  const { prepareSimulation } = await import("../research-dist/qualification/trial.js");
  const result = prepareSimulation("codex", 1)(memoryPort("codex"));
  assert.equal(result.status, "PASS");
  assert.deepEqual(counts(), [1, 1, 1]);
  const { openMemory } = await import("../research-dist/providers/mock-protocol.js");
  const shared = openMemory(new AbortController().signal, () => []);
  shared.send(null);
  shared.close();
  assert.deepEqual(counts(), [2, 2, 2]);
  // 판정상 전달 0건만 확인하면 놓치는 생성·송신·종료를 같은 계측 함수가 검출하는지 대조한다.
  const { prepareRecordedTransfer, syntheticTransfer } = await import("../research-dist/qualification/transfer.js");
  const control = new TrialDatabase(":memory:");
  try {
    const pair = ["codex-cli", "claude-cli", 1];
    const inspect = prepareRecordedTransfer(...pair, control, "create");
    let injected = false;
    assert.throws(() => checkNoTransfer(inspect, () => {
      if (!injected) {
        injected = true;
        const extra = openMemory(new AbortController().signal, () => []);
        extra.send(null);
        extra.close();
      }
      return syntheticTransfer(...pair);
    }, () => 10), /공유 승인 검사 중 대역 동작 검출/);
    assert.deepEqual(counts(), [3, 3, 3]);
  } finally { control.close(); }
  writeSync(1, "CONTROL:" + counts().join(":") + "\n");
} else {
  db = new TrialDatabase(file);
  try {
    if (stage.startsWith("transfer-")) await transfer();
    else if (stage.startsWith("compound-")) await compound();
    else if (stage.startsWith("settlement-")) await settlement();
    else if (stage.startsWith("decision-")) await decision();
    else await simulation();
  } finally { db.close(); }
  assert.ok(verify);
  process.once("exit", () => {
    const total = counts();
    const prior = beforeNewApproval ?? total;
    assert.deepEqual(prior, none);
    assert.deepEqual(total, stage === "after-commit-pass" ? [1, 1, 1] : none);
    writeSync(1, "RECOVERED:" + stage + ":" + [...prior, ...total].join(":") + "\n");
  });
}
