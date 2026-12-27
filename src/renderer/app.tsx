import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Provider, Workflow } from "../core/contracts.ts";
import type { RoomBridge, RoomTask, Scenario, Snapshot } from "../core/room.ts";
import { Workspace } from "./Workspace.tsx";
import { Icon } from "./Icons.tsx";
import { Coordination, Mock, Outcome, Panel, ProviderPanel, StatusLabel } from "./Panels.tsx";
import { example, enterSubmits, isBusy, names, other, sampleFile, scenarios, states, workflows } from "./presentation.ts";

declare global {
  interface Window { room: RoomBridge }
}

type Popup = "기록" | "설정" | "도움말" | "검산 자료";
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

function History({ tasks }: { tasks: RoomTask[] }) {
  const [filter, setFilter] = useState("");
  const items = tasks.map(work => {
    const date = work.events[0]?.at;
    return { work, label: date ? new Date(date).toLocaleString("sv-SE").slice(0, 16) : "" };
  }).filter(({ work, label }) => (work.task.request + " " + label).includes(filter.trim()));
  return <>
    <p>이 창의 최근 모의 작업 20건입니다. 창을 닫으면 사라집니다.</p>
    <input type="search" placeholder="요청 내용 또는 날짜 검색" aria-label="기록 검색" value={filter}
      onChange={e => setFilter(e.target.value)} />
    {items.length === 0 && <p className="muted">표시할 기록이 없습니다.</p>}
    {items.map(({ work, label }) => <details key={work.taskId}>
      <summary>{label} · {states[work.status]} · 모의<br />{work.task.request}</summary>
      {work.events.map(event => <p key={event.eventId}><b>{names[event.source]} </b>{event.summary}</p>)}
    </details>)}
  </>;
}

