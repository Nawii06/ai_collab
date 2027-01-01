import { useEffect, useRef, type ReactNode } from "react";
import { won } from "../core/budget.ts";
import { isComparison, type ComparisonAnswer, type ComparisonSource } from "../core/comparison.ts";
import { completedRounds, exchangeFields, hasScope, parallelMs, replyTarget, sample as sampleA, sampleB, validSharing, type Turn } from "../core/collaboration.ts";
import type { Provider, Status, Workflow, WorkEvent } from "../core/contracts.ts";
import type { RoomTask, Sharing, Subject } from "../core/room.ts";
import { reviewProgress, type ReviewProgress } from "../core/review-progress.ts";
import { ConversationArt, Icon } from "./Icons.tsx";
import { kinds, names, other, role, states, time, workflows } from "./presentation.ts";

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

const mockAlias = { codex: "GPT A", claude: "Claude B" };
const actions = { adopt: "검토 반영", confirm: "재검토 확인", dispute: "이견 유지" };

const senders = ["codex", "claude"] as const;
const route = (from: Provider) => names[from] + " → " + names[other(from)];
const requiredFields = (subject: Subject) =>
  exchangeFields(isComparison(subject) ? "comparison" : subject === "budget" || subject === "budgetB" ? "budget" : "notice");
const comparisonLabels: Record<string, string> = {
  binding: "판본 정보", clause: "조항", from: "이전 위치", to: "이후 위치",
  before: "변경 전", after: "변경 후", basis: "검토 근거",
};
const fieldLabel = (field: string) => comparisonLabels[field] ?? field;
const fieldList = (fields: string[]) => fields.map(fieldLabel).join("·");

export function sharingProblems(subject: Subject, sharing: Sharing): string[] {
  const problems = senders.flatMap(from => {
    const { approved, fields, minutes } = sharing[from];
    if (!approved) return [route(from) + " 전달 차단"];
    const missing = requiredFields(subject).filter(field => !fields.includes(field));
    if (missing.length) return [route(from) + " 필수 항목 누락 · " + fieldList(missing)];
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 5) return [route(from) + " 유효시간은 1~5분입니다."];
    return [];
  });
  if (!problems.length && !validSharing(sharing, subject)) return ["전달할 항목과 순서를 다시 확인하세요."];
  return problems;
}

function Direction({ from, subject, sharing, change, issued }: {
  from: Provider; subject: Subject; sharing: Sharing; change: ((value: Sharing) => void) | undefined;
  issued: number | undefined;
}) {
  const entry = sharing[from];
  const fields = requiredFields(subject);
  const update = (patch: Partial<Sharing[Provider]>) => change?.({ ...sharing, [from]: { ...entry, ...patch } });
  const label = route(from);
  const until = issued === undefined ? null : new Date(issued + entry.minutes * 60_000);
  return <div className="direction" data-testid={"direction-" + from}>
    <b>{label}</b> · {entry.approved ? entry.minutes + "분" : "전달 차단"}
    {until && (Number.isFinite(until.getTime())
      ? <time dateTime={until.toISOString()}> · {until.toLocaleString("ko-KR")} 만료</time> : " · 기한 확인 불가")}
    <p>{entry.approved && entry.fields.length ? fieldList(entry.fields) : "허용 항목 없음"}</p>
    {change && <details>
      <summary data-testid={"share-edit-" + from} aria-label={label + " 전달 설정"}>전달 설정</summary>
      <label className="tick"><input type="checkbox" data-testid={"share-deny-" + from} checked={!entry.approved}
        onChange={event => update({ approved: !event.target.checked })} />이 방향의 전달 차단</label>
      <fieldset disabled={!entry.approved}>
        <legend>제외할 항목</legend>
        <div className="field-choices">{fields.map((field, index) => <label key={field}>
          <input type="checkbox" data-testid={"share-exclude-" + from + "-" + index} checked={!entry.fields.includes(field)}
            onChange={event => update({ fields: fields.filter(value =>
              value === field ? !event.target.checked : entry.fields.includes(value)) })} />{fieldLabel(field)}
        </label>)}</div>
        <label className="line">허용 시간
          <select id={"share-minutes-" + from} aria-label={label + " 허용 시간"} value={entry.minutes}
            onChange={event => update({ minutes: Number(event.target.value) })}>
            {[1, 2, 3, 4, 5].map(minutes => <option key={minutes} value={minutes}>{minutes}분</option>)}
          </select>
        </label>
      </fieldset>
    </details>}
  </div>;
}

