import { useEffect, useRef, useState } from "react";
import type { Provider, Workflow } from "../core/contracts.ts";
import type { ManualField, ManualView } from "../core/manual.ts";
import type { Snapshot, Subject } from "../core/room.ts";
import { names, other, role, time, enterSubmits, workflows } from "./presentation.ts";
import { Panel } from "./Panels.tsx";
import { Icon } from "./Icons.tsx";

export const targets = ["codex", "claude"] as const;
export const handoffStates = {
  waiting_approval: "발췌 확인 대기", waiting_handoff: "사용자 인계 대기", paused: "일시정지",
  completed: "인계 처리 완료", cancelled: "취소 확인", uncertain: "결과 미확정", waiting_decision: "판단 대기",
};
const fieldLabels: Record<ManualField, string> = {
  applicants: "신청 인원", cancelled: "취소 인원", unitPrice: "단가",
  original: "최초 기한", extension: "변경 기한", approved: "승인 근거",
  eligible: "대상 인원", amount: "금액", deadline: "회신 기한", objection: "불일치 사유",
};
const fieldsFor = (subject: Subject): ManualField[] => subject === "budget" || subject === "budgetB"
  ? ["applicants", "cancelled", "unitPrice"] : ["original", "extension", "approved"];
export const scopeSummary = (subject: Subject) => fieldsFor(subject).map(field => fieldLabels[field]).join(" · ");

export function ManualFeed({ view, writer, limit, workflow }: {
  view: ManualView | undefined; writer: Provider; limit: number; workflow: Workflow;
}) {
  const feed = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [view?.taskId, view?.events.length]);
  return <Panel name="chat" label="공동조율" extra={<span className="tail">발행 {view?.used ?? 0}/{limit}건</span>}>
    <div ref={feed} className="scroll feed" role="log" tabIndex={0} aria-label="인계 기록">
      <div className="rule">사용자 인계 · {workflows[view?.workflow ?? workflow]}
        {view && view.workflow !== "parallel" && <> · 재검토 {view.rounds}/{view.maxRounds}회</>}</div>
      <div className="guide">
        <b>{names[writer]} 작성 · {names[other(writer)]} 검토</b>
        {(!view || view.status === "waiting_approval") && <p>각 대상의 발췌 범위를 확인해 주세요. 재공유에는 별도 동의가 필요합니다.</p>}
        <p>한쪽 답변은 상대에게 자동으로 전달되지 않습니다.</p>
        <p>남은 발행 {limit - (view?.used ?? 0)}건 · 외부 앱의 작성자, 전송 수, 비용과 취소 여부는 확인 불가</p>
      </div>
      {view?.events.map(event => <article className="note" key={event.eventId}>
        <div className="avatar"><Icon name={event.source === "user" ? "person" : "chat"} size={16} /></div>
        <div><div className="meta"><b>{names[event.source]}</b><small>사용자 인계</small>
          <time dateTime={event.at}>{time(event.at)}</time></div><p>{event.summary}</p></div>
      </article>)}
    </div>
    {view && <div role="status" className={view.status === "completed" ? "agreement" : "decision-link"}>
      <b>{view.summary}</b><small>외부 발송 없음 · 파일별 별도 승인</small></div>}
  </Panel>;
}

type Props = {
  view: ManualView | undefined;
  writer: Provider;
  provider: Provider;
  alias: string;
  subject: Subject;
  disabled: boolean;
  dispatch: (action: () => Promise<Snapshot>, label?: string) => Promise<void>;
};

export function ManualDecision({ view, dispatch, disabled }: Pick<Props, "dispatch" | "disabled"> & { view: ManualView }) {
  if (view.status !== "waiting_decision") return null;
  const ref = { taskId: view.taskId, revision: view.revision };
  const decide = (choice: "reassign" | "verified" | "original" | "extension", label: string) =>
    <button data-testid={"manual-" + choice} disabled={disabled}
      data-authority={JSON.stringify([view.taskId, view.revision])} onClick={() =>
      dispatch(() => window.room.updateHandoff({ ...ref, action: "choose", choice }))}>{label}</button>;
  return <section id="approval" tabIndex={-1} className="approval">
    <b>이번 작업의 판단</b><p>선택해도 인계문 발행이나 사본 저장은 승인되지 않습니다.</p>
    <div className="decision-buttons">
      {view.pending === "role" ? decide("reassign", names[other(view.writer)] + " 작성으로 변경") :
        view.pending === "retry" ? targets.filter(provider => view.cards[provider].failed).map(provider =>
          <button key={provider} disabled={disabled} data-testid={provider + "-retry"}
            data-authority={JSON.stringify([view.taskId, view.revision])} onClick={() =>
            dispatch(() => window.room.updateHandoff({ ...ref, action: "retry", provider }))}>
            {names[provider]} 재시도 준비</button>) :
        !targets.every(p => view.attempts.some(a => a.provider === p && a.phase === "initial" && a.status === "succeeded"))
          ? <p>두 독립 답변이 확보되지 않았습니다. 현재 인계를 취소하세요.</p> :
        view.subject === "uncertain" ? <>{decide("original", "3월 12일 적용")}{decide("extension", "3월 19일 적용")}</> :
          decide("verified", "로컬 검증 결과 채택")}
    </div>
  </section>;
}