function useRoom() {
  const [snapshot, setSnapshot] = useState<Snapshot>({ revision: -1, current: null });
  const [history, setHistory] = useState<RoomTask[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const locked = useRef(false);
  const revision = useRef(-1);
  function update(next: Snapshot) {
    if (next.revision <= revision.current) return;
    revision.current = next.revision;
    setSnapshot(next);
    const work = next.current;
    if (work) setHistory(old => [work, ...old.filter(w => w.taskId !== work.taskId)].slice(0, 20));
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
  return { current: snapshot.current, history, pending, error, dispatch, ready: snapshot.revision >= 0 };
}

function App() {
  const { current, history, pending, error, dispatch, ready } = useRoom();
  const [active, setActive] = useState(0);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [previousId, setPreviousId] = useState("");
  const [request, setRequest] = useState(example);
  const [workflow, setWorkflow] = useState<Workflow>("review");
  const [assignment, setAssignment] = useState<"auto" | Provider>("auto");
  const [scenario, setScenario] = useState<Scenario>("normal");
  const composing = useRef(false);
  const work = current?.taskId === previousId ? null : current;
  const writer = work?.task.writer ?? (assignment === "auto" ? "codex" : assignment);
  const status = work?.status;
  const busy = isBusy(work);
  const paused = status === "paused";
  const waiting = status === "waiting_approval";
  const canStart = ready && !pending && !work && !!request.trim();
  const canRetry = work?.scenario === "failure" && status === "failed" &&
    work.providers[work.task.writer].status === "completed";
  const ref = work && { taskId: work.taskId, attemptId: work.attemptId };
  const showRequest = (target: string) => {
    setActive(0);
    requestAnimationFrame(() => document.getElementById(target)?.focus());
  };
  function newTask() {
    if (busy || pending) return;
    setPreviousId(current?.taskId ?? "");
    setScenario("normal");
    setRequest(example);
    showRequest("request");
  }
  function start() {
    if (!canStart) return;
    void dispatch(() => window.room.createTask({
      requestId: crypto.randomUUID(), request: request.trim(), workflow, scenario, writer,
      assignment: assignment === "auto" ? "auto" : "manual",
    }));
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
        <button onClick={() => setPopup("기록")}><Icon name="history" />기록</button>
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
        <div className="title"><h2>지급 예정액 검산</h2><span>예산 A</span></div>
        <div className="controls">
          <span role="status" className="state">{pending || (status ? <StatusLabel status={status} /> : "실행 전")}</span>
          <button className={waiting ? "waiting" : ""} data-testid="approvals" disabled={!waiting}
            onClick={() => showRequest("approval")}>승인 대기 {waiting ? 1 : 0}건</button>
          <button data-testid="pause" disabled={!ref || !!pending || !(paused || status === "running")}
            onClick={() => ref && dispatch(() => paused ? window.room.resumeTask(ref) : window.room.pauseTask(ref))}>
            <Icon name={paused ? "play" : "pause"} size={15} />{paused ? "재개" : "일시정지"}</button>
          {stopButton}
        </div>
      </div>
      {error && <p role="alert" className="warning">{error}</p>}
      <Workspace active={active} onSelect={setActive} panels={[
        <Panel name="request" label="업무요청" extra={<span className="tail">{work ? workflows[work.task.workflow] : "합성 자료"}</span>}>
          <div className="scroll request-body">
            {work ? <>
              <div className="line"><b>내 요청</b><Mock /></div>
              <p className="request-text">{work.task.request}</p>
              {waiting && <div className="approval" id="approval" tabIndex={-1}>
                <b>공동조율 표시 승인</b>
                <p>이번 예산 A 작업의 초안과 검토 요약을 공동조율에 표시합니다. 거절하면 실행을 취소합니다.</p>
                <div className="line">{[false, true].map(approved => <button key={String(approved)}
                  data-testid={approved ? "approve" : "reject"} disabled={!!pending}
                  className={approved ? "primary" : ""} onClick={() => ref && dispatch(() =>
                    window.room.resolveApproval({ ...ref, approved }))}>{approved ? "이번만 승인" : "거절"}</button>)}</div>
              </div>}
              {work.error && <p role="alert" className="warning">{work.error}</p>}
              {status === "cancelled" && <p className="warning">{work.events.at(-1)?.summary}</p>}
              <Outcome work={work} />
              {isBusy(work) && !waiting && <p className="hint">{paused ? "재개하면 다음 단계부터 이어집니다." : "공동조율에서 제안과 검토 과정을 확인하세요."}</p>}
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
            <button className="file" onClick={() => setPopup("검산 자료")}>
              <Icon name="file" size={20} /><span data-testid="filename">{sampleFile}</span>
            </button>
            <p className="hint">입력과 관계없이 예산 A의 고정 수치로 검산합니다.</p>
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
                  <button key={key} aria-pressed={workflow === key} onClick={() => setWorkflow(key)}>{workflows[key]}</button>)}</div>
              </fieldset>
              <label className="line">모의 상황
                <select id="scenario" value={scenario} onChange={e => setScenario(e.target.value as Scenario)}>
                  {Object.entries(scenarios).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
              </label>
            </div>}
          </div>
          <div className="action">
            <div className="summary">{names[writer]} 작성 · {names[other(writer)]} 검토 · 조율 최대 2회</div>
            {!work ? <button className="primary" disabled={!canStart} data-testid="run" onClick={start}>
              <Icon name="play" />모의 실행</button>
              : busy ? <button disabled={!!pending} className="stop" onClick={e => { if (e.detail < 2) cancel(); }}><Icon name="stop" />작업 중지</button>
              : canRetry ? <button className="primary" disabled={!!pending} data-testid="retry"
                onClick={() => ref && dispatch(() => window.room.retryTask(ref))}><Icon name="retry" />
                {names[work.task.reviewer]} 검토만 재시도</button>
              : <button className="primary" onClick={newTask}><Icon name="plus" />새 작업</button>}
          </div>
        </Panel>,
        <Coordination work={work} />,
        <ProviderPanel provider="codex" writer={writer} work={work} />,
        <ProviderPanel provider="claude" writer={writer} work={work} />,
      ]} />
    </main>
    {popup && <Modal title={popup} close={() => setPopup(null)}>
      {popup === "기록" && <History tasks={history} />}
      {popup === "검산 자료" && <>
        <p className="muted">예산 A · 모의 자료입니다. 실제 파일은 읽지 않습니다.</p>
        <dl><dt>신청 인원</dt><dd>10명</dd><dt>취소 인원</dt><dd>1명</dd><dt>1인당 금액</dt><dd>2,000,000원</dd></dl>
      </>}
      {popup === "설정" && <>
        <p><b>모의 실행 전용</b> · 외부 전송 없음</p>
        <p>실제 계정과 도구 연결은 비활성화되어 있습니다. 화면 배치는 경계를 드래그하거나 방향키로 조절하세요.</p>
        <button disabled>실제 실행 · 사용 불가</button>
        <button onClick={() => { setPopup(null); showRequest("scenario"); }} disabled={!!work}>모의 상황 선택으로 이동</button>
      </>}
      {popup === "도움말" && <>
        <p>예산 A 검산을 모의 실행합니다. 진행 방식과 작성자를 선택한 뒤 실행하세요. 실행 중에는 일시정지하거나 중지할 수 있습니다.</p>
        <p>모의 상황에서 검토자 실패, 인증 필요, 승인 요청을 재현할 수 있습니다. 앱은 로그인이나 모델 호출을 하지 않습니다.</p>
        <p>입력 중 Enter로 실행하고 Shift+Enter로 줄을 바꿉니다. 좁은 창에서는 탭의 방향키로 이동합니다. 경계를 두 번 클릭하면 기본 크기로 돌아갑니다.</p>
        <p>첨부·결과 파일 및 외부 도구는 05단계에서 지원합니다. 작업 기록은 창을 닫으면 삭제됩니다.</p>
      </>}
    </Modal>}
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
