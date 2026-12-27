import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Provider, Workflow } from "../core/contracts.ts";
import { assign, callLimit } from "../core/collaboration.ts";
import type { CreateInput, Project, RoomBridge, RoomTask, Scenario, Snapshot, Subject } from "../core/room.ts";
import { Workspace } from "./Workspace.tsx";
import { Icon } from "./Icons.tsx";
import { Coordination, Mock, Outcome, Panel, ProviderPanel, StatusLabel } from "./Panels.tsx";
import { FormatChange, PendingReview, Recovery } from "./Review.tsx";
import { example, enterSubmits, isBusy, names, other, projects, samples, scenarios, states, workflows } from "./presentation.ts";

declare global {
  interface Window { room: RoomBridge }
}

type Popup = "기록" | "설정" | "도움말" | "합성 자료" | "프로젝트 전환";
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

function History({ tasks, projectId }: { tasks: RoomTask[]; projectId: Project }) {
  const [filter, setFilter] = useState("");
  const items = tasks.filter(work => work.task.projectId === projectId).map(work => {
    const date = work.events[0]?.at;
    return { work, label: date ? new Date(date).toLocaleString("sv-SE").slice(0, 16) : "" };
  }).filter(({ work, label }) => [work.task.request, label, samples[work.subject].label, ...work.events.map(e => e.summary)]
    .some(text => text.includes(filter.trim())));
  return <>
    <p><b>{projects[projectId]}</b> · 이 PC에 저장된 최근 모의 작업 20건까지 검색합니다.</p>
    <input type="search" placeholder="요청, 조율 내용 또는 날짜 검색" data-testid="history-search" aria-label="기록 검색" value={filter}
      onChange={e => setFilter(e.target.value)} />
    {items.length === 0 && <p className="muted">표시할 기록이 없습니다.</p>}
    {items.map(({ work, label }) => <details key={work.taskId}>
      <summary>{label} · {states[work.status]} · {samples[work.subject].label} · 모의<br />{work.task.request}</summary>
      <p>{names[work.task.writer]} 작성 · {names[work.task.reviewer]} 검토<br />
        {workflows[work.task.workflow]} · 모의 호출 {work.calls}건 · 조율 {work.rounds}회</p>
      <Outcome work={work} />
      {work.events.map(event => <p key={event.eventId}><b>{names[event.source]} </b>{event.summary}</p>)}
    </details>)}
  </>;
}

function useRoom() {
  const [snapshot, setSnapshot] = useState<Snapshot>({ revision: -1, projectId: "project-a", current: null, history: [] });
  const [error, setError] = useState("");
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
    try {
      update(await action());
    } catch {
      setError("요청을 처리하지 못했습니다. 작업 상태와 입력을 확인하세요.");
    } finally {
      locked.current = false;
      setPending("");
    }
  }
  return { ...snapshot, pending, error: snapshot.storageError || error, dispatch,
    ready: snapshot.revision >= 0 && !snapshot.storageError };
}

function App() {
  const room = useRoom();
  return <ProjectDesk key={room.projectId} {...room} />;
}

