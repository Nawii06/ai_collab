import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { app } from "electron";
import { createWindow } from "../dist/main/window.js";
import { Session } from "../dist/main/session.js";
import { MockProcess } from "../dist/providers/mock-process.js";
import { CleanupFailure, CliFailure } from "../dist/providers/failure.js";
import { defaultSharing } from "../dist/core/collaboration.js";
import { begin, prepare, startStopping, markUncertain, clockRisk } from "../dist/core/room-state.js";
import { toolRef } from "../dist/core/tools.js";
import { ToolDesk } from "../dist/main/tools.js";
import { TemporaryFiles } from "../dist/tools/workspace.js";
import { SqliteStore } from "../dist/storage/sqlite.js";

const [dir, phase, prior] = process.argv.slice(-3);
assert.equal(dirname(realpathSync(dir)), realpathSync(tmpdir()));
assert.match(basename(dir), /^ai-collab-restart-[a-z0-9]{6}$/i);
app.setPath("userData", dir);
// SQLite와 시험 지점은 유지하고 강제 종료로 깨질 수 있는 Chromium 임시 캐시만 매번 분리한다.
app.setPath("sessionData", mkdtempSync(join(dir, "web-")));
app.enableSandbox();
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("dns-prefetch-disable");
const fixture = join(dir, "checkpoint.json");
const saved = () => JSON.parse(readFileSync(fixture, "utf8"));
const ref = work => ({ taskId: work.taskId, attemptId: work.attemptId });

// DB를 열기 전부터 두 경계를 직접 계측한다. 저장된 호출 수, 예약·결과 비교와 독립이다.
function monitor() {
  const proto = MockProcess.prototype;
  const { readModel, run } = proto;
  let reads = 0, starts = 0;
  const observeRequest = proto.readModel = function(...args) { reads++; return readModel.apply(this, args); };
  const observeStart = proto.run = function(...args) { starts++; return run.apply(this, args); };
  return () => {
    assert.equal(proto.readModel, observeRequest, "복구 도중 대역 요청 계측기 교체");
    assert.equal(proto.run, observeStart, "복구 도중 실행기 계측기 교체");
    proto.readModel = readModel;
    proto.run = run;
    assert.deepEqual([reads, starts], [0, 0], "복구 중 자동 재전송");
    return [reads, starts];
  };
}
const stopMonitor = prior === "start" ? undefined : monitor();
let measured = false;
function measure() {
  assert.ok(stopMonitor && !measured);
  const counts = stopMonitor();
  measured = true;
  process.stdout.write("REPLAY_CHECK:" + prior + ":" + counts.join(":") + "\n");
}
async function quiet(ms = 80) {
  assert.ok(stopMonitor && !measured);
  await delay(ms);
  // 대기 종료는 권한 부여가 아니다. 화면 전환과 거절된 입력까지 관찰한다.
  assert.equal(measured, false);
}

function interrupt(data) {
  // 복구 도중 재종료 지점은 동기 트랜잭션 안에서 즉시 계측을 마친다.
  if (["recover-run", "recover-clock", "recover-hold"].includes(phase)) measure();
  if (stopMonitor) assert.ok(measured, "먼저 이전 중단 지점의 계측을 확인하세요.");
  writeFileSync(fixture, JSON.stringify(data));
  process.stdout.write("READY_TO_INTERRUPT:" + phase + "\n");
  // 부모가 종료하기 전에 다음 단계가 진행되면 시험 자체가 실패해야 한다.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
  throw new Error("비정상 종료 시험 시간 초과");
}

function migration(work) {
  const legacy = join(dir, "old.sqlite");
  const db = new DatabaseSync(legacy);
  db.exec("CREATE TABLE tasks(task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL, snapshot TEXT NOT NULL, UNIQUE(project_id, request_id)) STRICT; PRAGMA user_version = 1");
  db.prepare("INSERT INTO tasks VALUES(?,?,?,?)").run(work.taskId, work.task.projectId, work.requestId, JSON.stringify(work));
  db.close();
  const migrated = new SqliteStore(legacy);
  assert.deepEqual(migrated.latest("project-a"), work);
  migrated.close();
  const backups = readdirSync(dir).filter(file => file.startsWith("old.sqlite.v1-"));
  assert.equal(backups.length, 1);
  const backup = new DatabaseSync(join(dir, backups[0]), { readOnly: true });
  assert.equal(backup.prepare("PRAGMA user_version").get().user_version, 1);
  assert.deepEqual(JSON.parse(backup.prepare("SELECT snapshot FROM tasks").get().snapshot), work);
  backup.close();

  // v2 사건 색인 하나가 누락되면 이관 전체를 취소한다. 별도 사본에서만 합성 색인을 복원한다.
  const invalid = join(dir, "invalid.sqlite");
  const source = new DatabaseSync(invalid);
  source.exec(`CREATE TABLE tasks(task_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL,
      snapshot TEXT NOT NULL, UNIQUE(project_id, request_id)) STRICT;
    CREATE TABLE selection(id INTEGER PRIMARY KEY, project_id TEXT NOT NULL) STRICT;
    INSERT INTO selection VALUES(1,'project-a');
    CREATE TABLE events(event_id TEXT PRIMARY KEY, task_id TEXT REFERENCES tasks(task_id), seq INTEGER,
      UNIQUE(task_id, seq)) STRICT;
    PRAGMA user_version = 2`);
  const old = structuredClone(work);
  old.task.workflow = "review";
  for (const key of ["revision", "attempts", "maxAttempts"]) delete old[key];
  const snapshot = JSON.stringify(old);
  source.prepare("INSERT INTO tasks VALUES(?,?,?,?)").run(old.taskId, old.task.projectId, old.requestId, snapshot);
  for (const e of old.events.slice(0, -1)) source.prepare("INSERT INTO events VALUES(?,?,?)").run(e.eventId, e.taskId, e.seq);
  source.close();
  assert.throws(() => new SqliteStore(invalid));
  const copies = readdirSync(dir).filter(file => file.startsWith("invalid.sqlite.v2-"));
  assert.equal(copies.length, 1);
  const preserved = new DatabaseSync(invalid, { readOnly: true });
  assert.equal(preserved.prepare("PRAGMA user_version").get().user_version, 2);
  assert.equal(preserved.prepare("SELECT snapshot FROM tasks").get().snapshot, snapshot);
  assert.equal(preserved.prepare("SELECT name FROM sqlite_schema WHERE name='task_ledger'").get(), undefined);
  preserved.close();
  const restored = join(dir, "repaired.sqlite");
  copyFileSync(join(dir, copies[0]), restored);
  const repair = new DatabaseSync(restored);
  const last = old.events.at(-1);
  repair.prepare("INSERT INTO events VALUES(?,?,?)").run(last.eventId, last.taskId, last.seq);
  repair.close();
  const recovered = new SqliteStore(restored);
  assert.equal(recovered.latest("project-a"), null);
  const [history] = recovered.history("project-a");
  assert.ok(history.legacy);
  assert.equal(history.task.workflow, "cross");
  assert.deepEqual(history.events, old.events);
  assert.equal(history.calls, old.calls);
  recovered.close();
}

