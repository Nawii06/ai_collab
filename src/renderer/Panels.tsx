import { useEffect, useRef, type ReactNode } from "react";
import { won } from "../core/budget.ts";
import { callLimit, sample } from "../core/collaboration.ts";
import type { Provider, Status, WorkEvent } from "../core/contracts.ts";
import type { RoomTask, Subject } from "../core/room.ts";
import { ConversationArt, Icon } from "./Icons.tsx";
import { kinds, names, role, states, time, workflows } from "./presentation.ts";

export function Mock() {
  return <small className="mock">모의</small>;
}

export function StatusLabel({ status }: { status: Status }) {
  return <span className={"status " + status}><i />{states[status]}</span>;
}

export function Panel({ name, label, extra, children }: {
  name: "request" | "chat" | Provider; label: string; extra?: ReactNode; children: ReactNode;
}) {
  return <section className={"card " + name} aria-label={label}>
    <header className="panel-heading">
      <span className="avatar"><Icon name={name} size={19} /></span>
      <h2>{label}</h2>
      {extra}
    </header>
    {children}
  </section>;
}

export function Outcome({ work }: { work: RoomTask }) {
  const { result, notice, format = "detail", verification } = work;
  if (work.status !== "completed" || (!result && !notice)) return null;
  return <section className="outcome" data-testid="outcome" data-format={format}>
    <b><Icon name="check" /> {result ? "검산 완료" : "안내문 초안"} <Mock /></b>
    {result && <strong>{result.eligible}명 × {won(sample.unitPrice)} = {won(result.amount)}</strong>}
    {notice && <>
      <strong>{notice.title}</strong>
      <p className="notice-body">{notice.body}</p>
      <p>적용 근거 · {notice.basis}</p>
    </>}
    {format === "detail" && <div className="verification">
      {result && <p>신청 {sample.applicants}명 중 취소 {sample.cancelled}명 제외 · 신청 총액보다 {won(result.reduction)} 감소</p>}
      <p>{verification || "검증 기록 미확인"}</p>
      <p>{notice ? "실제 공지의 효력은 미확인입니다." : "실제 지급 명단은 확인하지 않았습니다."}</p>
    </div>}
    {format === "summary" && <p>{notice ? "발송 0건" : "실제 지급 없음"}</p>}
  </section>;
}

function Note({ event }: { event: WorkEvent }) {
  const { source, at, kind, summary } = event;
  const icon = source === "system" ? "check" : source === "user" ? "person" : source;
  return <article className={"note " + source + " " + kind}>
    <div className="avatar"><Icon name={icon} size={16} /></div>
    <div>
      <div className="meta">
        <b>{names[source]}</b><span>{kinds[kind]}</span><Mock />
        <time dateTime={at}>{time(at)}</time>
      </div>
      <p>{summary}</p>
    </div>
  </article>;
}

export function Coordination({ work, review }: { work: RoomTask | null; review: () => void }) {
  const feed = useRef<HTMLDivElement>(null);
  const events = work?.events ?? [];
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [work?.taskId, events.length]);
  return <Panel name="chat" label="공동조율" extra={<span className="tail" data-testid="limits">
    조율 {work?.rounds ?? 0}/{work?.task.maxRounds ?? 2}회 · 모의 호출 {work?.calls ?? 0}/{callLimit}건
  </span>}>
    {work ? <>
      <div ref={feed} className="scroll feed" role="log" aria-label="조율 기록" tabIndex={0}>
        <div className="rule">{workflows[work.task.workflow]} · 기록 {events.length}건</div>
        {events.map(event => <Note key={event.eventId} event={event} />)}
      </div>
      {work.status === "waiting_approval" && <div className="decision-link">
        <p>{work.question}</p>
        <button className="waiting" onClick={review}>{work.pending === "share" ? "승인 확인" : "선택지 보기"}</button>
      </div>}
      {(work.result || work.notice) && <div className="agreement">
        <b>최종 결과 <Mock /></b>
        {work.result && <strong>{work.result.eligible}명 · {won(work.result.amount)}</strong>}
        {work.notice && <strong>{work.notice.basis} · 발송 0건</strong>}
      </div>}
    </> : <div className="empty">
      <ConversationArt />
      <h3>두 AI의 의견을 한곳에서</h3>
      <p>업무를 실행하면 제안부터 검토 의견,<br />최종 결정까지 차례로 표시됩니다.</p>
    </div>}
  </Panel>;
}

export function ProviderPanel({ provider, writer, work, subject, restricted }: {
  provider: Provider; writer: Provider; work: RoomTask | null; subject: Subject; restricted: boolean;
}) {
  const state = work?.providers[provider];
  const events = work?.events.filter(event => event.source === provider && event.attemptId === state?.attemptId);
  const isWriter = provider === writer;
  const budget = subject === "budget";
  const title = budget ? (isWriter ? "지급액 초안 작성" : "취소 인원 및 지급액 검토")
    : (isWriter ? "안내문 초안 작성" : "회신 기한 검토");
  const description = budget
    ? (isWriter ? "신청 인원과 단가로 지급 예정액을 계산합니다." : "신청 내역에서 취소자를 확인하고 지급 대상을 검산합니다.")
    : (isWriter ? "모집안과 변경 공지를 바탕으로 제목과 본문을 작성합니다." : "두 공지의 적용 순서와 회신 기한을 대조합니다.");
  return <Panel name={provider} label={names[provider]} extra={<>
    <span className="chip">{role(provider, writer)}</span>
    <span className="tail"><StatusLabel status={state?.status ?? "queued"} /></span>
  </>}>
    <div className="scroll agent-content" tabIndex={0}>
      <div className="meta"><Mock />{provider === "codex" ? "Codex · 연습 계정" : "Claude Code · 연습 계정"}</div>
      <div className={"capability" + (restricted ? " restricted" : "")}>
        <Icon name="lock" size={13} /> {restricted ? "검토만 가능 · 작성 권한 없음" : "합성 자료 작성·검토 가능"}
      </div>
      <h3>{state?.status === "paused" ? "일시정지" : state?.stage ?? title}</h3>
      {events?.length ? events.map(event => <div key={event.eventId} className={"evidence " + event.kind}>
        <div className="meta"><b>{kinds[event.kind]}</b><Mock /><time dateTime={event.at}>{time(event.at)}</time></div>
        <p>{event.summary}</p>
      </div>) : <p className="muted">{restricted && isWriter ? "역할을 변경해야 작성할 수 있습니다." : description}</p>}
      {work?.result && isWriter && <p className="correction">검산한 지급 예정액은 {won(work.result.amount)}입니다.</p>}
      {work?.notice && <p className="correction">최종 기준 · {work.notice.basis}</p>}
      <div className="agent-foot"><Icon name="tool" size={14} /> 도구 사용 없음 <span>·</span> 변경 파일 없음</div>
    </div>
  </Panel>;
}