export function ManualPanel(props: Props) {
  const { view, writer, provider, alias, subject } = props;
  const card = view?.cards[provider];
  const status = !view ? "준비 전" : ["cancelled", "paused"].includes(view.status) ? handoffStates[view.status] :
    card?.failed ? "실패 확인" : card?.confirmAgain ? "재확인 필요" : card?.answer ? "반입됨" :
      card?.ticket ? "사용자 인계 대기" : "발췌 확인";
  return <Panel name={provider} label={provider === "codex" ? "ChatGPT" : "Claude"} extra={<>
    <span className="chip">{role(provider, writer)}</span><span className="tail">{status}</span>
  </>}>
    <div className="scroll agent-content manual" tabIndex={0}>
      <div className="meta"><b>{provider === "codex" ? "Codex" : "Claude Code"} · 대상 {alias}</b>
        사용자 인계 · 계정 미검증 · 외부 연결 잠김</div>
      {view && card ? <Transfer key={card.preview.previewId + String(!!card.confirmAgain) + String(view.status === "paused")}
        {...props} view={view} />
        : <><h3>전달할 자료를 준비하세요</h3><p>{scopeSummary(subject)}</p>
          <p className="muted">시작한 뒤 이 창에서 항목을 선택하고 발행합니다. 자동 복사나 외부 전송은 없습니다.</p></>}
    </div>
  </Panel>;
}