async function reservations() {
  const file = join(dir, "reservations.sqlite");
  const store = new SqliteStore(file);
  if (phase === "reserved") {
    const room = new Session(({ current }) => {
      if (current.calls === 2 && current.turns.length === 0 &&
          current.attempts.every(a => a.status === "reserved")) {
        interrupt({ ids: current.attempts.map(a => a.attemptId) });
      }
    }, 1, store);
    room.create({ requestId: randomUUID(), request: "예약 직후 중단 시험", assignment: "auto", writer: "codex",
      workflow: "cross", scenario: "normal", sharing: defaultSharing("budget") });
    await delay(5000);
    assert.fail("예약 중단점 누락");
  }
  const copies = [];
  const room = new Session(() => {}, 1, store, text => copies.push(text));
  const initial = room.snapshot();
  await quiet(100);
  assert.deepEqual(room.snapshot(), initial);
  const desk = () => room.snapshot().handoff;
  const update = action => room.updateHandoff({ taskId: desk().taskId, revision: desk().revision, ...action }).handoff;
  function issue(provider) {
    const { previewId, replyTo } = desk().cards[provider].preview;
    return update({ action: "issue", provider, previewId, reviewed: true, subscriptionOnly: true, reshare: !!replyTo });
  }
  const paste = provider => update({ action: "paste", provider,
    attemptId: desk().cards[provider].ticket.attemptId, text: "9명, 18000000원" });
  if (phase === "manual") {
    const { current } = initial;
    assert.equal(current.status, "paused");
    assert.equal(current.turns.length, 0);
    assert.equal(current.calls, 2);
    assert.deepEqual(current.attempts.map(a => a.attemptId), saved().ids);
    assert.ok(current.attempts.every(a => a.status === "interrupted"));
    assert.deepEqual(initial.confirmed[current.taskId], []);
    room.cancel(ref(current));
    room.prepareHandoff({ projectId: "project-a", requestId: randomUUID(), request: "비저장표식",
      subject: "budget", assignment: "auto", writer: "codex", aliases: { codex: "A", claude: "B" },
      workflow: "cross", maxRounds: 1 });
    for (const p of ["codex", "claude"]) { issue(p); paste(p); }
    const view = issue("codex");
    assert.equal(view.used, 3);
    assert.equal(view.attempts[2].phase, "revision");
    measure();
    interrupt({ taskId: view.taskId, revision: view.revision, provider: "codex",
      attemptId: view.cards.codex.ticket.attemptId, previewId: view.cards.codex.preview.previewId });
  }
  const { previewId, ...previous } = saved();
  assert.equal(desk().status, "paused");
  assert.equal(desk().used, 3);
  assert.equal(desk().cards.codex.confirmAgain, true);
  assert.doesNotMatch(JSON.stringify(initial), /비저장표식|18000000원/);
  assert.throws(() => room.copyHandoff(previous));
  update({ action: "resume" });
  assert.throws(() => paste("codex"));
  assert.throws(() => room.copyHandoff({ ...previous, revision: desk().revision }));
  assert.throws(() => update({ action: "issue", provider: "codex", previewId,
    reviewed: true, subscriptionOnly: true, reshare: true }));
  const confirmed = issue("codex");
  assert.equal(confirmed.used, 3);
  assert.equal(confirmed.cards.codex.ticket.attemptId, previous.attemptId);
  paste("codex");
  issue("claude");
  const finished = paste("claude");
  assert.equal(finished.status, "completed");
  assert.equal(finished.used, 4);
  assert.equal(finished.rounds, 1);
  assert.equal(room.snapshot().handoffHistory[0].imported, 4);
  assert.equal(copies.length, 0);
  room.dispose();
  const check = new DatabaseSync(file, { readOnly: true });
  assert.equal(check.prepare("PRAGMA user_version").get().user_version, 4);
  assert.equal(check.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  const links = check.prepare("SELECT attempt_id, reply_to FROM attempts WHERE task_id=? ORDER BY ordinal").all(finished.taskId);
  assert.deepEqual(links.map(a => a.reply_to), [null, null, links[1].attempt_id, links[2].attempt_id]);
  assert.doesNotMatch(check.prepare("SELECT snapshot FROM tasks WHERE task_id=?").get(finished.taskId).snapshot,
    /비저장표식|18000000원/);
  check.close();
  console.log("T04-C · 예약 직후 2건 유지, 인계 3→3→4건, 재공유 재확인, 복사 0건, 원문 보존 0건");
}

async function interruptedCopy(locked = false) {
  const file = join(dir, locked ? "locked-copy.sqlite" : "copies.sqlite");
  const db = new DatabaseSync(file);
  const store = new SqliteStore(db);
  let orderId;
  const files = new TemporaryFiles(dir);
  const room = new Session(() => {}, 1, store);
  let writes = 0;
  const open = files.open.bind(files);
  files.open = id => {
    const vault = open(id);
    return {
      inputRoot: vault.inputRoot, outputRoot: vault.outputRoot,
      read: vault.read.bind(vault), inspect: vault.inspect.bind(vault), plan: vault.plan.bind(vault),
      exists: vault.exists.bind(vault),
      sourceStamp: vault.sourceStamp.bind(vault),
      write(...args) {
        writes++;
        vault.write(...args);
        if (phase === "locked-copy") {
          assert.ok(db.isTransaction && orderId && writes === 1);
          interrupt({ id: orderId });
        }
      },
    };
  };
  const desk = new ToolDesk(store, () => room.snapshot(), files);
  if (phase === "copy" || phase === "locked-copy") {
    room.create({ requestId: randomUUID(), request: "합성 사본 중단 시험", assignment: "auto", writer: "codex",
      projectId: "project-a", workflow: "cross", subject: "budget", scenario: "normal", sharing: defaultSharing("budget") });
    for (let i = 0; i < 100 && room.snapshot().current?.status !== "completed"; i++) await delay(20);
    const scope = toolRef(room.snapshot().current);
    const space = desk.execute("prepareFiles", scope).files;
    assert.ok(space, "격리 폴더 생성 실패");
    const { pending } = desk.execute("previewCopy", { ...scope, fileId: space.fileId, name: "예산-A-검산.md", format: "md" });
    assert.ok(pending);
    orderId = pending.id;
    // 배타적 쓰기와 대조가 끝났지만 결과 사건을 기록하기 직전인 경계에서만 멈춘다.
    const move = store.copies.move.bind(store.copies);
    store.copies.move = (ticket, from, to) => {
      if (!locked && from === "writing" && to === "saved" && writes === 1) interrupt({ id: ticket.id });
      return move(ticket, from, to);
    };
    const intercepted = store.copies.move;
    store.copies.move = (...args) => {
      const at = intercepted(...args);
      assert.ok(Number.isSafeInteger(at), "사본 전이의 반환 시각 누락");
      return at;
    };
    desk.execute("decideCopy", { ...scope, id: pending.id, fingerprint: pending.fingerprint, choice: "save" });
    assert.fail("저장 직후 중단 지점 누락");
  }
  const scope = toolRef(room.snapshot().current);
  const { id } = saved();
  const view = desk.execute("readCopy", { ...scope, id });
  await quiet();
  assert.deepEqual(view.copies.map(c => [c.id, c.state]), [[id, "matched"]]);
  assert.match(view.content, /9명.*18,000,000원/);
  assert.deepEqual(readdirSync(view.files.output), ["예산-A-검산.md"]);
  assert.equal(writes, 0);
  const check = new DatabaseSync(file, { readOnly: true });
  assert.deepEqual(check.prepare("SELECT state FROM copy_events WHERE id=? ORDER BY seq").all(id).map(e => e.state),
    ["pending", "approved", "intent", "writing", "matched"]);
  check.close();
  room.dispose();
  measure();
  console.log("T05-B PASS · 저장 직후 강제 종료 1회, 승인·의도 각 1건, 재시작 대조 일치 1건, 재작성 0건");
}

// 중단 의도의 커밋만 남은 시점에서 강제 종료한다. 다음 프로세스는 실행 전 이를 먼저 정리해야 한다.
async function interruptedFence() {
  const db = new DatabaseSync(join(dir, "fence.sqlite"));
  if (phase !== "fence-cancel") {
    const { taskId, intent } = saved();
    assert.equal(db.prepare("SELECT intent FROM stop_fences WHERE task_id=?").get(taskId).intent, intent);
    assert.throws(() => new SqliteStore(db), /합성 오류/);
    assert.equal(db.prepare("SELECT count(*) n FROM stop_fences").get().n, 1);
    db.exec("DROP TRIGGER fail_snapshot");
  }
  const room = new Session(() => {}, 1000, new SqliteStore(db));
  if (phase !== "fence-cancel") {
    const { taskId, intent } = saved();
    const { current } = room.snapshot();
    assert.equal(current.taskId, taskId);
    assert.equal(current.status, "cancelled");
    assert.equal(current.stopIntent, intent);
    if (intent === "risk") assert.match(current.error, /Claude.*신원 변경/);
    assert.equal(current.calls, 0);
    assert.throws(() => room.resume(ref(current)));
    assert.equal(db.prepare("SELECT count(*) n FROM stop_fences").get().n, 0);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    await quiet(1050);
    console.log("08-1 저장 실패 직후 강제 종료 PASS ·", intent, "· 재개 차단, 재전송 0건");
  }
  if (phase === "cancel") {
    room.dispose();
    measure();
    return;
  }
  if (phase === "fence-risk") measure();
  const current = room.create({ requestId: randomUUID(), request: "합성 저장 실패", assignment: "auto",
    writer: "codex", workflow: "cross", scenario: "normal", sharing: defaultSharing("budget") }).current;
  room.pause(ref(current));
  db.exec("CREATE TRIGGER fail_snapshot BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
  const intent = phase === "fence-risk" ? "risk" : "cancel";
  assert.throws(() => intent === "risk" ? room.reportRisk("claude", "identity", ref(current)) : room.cancel(ref(current)), /저장/);
  assert.equal(room.snapshot().current.stopIntent, intent);
  interrupt({ taskId: current.taskId, intent });
}

// 별도 DB에서 종료 요청이 저장된 직후 프로세스를 종료한다. 승인이나 답을 다시 보내지 않는다.
async function interruptedStop() {
  if (phase !== "cancel") {
    const checkpoint = saved();
    const expected = phase === "risk" ? "cancel" : "risk";
    const room = new Session(() => {}, 1, new SqliteStore(join(dir, "stop-" + expected + ".sqlite")));
    assert.equal(checkpoint.intent, expected);
    const work = room.snapshot().current;
    assert.equal(work.taskId, checkpoint.taskId);
    assert.equal(work.stopIntent, expected);
    assert.equal(work.status, "uncertain");
    assert.match(room.snapshot().executionBlocked, /종료 미확정/);
    assert.equal(work.calls, 2);
    assert.equal(work.turns.length, 1);
    assert.equal(work.attempts.filter(a => a.status === "uncertain").length, 1);
    if (expected === "risk") assert.match(work.error, /Claude.*비용 차단/);
    else assert.match(work.events.at(-2).summary, /취소/);
    assert.throws(() => room.resume(ref(work)));
    assert.throws(() => room.retry(ref(work)));
    await quiet();
    assert.deepEqual(room.snapshot().current, work);
    room.dispose();
    measure();
    console.log("08-1 중단 복구 PASS ·", expected, "· 확정 1건, 종료 미확정 1건, 재전송 0건");
  }
  if (phase === "copy") return;
  const store = new SqliteStore(join(dir, "stop-" + phase + ".sqlite"));
  const room = new Session(({ current }) => {
    if (current.status === "stopping") interrupt({ taskId: current.taskId, intent: current.stopIntent });
    if (current.status === "running" && current.calls === 2 && current.turns.length === 1) {
      if (phase === "cancel") room.cancel(ref(current));
      else room.reportRisk("claude", "cost", ref(current));
    }
  }, 1, store);
  room.create({ requestId: randomUUID(), request: "합성 중단 복구", assignment: "auto", writer: "codex",
    workflow: "cross", scenario: "normal", sharing: defaultSharing("budget") });
  await delay(5000);
  assert.fail("종료 요청 저장 지점 누락");
}

function sample(projectId = "project-a", scenario = "normal") {
  return { requestId: randomUUID(), request: "합성 예산 검산", projectId, assignment: "auto",
    writer: "codex", workflow: "cross", scenario, sharing: defaultSharing("budget") };
}

async function startTask(win, scenario) {
  for (let i = 0; i < 150; i++) {
    if (await win.webContents.executeJavaScript(`(async () => {
      const select = document.getElementById("scenario");
      const run = document.querySelector("[data-testid=run]");
      if (!select || !run || run.disabled || !document.getElementById("request")) return false;
      select.value = ${JSON.stringify(scenario)};
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise(resolve => requestAnimationFrame(resolve));
      return select.value === ${JSON.stringify(scenario)};
    })()`)) return nativeClick(win, "run");
    await delay(30);
  }
  assert.fail("최초 업무 지시 화면을 찾지 못했습니다.");
}

// 시험 전용 DB에서 쓰기 잠금 중 사망, 복구 재중단, 두 표식 손상, 기한·종료·비용 위험을 주입한다.
async function boundaryRecovery() {
  const chain = ["hold-locked", "recover-hold", "idle-marks", "expired-wait", "cancel-exception", "batch-cost", "torn-run"];
  const index = chain.indexOf(phase);
  if (index < 0) return;
  if (index) {
    assert.equal(prior, chain[index - 1]);
    const file = join(dir, (prior === "recover-hold" ? "hold-locked" : prior) + ".sqlite");
    const db = new DatabaseSync(file);
    const expected = saved();
    if (phase === "recover-hold") {
      assert.match(readFileSync(file + ".risk-hold", "utf8"), /비용 차단/);
      db.function("hold_boundary", () => interrupt({ ...expected, midway: true }));
      db.exec("CREATE TEMP TRIGGER halfway AFTER UPDATE ON tasks BEGIN SELECT hold_boundary(); END");
      new SqliteStore(db);
      assert.fail("공통 철회 복구 중단점 누락");
    }
    if (prior === "idle-marks") {
      for (let i = 0; i < 2; i++) assert.throws(() => new SqliteStore(db), /실행/);
      assert.equal(db.prepare("SELECT count(*) n FROM attempts WHERE status='reserved'").get().n, 1);
      assert.equal(db.prepare("SELECT count(*) n FROM execution_proof WHERE entered=1").get().n, 2);
      db.close();
    } else {
      const now = Date.now;
      if (prior === "expired-wait") Date.now = () => expected.issued + 58_000;
      try {
        const room = new Session(() => {}, 1, new SqliteStore(db));
        const { current, reapproval } = room.snapshot();
        assert.equal(current.taskId, expected.id);
        assert.equal(reapproval, undefined);
        assert.equal(current.turns.length, 0);
        assert.throws(() => room.resume(ref(current)));
        if (prior === "cancel-exception") {
          assert.equal(current.status, "uncertain");
          assert.equal(current.stopIntent, "cancel");
          assert.match(room.selectProject("project-a").executionBlocked, /종료 미확정/);
        } else {
          assert.equal(current.status, "cancelled");
          assert.equal(current.stopIntent, "risk");
          if (prior === "expired-wait") assert.match(current.error, /시각 이상|유효 시간/);
          else {
            if (prior === "recover-hold") assert.equal(expected.midway, true);
            assert.match(current.error, prior === "batch-cost" ? /검증 실패/ : /비용 차단/);
            const other = room.selectProject("project-a").current;
            assert.match(other.error, /비용 차단/);
            assert.equal(other.calls, 0);
            assert.throws(() => room.resume(ref(other)));
          }
        }
        assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
        room.dispose();
      } finally { Date.now = now; }
    }
    await quiet();
    measure();
  }
  if (phase === "torn-run") return;
  const file = join(dir, phase + ".sqlite");
  const db = new DatabaseSync(file);
  const store = new SqliteStore(db);
  if (phase === "expired-wait") {
    const input = sample();
    input.sharing.claude.minutes = 1;
    const approval = new Session(() => {}, 1000, store);
    const task = approval.create(input).current;
    approval.pause(ref(task));
    const issued = task.grant.issued;
    Date.now = () => issued + 61_000;
    store.saveStops = () => {
      assert.ok(store.waitClock(store.latest("project-a")).elapsed >= 60_000);
      interrupt({ id: task.taskId, issued });
    };
    new Session(() => {}, 1, store);
    assert.fail("만료 관측 후 중단점 누락");
  }
  const room = new Session(({ current }) => {
    if (phase === "idle-marks" && current?.turns.length === 1) {
      assert.equal(db.prepare("SELECT count(*) n FROM run_dispatch WHERE attempt_id IS NOT NULL").get().n, 1);
      db.exec("BEGIN IMMEDIATE; UPDATE run_fence SET task_id=NULL,ids=NULL; DELETE FROM run_dispatch; INSERT INTO run_dispatch VALUES(NULL); COMMIT");
      interrupt({ id: current.taskId });
    }
  }, 1, store);
  room.create(sample("project-a", "approval"));
  room.selectProject("project-b");
  if (phase === "hold-locked") {
    const { taskId: id } = room.create(sample("project-b", "approval")).current;
    const lock = new DatabaseSync(file);
    lock.exec("BEGIN IMMEDIATE");
    assert.throws(() => room.reportRisk("claude", "cost"), /저장/);
    assert.ok(room.snapshot().storageError && lock.isTransaction);
    assert.match(readFileSync(file + ".risk-hold", "utf8"), /비용 차단/);
    interrupt({ id });
  }
  let starts = 0;
  if (phase !== "idle-marks") {
    MockProcess.prototype.run = async (command, signal, output) => {
      starts++;
      if (phase === "batch-cost" && command.provider === "claude") {
        await Promise.resolve();
        assert.throws(() => output("stdout", Buffer.from('오류\n{"type":"credits_required"}\n')));
        assert.ok(signal.aborted);
      } else {
        await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
        if (phase === "cancel-exception" && command.provider === "codex") throw new Error("합성 미확정 종료");
      }
      return 1;
    };
  }
  const work = room.create(sample("project-b")).current;
  for (let i = 0; i < 200; i++) {
    await delay(10);
    const current = room.snapshot().current;
    if (phase === "cancel-exception" && starts === 2 && current.status === "running") room.cancel(ref(work));
    if (current.status === (phase === "cancel-exception" ? "uncertain" : "cancelled")) {
      assert.equal(starts, 2);
      interrupt({ id: work.taskId });
    }
  }
  assert.fail("복합 중단 지점 누락");
}

async function guardRecovery() {
  const points = ["torn-run", "torn-slot", "abort-null", "locked-copy", "response-write"];
  const index = points.indexOf(phase);
  if (index < 0) return;
  if (index === 0) {
    // 저장 수치를 바꾸지 않는 1건도 검출하는지 본 시험의 복구 구간과 분리해 검사한다.
    const assertIdle = monitor();
    const probe = new MockProcess(() => ({ chunks: [], exitCode: 1 }));
    await probe.run({ provider: "codex", purpose: "model", executable: "mock", args: [], input: "" },
      new AbortController().signal, () => {});
    assert.throws(assertIdle, /복구 중 자동 재전송/);
    console.log("BUG-077 대조 시험 PASS · 원장 밖 합성 실행기 진입 1건 검출");
  } else if (prior === "locked-copy") {
    return interruptedCopy(true);
  } else {
    assert.equal(prior, points[index - 1]);
    const db = new DatabaseSync(join(dir, prior + ".sqlite"));
    const id = saved().id;
    if (prior === "abort-null") {
      const room = new Session(() => {}, 1, new SqliteStore(db));
      const state = room.snapshot();
      assert.equal(state.current.taskId, id);
      assert.match(state.current.error, /검증 실패.*종료 미확정/);
      assert.equal(state.current.status, "uncertain");
      assert.equal(state.current.turns.length, 0);
      assert.match(room.selectProject("project-a").executionBlocked, /종료 미확정/);
      await quiet();
      room.dispose();
    } else {
      for (let i = 0; i < 2; i++) {
        assert.throws(() => new SqliteStore(db), /실행/);
        assert.equal(db.prepare("SELECT count(*) n FROM attempts WHERE task_id=? AND status='reserved'").get(id).n, 2);
        assert.equal(db.prepare("SELECT count(*) n FROM run_dispatch").get().n, prior === "torn-run" ? 2 : 1);
        assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
      }
      await quiet();
      db.close();
    }
  }
  if (index > 0) measure();
  if (phase === "locked-copy") return interruptedCopy(true);
  const db = new DatabaseSync(join(dir, phase + ".sqlite"));
  const room = new Session(() => {}, 1, new SqliteStore(db));
  room.create(sample("project-a", "approval"));
  room.selectProject("project-b");
  let starts = 0;
  MockProcess.prototype.run = async function(command, signal, output) {
    starts++;
    if (phase === "abort-null" && command.provider === "claude") {
      await Promise.resolve();
      assert.throws(() => output("stdout", Buffer.from("잘못된 형식\n")));
      return 1;
    }
    await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
    return null;
  };
  const id = room.create(sample("project-b")).current.taskId;
  for (let i = 0; i < 150 && (starts < 2 || phase === "abort-null" && room.snapshot().current.status !== "uncertain"); i++) {
    await delay(10);
  }
  assert.equal(starts, 2);
  if (phase === "abort-null") {
    assert.match(room.snapshot().current.error, /검증 실패.*종료 미확정/);
  } else {
    assert.equal(db.prepare("SELECT task_id FROM run_fence").get().task_id, id);
    assert.equal(db.prepare("SELECT count(*) n FROM run_dispatch").get().n, 2);
    if (phase === "torn-run") db.exec("UPDATE run_fence SET task_id=NULL,ids=NULL");
    else db.exec("DELETE FROM run_dispatch WHERE attempt_id=(SELECT attempt_id FROM run_dispatch LIMIT 1)");
  }
  interrupt({ id });
}

// 예약 커밋과 실행기 전달을 구분한다. 확인이 없는 종료는 재송신·재승인으로 풀지 않는다.
async function executionRecovery() {
  const phases = ["response-write", "lost-cleanup", "recover-run", "window-close", "clock-answer", "bad-answer", "close-pause"];
  const index = phases.indexOf(phase);
  if (index < 0) return;
  const previous = phases[index - 1];
  if (previous) {
    const name = previous === "recover-run" ? "lost-cleanup" : previous;
    const db = new DatabaseSync(join(dir, name + ".sqlite"));
    const expected = saved();
    assert.equal(db.prepare("SELECT task_id FROM run_fence").get().task_id, expected.id);
    if (phase === "recover-run") {
      db.function("abort_recovery", () => interrupt({ ...expected, recovering: true }));
      db.exec("CREATE TEMP TRIGGER midway AFTER UPDATE ON run_fence BEGIN SELECT abort_recovery(); END");
    }
    const room = new Session(() => {}, 1, new SqliteStore(db));
    const work = room.snapshot().current;
    await quiet();
    if (previous === "recover-run") assert.equal(expected.recovering, true);
    assert.equal(work.taskId, expected.id);
    assert.equal(work.calls, 2);
    assert.equal(work.turns.length, 0);
    assert.equal(work.status, "uncertain");
    assert.equal(work.attempts.filter(a => a.status === "uncertain").length, 2);
    assert.equal(db.prepare("SELECT task_id FROM run_fence").get().task_id, null);
    assert.match(room.snapshot().executionBlocked, /종료 미확정/);
    const parked = room.selectProject("project-a").current;
    assert.equal(measured, false, "BUG-087 프로젝트 전환 전에 계측이 종료됨");
    if (name === "clock-answer" || name === "bad-answer") {
      const reason = name === "clock-answer" ? /시각 이상/ : /비용 차단/;
      assert.match(work.error, reason);
      assert.match(parked.error, reason);
      assert.equal(parked.status, "cancelled");
    } else {
      assert.equal(parked.status, "paused");
      assert.throws(() => room.resume(ref(parked)), /종료 미확정/);
    }
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    room.dispose();
    measure();
    console.log("08-1 실행 중 복합 복구 PASS ·", previous, "· 종료 미확정 2건, 재전송 0건");
  }
  if (phase === "close-pause") return;
  const file = join(dir, phase + ".sqlite");
  const db = new DatabaseSync(file);
  const store = new SqliteStore(db);
  const room = new Session(() => {}, 3, store);
  room.create(sample("project-a", "approval"));
  room.selectProject("project-b");
  const run = MockProcess.prototype.run;
  let calls = 0;
  MockProcess.prototype.run = async function(command, signal, write) {
    calls++;
    if (command.provider === "claude" || phase === "window-close") {
      await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
      throw new CleanupFailure(["close_timeout"], new CliFailure("cancelled"));
    }
    if (phase === "bad-answer") {
      await delay(5);
      const text = JSON.stringify({ answer: null, events: [
        { provider: "codex", attempt: 1, seq: 1, type: "credits_required" },
      ] });
      write("stdout", Buffer.from(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text } }) + "\n"));
      return 1;
    }
    return run.call(this, command, signal, write);
  };
  if (phase === "window-close") {
    room.dispose();
    const win = createWindow(new SqliteStore(file));
    await once(win.webContents, "did-finish-load");
    await startTask(win, "normal");
    for (let i = 0; i < 150 && calls < 2; i++) await delay(30);
    assert.equal(calls, 2);
    const id = await win.webContents.executeJavaScript("window.room.getSnapshot().then(s => s.current.taskId)");
    win.destroy();
    assert.ok(win.isDestroyed());
    interrupt({ id });
  }
  const id = room.create(sample("project-b")).current.taskId;
  if (phase === "clock-answer" || phase === "bad-answer") {
    if (phase === "clock-answer") {
      const read = MockProcess.prototype.readModel;
      const now = Date.now();
      let remaining = 0;
      Date.now = () => remaining > 0 && --remaining === 0 ? now - 1000 : now;
      MockProcess.prototype.readModel = async function(...args) {
        const answer = await read.apply(this, args);
        remaining = 2;
        return answer;
      };
    }
    store.saveStops = () => {
      assert.equal(calls, 2);
      assert.equal(db.prepare("SELECT targets FROM stop_manifest").get().targets, 2);
      interrupt({ id });
    };
  } else {
    db.exec("CREATE TEMP TRIGGER skip_answer BEFORE UPDATE ON tasks WHEN json_array_length(NEW.snapshot,'$.turns')=1 BEGIN SELECT RAISE(IGNORE); END");
    if (phase === "lost-cleanup") store.stageUncertain = () => { throw new Error("합성 정리 저장 장애"); };
    for (let i = 0; i < 150 && !room.snapshot().storageError; i++) await delay(20);
    assert.equal(calls, 2);
    assert.equal(room.snapshot().current.status, "uncertain");
    if (phase === "response-write") assert.equal(db.prepare("SELECT count(*) n FROM cleanup_fences").get().n, 1);
    interrupt({ id });
  }
  await delay(5000);
  assert.fail("실행 중 복합 중단 지점 누락");
}