export function AutoScope({ subject, writer, workflow, maxRounds, revision, sharing, change, issued }: {
  subject: Subject; writer: Provider; workflow: Workflow; maxRounds: number; revision: number;
  sharing: Sharing | undefined; change: ((value: Sharing) => void) | undefined; issued: number | undefined;
}) {
  const budget = subject === "budget" || subject === "budgetB";
  const reviewer = other(writer);
  return <div className="scope" id="auto-scope" data-testid="auto-scope" tabIndex={-1}>
    <b>모의 자동 조율 · 요청 버전 {revision}</b>
    <p>{mockAlias[writer]}와 {mockAlias[reviewer]}가 {isComparison(subject) ? "승인한 두 판본의 조항" :
      budget ? "신청·취소 인원과 단가" : "모집안과 변경 공지"}를 독립 검토합니다.</p>
    {workflow === "parallel" ? <p>결과만 비교 · 상대 자료 전달 없음</p> : <>
      <p>{names[reviewer]} → {names[writer]} → {names[reviewer]} · 수정·재검토 최대 {maxRounds}회</p>
      {sharing ? <>
        <p>{change ? "실행할 때 다음 범위를 이번 작업에만 승인합니다." : "이번 요청에서 승인한 전달 범위"}</p>
        {senders.map(from => <Direction key={from} from={from} subject={subject} sharing={sharing} change={change} issued={issued} />)}
      </> : <p>이전 형식 · 방향별 승인 기록 없음</p>}
    </>}
    <p>요청 원문 제외 · 한쪽의 자격·비용 조건이 달라지면 양쪽 모두 중단합니다.</p>
  </div>;
}

function parallelEvidence(work: RoomTask) {
  const ms = parallelMs(work);
  if (!ms) return "모의 동시 실행 미확인";
  return "모의 동시 실행 확인 · " + (ms < 1 ? "1ms 미만" : Math.floor(ms) + "ms");
}

function exchangeSource(work: RoomTask, turn: Turn) {
  if (!work.automation || !turn.exchange || !turn.replyTo ||
      (turn.phase !== "revision" && turn.phase !== "recheck")) return;
  const source = replyTarget(work, turn.phase, turn.round);
  if (source?.attemptId === turn.replyTo && source.provider !== turn.provider) return source;
}

function addedClauses(work: RoomTask, turn: Turn) {
  if (turn.phase !== "revision" || turn.exchange?.action !== "adopt" || turn.answer.type !== "comparison") return [];
  const prior = work.turns.find(t => t.provider === turn.provider && t.round === turn.round - 1)?.answer;
  const feedback = exchangeSource(work, turn)?.answer;
  if (prior?.type !== "comparison" || feedback?.type !== "comparison") return [];
  return turn.answer.rows.filter(row =>
    !prior.rows.some(r => r.clause === row.clause) && feedback.rows.some(r => r.clause === row.clause)
  ).map(row => row.clause);
}

function reviewResult(work: RoomTask) {
  if (!work.automation || !work.verification?.startsWith("양쪽 합의")) return;
  if (work.task.workflow === "parallel") return "독립 결과 일치 · 원자료 확인";
  const review = work.turns.at(-1);
  if (review?.phase !== "recheck" || review.exchange?.action !== "confirm") return;
  const revision = exchangeSource(work, review);
  if (revision?.exchange?.action === "adopt" && exchangeSource(work, revision)) {
    return "검토 반영 · 재검토 일치 · 원자료 확인";
  }
}

