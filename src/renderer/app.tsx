import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toolRef, type ToolView } from "../core/tools.ts";
import { createRoot } from "react-dom/client";
import type { Provider, Workflow } from "../core/contracts.ts";
import { canStartNewTask } from "../core/room.ts";
import { comparisonSource, isComparison } from "../core/comparison.ts";
import { assign, attemptLimit, completedRounds, canRetryReview, defaultSharing, hasScope } from "../core/collaboration.ts";
import type { ManualAliases } from "../core/manual.ts";
import { ManualDecision, ManualFeed, ManualPanel, handoffStates, scopeSummary, targets } from "./ManualPanels.tsx";
import { Settings, RolePicker, type Assignment, type SettingsPage } from "./Settings.tsx";
import type { CreateInput, Project, RoomBridge, RoomTask, Scenario, Sharing, Snapshot, Subject } from "../core/room.ts";
import { Workspace } from "./Workspace.tsx";
import { Icon } from "./Icons.tsx";
import { AutoScope, ComparisonPreview, Coordination, Mock, Outcome, Panel, ProviderPanel, sharingProblems, StatusLabel } from "./Panels.tsx";
import { FormatChange, PendingReview, Recovery } from "./Review.tsx";
import { attemptSummary, example, enterSubmits, isBusy, names, other, permitsDifference, projects, samples, scenarioName, scenarios, states, workflows } from "./presentation.ts";

declare global {
  interface Window { room: RoomBridge }
}

type Popup = "기록" | SettingsPage | "도움말" | "합성 자료" | "프로젝트 전환";
function Modal({ title, close, children }: { title: Popup; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} aria-label={title} onClose={close} className={title === "기록" ? "drawer" : ""}>
    <header className="modal-heading">
      <h2>{title}</h2><button aria-label="닫기" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
    </header>
    {children}
  </dialog>;
}

function History({ tasks, projectId, records, confirmed }: {
  tasks: RoomTask[]; projectId: Project; records: NonNullable<Snapshot["handoffHistory"]>;
  confirmed: Snapshot["confirmed"];
}) {
  const [filter, setFilter] = useState("");
  const items = tasks.filter(work => work.task.projectId === projectId).map(work => {
    const date = work.events[0]?.at;
    return { work, label: date ? new Date(date).toLocaleString("sv-SE").slice(0, 16) : "" };
  }).filter(({ work, label }) => [work.task.request, label, samples[work.subject].title, samples[work.subject].label, ...work.events.map(e => e.summary)]
    .some(text => text.includes(filter.trim())));
  const manual = records.filter(item => item.projectId === projectId).map(item => ({
    item, date: new Date(item.at).toLocaleString("sv-SE").slice(0, 16),
  })).filter(({ item, date }) => [date, samples[item.subject].title, samples[item.subject].label, "사용자 인계"]
    .some(text => text.includes(filter.trim())));
  return <>
    <p><b>{projects[projectId]}</b> · 이 PC의 최근 모의 작업과 인계를 각각 20건까지 검색합니다.</p>
    <input type="search" placeholder="요청, 조율 내용 또는 날짜 검색" data-testid="history-search" aria-label="기록 검색" value={filter}
      onChange={e => setFilter(e.target.value)} />
    {!items.length && !manual.length && <p className="muted">표시할 기록이 없습니다.</p>}
    {manual.map(({ item, date }) => <details key={item.taskId}>
      <summary>{date} · 사용자 인계 · {handoffStates[item.status]}<br />{samples[item.subject].title}</summary>
      <p>원문 제외 · 발행 {item.used}건 · 사용자 입력 {item.imported}건 · 출처 미검증</p>
      <p>{item.summary}</p>
    </details>)}
    {items.map(({ work, label }) => <details key={work.taskId}>
      <summary>{label} · {states[work.status]} · {samples[work.subject].label} · 모의<br />{work.task.request}</summary>
      <p>{names[work.task.writer]} 작성 · {names[work.task.reviewer]} 검토<br />
        {workflows[work.task.workflow]} · {attemptSummary(work, confirmed?.[work.taskId])} · 재검토 완료 {completedRounds(work)}회
        {work.legacy ? " · 이전 형식 · 조회 전용" : !hasScope(work) && " · 이전 형식"}</p>
      <Outcome work={work} />
      {work.events.map(event => <p key={event.eventId}><b>{names[event.source]} </b>{event.summary}</p>)}
    </details>)}
  </>;
}
function useRoom() {
  const [snapshot, setSnapshot] = useState<Snapshot>({ revision: -1, projectId: "project-a", current: null, history: [] });
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState<Snapshot["receipt"]>();
  const [pending, setPending] = useState("");
  const locked = useRef(false);
  const revision = useRef(-1);
  function update(next: Snapshot) {
    if (next.revision <= revision.current) return;
    revision.current = next.revision;
    setSnapshot(next);
  }
  useEffect(() => {
    if (!window.room) {
      setError("모의 실행기에 연결할 수 없습니다. 앱을 다시 시작하세요.");
      return;
    }
    const unsubscribe = window.room.onEvent(update);
    void window.room.getSnapshot().then(update).catch(() => setError("작업 상태를 불러오지 못했습니다."));
    return unsubscribe;
  }, []);
  async function dispatch(action: () => Promise<Snapshot>, label = "처리 중") {
    if (locked.current || revision.current < 0) return;
    locked.current = true;
    setPending(label);
    setError("");
    setDuplicate(undefined);
    try {
      const next = await action();
      // 중복 접수는 새 상태가 아니다. 현재 작업과 입력 초안을 유지하고 접수 결과만 알린다.
      if (next.receipt?.duplicate) setDuplicate(next.receipt);
      else update(next);
    } catch {
      setError("요청을 처리하지 못했습니다. 작업 상태와 입력을 확인하세요.");
    } finally {
      locked.current = false;
      setPending("");
    }
  }
  return { ...snapshot, pending, error: snapshot.storageError || snapshot.executionBlocked || error, dispatch, duplicate,
    ready: snapshot.revision >= 0 && !snapshot.storageError };
}