// 보조 기록 직후와 두 작업 복구 도중에 메인 프로세스를 다시 종료한다.
async function combinedRecovery() {
  const phases = ["close-pause", "close-cancel", "close-risk", "both-clock", "recover-clock", "driver-risk", "multi"];
  const index = phases.indexOf(phase);
  if (index < 0) return;
  const previous = phases[index - 1];
  if (previous) {
    const name = previous === "recover-clock" ? "both-clock" : previous;
    const db = new DatabaseSync(join(dir, name + ".sqlite"));
    if (name.startsWith("close-")) db.exec("DROP TRIGGER skip_uncertain");
    if (name === "both-clock") {
      assert.equal(db.prepare("SELECT count(*) n FROM stop_fences").get().n, 2);
      if (phase === "recover-clock") {
        const staged = saved();
        db.function("recovery_boundary", () => interrupt({ ...staged, recovering: true }));
        db.exec("CREATE TEMP TRIGGER partial AFTER UPDATE ON tasks BEGIN SELECT recovery_boundary(); END");
      }
    }
    const room = new Session(() => {}, 1, new SqliteStore(db));
    const work = room.snapshot().current;
    await quiet();
    assert.equal(work.taskId, saved().id);
    if (previous === "recover-clock") assert.equal(saved().recovering, true);
    if (name.startsWith("close-")) {
      assert.equal(work.status, "uncertain");
      assert.equal(work.stopIntent, name.slice(6));
      assert.equal(work.attempts.filter(x => x.status === "uncertain").length, 2);
      assert.match(work.error, /종료 미확정/);
      if (work.stopIntent === "risk") assert.ok(work.error.startsWith(clockRisk));
      assert.equal(db.prepare("SELECT count(*) n FROM cleanup_fences").get().n, 0);
      assert.match(room.selectProject("project-b").executionBlocked, /종료 미확정/);
      assert.throws(() => room.create(sample("project-b")), /종료 미확정/);
      assert.equal(room.snapshot().current, null);
    } else {
      assert.equal(work.calls, name === "driver-risk" ? 2 : 0);
      const parked = room.selectProject("project-a").current;
      assert.equal(parked.calls, 0);
      for (const task of [work, parked]) {
        assert.equal(task.status, name === "driver-risk" && task === work ? "uncertain" : "cancelled");
        assert.equal(task.stopIntent, "risk");
        assert.match(task.error, name === "driver-risk" ? /인증 만료/ : /시각 이상/);
        assert.equal(task.turns.length, 0);
        assert.throws(() => room.resume(ref(task)));
      }
      assert.equal(db.prepare("SELECT count(*) n FROM stop_fences").get().n, 0);
    }
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    room.dispose();
    measure();
    console.log("08-1 복합 복구 PASS ·", previous, "· 재전송 0건");
  }
  if (phase === "multi") return;
  const db = new DatabaseSync(join(dir, phase + ".sqlite"));
  const store = new SqliteStore(db);
  if (phase.startsWith("close-")) {
    const work = begin(sample(), "project-a");
    store.save(work);
    prepare(work);
    store.save(work);
    const intent = phase.slice(6);
    if (intent === "risk") work.error = clockRisk;
    startStopping(work, intent);
    store.save(work);
    markUncertain(work);
    db.exec("CREATE TRIGGER skip_uncertain BEFORE UPDATE ON tasks WHEN json_extract(NEW.snapshot,'$.status')='uncertain' BEGIN SELECT RAISE(IGNORE); END");
    assert.throws(() => store.save(work));
    assert.equal(db.prepare("SELECT count(*) n FROM cleanup_fences").get().n, 1);
    interrupt({ id: work.taskId });
  }
  const room = new Session(() => {}, 2, store);
  room.create(sample("project-a", "approval"));
  room.selectProject("project-b");
  const active = room.create(sample("project-b", phase === "driver-risk" ? "expired" : "normal")).current;
  const beforeCommit = () => {
    assert.equal(db.prepare("SELECT count(*) n FROM stop_fences WHERE intent='risk'").get().n, 2);
    interrupt({ id: active.taskId });
  };
  if (phase === "both-clock") {
    const reopened = new SqliteStore(db);
    reopened.saveStops = beforeCommit;
    const original = Date.now;
    Date.now = () => original() - 10000;
    try { new Session(() => {}, 1, reopened); } finally { Date.now = original; }
  }
  store.saveStops = beforeCommit;
  await delay(5000);
  assert.fail("복합 중단 지점 누락");
}