export function ComparisonPreview({ source }: { source: ComparisonSource }) {
  return <>
    <p>기준일 {source.baseDate} · 검토할 조항만 표시합니다.</p>
    <table className="comparison-table" data-testid="comparison-preview">
      <thead><tr><th>조항</th><th>이전 · {source.beforeId}</th><th>이후 · {source.afterId}</th></tr></thead>
      <tbody>{source.approved.map(clause => <tr key={clause}>
        <th scope="row">{clause}</th>
        {[source.before, source.after].map((edition, index) => {
          const item = edition.find(row => row.clause === clause);
          return <td key={index}>{item?.value ?? "없음"}<small>{item?.location}</small></td>;
        })}
      </tr>)}</tbody>
    </table>
  </>;
}

function ComparisonResult({ value, detail = true }: { value: ComparisonAnswer; detail?: boolean }) {
  if (!value.rows.length) return <strong>승인 범위 내 변경 없음</strong>;
  return <div className="comparison-result" data-testid="comparison-result">
    <strong>변경 {value.rows.length}건</strong>
    {detail && <table className="comparison-table">
      <thead><tr><th>조항</th><th>변경 전</th><th>변경 후</th></tr></thead>
      <tbody>{value.rows.map(row => <tr key={row.clause}>
        <th scope="row">{row.clause}</th>
        <td>{row.before}<small>{row.from}</small></td>
        <td>{row.after}<small>{row.to}</small></td>
      </tr>)}</tbody>
    </table>}
  </div>;
}

export function Outcome({ work }: { work: RoomTask }) {
  const sample = work.subject === "budgetB" ? sampleB : sampleA;
  const { result, notice, comparison, format = "detail", verification } = work;
  if (work.status !== "completed" || (!result && !notice && !comparison)) return null;
  const review = reviewResult(work);
  return <section className="outcome" data-testid="outcome" data-format={format}>
    <b><Icon name="check" /> {comparison ? "문서 비교 완료" : result ? "검산 완료" : "안내문 초안"} <Mock /></b>
    {comparison && <ComparisonResult value={comparison} detail={format === "detail"} />}
    {work.events.some(e => e.source === "user" && e.kind === "decision" && e.summary.startsWith("사용자 선택")) &&
      <p className="warning">미합의 · 사용자 선택 적용</p>}
    {result && <strong>{result.eligible}명 × {won(sample.unitPrice)} = {won(result.amount)}</strong>}
    {notice && <>
      <strong>{notice.title}</strong>
      <p className="notice-body">{notice.body}</p>
      <p>적용 근거 · {notice.basis}</p>
    </>}
    {format === "detail" && <div className="verification">
      {result && <p>신청 {sample.applicants}명 중 취소 {sample.cancelled}명 제외 · 신청 총액보다 {won(result.reduction)} 감소</p>}
      {(!result || !verification) && <p>{verification || "검증 기록 미확인"}</p>}
      <p>{comparison ? "승인 조항 원자료 대조 · 원본 변경 없음" :
        notice ? "실제 공지의 효력은 미확인입니다." : "실제 지급 명단은 확인하지 않았습니다."}</p>
    </div>}
    {format === "summary" && <p>{comparison ? "원본 변경 없음" : notice ? "발송 0건" : "실제 지급 없음"}</p>}
    {review && <p data-testid="review-result">{review}</p>}
    <p data-testid="parallel-result">{parallelEvidence(work)}</p>
    <p>외부 발송 없음</p>
    <p>실제 AI 협업 미검증 · 실제 비용 미확인</p>
  </section>;
}

function Note({ event, work }: { event: WorkEvent; work: RoomTask }) {
  const { source, at, kind, summary } = event;
  const icon = source === "system" ? "check" : source === "user" ? "person" : source;
  const turn = work.turns.find(t => t.attemptId === event.attemptId && t.provider === source && t.kind === kind);
  const from = turn && exchangeSource(work, turn);
  const added = turn && addedClauses(work, turn);
  return <article className={"note " + source + " " + kind}>
    <div className="avatar"><Icon name={icon} size={16} /></div>
    <div>
      <div className="meta">
        <b>{names[source]}</b><span>{kinds[kind]}</span><Mock />
        <time dateTime={at}>{time(at)}</time>
      </div>
      <p>{summary}</p>
      {from && turn?.exchange && <p className="exchange" data-action={turn.exchange.action}>
        <b>{names[from.provider]} → {names[turn.provider]} · {actions[turn.exchange.action]}</b>
        {!!added?.length && <span className="comparison-added"> · 누락 보완 {added.join("·")}</span>}
        <br />{fieldList(turn.exchange.fields)} · {turn.exchange.basis}
      </p>}
    </div>
  </article>;
}

