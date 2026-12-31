import { useEffect, useRef, useState } from "react";
import { copyName, type CopyPreview, type CopyState, type ToolInputs, type ToolRef, type ToolView } from "../core/tools.ts";
import type { ToolPermission } from "../tools/connectors.ts";
import { names, other, projects, samples } from "./presentation.ts";

type Props = { scope: ToolRef | undefined; onChange: (view: ToolView) => void };
type Choice = ToolInputs["decideCopy"]["choice"];
const formats = { md: "Markdown", csv: "CSV" };
const labels: Record<CopyState, string> = {
  pending: "승인 대기", declined: "거절됨", cancelled: "취소됨", expired: "승인 만료",
  blocked: "차단됨", intent: "저장 예정", writing: "저장 중", conflict: "같은 이름이 있음",
  failed: "저장 실패", uncertain: "결과 미확정", saved: "저장 확인", matched: "복구 후 일치 확인",
};

function approval(scope: ToolRef, { id, fingerprint }: CopyPreview, choice: Choice) {
  return window.room.tools.decideCopy({ ...scope, id, fingerprint, choice });
}

export function ToolsPanel({ scope, onChange }: Props) {
  return <div className="tools-panel">
    {scope ? <TaskTools key={[scope.projectId, scope.taskId, scope.revision, scope.writer, scope.mode, scope.subject].join("/")}
      scope={scope} onChange={onChange} /> : <>
      <h3>검토 후 사용할 수 있는 도구</h3>
      <p>예산 A 또는 B 검토를 마치면 합성 자료를 읽고 Markdown·CSV 사본을 한 건씩 승인할 수 있습니다.</p>
      <p className="hint">외부 도구 6종은 기본적으로 꺼져 있습니다. 검토 완료 후 메모리에서만 시험할 수 있습니다.</p>
    </>}
    <div className="decision-buttons" aria-label="잠긴 기능">
      <button disabled>원본 수정</button><button disabled>외부 발송</button><button disabled>실연동</button>
    </div>
  </div>;
}