// 첫 작업 갱신 직전, 저장 잠금 뒤 추가 철회, 역전 기록 직후, 예약 일부 무시, 재시도 대기.
async function additionalRecovery() {
  const phases = ["multi", "late", "clock", "ignore", "review", "fence-cancel"];
  const index = phases.indexOf(phase);
  if (index < 0) return;
  const previous = phases[index - 1];
  if (previous === "review") return verifyRetry();
  if (previous) {
    const db = new DatabaseSync(join(dir, previous + ".sqlite"));
    if (previous === "late") db.exec("DROP TRIGGER fail_snapshot");
    if (previous === "ignore") db.exec("DROP TRIGGER skip_attempt");
    const room = new Session(() => {}, 1000, new SqliteStore(db));
    const work = room.snapshot().current;
    await quiet(1050);
    assert.equal(work.calls, 0);
    assert.equal(work.attempts.length, 0);
    if (previous === "ignore") {
      assert.equal(work.status, "paused");
      assert.ok(room.snapshot().reapproval);
      assert.throws(() => room.resume(ref(work)));
    } else {
      assert.equal(work.stopIntent, "risk");
      assert.equal(work.status, "cancelled");
      assert.match(work.error, previous === "clock" ? /시각/ : /비용/);
      if (previous !== "clock") {
        const parked = room.selectProject("project-a").current;
        assert.equal(parked.stopIntent, "risk");
        assert.equal(parked.calls, 0);
        assert.match(parked.error, /비용/);
      }
    }
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    room.dispose();
    measure();
    console.log("08-1 추가 복구 PASS ·", previous, "· 재전송 0건");
  }
  const db = new DatabaseSync(join(dir, phase + ".sqlite"));
  const store = new SqliteStore(db);
  const room = new Session(s => {
    if (phase === "ignore" && s.storageError) interrupt({ rolledBack: true });
    if (phase === "review" && s.current.status === "failed" && !s.storageError) interrupt(ref(s.current));
  }, 5, store);
  room.create(sample("project-a", phase === "review" ? "failure" : "normal"));
  if (phase === "multi" || phase === "late") {
    room.selectProject("project-b");
    const b = room.create(sample("project-b")).current;
    if (phase === "multi") {
      store.saveStops = () => {
        assert.equal(db.prepare("SELECT count(*) n FROM stop_fences WHERE intent='risk'").get().n, 2);
        interrupt({ staged: true });
      };
    } else {
      db.exec("CREATE TRIGGER fail_snapshot BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT, '합성 오류'); END");
      assert.throws(() => room.cancel(ref(b)), /저장/);
    }
    room.reportRisk("claude", "cost");
    assert.equal(phase, "late");
    assert.equal(db.prepare("SELECT count(*) n FROM stop_fences WHERE intent='risk'").get().n, 2);
    interrupt({ locked: true });
  }
  if (phase === "clock") {
    const original = Date.now;
    Date.now = () => original() - 10000;
    try {
      const restored = new Session(() => {}, 1000, new SqliteStore(db));
      assert.equal(restored.snapshot().current.stopIntent, "risk");
    } finally { Date.now = original; }
    interrupt({ reversed: true });
  }
  if (phase === "ignore") {
    db.exec("CREATE TRIGGER skip_attempt BEFORE INSERT ON attempts WHEN (SELECT count(*) FROM attempts)=1 BEGIN SELECT RAISE(IGNORE); END");
  }
  await delay(5000);
  assert.fail("추가 중단 지점 누락");
}

