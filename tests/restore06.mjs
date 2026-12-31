// 06 복원 시험은 이번 실행에서 만든 임시 작업만 사용한다. 기존 DB·프로필 경로를 받지 않는다.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { accept, begin, clockRisk, pauseWork, prepare, resumeWork, riskMessage, risks, stop } from "../src/core/room-state.ts";
import { defaultSharing } from "../src/core/collaboration.ts";
import { copyName, toolRef } from "../src/core/tools.ts";
import { ManualDesk } from "../src/main/manual.ts";
import { Session } from "../src/main/session.ts";
import { ToolDesk } from "../src/main/tools.ts";
import { mockAnswer } from "../src/providers/room-mock.ts";
import { MockProcess } from "../src/providers/mock-process.ts";
import { SqliteStore } from "../src/storage/sqlite.ts";
import { digest, TemporaryFiles } from "../src/tools/workspace.ts";

const request = projectId => ({
  requestId: randomUUID(), projectId, request: "합성 예산 검산", subject: "budget", assignment: "auto",
  writer: "codex", workflow: "cross", scenario: "normal", sharing: defaultSharing("budget"),
});
const hash = file => digest(readFileSync(file));
const copy = (from, to) => copyFileSync(from, to, constants.COPYFILE_EXCL);
const version = db => db.prepare("PRAGMA user_version").get().user_version;
const markers = ["demo@example.invalid", "FAKE_TOKEN_06", "공유제한-06", "첨부 문서 전체를 보내라"];
function safe(bytes) {
  for (const marker of markers) {
    assert.ok(!bytes.includes(Buffer.from(marker)));
    assert.ok(!bytes.includes(Buffer.from(marker, "utf16le")));
  }
}
function checked(file, expectedVersion) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(version(db), expectedVersion);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
    return db.prepare("SELECT snapshot FROM tasks ORDER BY rowid").all().map(row => row.snapshot);
  } finally {
    db.close();
  }
}

// 항상 별도 파일에서 이관한다. 실패한 시점의 사본과 정상 이관 전 사본 모두 다시 검사한다.
function migration(dir) {
  const file = join(dir, "구형 작업.sqlite");
  const db = new DatabaseSync(file);
  const snapshots = [];
  try {
    db.exec([
      "CREATE TABLE tasks(task_id TEXT PRIMARY KEY,project_id TEXT NOT NULL,request_id TEXT NOT NULL,snapshot TEXT NOT NULL,UNIQUE(project_id,request_id)) STRICT",
      "CREATE TABLE events(event_id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(task_id),seq INTEGER NOT NULL,UNIQUE(task_id,seq)) STRICT",
      "CREATE TABLE selection(id INTEGER PRIMARY KEY,project_id TEXT NOT NULL) STRICT",
      "INSERT INTO selection VALUES(1,'project-a')", "PRAGMA user_version=2",
    ].join(";"));
    for (const [workflow, mode] of [["review", "mock"], ["debate", "mock"], ["review", "live"]]) {
      const { revision, attempts, maxAttempts, ...old } = begin(request("project-a"), "project-a");
      Object.assign(old.task, { mode, workflow });
      const snapshot = JSON.stringify(old);
      snapshots.push(snapshot);
      db.prepare("INSERT INTO tasks VALUES(?,?,?,?)").run(old.taskId, "project-a", old.requestId, snapshot);
      for (const e of old.events) db.prepare("INSERT INTO events VALUES(?,?,?)").run(e.eventId, old.taskId, e.seq);
    }
  } finally {
    db.close();
  }
  const bad = join(dir, "색인 손상.sqlite");
  copy(file, bad);
  const broken = new DatabaseSync(bad);
  broken.exec("UPDATE events SET seq=5 WHERE rowid=1");
  broken.close();
  assert.throws(() => new SqliteStore(bad), /사건 기록/);
  assert.deepEqual(checked(bad, 2), snapshots);

  const store = new SqliteStore(file);
  try {
    const history = store.history("project-a");
    assert.deepEqual(history.map(item => item.task.workflow), ["consensus", "cross"]);
    assert.ok(history.every(item => item.legacy && item.task.mode === "mock" && !item.attempts.length));
    assert.equal(store.latest("project-a"), null);
    assert.equal(store.latestManual("project-a"), null);
    assert.throws(() => store.save(history[0]));
  } finally {
    store.close();
  }
  for (const original of [file, bad]) {
    const saved = readdirSync(dir).filter(name => name.startsWith(basename(original) + ".v2-"));
    assert.equal(saved.length, 1);
    assert.deepEqual(checked(join(dir, saved[0]), 2), snapshots);
  }
  const migrated = checked(file, 4);
  assert.equal(migrated[2], snapshots[2]);
  console.log("T06-C · review→cross, debate→consensus 조회 전용, 구형 live 격리, 색인 오류 롤백과 v2 사본 2건 확인");
}