function ProgressNote({ entry }: { entry: ReviewProgress }) {
  const details = [
    entry.corrected && "실제 수정",
    entry.newEvidence && "새 근거 확인",
    entry.reworded && "표현만 바뀐 지적",
    entry.repeatedOmission && "동일 누락",
    entry.disagreement ? "미해결 이견" : entry.unresolved && "검증 미결",
  ].filter(Boolean);
  return <p className="review-progress" data-testid="review-progress" data-round={entry.round}>
    <b>{entry.round ? entry.round + "차 재검토" : "독립 비교"} · {entry.progressed ? "진전 있음" : "진전 없음"}</b>
    {" · "}{details.length ? details.join(" · ") : "기존 근거 재확인"}
  </p>;
}

export function Coordination({ work, review, writer, limit, reason }: {
  work: RoomTask | null; review: () => void; writer: Provider; limit: number; reason: string;
}) {
  const feed = useRef<HTMLDivElement>(null);
  const events = work?.events ?? [];
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [work?.taskId, events.length]);
  return <Panel name="chat" label="공동조율" extra={<span className="tail" data-testid="limits">
    {work && work.task.workflow !== "parallel" && <>재검토 {completedRounds(work)}/{work.task.maxRounds}회 · </>}
    시도 {work?.calls ?? 0}/{limit}건
  </span>}>
    <div className="coord-plan">{names[writer]} 작성 · {names[other(writer)]} 검토
      {work?.status === "cancelled" ? <b>추가 실행 중단</b> :
        <b>남은 시도 {Math.max(0, limit - (work?.calls ?? 0))}건</b>}</div>
    {work ? <>
      <div ref={feed} className="scroll feed" role="log" aria-label="조율 기록" tabIndex={0}>
        <div className="rule">{workflows[work.task.workflow]} · 기록 {events.length}건
          <span data-testid="overlap">{parallelEvidence(work)}</span>
        </div>
        {events.map(event => <Note key={event.eventId} event={event} work={work} />)}
        {reviewProgress(work).map(entry => <ProgressNote key={entry.round} entry={entry} />)}
      </div>
      {hasScope(work) && (work.status === "waiting_approval" || work.status === "waiting_decision") && <div className="decision-link">
        <p>{work.question}</p>
        <button className="waiting" onClick={review}>{work.pending === "share" ? "승인 확인"
          : work.pending === "decision" && isComparison(work.subject) ? "보류 사유 확인" : "선택지 보기"}</button>
      </div>}
      {work.error && <p role="alert" className="warning">{work.error}</p>}
      {(work.result || work.notice || work.comparison) && <div className="agreement">
        <b>로컬 검증 결과 <Mock /></b>
        {work.result && <strong>{work.result.eligible}명 × {won(work.subject === "budgetB" ? sampleB.unitPrice : sampleA.unitPrice)} = {won(work.result.amount)}</strong>}
        {work.result && <small>신청 총액에서 {won(work.result.reduction)} 감소</small>}
        {work.notice && <strong>{work.notice.basis} · 발송 0건</strong>}
        {work.comparison && <ComparisonResult value={work.comparison} />}
        {work.rounds > completedRounds(work) && <small>최종 수정안의 상대 재검토 미완료</small>}
      </div>}
    </> : <div className="empty">
      <ConversationArt />
      <h3>두 AI의 의견을 한곳에서</h3>
      <p className="assignment-note">{reason}</p>
      <p>모의 실행 한 번으로 두 답변을 비교합니다.<br />{limit === 2 ? "병렬 작업은 서로의 답변을 공유하지 않습니다."
        : "역할을 직접 정해도 수정과 재검토는 자동입니다."}</p>
    </div>}
  </Panel>;
}