async function nativeClick(win, id) {
  win.focus();
  const point = await win.webContents.executeJavaScript(`(async () => {
    const button = document.querySelector("[data-testid=${id}]");
    button.scrollIntoView({ block: "center" });
    await new Promise(resolve => requestAnimationFrame(resolve));
    const r = button.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
    return !button.disabled && button.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  })()`);
  assert.ok(point, "재승인 버튼을 선택할 수 없습니다.");
  // 좌표 검사와 프레임 대기가 끝난 뒤 유효한 업무 지시·재승인을 보내는 경계다.
  if (["manual", "review", "running"].includes(prior) && !measured) measure();
  for (const type of ["mouseDown", "mouseUp"]) {
    win.webContents.sendInputEvent({ type, button: "left", clickCount: 1, ...point });
  }
}

async function verifyRetry() {
  const win = createWindow(new SqliteStore(join(dir, "review.sqlite")));
  const web = win.webContents;
  await once(web, "did-finish-load");
  const state = () => web.executeJavaScript("window.room.getSnapshot()");
  const first = await state();
  assert.equal(first.current.taskId, saved().taskId);
  assert.equal(first.current.status, "failed");
  assert.equal(first.needsReapproval, true);
  assert.ok(!("reapproval" in first));
  await delay(250);
  await web.executeJavaScript(`document.querySelector("[data-testid=retry]").click()`);
  await quiet(800);
  assert.deepEqual(await state(), first);
  assert.equal(measured, false);
  await nativeClick(win, "retry");
  for (let i = 0; i < 200 && (await state()).current.status !== "completed"; i++) await delay(30);
  const after = await state();
  assert.equal(after.current.status, "completed");
  assert.equal(after.current.events.filter(e => e.renewal === "expired").length, 1);
  assert.equal(after.current.events.filter(e => e.renewal === first.current.events.at(-1).eventId).length, 1);
  assert.ok(!after.needsReapproval);
  console.log("08-1 추가 복구 PASS · review · 합성 재시도 차단, 재승인 1회 후 검토 완료");
  win.destroy();
}

