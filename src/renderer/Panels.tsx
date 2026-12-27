import { useEffect, useRef, type ReactNode } from "react";
import { won } from "../core/budget.ts";
import type { Provider, Status, WorkEvent } from "../core/contracts.ts";
import type { RoomTask } from "../core/room.ts";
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
  if (!work.result || work.status !== "completed") return null;
  const { eligible, amount, reduction } = work.result;
  return <section className="outcome">
    <b><Icon name="check" /> 검산 완료 <Mock /></b>
    <strong>{eligible}명 × 2,000,000원 = {won(amount)}</strong>
    <p>취소 1명 제외 · 초안보다 {won(reduction)} 감소</p>
    <p>실제 지급이나 파일 변경은 없습니다.</p>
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

export function Coordination({ work }: { work: RoomTask | null }) {
  const feed = useRef<HTMLDivElement>(null);
  const events = work?.events ?? [];
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [work?.taskId, events.length]);
  return <Panel name="chat" label="공동조율"
    extra={<span className="tail">{events.length ? "기록 " + events.length + "건" : "진행 전"}</span>}>
    {work ? <>
      <div ref={feed} className="scroll feed" role="log" aria-label="조율 기록" tabIndex={0}>
        <div className="rule">{workflows[work.task.workflow]} · 최대 {work.task.maxRounds}회</div>
        {events.map(event => <Note key={event.eventId} event={event} />)}
      </div>
      {work.result && <div className="agreement">
        <b>최종 결과 <Mock /></b>
        <strong>{work.result.eligible}명 · {won(work.result.amount)}</strong>
      </div>}
    </> : <div className="empty">
      <ConversationArt />
      <h3>두 AI의 의견을 한곳에서</h3>
      <p>업무를 실행하면 제안부터 검토 의견,<br />최종 결정까지 차례로 표시됩니다.</p>
    </div>}
  </Panel>;
}

export function ProviderPanel({ provider, writer, work }: {
  provider: Provider; writer: Provider; work: RoomTask | null;
}) {
  const state = work?.providers[provider];
  const events = work?.events.filter(event => event.source === provider && event.attemptId === state?.attemptId);
  const isWriter = provider === writer;
  const title = isWriter ? "지급액 초안 작성" : "취소 인원 및 지급액 검토";
  const description = isWriter ? "신청 인원과 단가로 지급 예정액을 계산합니다." : "신청 내역에서 취소자를 확인하고 지급 대상을 검산합니다.";
  return <Panel name={provider} label={names[provider]} extra={<>
    <span className="chip">{role(provider, writer)}</span>
    <span className="tail"><StatusLabel status={state?.status ?? "queued"} /></span>
  </>}>
    <div className="scroll agent-content" tabIndex={0}>
      <div className="meta"><Mock />{provider === "codex" ? "Codex · 연습 계정" : "Claude Code · 연습 계정"}</div>
      <h3>{state?.status === "paused" ? "일시정지" : state?.stage ?? title}</h3>
      {events?.length ? events.map(event => <div key={event.eventId} className={"evidence " + event.kind}>
        <div className="meta"><b>{kinds[event.kind]}</b><Mock /><time dateTime={event.at}>{time(event.at)}</time></div>
        <p>{event.summary}</p>
      </div>) : <p className="muted">{description}</p>}
      {work?.result && isWriter && <p className="correction">검토 반영 후 최종액은 {won(work.result.amount)}입니다.</p>}
      <div className="agent-foot"><Icon name="tool" size={14} /> 도구 사용 없음 <span>·</span> 변경 파일 없음</div>
    </div>
  </Panel>;
}