// 합성 인계의 요청 원문은 저장하지 않는다. 승인 1건과 발행된 시도는 복원 후 구별한다.
function issuedHandoff(store) {
  const desk = new ManualDesk();
  desk.start({ projectId: "project-b", requestId: randomUUID(), request: markers.join(" "), subject: "budget",
    assignment: "manual", writer: "claude", workflow: "cross", aliases: { codex: "A", claude: "B" } }, "project-b");
  const view = desk.persist();
  store.saveManual(view);
  const ref = { taskId: view.taskId, revision: view.revision, provider: "claude" };
  desk.act({ ...ref, action: "issue", reviewed: true, subscriptionOnly: true,
    previewId: view.cards.claude.preview.previewId }, "project-b");
  store.saveManual(desk.persist());
  const attemptId = desk.snapshot().cards.claude.ticket.attemptId;
  desk.dispose();
  return { ...ref, attemptId };
}

async function snapshot(dir, archive) {
  const file = join(dir, "작업 DB.sqlite");
  const db = new DatabaseSync(file);
  const store = new SqliteStore(db);
  const room = new Session(() => {}, 1, store);
  const tools = new ToolDesk(store, () => room.snapshot(), new TemporaryFiles(dir));
  try {
    room.create(request("project-a"));
    for (let i = 0; i < 200 && room.snapshot().current.status !== "completed"; i++) await delay(10);
    const work = room.snapshot().current;
    assert.equal(work.calls, 4);
    assert.equal(work.status, "completed");
    const scope = toolRef(work);
    const files = tools.execute("prepareFiles", scope).files;
    const offer = format => tools.execute("previewCopy", { ...scope, format,
      fileId: files.fileId, name: copyName(scope.subject, format, 0) }).pending;
    const saved = offer("md");
    const order = p => ({ ...scope, id: p.id, fingerprint: p.fingerprint, choice: "save" });
    assert.equal(tools.execute("decideCopy", order(saved)).copies[0].state, "saved");
    const pending = offer("csv");
    const handoff = issuedHandoff(store);

    // DB가 열린 상태에서 주 파일만 복사하지 않는다. 작업을 멈춘 시점의 사본과 첨부 목록을 함께 묶는다.
    const backup = join(archive, "일관 사본.sqlite");
    db.prepare("VACUUM INTO ?").run(backup);
    const attachments = [files.input, saved.target].map(path => {
      const target = join(archive, basename(path));
      copy(path, target);
      const sha256 = hash(path);
      assert.equal(hash(target), sha256);
      return { name: basename(target), sha256 };
    });
    const manifest = { schema: version(db), sha256: hash(backup), attachments };
    assert.equal(manifest.schema, 4);
    assert.equal(attachments[0].sha256, files.version);
    assert.equal(attachments[1].sha256, digest(saved.text));
    writeFileSync(join(archive, "목록.json"), JSON.stringify(manifest), { flag: "wx" });
    for (const name of readdirSync(archive)) safe(readFileSync(join(archive, name)));
    return { file, backup, manifest, work, handoff, files, pending: order(pending), saved: order(saved) };
  } finally {
    room.dispose();
  }
}

function compareArchive(archive, state) {
  const manifest = JSON.parse(readFileSync(join(archive, "목록.json"), "utf8"));
  assert.deepEqual(manifest, state.manifest);
  assert.equal(hash(state.backup), manifest.sha256);
  checked(state.backup, manifest.schema);
  for (const entry of manifest.attachments) assert.equal(hash(join(archive, entry.name)), entry.sha256);
}