async function check() {
  await app.whenReady();
  await boundaryRecovery();
  await guardRecovery();
  await executionRecovery();
  await combinedRecovery();
  await additionalRecovery();
  if (["fence-cancel", "fence-risk", "cancel"].includes(phase)) await interruptedFence();
  if (["cancel", "risk", "copy"].includes(phase)) await interruptedStop();
  if (phase === "copy" || phase === "reserved") await interruptedCopy();
  if (["reserved", "manual", "running"].includes(phase)) await reservations();
  const win = createWindow();
  const web = win.webContents;
  await once(web, "did-finish-load");
  const read = (fn, ...args) => web.executeJavaScript("(" + fn + ")(..." + JSON.stringify(args) + ")");
  const state = () => read(() => window.room.getSnapshot());
  const run = async (projectId, scenario) => {
    await startTask(win, scenario);
    return wait(s => s.projectId === projectId && s.current?.scenario === scenario);
  };
  const wait = async predicate => {
    for (let index = 0; index < 200; index++) {
      const snapshot = await state();
      if (predicate(snapshot)) return snapshot;
      await delay(30);
    }
    throw new Error("모의 작업 상태 대기 시간 초과");
  };
  if (phase === "running") {
    assert.equal((await state()).current, null);
    await run("project-a", "normal");
    const { current } = await wait(s => s.current.turns.length === 2);
    assert.equal(current.calls, 2);
    assert.equal(current.status, "running");
    assert.ok(current.automation.overlapMs > 0);
    interrupt({ started: current });
  }
  const checkpoint = saved();
  const first = await state();
  assert.equal(first.current.status, "paused");
  assert.equal(first.history.length, 1);
  await quiet(1000);
  assert.deepEqual(await state(), first, "복구된 작업을 자동으로 실행하면 안 됩니다.");
  assert.ok(await read(() => document.querySelector("[data-testid=recovery]")?.checkVisibility()));
  if (phase === "approval") {
    const { started } = checkpoint;
    assert.equal(first.projectId, "project-a");
    assert.equal(first.current.calls, 2);
    assert.deepEqual(first.current.turns, started.turns);
    assert.deepEqual(first.current.automation, started.automation);
    assert.notEqual(first.current.attemptId, started.attemptId);
    assert.equal(first.needsReapproval, true);
    assert.ok(!("reapproval" in first));
    assert.ok(await read(() => document.querySelector("[data-testid=renewal]")?.checkVisibility()));
    assert.match(await read(() => document.querySelector("[data-testid=pause]").textContent), /재승인/);
    assert.ok(await read(async value => {
      try { await window.room.resumeTask(value); return false; } catch { return true; }
    }, ref(first.current)));
    assert.ok(await read(async value => {
      try { await window.room.resumeTask(value); return false; } catch { return true; }
    }, { ...ref(first.current), reapproval: randomUUID() }));
    assert.deepEqual(await state(), first);
    await read(() => document.querySelector("[data-testid=pause]").click());
    await delay(250);
    assert.equal((await state()).current.status, "paused", "합성 클릭이 재승인으로 처리됨");
    assert.equal(measured, false, "BUG-087 합성 재개 거부 전 계측이 종료됨");
    assert.deepEqual(await state(), first);
    await nativeClick(win, "pause");
    const { current } = await wait(s => s.current.status === "completed");
    assert.equal(current.events.filter(e => e.renewal === first.current.events.at(-1).eventId).length, 1);
    assert.ok(!("reapproval" in current));
    assert.equal(current.calls, 4, "종료 전 응답을 중복 실행했습니다.");
    assert.equal(current.rounds, 1);
    assert.equal(current.result.amount, 18_000_000);
    assert.equal(current.result.reduction, 2_000_000);
    assert.deepEqual(current.automation, started.automation);
    const [, review, revision, recheck] = current.attempts;
    assert.equal(revision.replyTo, review.attemptId);
    assert.equal(recheck.replyTo, revision.attemptId);
    assert.deepEqual(current.turns.slice(2).map(turn => turn.exchange.action), ["adopt", "confirm"]);
    assert.ok(current.turns.slice(2).every(turn => turn.exchange.basis === "취소 1명 제외"));
    assert.deepEqual(current.turns.slice(0, 2), started.turns);
    assert.equal(current.events.length, new Set(current.events.map(event => event.eventId)).size);
    assert.deepEqual(current.events.map(e => e.seq), current.events.map((_, i) => i + 1));
    const empty = await read(() => window.room.selectProject("project-b"));
    assert.equal(empty.current, null);
    assert.deepEqual(empty.history, []);
    const pending = (await run("project-b", "approval")).current;
    assert.equal(pending.status, "waiting_approval");
    interrupt({ completed: current, pending });
  }
  assert.equal(phase, "verify");
  assert.equal(first.projectId, "project-b");
  assert.equal(first.current.pending, "share");
  assert.notEqual(first.current.attemptId, checkpoint.pending.attemptId);
  assert.ok(!JSON.stringify(first).includes(checkpoint.completed.taskId));
  assert.equal(first.needsReapproval, true);
  await nativeClick(win, "pause");
  const ready = await wait(s => s.current.status === "waiting_approval");
  assert.equal(ready.current.status, "waiting_approval");
  assert.ok(await read(async old => {
    try { await window.room.resolveApproval(old); return false; } catch { return true; }
  }, { ...ref(checkpoint.pending), approved: true }));
  assert.equal((await state()).current.calls, 0);
  const declined = await read(value => window.room.resolveApproval(value), { ...ref(ready.current), approved: false });
  assert.equal(declined.current.status, "cancelled");
  assert.equal(declined.current.calls, 0);
  const restored = await read(() => window.room.selectProject("project-a"));
  assert.deepEqual(restored.current, checkpoint.completed);
  assert.deepEqual(restored.history, [checkpoint.completed]);
  assert.ok(!JSON.stringify(restored).includes(checkpoint.pending.taskId));
  migration(restored.current);
  const db = new DatabaseSync(join(dir, "room.sqlite"), { readOnly: true });
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM tasks").get().n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM events").get().n,
    restored.current.events.length + declined.current.events.length);
  console.log("T04-C PASS · Electron", process.versions.electron, "SQLite", db.prepare("SELECT sqlite_version() v").get().v,
    "· 전체 강제 종료 시험 중 T04-C 기본 4곳(예약·인계·응답·승인 대기), 자동 재전송 0건, 검토 2→4건, 이전 승인 거부, 프로젝트 격리, v1 사본·v2 실패 롤백 및 사본 복구");
  db.close();
  win.destroy();
  measure();
}

check().then(() => app.exit(0), error => {
  console.error(error.message, error.stack?.split("\n")[1]);
  app.exit(1);
});