function ProjectDesk({ current, projectId, history, pending, error, dispatch, ready }: ReturnType<typeof useRoom>) {
  const [active, setActive] = useState(0);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [previousId, setPreviousId] = useState("");
  const [request, setRequest] = useState(example);
  const [subject, setSubject] = useState<Subject>("budget");
  const [workflow, setWorkflow] = useState<Workflow>("review");
  const [assignment, setAssignment] = useState<"auto" | Provider>("auto");
  const [scenario, setScenario] = useState<Scenario>("normal");
  const composing = useRef(false);
  const work = current?.taskId === previousId ? null : current;
  const draft: CreateInput = {
    projectId, subject, request: request.trim(), requestId: "", workflow, scenario,
    writer: assignment === "auto" ? (subject === "budget" ? "codex" : "claude") : assignment,
    assignment: assignment === "auto" ? "auto" : "manual",
  };
  const plan = assign(draft);
  const selected = work?.subject ?? subject;
  const sample = samples[selected];
  const writer = work?.task.writer ?? plan.writer;
  const restricted = (work?.scenario ?? scenario) !== "permission" ? null
    : work?.events.some(e => e.source === "user" && e.kind === "decision") ? other(writer) : writer;
  const status = work?.status;
  const busy = isBusy(work);
  const paused = status === "paused";
  const waiting = status === "waiting_approval";
  const judgment = waiting && work?.pending !== "share";
  const otherProject = projectId === "project-a" ? "project-b" : "project-a";
  const requestBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (requestBody.current) requestBody.current.scrollTop = 0;
  }, [work?.taskId, status]);
  const canStart = ready && !pending && !work && !!request.trim();
  const canRetry = ready && work?.scenario === "failure" && status === "failed" &&
    work.providers[work.task.writer].status === "completed" &&
    work.providers[work.task.reviewer].status === "failed" && work.calls < callLimit;
  const ref = work && { taskId: work.taskId, attemptId: work.attemptId };
  const showRequest = (target: string) => {
    setActive(0);
    requestAnimationFrame(() => document.getElementById(target)?.focus());
  };
  function newTask() {
    if (busy || pending) return;
    setPreviousId(current?.taskId ?? "");
    setScenario("normal");
    setRequest(samples[subject].request);
    showRequest("request");
  }
  function switchProject() {
    setPopup(null);
    void dispatch(() => window.room.selectProject(otherProject), "프로젝트 전환 중");
  }
  function selectSubject(next: Subject) {
    if (request === samples[subject].request || !request.trim()) setRequest(samples[next].request);
    setSubject(next);
  }
  function start() {
    if (!canStart) return;
    void dispatch(() => window.room.createTask({ ...draft, requestId: crypto.randomUUID() }));
  }
  function cancel() {
    if (ref && busy) void dispatch(() => window.room.cancelTask(ref), "중단 요청 중");
  }
  const newButton = <button className="tool-button" disabled={busy || !!pending} onClick={newTask} data-testid="new">
    <Icon name="plus" />새 작업</button>;
  const stopButton = <button className="stop" data-testid="stop" disabled={!busy || !!pending} onClick={cancel}>
    <Icon name="stop" size={15} />중지</button>;
  return <>
    <header className="top">
      <h1><span><Icon name="brand" size={22} /></span>AI 협업실</h1>
      <nav aria-label="업무 메뉴">
        {newButton}
        <button onClick={() => setPopup("기록")} data-testid="history"><Icon name="history" />기록</button>
        <button disabled title="모의 실행에서는 계정을 연결하지 않습니다."><Icon name="person" />계정</button>
        <button disabled={!!work} title={work ? "새 작업에서 역할을 변경할 수 있습니다." : "작성자 지정"}
          onClick={() => showRequest("assignment")}><Icon name="swap" />역할</button>
        <button disabled title="도구는 05단계에서 지원합니다."><Icon name="tool" />도구</button>
        <button onClick={() => setPopup("설정")}><Icon name="sliders" />설정</button>
        <button onClick={() => setPopup("도움말")}><Icon name="help" />도움말</button>
      </nav>
      <div className="mode"><Icon name="shield" />모의 실행 · 외부 전송 없음</div>
    </header>
    <main>
      <div className="bar">
        <div className="project-heading">
          <select id="project" data-testid="project" aria-label="프로젝트 선택" disabled={!ready || !!pending}
            value={projectId} onChange={event => {
              if (event.target.value !== otherProject) return;
              if (status === "running" || (!work && request !== sample.request)) setPopup("프로젝트 전환");
              else switchProject();
            }}>
            {Object.entries(projects).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
          <div className="title"><h2>{sample.title}</h2><span>{sample.label}</span></div>
        </div>
        <div className="controls">
          <span role="status" className="state">{pending || (status ? <StatusLabel status={status} /> : "실행 전")}</span>
          <button className={waiting ? "waiting" : ""} data-testid="approvals" disabled={!waiting}
            onClick={() => showRequest("approval")}>{judgment ? "판단" : "승인"} 대기 {waiting ? 1 : 0}건</button>
          <button data-testid="pause" disabled={!ref || !!pending || !(paused || status === "running")}
            onClick={() => ref && dispatch(() => paused ? window.room.resumeTask(ref) : window.room.pauseTask(ref))}>
            <Icon name={paused ? "play" : "pause"} size={15} />{paused ? "재개" : "일시정지"}</button>
          {stopButton}
        </div>
      </div>
      {error && <p role="alert" className="warning">{error}</p>}
      <Workspace active={active} onSelect={setActive} panels={[
        <Panel name="request" label="업무요청" extra={work
          ? <span className="tail">{workflows[work.task.workflow]}</span>
          : <select className="sample-picker" id="subject" data-testid="subject" aria-label="합성 자료" value={subject}
              onChange={e => selectSubject(e.target.value as Subject)}>
              {Object.entries(samples).map(([key, item]) => <option key={key} value={key}>{item.label} · {item.title}</option>)}
            </select>}>
          <div className="scroll request-body" ref={requestBody}>
            {work ? <>
              <PendingReview work={work} disabled={!!pending} dispatch={dispatch} />
              <Recovery work={work} />
              {work.error && work.error !== error && <p role="alert" className="warning">{work.error}</p>}
              {status === "cancelled" && <p className="warning">{work.events.at(-1)?.summary}</p>}
              <div className="line"><b>내 요청</b><Mock /></div>
              <p className="request-text">{work.task.request}</p>
              <Outcome work={work} />
              {status === "completed" && <FormatChange key={work.format ?? "detail"} work={work} disabled={!ready || !!pending} dispatch={dispatch} />}
              {status === "running" && <p className="hint">공동조율에서 전달한 요약과 검토 과정을 확인하세요.</p>}
            </> : <>
              <label className="line" htmlFor="request">요청 내용 <small>{request.length} / 2,000</small></label>
              <textarea id="request" rows={4} maxLength={2000} value={request} placeholder="검산할 내용을 입력하세요."
                onChange={event => setRequest(event.target.value)}
                onCompositionStart={() => { composing.current = true; }}
                onCompositionEnd={() => { composing.current = false; }}
                onKeyDown={event => {
                  if (enterSubmits(event.key, event.shiftKey, composing.current || event.nativeEvent.isComposing, event.nativeEvent.keyCode)) {
                    event.preventDefault();
                    if (!event.repeat) start();
                  }
                }} />
              <div className="shortcut">Enter 실행 · Shift+Enter 줄바꿈</div>
            </>}
            <button className="file" onClick={() => setPopup("합성 자료")}>
              <Icon name="file" size={20} /><span data-testid="filename">{sample.file}</span>
            </button>
            <p className="hint">선택한 합성 자료로만 실행합니다. 요청과 결과는 이 PC의 {projects[projectId]}에 저장됩니다.</p>
            {work ? <div className="details">
              <div className="line">역할 배정 <b>{work.task.assignment === "auto" ? "자동 배정" : "직접 지정"}</b></div>
              <div className="line">모의 상황 <b>{scenarios[work.scenario]}</b></div>
            </div> : <div className="details">
              <label className="line">역할 배정
                <select id="assignment" value={assignment} onChange={e => setAssignment(e.target.value as typeof assignment)}>
                  <option value="auto">자동 배정</option>
                  <option value="codex">직접 지정 · GPT 작성</option>
                  <option value="claude">직접 지정 · Claude 작성</option>
                </select>
              </label>
              <fieldset><legend>진행 방식</legend>
                <div className="choices">{(Object.keys(workflows) as Workflow[]).map(key =>
                  <button key={key} data-testid={"workflow-" + key} aria-pressed={workflow === key}
                    onClick={() => setWorkflow(key)}>{workflows[key]}</button>)}</div>
              </fieldset>
              <label className="line">모의 상황
                <select id="scenario" value={scenario} onChange={e => setScenario(e.target.value as Scenario)}>
                  {Object.entries(scenarios).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
              </label>
            </div>}
          </div>
          <div className="action">
            <p className="reason" data-testid="assignment-reason">{work?.reason ?? plan.reason}</p>
            <div className="summary">{names[writer]} 작성 · {names[other(writer)]} 검토 · 조율 최대 2회</div>
            {!work ? <button className="primary" disabled={!canStart} data-testid="run" onClick={start}>
              <Icon name="play" />{plan.blocked ? "역할 변경 확인" : "모의 실행"}</button>
              : busy ? <button disabled={!!pending} className="stop" onClick={e => { if (e.detail < 2) cancel(); }}><Icon name="stop" />작업 중지</button>
              : canRetry ? <button className="primary" disabled={!!pending} data-testid="retry"
                onClick={() => ref && dispatch(() => window.room.retryTask(ref))}><Icon name="retry" />
                {names[work.task.reviewer]} 검토만 재시도</button>
              : <button className="primary" onClick={newTask}><Icon name="plus" />새 작업</button>}
          </div>
        </Panel>,
        <Coordination work={work} review={() => showRequest("approval")} />,
        <ProviderPanel provider="codex" writer={writer} restricted={restricted === "codex"} subject={selected} work={work} />,
        <ProviderPanel provider="claude" writer={writer} restricted={restricted === "claude"} subject={selected} work={work} />,
      ]} />
    </main>
    {popup && <Modal title={popup} close={() => setPopup(null)}>
      {popup === "기록" && <History tasks={history} projectId={projectId} />}
      {popup === "프로젝트 전환" && <>
        <p>{work ? "진행 중인 작업을 일시정지합니다. 돌아오면 확인 후 재개할 수 있습니다."
          : "아직 실행하지 않은 입력 내용은 저장되지 않습니다."}</p>
        <button onClick={() => setPopup(null)}>취소</button>
        <button className="primary" data-testid="switch-confirm" onClick={switchProject}>{projects[otherProject]}로 전환</button>
      </>}
      {popup === "합성 자료" && <>
        <p className="muted">{sample.label} · 모의 자료입니다. 실제 파일은 읽지 않습니다.</p>
        {selected === "budget" ?
          <dl><dt>신청 인원</dt><dd>10명</dd><dt>취소 인원</dt><dd>1명</dd><dt>1인당 금액</dt><dd>2,000,000원</dd></dl> :
          <dl><dt>최초 모집안</dt><dd>3월 12일</dd><dt>변경 공지</dt><dd>3월 19일</dd>
            <dt>변경 효력</dt><dd>{selected === "notice" ? "승인됨" : "미확인 · 사용자 판단 필요"}</dd></dl>}
      </>}
      {popup === "설정" && <>
        <p><b>모의 실행 전용</b> · 외부 전송 없음</p>
        <p>실제 계정과 도구 연결은 비활성화되어 있습니다. 화면 배치는 경계를 드래그하거나 방향키로 조절하세요.</p>
        <button disabled>실제 실행 · 사용 불가</button>
        <button onClick={() => { setPopup(null); showRequest("scenario"); }} disabled={!!work}>모의 상황 선택으로 이동</button>
      </>}
      {popup === "도움말" && <>
        <p>업무요청 상단에서 예산 검산이나 안내문 작성을 고르세요. 자료, 역할과 진행 방식을 확인한 후 모의 실행을 시작하세요.</p>
        <p>두 모의 실행기는 합성 자료와 상대의 요약을 받아 작업합니다. 최대 2회 조율하며 실패와 재시도를 포함해 6건까지만 호출합니다.</p>
        <p>모의 상황에서 승인 요청, 권한 부족과 이견을 재현할 수 있습니다. 앱은 로그인이나 실제 모델 호출을 하지 않습니다.</p>
        <p>입력 중 Enter로 실행하고 Shift+Enter로 줄을 바꿉니다. 좁은 창에서는 탭의 방향키로 이동합니다. 경계를 두 번 클릭하면 기본 크기로 돌아갑니다.</p>
        <p>이 PC에 프로젝트별로 기록을 저장합니다. 중단된 작업은 재개 전에 대상과 범위를 확인하세요. 이전 승인은 만료됩니다.</p>
        <p>첨부·결과 파일 및 외부 도구는 현재 사용할 수 없습니다.</p>
      </>}
    </Modal>}
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