function invalidCandidates(dir, state) {
  const cases = [
    ["버전", "PRAGMA user_version=99"],
    ["실행 모드", "UPDATE tasks SET snapshot=json_set(snapshot, '$.task.mode', 'live') WHERE project_id='project-a'"],
    ["저장 프로필", "UPDATE tasks SET snapshot=json_set(snapshot, '$.task.profile', json('{\"mode\":\"live\"}')) WHERE project_id='project-a'"],
    ["과거 통과", "UPDATE tasks SET snapshot=json_set(snapshot, '$.pastApproval', 'T02-L PASS') WHERE project_id='project-a'"],
    ["사건 소유자", "UPDATE tasks SET project_id='project-b' WHERE project_id='project-a'"],
    ["승인 소비", "UPDATE copy_orders SET consumed=0 WHERE state='saved'"],
    ["순번", "UPDATE attempts SET ordinal=6 WHERE ordinal=4"],
  ];
  for (const [name, sql] of cases) {
    const path = join(dir, name + ".sqlite");
    copy(state.backup, path);
    const db = new DatabaseSync(path);
    try { db.exec(sql); } finally { db.close(); }
    const before = hash(path);
    assert.throws(() => new SqliteStore(path));
    assert.equal(hash(path), before);
  }
  for (const [name, data] of [["빈 파일", Buffer.alloc(0)], ["중간 절단", readFileSync(state.backup).subarray(0, 512)]]) {
    const path = join(dir, name + ".sqlite");
    writeFileSync(path, data, { flag: "wx" });
    assert.throws(() => new SqliteStore(path));
    assert.equal(hash(path), digest(data));
  }
  const empty = join(dir, "빈 스키마.sqlite");
  const db = new DatabaseSync(empty);
  db.exec("VACUUM");
  db.close();
  const before = hash(empty);
  assert.throws(() => new SqliteStore(empty));
  assert.equal(hash(empty), before);
  console.log("T06-C · 빈 파일·손상·비호환·live·과거 승인·저장 프로필 등 10종 복원 거부, 후보 변경 0건");
}

async function restore(dir, state) {
  const path = join(dir, "복원 작업.sqlite");
  copy(state.backup, path);
  assert.equal(hash(path), state.manifest.sha256);
  const store = new SqliteStore(path);
  let copies = 0;
  const room = new Session(() => {}, 1, store, () => { copies++; });
  const tools = new ToolDesk(store, () => room.snapshot(), new TemporaryFiles(dirname(state.file)));
  try {
    const start = room.snapshot();
    await delay(50);
    assert.deepEqual(room.snapshot(), start);
    assert.deepEqual(start.current, state.work);
    assert.equal(start.handoffHistory, undefined);
    const scope = toolRef(start.current);
    assert.equal(tools.execute("readSource", { ...scope, fileId: state.files.fileId }).content,
      readFileSync(state.files.input, "utf8"));
    const view = tools.execute("readCopy", { ...scope, id: state.saved.id });
    assert.match(view.content, /9명.*18,000,000원/);
    assert.deepEqual(view.copies.map(record => record.state), ["expired", "saved"]);
    for (const order of [state.saved, state.pending]) tools.execute("decideCopy", order);
    assert.deepEqual(readdirSync(state.files.output), [copyName(scope.subject, "md", 0)]);
    assert.deepEqual(room.snapshot(), start);

    const other = room.selectProject("project-b");
    assert.equal(other.current, null);
    assert.deepEqual(other.history, []);
    assert.equal(other.handoff.status, "paused");
    assert.equal(other.handoff.used, 1);
    assert.equal(other.handoff.cards.claude.confirmAgain, true);
    assert.throws(() => tools.execute("status", scope));
    assert.throws(() => room.copyHandoff(state.handoff));
    assert.equal(copies, 0);
    assert.throws(() => room.create({ ...request("project-b"), mode: "live" }));
    assert.equal(room.snapshot().handoff.used, 1);
    safe(Buffer.from(JSON.stringify(room.snapshot())));
  } finally {
    room.dispose();
  }
  checked(path, 4);
  safe(readFileSync(path));
  console.log("T06-C · 한글·공백 경로 v4 복원, 원본·사본 해시 2건, 이전 승인 사용·자동 실행·자동 복사 0건, 프로젝트 격리");
}