function App() {
  const room = useRoom();
  return <ProjectDesk key={room.projectId} {...room} />;
}

function ProjectDesk({ current, handoff, handoffHistory, projectId, history, confirmed, pending, error, dispatch, duplicate, ready, needsReapproval, executionBlocked }: ReturnType<typeof useRoom>) {
  const [active, setActive] = useState(0);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [previousId, setPreviousId] = useState("");
  const [request, setRequest] = useState(example);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [subject, setSubject] = useState<Subject>("budget");
  const [sharingDrafts, setSharingDrafts] = useState<Partial<Record<Subject, Sharing>>>({});
  const [workflow, setWorkflow] = useState<Workflow>("cross");
  const [assignment, setAssignment] = useState<Assignment>("auto");
  const [draftMode, setMode] = useState<"mock" | "handoff">("mock");
  const [maxRounds, setRounds] = useState<1 | 2>(2);
  const [aliases, setAliases] = useState<ManualAliases>({ codex: "A", claude: "B" });
  const [muted, setMuted] = useState(false);
  const [resetKey, setReset] = useState(0);
  const [scenario, setScenario] = useState<Scenario>("normal");
  const composing = useRef(false);
  const work = current?.taskId === previousId ? null : current;
  const manual = handoff?.taskId === previousId ? undefined : handoff;
  const completed = manual ?? work;
  const scope = useMemo(() => !executionBlocked && completed?.status === "completed" &&
    !isComparison(completed.subject) && !("legacy" in completed && completed.legacy)
    ? toolRef(completed) : undefined, [completed, executionBlocked]);
  const [files, setFiles] = useState<{ taskId: string; saved: number; pending: boolean }>();
  const reportFiles = (view: ToolView) => {
    if (scope) setFiles({ taskId: scope.taskId, pending: !!view.pending,
      saved: view.copies.filter(c => c.state === "saved" || c.state === "matched").length });
  };
  useEffect(() => {
    let active = true;
    setFiles(undefined);
    if (scope) void window.room.tools.status(scope).then(view => {
      if (active) reportFiles(view);
    }).catch(() => {});
    return () => { active = false; };
  }, [scope]);
  const inHandoff = !!manual || (!work && draftMode === "handoff");
  const editing = !manual && !work;
  const sharing = sharingDrafts[subject] ?? defaultSharing(subject);
  const shares = editing && !inHandoff && workflow !== "parallel";
  const problems = shares ? sharingProblems(subject, sharing) : [];
  const manualActive = !!manual && ["waiting_approval", "waiting_handoff", "waiting_decision", "paused"].includes(manual.status);
  const allowSettings = editing || (manual?.status === "paused" && manual.used === 0);
  useEffect(() => {
    document.title = inHandoff ? "AI 협업실 · 사용자 인계" : "AI 협업실 · 모의 실행";
  }, [inHandoff]);
  const draft: CreateInput = {
    projectId, subject, request: request.trim(), requestId, workflow,
    ...(isComparison(subject) && { document: comparisonSource(subject).binding }),
    ...(shares ? { sharing } : {}),
    scenario: inHandoff && scenario !== "permission" ? "normal" : scenario, maxRounds,
    writer: assignment === "auto" ? ((subject === "budget" || subject === "budgetB") ? "codex" : "claude") : assignment,
    assignment: assignment === "auto" ? "auto" : "manual",
  };
  const plan = assign(draft);
  // 최초 지시 한 번으로 아래 역할과 양방향 허용 범위만 승인한다. 요청문은 담지 않는다.
  const runScope = JSON.stringify([inHandoff ? "handoff" : "mock", projectId, subject, draft.assignment,
    draft.writer, workflow, maxRounds, draft.scenario, ...(inHandoff ? [aliases.codex, aliases.claude] :
      shares ? [sharing.codex, sharing.claude].map(rule => [rule.approved, rule.fields, rule.minutes]) : []),
    ...(!inHandoff && draft.document ? [draft.document] : []), requestId]);
  const selected = manual?.subject ?? work?.subject ?? subject;
  const sample = samples[selected];
  const comparison = isComparison(selected) ? comparisonSource(selected) : undefined;
  const writer = manual?.writer ?? work?.task.writer ?? plan.writer;
  const limit = manual?.maxAttempts ?? attemptLimit(work?.task.workflow ?? draft.workflow, work?.task.maxRounds ?? maxRounds);
  const reason = work?.reason ?? (inHandoff
    ? ((manual?.assignment ?? draft.assignment) === "auto" ? "자료에 따른 자동 배정" : "직접 지정") + " · " + workflows[manual?.workflow ?? workflow]
    : plan.reason);
  const restricted = (work?.scenario ?? scenario) !== "permission" ? null
    : work?.events.some(e => e.source === "user" && e.kind === "decision") ? other(writer) : writer;
  const status = work?.status;
  const busy = !canStartNewTask(manual) || isBusy(work);
  const cancelOnly = !!work && isBusy(work) && !hasScope(work);
  const paused = (manual?.status ?? status) === "paused";
  const waiting = status === "waiting_approval" || status === "waiting_decision";
  const closing = status === "stopping" || status === "uncertain" || manual?.status === "uncertain";
  const judgment = status === "waiting_decision" || manual?.status === "waiting_decision";
  const approvals = manualActive && !paused && !judgment ? targets.filter(p => !manual!.cards[p].ticket || manual!.cards[p].confirmAgain) : [];
  const copyPending = files?.pending && files.taskId === scope?.taskId;
  const count = cancelOnly ? 0 : waiting || judgment || copyPending ? 1 : approvals.length;
  const otherProject = projectId === "project-a" ? "project-b" : "project-a";
  const requestBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (requestBody.current) requestBody.current.scrollTop = 0;
  }, [work?.taskId, status, manual?.taskId, manual?.status]);
  const oversize = inHandoff && new TextEncoder().encode(draft.request).byteLength > 4096;
  const canStart = ready && !executionBlocked && !pending && editing && !!request.trim() && !oversize && !problems.length &&
    !(inHandoff && comparison);
  const canRetry = ready && !executionBlocked && !!work && hasScope(work) && canRetryReview(work);
  const ref = work && { taskId: work.taskId, attemptId: work.attemptId };
  const continueScope = manual ? JSON.stringify([manual.taskId, manual.revision, "manual-resume"]) :
    work ? JSON.stringify([work.taskId, work.revision, work.attemptId, paused ? "resume" : "retry", !!needsReapproval]) : undefined;
  const showRequest = (target: string) => {
    setActive(0);
    requestAnimationFrame(() => document.getElementById(target)?.focus());
  };
  function newTask() {
    if (busy || pending) return;
    setRequestId(crypto.randomUUID());
    setPreviousId(handoff?.taskId ?? current?.taskId ?? "");
    setScenario("normal");
    setSharingDrafts({});
    setRequest(samples[subject].request);
    showRequest("request");
  }
  function switchProject() {
    setPopup(null);
    void dispatch(() => window.room.selectProject(otherProject), "프로젝트 전환 중");
  }
  function selectSubject(next: Subject) {
    if (inHandoff && isComparison(next)) return;
    if (request === samples[subject].request || !request.trim()) setRequest(samples[next].request);
    if (!permitsDifference(next) && (scenario === "wrong" || scenario === "conflict")) setScenario("normal");
    setSubject(next);
  }
  function start() {
    if (!canStart) return;
    setRequestId(crypto.randomUUID());
    if (inHandoff) {
      void dispatch(() => window.room.prepareHandoff({
        requestId, projectId, subject, request: draft.request,
        writer, assignment: draft.assignment, aliases, workflow, maxRounds,
        scenario: scenario === "permission" ? "permission" : "normal",
      }), "인계 준비 중");
      return;
    }
    void dispatch(() => window.room.createTask(draft));
  }
  function manualControl(action: "pause" | "resume" | "cancel") {
    if (manual) void dispatch(() => window.room.updateHandoff({
      action, taskId: manual.taskId, revision: manual.revision,
    }), action === "cancel" ? "중단 요청 중" : "처리 중");
  }
  function cancel() {
    if (manual) return manualControl("cancel");
    if (ref && busy && !closing) void dispatch(() => window.room.cancelTask(ref), "중단 요청 중");
  }
  function showApprovals() {
    if (copyPending) return setPopup("도구");
    const provider = approvals[0];
    if (!provider) return showRequest("approval");
    setActive(provider === "codex" ? 2 : 3);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="' + provider + '-review"]')?.focus());
  }
  const renderProvider = (provider: Provider) => inHandoff
    ? <ManualPanel view={manual} writer={writer} provider={provider} subject={selected}
        alias={(manual?.aliases ?? aliases)[provider]} dispatch={dispatch} disabled={!!pending || !ready || !!executionBlocked} />
    : <ProviderPanel provider={provider} writer={writer} restricted={restricted === provider} subject={selected} work={work} />;
  const newButton = <button className="tool-button" disabled={busy || !!pending} onClick={newTask} data-testid="new">
    <Icon name="plus" />새 작업</button>;
  const stopButton = <button className="stop" data-testid="stop" disabled={!busy || closing || !!pending} onClick={cancel}>
    <Icon name="stop" size={15} />취소</button>;
  return <>
    <header className="top">
      <h1><span><Icon name="brand" size={22} /></span>AI 협업실</h1>
      <nav aria-label="업무 메뉴">
        {newButton}
        <button onClick={() => setPopup("기록")} data-testid="history"><Icon name="history" />기록</button>
        <button data-testid="accounts" onClick={() => setPopup("계정")}><Icon name="person" />계정</button>
        <button data-testid="roles" onClick={() => setPopup("역할")}><Icon name="swap" />역할</button>
        <button data-testid="tools" onClick={() => setPopup("도구")}><Icon name="tool" />도구</button>
        <button data-testid="settings" onClick={() => setPopup("설정")}><Icon name="sliders" />설정</button>
        <button onClick={() => setPopup("도움말")}><Icon name="help" />도움말</button>
      </nav>
      <div className="mode"><Icon name="shield" />{inHandoff ? "사용자 인계" : "모의 실행"} · 앱 외부 전송 없음</div>
    </header>
    <main>
      <div className="bar">
        <div className="project-heading">
          <select id="project" data-testid="project" aria-label="프로젝트 선택" disabled={!ready || !!pending || manualActive || status === "stopping"}
            title={manualActive ? "인계를 마치거나 취소한 후 전환하세요." : "프로젝트 선택"}
            value={projectId} onChange={event => {
              if (event.target.value !== otherProject) return;
              if (busy || (editing && request !== sample.request)) setPopup("프로젝트 전환");
              else switchProject();
            }}>
            {Object.entries(projects).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
          <div className="title"><h2>{sample.title}</h2><span>{sample.label}</span></div>
        </div>
        <div className="controls">
          <span role="status" aria-live={muted && !count && !work?.error && manual?.status !== "uncertain" ? "off" : "polite"}
            className="state">{pending || (manual ? handoffStates[manual.status] : status ?
              <StatusLabel status={status} /> : "실행 전")}</span>
          <button className={count ? "waiting" : ""} data-testid="approvals" disabled={!count}
            onClick={showApprovals}>{judgment ? "판단" : "승인"} 대기 {count}건</button>
          <button data-testid="pause" data-authority={paused ? continueScope : undefined}
            disabled={!!pending || cancelOnly || (paused && !!executionBlocked) || !(manualActive || paused || status === "running")}
            onClick={event => {
              if (paused && !event.nativeEvent.isTrusted) return;
              if (manual) manualControl(paused ? "resume" : "pause");
              else if (ref) void dispatch(() => paused ? window.room.resumeTask(ref) : window.room.pauseTask(ref));
            }}>
            <Icon name={paused ? "play" : "pause"} size={15} />{paused ? needsReapproval && work ? "재승인 후 재개" : "재개" : "일시정지"}</button>
          {stopButton}
        </div>
      </div>
      {error && <p role="alert" className="warning">{error}</p>}
      {duplicate && <p role="status" data-testid="duplicate" className="duplicate">
        중복 요청 · 추가 실행 없음 · 최초 접수 작업 ID {duplicate.taskId} · {{ mock: "모의 실행", handoff: "사용자 인계", legacy: "이관 기록" }[duplicate.mode]}
      </p>}
      <Workspace active={active} onSelect={setActive} resetKey={resetKey} panels={[
        <Panel name="request" label="업무요청" extra={!editing
          ? <span className="tail">{work ? workflows[work.task.workflow] : workflows[manual!.workflow]}</span>
          : <select className="sample-picker" id="subject" data-testid="subject" aria-label="합성 자료" value={subject}
              onChange={e => selectSubject(e.target.value as Subject)}>
              {Object.entries(samples).map(([key, item]) => <option key={key} value={key}
                disabled={inHandoff && isComparison(key)}>{item.label} · {item.title}</option>)}
            </select>}>
          <div className="scroll request-body" ref={requestBody}>
            {manual ? <>
              <div className="line">내 요청 <small>사용자 인계 · v{manual.cards.codex.preview.revision}</small></div>
              <p className="request-text">{manual.request || "복구된 인계 · 원문 저장 안 함"}</p>
              <ManualDecision view={manual} dispatch={dispatch} disabled={!!pending || !ready || !!executionBlocked} />
              <p role="status" className={manual.status === "completed" ? "outcome" : "approval"}>{manual.summary}</p>
              {targets.map(p => <button key={p} className="file" onClick={() => setActive(p === "codex" ? 2 : 3)}>
                {names[p]} · 대상 {manual.aliases[p]}<span>{manual.cards[p].answer ? "출처 미검증" :
                  manual.cards[p].failed ? "실패" : manual.cards[p].confirmAgain ? "재확인" : manual.cards[p].ticket ? "발행됨" : "발췌 확인"}</span></button>)}
              <p className="hint">발행 {manual.used}건 · 남은 시도 {manual.maxAttempts - manual.used}건. 원문은 이 창에서만 유지됩니다.
                외부 전송·사용 계정·요금·취소 여부 확인 불가</p>
              {paused && <p className="approval">{manual.used === 0 ? "계정과 역할을 변경할 수 있습니다." :
                "발행된 대상과 역할은 고정됩니다."} 재개 시 미결 자료를 다시 확인하세요.</p>}
            </> : work ? <>
              {cancelOnly ? <p role="alert" className="warning">이전 형식 · 현재 검증 조건을 확인할 수 없어 재개할 수 없습니다.
                {!closing && " 이 작업을 취소한 뒤 새로 요청하세요."}</p> : <>
                <PendingReview work={work} disabled={!!pending} blocked={!!executionBlocked} dispatch={dispatch} />
                <Recovery work={work} />
                {needsReapproval && <p className="approval" data-testid="renewal">기존 전달 승인이 만료되었습니다.
                  {work.grant?.directions ? " 아래 양방향 전달 항목과 기한을 확인하세요." : " 독립 작업만 허용하며 서로 전달하지 않습니다."}
                  {" "}재승인은 이 작업에만 적용되며 최초 만료 시각은 연장되지 않습니다.</p>}
              </>}
              {work.error && work.error !== error && <p role="alert" className="warning">{work.error}</p>}
              {status === "cancelled" && !work.error && <p className="warning">{work.events.at(-1)?.summary}</p>}
              <div className="line"><b>내 요청</b><Mock /></div>
              <p className="request-text">{work.task.request}</p>
              <Outcome work={work} />
              {work.rounds > completedRounds(work) && <p className="hint">최종 수정안의 상대 재검토 미완료</p>}
              {status === "completed" && <FormatChange key={work.format ?? "detail"} work={work} disabled={!ready || !!pending} dispatch={dispatch} />}
              {status === "running" && <p className="hint">공동조율에서 전달한 요약과 검토 과정을 확인하세요.</p>}
            </> : <>
              <label className="line" htmlFor="request">요청 내용 <small>{request.length} / 2,000</small></label>
              <textarea id="request" rows={4} maxLength={2000} value={request} placeholder="요청 내용을 입력하세요."
                data-authority={canStart ? runScope : undefined}
                onChange={event => setRequest(event.target.value)}
                onCompositionStart={() => { composing.current = true; }}
                onCompositionEnd={() => { composing.current = false; }}
                onKeyDown={event => {
                  if (enterSubmits(event.key, event.shiftKey, composing.current || event.nativeEvent.isComposing, event.nativeEvent.keyCode)) {
                    event.preventDefault();
                    if (event.nativeEvent.isTrusted && !event.repeat) start();
                  }
                }} />
              <div className="shortcut">Enter 실행 · Shift+Enter 줄바꿈</div>
              {oversize && <p className="warning" role="alert">인계 요청은 UTF-8 4,096바이트 이하로 줄여 주세요.</p>}
            </>}
            {!inHandoff && <p className="hint" id="local-storage" data-testid="local-storage">
              {projects[projectId]} · 요청 원문과 작업 기록은 이 PC의 SQLite에 저장됩니다. 요청 원문은 상대에게 전달하지 않습니다.
            </p>}
            {comparison && <div className="comparison-source" data-testid="comparison-source">
              <b>{comparison.beforeId} → {comparison.afterId}</b>
              <p>기준일 {comparison.baseDate} · {comparison.approved.join("·")}</p>
              <p>승인된 조항만 비교합니다. 모의 전용 · 원본 변경 및 사본 저장 없음</p>
            </div>}
            <button className="file" onClick={() => setPopup("합성 자료")}>
              <Icon name="file" size={20} /><span data-testid="filename">{sample.file}</span>
            </button>
            {scope && (scope.subject === "budget" || scope.subject === "budgetB") &&
              <button className="line copy-status" data-testid="open-copy" onClick={() => setPopup("도구")}>
                사본 저장·확인 <span>{files?.taskId === scope.taskId ?
                  (files.pending ? "1건 준비 · 승인 대기 · " : "") + "저장 확인 " + files.saved + "건" : "상태 확인"}</span>
              </button>}
            {!manual && inHandoff && <p className="hint">인계 원문은 저장하지 않습니다. 시도와 검산 상태는 이 PC에 저장합니다.</p>}
            {work ? <div className="details">
              <div className="line">역할 배정 <b>{work.task.assignment === "auto" ? "자동 배정" : "직접 지정"}</b></div>
              <div className="line">모의 상황 <b>{scenarioName(work.subject, work.scenario)}</b></div>
            </div> : !manual && <div className="details">
              <label className="line">실행 모드
                <select id="mode" value={draftMode} onChange={e => { setMode(e.target.value === "handoff" && !comparison ? "handoff" : "mock"); setScenario("normal"); }}>
                  <option value="mock">모의 실행</option>
                  <option value="handoff" disabled={!!comparison}>사용자 인계{comparison && " · 문서 비교 제외"}</option>
                  <option value="live" disabled>자동 연계 잠김 · 비용 미확인</option>
                </select>
              </label>
              <RolePicker id="assignment" value={assignment} change={setAssignment} disabled={false} />
              <fieldset><legend>진행 방식</legend>
                <div className="choices">{(Object.keys(workflows) as Workflow[]).map(key =>
                  <button key={key} data-testid={"workflow-" + key} data-workflow={key} aria-pressed={draft.workflow === key}
                    onClick={() => setWorkflow(key)}>{workflows[key]}</button>)}</div>
              </fieldset>
              {inHandoff ? <label className="tick"><input type="checkbox" checked={scenario === "permission"}
                onChange={e => setScenario(e.target.checked ? "permission" : "normal")} />작성 권한 부족 모의 시험</label>
              : <label className="line">모의 상황
                <select id="scenario" value={scenario} onChange={e => setScenario(e.target.value as Scenario)}>
                  {(Object.keys(scenarios) as Scenario[]).map(value => <option key={value} value={value}
                    disabled={!permitsDifference(subject) && (value === "wrong" || value === "conflict")}>
                    {scenarioName(subject, value)}</option>)}
                </select>
              </label>}
              {inHandoff && <div className="scope"><b>사용할 합성 자료</b><p>{scopeSummary(subject)}</p>
                <p>GPT {aliases.codex} · Claude {aliases.claude}에서 개별 발췌 확인</p>
              </div>}
            </div>}
            {!inHandoff && (editing || work?.automation) && <AutoScope subject={selected} writer={writer}
              sharing={editing ? sharing : work?.grant?.directions} issued={work?.grant?.issued}
              change={editing ? value => setSharingDrafts(previous => ({ ...previous, [subject]: value })) : undefined}
              workflow={work?.task.workflow ?? workflow} maxRounds={work?.task.maxRounds ?? maxRounds} revision={work?.revision ?? 1} />}
          </div>
          <div className="action">
            <p className="reason" data-testid="assignment-reason">{reason}</p>
            <div className="summary">{names[writer]} 작성 · {names[other(writer)]} 검토 · 최대 {limit}건
              {shares && <button className="scope-link" onClick={() => showRequest("auto-scope")}>전달 범위</button>}
            </div>
            {!!problems.length && <p role="alert" className="scope-error" data-testid="share-blocked">{problems.join("\n")}</p>}
            {editing ? <button className="primary" disabled={!canStart} data-testid="run"
              onClick={event => { if (event.nativeEvent.isTrusted) start(); }}
              data-authority={runScope}
              aria-describedby={inHandoff ? undefined : "local-storage auto-scope"}>
              <Icon name="play" />{inHandoff ? "인계문 준비" : (shares ? "범위 승인 · " : "") + (plan.blocked ? "역할 변경 확인" : "모의 실행")}</button>
              : busy ? <button disabled={closing || !!pending} className="stop" onClick={e => { if (e.detail < 2) cancel(); }}><Icon name="stop" />작업 중지</button>
              : canRetry && work ? <button className="primary" disabled={!!pending} data-testid="retry" data-authority={continueScope}
                onClick={event => { if (ref && event.nativeEvent.isTrusted) void dispatch(() => window.room.retryTask(ref)); }}><Icon name="retry" />
                {needsReapproval && "재승인 후 "}{names[work.task.reviewer]} 검토만 재시도</button>
              : <button className="primary" onClick={newTask}><Icon name="plus" />새 작업</button>}
          </div>
        </Panel>,
        inHandoff ? <ManualFeed view={manual} writer={writer} limit={limit} workflow={workflow} /> :
          <Coordination work={work} review={() => showRequest("approval")} writer={writer} limit={limit} reason={reason} />,
        renderProvider("codex"), renderProvider("claude"),
      ]} />
    </main>
    {popup && <Modal title={popup} close={() => setPopup(null)}>
      {popup === "기록" && <History tasks={history} projectId={projectId} records={handoffHistory ?? []} confirmed={confirmed} />}
      {popup === "프로젝트 전환" && <>
        <p>{work ? "진행 중인 작업을 일시정지합니다. 돌아오면 확인 후 재개할 수 있습니다."
          : "아직 실행하지 않은 입력 내용은 저장되지 않습니다."}</p>
        <button onClick={() => setPopup(null)}>취소</button>
        <button className="primary" data-testid="switch-confirm" onClick={switchProject}>{projects[otherProject]}로 전환</button>
      </>}
      {popup === "합성 자료" && <>
        <p className="muted">{sample.label} · 모의 자료입니다. 실제 파일은 읽지 않습니다.</p>
        {comparison ? <ComparisonPreview source={comparison} /> : selected === "budgetB" ?
          <dl><dt>신청 인원</dt><dd>7명</dd><dt>취소 인원</dt><dd>2명</dd><dt>1인당 금액</dt><dd>300,000원</dd></dl> : selected === "budget" ?
          <dl><dt>신청 인원</dt><dd>10명</dd><dt>취소 인원</dt><dd>1명</dd><dt>1인당 금액</dt><dd>2,000,000원</dd></dl> :
          <dl><dt>최초 모집안</dt><dd>3월 12일</dd><dt>변경 공지</dt><dd>3월 19일</dd>
            <dt>변경 효력</dt><dd>{selected === "notice" ? "승인됨" : "미확인 · 사용자 판단 필요"}</dd></dl>}
      </>}
      {(popup === "설정" || popup === "계정" || popup === "도구" || popup === "역할") && <Settings
        page={popup} editable={allowSettings} manual={manual} aliases={manual?.aliases ?? aliases}
        scope={scope} onTools={reportFiles}
        assignment={editing ? assignment : (manual?.assignment ?? work?.task.assignment) === "auto" ? "auto" : writer}
        maxRounds={manual?.maxRounds ?? work?.task.maxRounds ?? maxRounds} muted={muted}
        reset={() => { setReset(prev => prev + 1); setActive(0); setPopup(null); }}
        apply={(next, role, rounds, muted) => {
          setMuted(muted);
          setPopup(null);
          if (!allowSettings) return;
          if (manual) {
            const newWriter = role === "auto" ? (selected === "budget" || selected === "budgetB") ? "codex" : "claude" : role;
            const method = role === "auto" ? "auto" : "manual";
            if (writer !== newWriter || manual.assignment !== method || targets.some(p => next[p] !== manual.aliases[p])) {
              void dispatch(() => window.room.updateHandoff({
                action: "revise", taskId: manual.taskId, revision: manual.revision, aliases: next,
                writer: newWriter, assignment: method,
              }));
            }
            return;
          }
          setAliases(next);
          setAssignment(role);
          setRounds(rounds);
        }} />}
      {popup === "도움말" && <>
        <p>업무요청 상단에서 예산 검산, 안내문 작성, 문서 비교 중 하나를 고르세요. 자료, 역할과 진행 방식을 확인한 후 모의 실행을 시작하세요.</p>
        <p>합성 문서 비교는 모의 실행만 지원합니다. 두 판본의 승인 조항과 위치를 확인하세요. 검증에 실패하거나 기준일이 충돌하면 결과를 확정하지 않습니다.</p>
        <p>역할을 직접 지정해도 두 모의 실행기가 합성 자료를 독립 검토합니다. 병렬 작업은 결과만 비교합니다. 교차 검토와 의견 조율에서는 허용한 항목만 자동 전달해 수정하고 재검토합니다.</p>
        <p>최대 2회 조율하며 실패와 재시도를 포함해 6건까지 시도합니다. 한쪽의 자격이 만료되면 양쪽 모두 중단합니다. 앱은 로그인이나 실제 모델 호출을 하지 않습니다.</p>
        <p>입력 중 Enter로 실행하고 Shift+Enter로 줄을 바꿉니다. 좁은 창에서는 탭의 방향키로 이동합니다. 경계를 두 번 클릭하면 기본 크기로 돌아갑니다.</p>
        <p>확대 버튼으로 각 창을 넓히고 Esc로 복귀합니다. 모의 기록은 프로젝트별로 저장합니다. 중단된 작업은 재개 전에 대상과 범위를 확인하세요.</p>
        <p>사용자 인계는 두 창에서 발췌문과 구독 조건을 각각 확인한 후 직접 복사합니다. 답변을 Ctrl+V로 붙여넣고 반입하세요. 수정과 재검토 단계에서 상대에게 보여 줄 항목을 다시 확인하세요. 창을 닫으면 원문과 동의가 사라집니다.</p>
        <p>검토 완료 후 도구에서 합성 예산의 Markdown·CSV 사본을 각각 승인해 임시 폴더에 저장합니다. 외부 서비스는 메모리 모의 시험만 가능합니다.</p>
      </>}
    </Modal>}
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