export function ProviderPanel({ provider, writer, work, subject, restricted }: {
  provider: Provider; writer: Provider; work: RoomTask | null; subject: Subject; restricted: boolean;
}) {
  const state = work?.providers[provider];
  const attempt = work?.attempts.find(a => a.provider === provider && a.attemptId === state?.attemptId);
  const events = work?.events.filter(event => event.source === provider && event.attemptId === state?.attemptId);
  const turn = work?.automation && work.turns.find(t => t.provider === provider && t.attemptId === state?.attemptId);
  const isWriter = provider === writer;
  const sample = subject === "budgetB" ? sampleB : sampleA;
  const budget = subject === "budget" || subject === "budgetB";
  const comparison = isComparison(subject);
  const initial = comparison && work?.turns.find(t => t.provider === provider && t.phase === "initial");
  const received = turn && work && exchangeSource(work, turn);
  const title = comparison ? (isWriter ? "조항별 변경표 작성" : "독립 차이 목록 작성")
    : budget ? (isWriter ? "지급액 초안 작성" : "취소 인원 및 지급액 검토")
    : (isWriter ? "안내문 초안 작성" : "회신 기한 검토");
  const description = comparison ? (isWriter ? "두 판본의 승인 조항별 전후 값과 근거 위치를 정리합니다." :
    "두 판본을 직접 대조해 변경 사항을 찾습니다.") : budget
    ? (isWriter ? "신청 인원과 단가로 지급 예정액을 계산합니다." : "신청 내역에서 취소자를 확인하고 지급 대상을 검산합니다.")
    : (isWriter ? "모집안과 변경 공지를 바탕으로 제목과 본문을 작성합니다." : "두 공지의 적용 순서와 회신 기한을 대조합니다.");
  return <Panel name={provider} label={provider === "codex" ? "ChatGPT" : names[provider]} extra={<>
    <span className="chip">{role(provider, writer)}</span>
    <span className="tail"><StatusLabel status={state?.status ?? "queued"} /></span>
  </>}>
    <div className="scroll agent-content" tabIndex={0}>
      <div className="meta"><Mock />{!work || work.automation ? mockAlias[provider] : provider === "codex" ? "Codex" : "Claude Code"} · 계정 미조회
        {attempt && <> · 시도 {attempt.attemptId.slice(0, 8)}</>}</div>
      <div className={"capability" + (restricted ? " restricted" : "")}>
        <Icon name="lock" size={13} /> {restricted ? "검토만 가능 · 작성 권한 없음" : "합성 자료 작성·검토 가능"}
      </div>
      <h3>{state?.status === "paused" ? "일시정지" : state?.stage ?? title}</h3>
      {turn && <div className="meta" data-testid="verified-response">
        응답 형식 검증 · {turn.phase === "initial" ? "독립 응답" :
          work && turn.exchange && exchangeSource(work, turn) ? actions[turn.exchange.action] : "전달 근거 미확인"}
      </div>}
      {initial && initial !== turn && <div className="evidence" data-testid="independent-comparison">
        <b>최초 독립 비교</b><p>{initial.summary}</p>
      </div>}
      {comparison && received && turn?.exchange && <div className="exchange" data-testid="received-comparison">
        <b>{names[received.provider]}에서 받은 {isWriter ? "검토 의견" : "수정안"}</b>
        <p>{turn.exchange.basis}</p>
      </div>}
      {events?.length ? events.map(event => <div key={event.eventId} className={"evidence " + event.kind}>
        <div className="meta"><b>{kinds[event.kind]}</b><Mock /><time dateTime={event.at}>{time(event.at)}</time></div>
        <p>{event.summary}</p>
      </div>) : <p className="muted">{restricted && isWriter ? "역할을 변경해야 작성할 수 있습니다." : description}</p>}
      {work?.result && <p className="correction">원자료 검산 · {sample.applicants}명 − {sample.cancelled}명 = {work.result.eligible}명 · {won(work.result.amount)}</p>}
      {work?.notice && <p className="correction">최종 기준 · {work.notice.basis}</p>}
      {work?.comparison && <p className="correction">원자료 대조 완료 · 변경 {work.comparison.rows.length}건</p>}
      <div className="agent-foot"><Icon name="tool" size={14} /> 도구 사용 없음 <span>·</span> 변경 파일 없음</div>
    </div>
  </Panel>;
}