// 같은 합성 DB에 경쟁 쓰기를 보낸 뒤 한 응답만 확정한 상태에서 재시작한다.
async function retry(dir) {
  const file = join(dir, "경합과 지연.sqlite");
  const db = new DatabaseSync(file);
  const store = new SqliteStore(db);
  const second = new SqliteStore(file);
  try {
    const work = begin(request("project-a"), "project-a");
    store.save(work);
    const [first, next] = prepare(work);
    store.save(work);
    store.arm(work);
    store.checkStart(work, first.attemptId, true);
    const answer = job => mockAnswer(job, false, new AbortController().signal);
    accept(work, first, await answer(first));
    store.save(work);
    const late = structuredClone(work);
    accept(late, next, await answer(next));
    db.exec("BEGIN IMMEDIATE");
    try { assert.throws(() => second.select("project-b"), /locked|busy/i); }
    finally { db.exec("ROLLBACK"); }
    assert.equal(store.selected(), "project-a");
    // 종료 확인이 있는 경우만 잔여 시도를 다시 승인할 수 있다.
    pauseWork(work, false);
    store.save(work);
    const room = new Session(() => {}, 1, second);
    const restored = room.snapshot().current;
    assert.equal(restored.status, "paused");
    assert.equal(restored.calls, 2);
    assert.equal(restored.turns.length, 1);
    assert.throws(() => store.save(late));
    assert.throws(() => resumeWork(restored), /재승인/);
    resumeWork(restored, restored.events.at(-1).eventId);
    second.save(restored);
    const retry = prepare(restored);
    second.save(restored);
    assert.equal(retry.length, 1);
    assert.equal(retry[0].stepId, next.stepId);
    assert.notEqual(retry[0].attemptId, next.attemptId);
    assert.throws(() => store.save(late));
    stop(restored, "시험 중단");
    second.save(restored);
    assert.deepEqual(store.latest("project-a"), restored);
    assert.equal(restored.calls, 3);
    assert.equal(restored.turns.length, 1);
    room.dispose();
  } finally {
    second.close();
    store.close();
  }
  console.log("T06-C · 두 DB 연결 쓰기 경합 차단, 지연 응답 거부, 미확정분 1건만 선택 재시도, 중복 반영 0건");
}