function Transfer({ view, provider, disabled, dispatch }: Props & { view: ManualView }) {
  const { preview, ticket, answer, label, error, confirmAgain, failed } = view.cards[provider];
  const [reviewed, review] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [reshare, consent] = useState(false);
  const [failureChecked, checkFailure] = useState(false);
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const ref = { taskId: view.taskId, revision: view.revision, provider };
  const previewRef = { ...ref, previewId: preview.previewId };
  const approvalScope = JSON.stringify([view.taskId, view.revision, preview.previewId]);
  const ticketScope = JSON.stringify([view.taskId, view.revision, ticket?.attemptId]);
  useEffect(() => {
    review(false);
    confirm(false);
    consent(false);
    checkFailure(false);
  }, [approvalScope, ticketScope]);
  const locked = disabled || !["waiting_approval", "waiting_handoff"].includes(view.status);
  const selectable: readonly ManualField[] = !preview.replyTo ? fieldsFor(view.subject)
    : preview.fields.includes("objection") || preview.fields.includes("deadline") ? preview.fields : ["eligible", "amount"];
  const bytes = new TextEncoder().encode(text).byteLength;
  const canPaste = !locked && !!text.trim() && bytes <= preview.maxBytes;
  const act = window.room.updateHandoff;
  function paste() {
    if (!ticket || !canPaste) return;
    void dispatch(() => window.room.importReply({ ...ref, action: "paste", attemptId: ticket.attemptId, text }));
  }
  return <>
    {!ticket && selectable.length > 1 && <fieldset disabled={locked}><legend>발췌 범위 · 한 항목 이상 선택</legend>
      <div className="field-choices">{selectable.map(field => {
        const selected = preview.fields.includes(field);
        return <label key={field}><input type="checkbox" checked={selected}
          data-testid={provider + "-field-" + field} disabled={selected && preview.fields.length === 1}
          onChange={() => {
            const fields = selectable.filter(f => f === field ? !selected : preview.fields.includes(f));
            void dispatch(() => act({ ...previewRef, action: "fields", fields }));
          }} />{fieldLabels[field]}</label>;
      })}</div>
    </fieldset>}
    <div className="excerpt"><b>{ticket ? "발행한 인계문" : "미리보기"} · 자료 v{preview.revision} · {
      !preview.replyTo ? "독립 검토" : preview.role === "writer" ? "수정" : "재검토"}</b>
      <p data-testid={provider + "-preview"}>{preview.text}</p></div>
    {answer !== undefined ? <div className="evidence"><b>{label}</b><p data-testid={provider + "-answer"}>{answer}</p></div>
      : failed ? <p>실패한 인계문입니다. 기존 시도는 유지됩니다.</p>
      : view.status === "cancelled" ? <p>인계 취소 확인</p> : !ticket || confirmAgain ? <>
        <p className="hint">요청 원문·파일명·식별자·이력은 제외합니다. {confirmAgain
          ? "기존 발행을 재확인합니다. 새로 발행하거나 전송하지 마세요." : "발행 시 1건을 사용합니다."}</p>
        <label className="tick"><input type="checkbox" checked={reviewed} disabled={locked}
          data-authority={approvalScope} data-testid={provider + "-review"}
          onChange={e => review(e.nativeEvent.isTrusted && e.target.checked)} />이 대상과 발췌문을 확인했습니다.</label>
        <label className="tick"><input type="checkbox" checked={confirmed} disabled={locked}
          data-authority={approvalScope} data-testid={provider + "-confirm"}
          onChange={e => confirm(e.nativeEvent.isTrusted && e.target.checked)} />구독 잔여량과 추가 차감 차단을 직접 확인했습니다.</label>
        {preview.replyTo && <label className="tick"><input type="checkbox" checked={reshare} disabled={locked}
          data-authority={approvalScope} data-testid={provider + "-reshare"}
          onChange={e => consent(e.nativeEvent.isTrusted && e.target.checked)} />
          상대의 검증된 항목만 재공유합니다. {preview.fields.map(f => fieldLabels[f]).join(" · ")}</label>}
        <button data-testid={provider + "-issue"} className="primary"
          data-authority={approvalScope}
          disabled={locked || !reviewed || !confirmed || (!!preview.replyTo && !reshare)}
          onClick={() => dispatch(() => act({ ...previewRef, action: "issue", reviewed, subscriptionOnly: confirmed,
            ...(preview.replyTo && { reshare }) }))}>
          {confirmAgain ? "기존 발행 재확인" : "이 인계문 발행"}</button>
      </> : <>
        <p className="hint">사용자 직접 확인 · 인계문 {ticket.attemptId.slice(0, 8)}<br />{preview.notice}</p>
        <button data-testid={provider + "-copy"} data-copy-attempt={ticket.attemptId} disabled={locked}
          onClick={e => {
            if (!e.nativeEvent.isTrusted) return;
            void dispatch(async () => {
              const next = await window.room.copyHandoff({ ...ref, attemptId: ticket.attemptId });
              setCopied(true);
              return next;
            }, "복사 중");
          }}>{copied ? "복사됨 · 다시 복사" : "인계문 복사"}</button>
        <label htmlFor={provider + "-reply"}>답변 직접 붙여넣기</label>
        <p className="hint">{view.subject === "budget" || view.subject === "budgetB" ? "입력 형식  인원명, 금액원" : "입력 형식  ○월 ○일"} · {bytes}/{preview.maxBytes}바이트</p>
        <textarea id={provider + "-reply"} data-authority={ticketScope} disabled={locked} rows={3} value={text}
          onChange={e => setText(e.target.value)} onKeyDown={event => {
            if (enterSubmits(event.key, event.shiftKey, event.nativeEvent.isComposing, event.nativeEvent.keyCode)) {
              event.preventDefault();
              if (event.nativeEvent.isTrusted && !event.repeat) paste();
            }
          }} />
        {bytes > preview.maxBytes && <p role="alert" className="warning">답변의 UTF-8 크기를 줄이세요.</p>}
        {error && <p role="alert" className="warning">{error}</p>}
        <button className="primary" data-testid={provider + "-paste"} data-authority={ticketScope}
          disabled={!canPaste} onClick={event => { if (event.nativeEvent.isTrusted) paste(); }}>답변 반입</button>
        <label className="tick"><input type="checkbox" disabled={locked} checked={failureChecked}
          data-testid={provider + "-empty"} data-authority={ticketScope}
          onChange={e => checkFailure(e.nativeEvent.isTrusted && e.target.checked)} />결과 없이 종료된 것을 확인했습니다.</label>
        <button disabled={locked || !failureChecked} data-testid={provider + "-fail"} data-authority={ticketScope} onClick={() =>
          dispatch(() => act({ ...ref, action: "fail", attemptId: ticket.attemptId }))}>실패로 기록</button>
      </>}
  </>;
}