function TaskTools({ scope, onChange }: Props & { scope: ToolRef }) {
  const [view, show] = useState<ToolView>();
  const [number, changeNumber] = useState("0");
  const [error, warn] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const lock = useRef(false);
  const ticket = useRef<CopyPreview | undefined>(undefined);
  const tools = window.room.tools;
  const { files, pending } = view ?? {};
  const budget = scope.subject === "budget" || scope.subject === "budgetB";
  const valid = /^(0|[1-9]\d{0,2})$/.test(number);

  function cancel(preview: CopyPreview) {
    void approval(scope, preview, "cancel").then(onChange).catch(() => {
      // 종료 중 IPC가 끊겨도 승인을 보내거나 저장을 다시 요청하지 않는다.
    });
  }

  async function request(operation: () => Promise<ToolView>) {
    if (lock.current || !active.current) return;
    lock.current = true;
    setBusy(true);
    warn("");
    try {
      const next = await operation();
      if (!active.current) {
        // 미리보기를 요청한 직후 탭을 닫아도 새 승인을 남기지 않는다.
        if (next.pending) cancel(next.pending);
        else onChange(next);
        return;
      }
      ticket.current = next.pending;
      show(next);
      onChange(next);
    } catch {
      if (active.current) warn("도구 요청을 확인하지 못했습니다. 상태를 다시 확인하세요.");
    } finally {
      lock.current = false;
      if (active.current) setBusy(false);
    }
  }

  const refresh = () => request(() => tools.status(scope));
  useEffect(() => {
    active.current = true;
    void refresh();
    return () => {
      active.current = false;
      if (ticket.current) cancel(ticket.current);
    };
  }, []);

  const pendingBox = useRef<HTMLElement>(null);
  const result = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (view?.content) result.current?.focus();
  }, [view?.content]);
  useEffect(() => {
    if (!pending) return;
    pendingBox.current?.focus();
    const timer = setTimeout(refresh, Math.max(0, pending.expires - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [pending?.id]);

  function decide(choice: Choice) {
    if (!pending || lock.current) return;
    if (choice === "save" && Date.now() >= pending.expires) return refresh();
    return request(() => approval(scope, pending, choice));
  }

  return <>
    <div className="tool-context">
      <h3>{samples[scope.subject].label} · 검토 완료</h3>
      <span>{scope.mode === "mock" ? "모의 실행" : "사용자 인계"}</span>
    </div>
    {error && <div className="warning" role="alert">{error} <button disabled={busy} onClick={refresh}>상태 확인</button></div>}
    {!view && !error && <p role="status">저장 상태와 권한을 확인하고 있습니다.</p>}
    {pending ? <section className="tool-review" ref={pendingBox} tabIndex={-1} aria-label="사본 한 건 승인">
      <h3>{formats[pending.format]} 사본 1건 승인 대기</h3>
      <dl>
        <dt>요청자</dt><dd>사용자 · {projects[scope.projectId]}</dd>
        <dt>작업</dt><dd>{scope.taskId} · 요청 v{scope.revision}</dd>
        <dt>역할</dt><dd>{names[scope.writer]} 작성 · {names[other(scope.writer)]} 검토</dd>
        <dt>입력 버전</dt><dd>{files?.version}</dd>
        <dt>대상 경로</dt><dd data-testid="copy-target">{pending.target}</dd>
        <dt>새 파일</dt><dd>UTF-8 · {pending.bytes.toLocaleString("ko-KR")}바이트</dd>
        <dt>승인 만료</dt><dd>{new Date(pending.expires).toLocaleString("ko-KR")}</dd>
      </dl>
      <pre tabIndex={0} data-testid="copy-preview" aria-label="저장할 내용">{pending.text}</pre>
      <p>이 경로에 새 사본 하나만 만듭니다. 원본 변경과 외부 전송은 없습니다. 이름이나 형식을 바꾸려면 먼저 취소하세요.</p>
      <div className="decision-buttons">
        <button data-testid="cancel-copy" disabled={busy} onClick={() => decide("cancel")}>취소</button>
        <button data-testid="decline-copy" disabled={busy} onClick={() => decide("decline")}>거절</button>
        <button className="primary" data-testid="approve-copy" data-save-copy={pending.id} disabled={busy}
          onClick={() => decide("save")}>한 번 승인하고 저장</button>
      </div>
    </section> : view && <>
      {budget ? !files ? <section className="file-tools">
        <strong>합성 전용 임시 폴더</strong>
        <p>이 작업의 합성 입력과 출력 폴더를 분리해 준비합니다. 등록된 예산을 읽을 수 있고 새 사본은 파일마다 따로 승인합니다.</p>
        <button className="primary" data-prepare-files={scope.taskId} data-testid="prepare-files" disabled={busy}
          onClick={() => request(() => tools.prepareFiles(scope))}>합성 폴더 준비</button>
      </section> : <section className="file-tools">
        <div className="line"><b>합성 자료 · 읽기 전용</b>
          <button data-testid="read-source" disabled={busy}
            onClick={() => request(() => tools.readSource({ ...scope, fileId: files.fileId }))}>입력 확인</button>
        </div>
        <details><summary>입력과 출력 경로 보기</summary>
          <dl><dt>입력</dt><dd>{files.input}</dd><dt>출력</dt><dd>{files.output}</dd></dl>
        </details>
        <label className="line">사본 번호 <small>0은 번호 생략 · 최대 999</small>
          <input data-testid="copy-number" inputMode="numeric" maxLength={3} value={number}
            aria-invalid={!valid} disabled={busy} onChange={e => changeNumber(e.target.value)} /></label>
        {valid ? (["md", "csv"] as const).map(format => {
          const name = copyName(scope.subject, format, Number(number));
          return <div className="line" key={format}><span>{name}</span>
            <button disabled={busy} data-testid={"preview-" + format} onClick={() =>
              request(() => tools.previewCopy({ ...scope, fileId: files.fileId, name, format }))}>
              {formats[format]} 미리보기</button>
          </div>;
        }) : <p role="alert">0~999 사이의 정수만 입력하세요.</p>}
      </section> : <p className="hint">파일 도구는 합성 예산 A와 B에서만 사용할 수 있습니다.</p>}
      {view.copies.length > 0 && <div className="tool-results">
        <b>사본별 저장 상태</b>
        {view.copies.map(copy => <div key={copy.id} className="tool-record" data-state={copy.state}>
          <span>{copy.name}<small>{copy.consumed ? "승인 사용" : "승인 미사용"} · {labels[copy.state]}</small></span>
          {(copy.state === "saved" || copy.state === "matched") &&
            <button data-testid={"read-copy-" + copy.format} disabled={busy} aria-label={copy.name + " 사본 보기"}
              onClick={() => request(() => tools.readCopy({ ...scope, id: copy.id }))}>사본 보기</button>}
        </div>)}
      </div>}
      <div role="status" data-testid="tool-message">{view.message}</div>
      {view.content && <pre ref={result} tabIndex={0} data-testid="tool-content" aria-label="도구 결과">{view.content}</pre>}
      <h3>외부 도구 · 모의 전용</h3>
      <p className="hint">권한 변경은 해당 도구에 즉시 적용됩니다. 읽기와 초안 작성은 메모리에서만 처리하며, 설치나 계정 상태는 조회하지 않습니다.</p>
      <div>{view.connectors.map(({ service, label, status, permission, hasDraft }) =>
        <div key={service} className="tool-service">
          <div className="line"><b>{label}</b><small>{status}{hasDraft && " · 초안 있음"}</small></div>
          <div className="decision-buttons">
            <select value={permission} aria-label={label + " 모의 권한"} data-testid={"permission-" + service}
              data-authority={JSON.stringify([scope.taskId, scope.revision])}
              disabled={busy} onChange={event => {
                const permission = event.target.value as ToolPermission;
                void request(() => tools.setConnector({ ...scope, service, permission }));
              }}>
              <option value="off">꺼짐</option><option value="read">읽기 전용</option>
              <option value="draft">읽기와 초안 작성</option>
            </select>
            <button disabled={busy || permission === "off"} data-testid={"read-" + service} aria-label={label + " 모의 읽기"}
              onClick={() => request(() => tools.runConnector({ ...scope, service, action: "read" }))}>읽기</button>
            <button disabled={busy || permission !== "draft"} data-testid={"draft-" + service} aria-label={label + " 모의 초안 작성"}
              onClick={() => request(() => tools.runConnector({ ...scope, service, action: "draft" }))}>초안 작성</button>
          </div>
        </div>)}</div>
    </>}
  </>;
}