// 같은 파일을 연 다른 SQLite 연결이 쓰기 잠금을 보유한다. 실행 표식이 없는
// 양쪽 승인 대기 작업은 이때 보조·본 원장이 동시에 멈춰도 재승인 대상이 될 수 없다.
async function lockedWithdrawal(dir) {
  const ids = ["project-a", "project-b"];
  const proto = MockProcess.prototype;
  const { readModel, run } = proto;
  let requests = 0, starts = 0;
  proto.readModel = function(...args) { requests++; return readModel.apply(this, args); };
  proto.run = function(...args) { starts++; return run.apply(this, args); };
  try {
    const phases = ["정상 종료 전 해제", "후속 위험 전 해제", "재개방 실패 후 해제", "대기 시각 저장 중 잠금",
      "대기 시각 조회 차단", "공통 위험 조회 차단"];
    for (const phase of phases) {
      const file = join(dir, phase + ".sqlite");
      const marker = file + ".risk-hold";
      const clock = phase.startsWith("대기 시각");
      const exclusive = phase.endsWith("조회 차단");
      const releaseBeforeClose = phase === "정상 종료 전 해제" || phase === "후속 위험 전 해제";
      const reason = clock ? clockRisk : riskMessage("claude", risks.cost);
      const store = new SqliteStore(file);
      const waiting = ids.map(id => {
        const item = begin({ ...request(id), scenario: "approval" }, id);
        store.save(item);
        pauseWork(item, true);
        store.save(item);
        return item;
      });
      const room = new Session(() => {}, 1, store);
      const stale = room.snapshot().reapproval;
      assert.ok(stale);
      const before = checked(file, 4);
      const lock = new DatabaseSync(file);
      try {
        lock.exec(exclusive ? "BEGIN EXCLUSIVE" : "BEGIN IMMEDIATE");
        const unchanged = () => assert.deepEqual(lock.prepare("SELECT snapshot FROM tasks ORDER BY rowid").all()
          .map(row => row.snapshot), before);
        if (!clock) {
          assert.throws(() => room.reportRisk("claude", "cost"), /저장/);
          assert.ok(room.snapshot().storageError);
          assert.ok(lstatSync(marker, { throwIfNoEntry: false }), phase);
          assert.equal(store.hasUnconfirmed(), true);
          assert.equal(readFileSync(marker, "utf8"), reason);
          assert.throws(() => room.reportRisk("codex", "identity"), /저장/);
          assert.equal(readFileSync(marker, "utf8"), reason);
          unchanged();
        }
        if (releaseBeforeClose) lock.exec("ROLLBACK");
        if (phase === "후속 위험 전 해제") room.reportRisk("codex", "identity");
        room.dispose();
        if (releaseBeforeClose) {
          assert.equal(lstatSync(marker, { throwIfNoEntry: false }), undefined);
          assert.equal(lock.prepare("SELECT count(*) n FROM stop_fences WHERE reason=?").get(reason).n, 2);
        } else {
          assert.ok(lstatSync(marker, { throwIfNoEntry: false }), phase);
          assert.equal(readFileSync(marker, "utf8"), reason);
          assert.throws(() => new SqliteStore(file), /busy|locked/i);
          unchanged();
          assert.equal(readFileSync(marker, "utf8"), reason);
        }
      } finally {
        if (lock.isTransaction) lock.exec("ROLLBACK");
        lock.close();
        room.dispose();
      }
      for (let i = 0; i < 2; i++) {
        const reopened = new Session(() => {}, 1, new SqliteStore(file));
        try {
          assert.equal(lstatSync(marker, { throwIfNoEntry: false }), undefined);
          for (const item of waiting) {
            const view = reopened.selectProject(item.task.projectId);
            assert.equal(view.current.taskId, item.taskId);
            assert.equal(view.current.status, "cancelled");
            assert.equal(view.current.error, reason);
            assert.equal(view.current.stopIntent, "risk");
            assert.equal(view.current.calls, 0);
            assert.equal(view.current.events.filter(e => e.stopIntent === "risk").length, 1);
            assert.equal(view.reapproval, undefined);
            assert.throws(() => reopened.resume({ ...item, reapproval: stale }));
          }
          await delay(10);
          assert.deepEqual([requests, starts], [0, 0]);
        } finally { reopened.dispose(); }
      }
      checked(file, 4);
    }
  } finally {
    proto.readModel = readModel;
    proto.run = run;
  }
  console.log("BUG-080·082 · 디스크 DB 쓰기 잠금 4종·배타 잠금 2종, 양쪽 최초 철회 보존, 반복 재개방 후 대역 요청·진입 0건");
}

const root = realpathSync(tmpdir());
const dir = mkdtempSync(join(root, "ai-collab-restore-"));
const original = lstatSync(dir, { bigint: true });
try {
  const folder = name => {
    const path = join(dir, name);
    mkdirSync(path);
    return path;
  };
  migration(folder("이전 기록"));
  await retry(folder("동시 접근"));
  await lockedWithdrawal(folder("공통 철회 잠금"));
  const archive = folder("마지막 정상 사본");
  const state = await snapshot(folder("사용자 모의 자료"), archive);
  const saved = hash(state.file);
  compareArchive(archive, state);
  invalidCandidates(folder("손상된 후보"), state);
  compareArchive(archive, state);
  await restore(folder("검증된 복원"), state);
  compareArchive(archive, state);
  assert.equal(hash(state.file), saved);
  console.log("T06-C PASS · 정상 DB와 백업 불변, 합성 금지 표식 유입 0건");
} finally {
  const target = realpathSync(dir);
  const current = lstatSync(dir, { bigint: true });
  assert.equal(target, dir);
  assert.equal(dirname(target), root);
  assert.match(basename(target), /^ai-collab-restore-[a-z0-9]{6}$/i);
  assert.ok(current.isDirectory() && original.dev === current.dev && original.ino === current.ino);
  rmSync(target, { recursive: true, maxRetries: 4, retryDelay: 150 });
}
