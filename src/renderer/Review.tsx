import { useState } from "react";
import { hasBothProposals } from "../core/collaboration.ts";
import { isComparison } from "../core/comparison.ts";
import type { Choice, Format, RoomTask, Snapshot } from "../core/room.ts";
import { names, samples } from "./presentation.ts";

type ReviewProps = {
  work: RoomTask;
  disabled: boolean;
  dispatch: (action: () => Promise<Snapshot>) => Promise<void>;
};

export function PendingReview({ work, disabled, dispatch, blocked }: ReviewProps & { blocked: boolean }) {
  const { pending, question, taskId, attemptId, task } = work;
  if (!["waiting_decision", "waiting_approval"].includes(work.status) || !pending) return null;
  const ref = { taskId, attemptId };
  const unresolved = pending === "decision" && isComparison(work.subject);
  const authority = JSON.stringify([taskId, work.revision, attemptId]);
  const decide = (choice: Choice, label: string) => (
    <button className={choice === "cancel" ? "" : "primary"} data-testid={"decision-" + choice}
      data-authority={choice !== "cancel" ? authority : undefined}
      disabled={disabled || (blocked && choice !== "cancel")} onClick={() => dispatch(() => window.room.choose({ ...ref, choice }))}>
      {label}
    </button>
  );
  return <section className="approval" id="approval" tabIndex={-1} aria-live="polite">
    <b>{unresolved ? (work.subject === "ambiguous" ? "근거 부족 · 기준일 미결"
        : work.subject === "semantic" ? "근거 부족 · 의미 해석 미결" : "검증 실패 · 확정 보류")
      : pending === "share" ? "공동조율 표시 승인" : pending === "role" ? "역할 변경 확인" : "검토 결과 선택"}</b>
    <p>{question}</p>
    {pending === "share" ? <>
      <p>이번 모의 작업에만 적용합니다. 거절하면 작업을 취소합니다.</p>
      <div className="decision-buttons">
        {[false, true].map(approved => <button key={String(approved)}
          data-testid={approved ? "approve" : "reject"} disabled={disabled || (blocked && approved)}
          data-authority={approved ? authority : undefined}
          className={approved ? "primary" : ""} onClick={() => dispatch(() =>
            window.room.resolveApproval({ ...ref, approved }))}>{approved ? "이번만 승인" : "거절"}</button>)}
      </div>
    </> : <>
      {pending === "role" && work.grant?.directions &&
        <p>역할을 변경하면 아래 두 방향의 전달 범위를 새 요청 버전에 다시 승인합니다. 최초 만료 시각은 유지합니다.</p>}
      <p className="hint">{unresolved ? "이 작업은 취소할 수 있습니다. 판본과 조항을 대조한 뒤 새 작업으로 요청하세요."
        : "선택은 이 작업에만 적용됩니다. 파일 변경이나 발송을 승인하지 않습니다."}</p>
      <div className="decision-buttons">
        {pending === "role"
          ? decide("reassign", names[task.reviewer] + " 작성으로 변경")
          : unresolved || !hasBothProposals(work) ? null
          : work.subject === "uncertain" ? <>
            {decide("original", "3월 12일 적용")}
            {decide("extension", "3월 19일 적용")}
          </> : decide("verified", "검증된 결과 채택")}
        {decide("cancel", "작업 취소")}
      </div>
    </>}
  </section>;
}

export function Recovery({ work }: { work: RoomTask }) {
  if (work.status !== "paused") return null;
  const { writer, reviewer } = work.task;
  return <section className="approval" data-testid="recovery">
    <b>저장된 작업 · 일시정지 중</b>
    {work.recovery && <p>{work.recovery}</p>}
    <p>{samples[work.subject].label} · {names[writer]} 작성, {names[reviewer]} 검토</p>
    <p>재개 시 두 모의 실행기의 자격을 다시 확인합니다. 기존 허용 범위와 기한 안에서만 진행합니다.</p>
    <p>재개하면 완료된 응답을 유지합니다. 남은 단계에서는 합성 자료와 허용된 요약만 사용합니다.</p>
    {work.pending && <p>보류 중인 선택은 재개 후 다시 확인해 주세요.</p>}
  </section>;
}

const formats: Record<Format, string> = { summary: "요약만 보기", detail: "검증 상세 포함" };

export function FormatChange({ work, disabled, dispatch }: ReviewProps) {
  const [preview, setPreview] = useState(false);
  const previous = work.format ?? "detail";
  const format = previous === "summary" ? "detail" : "summary";
  if (!preview) return <button className="format-choice" data-testid="scope-propose"
    disabled={disabled} onClick={() => setPreview(true)}>표시 변경 · {formats[format]}</button>;
  return <section className="approval" aria-label="결과 표시 변경 확인">
    <b>결과 표시 변경</b>
    <p>{formats[previous]} → {formats[format]}</p>
    <p>저장된 결과의 표시만 바꿉니다. 원자료와 공유 범위는 그대로이며 추가 호출은 없습니다.</p>
    <div className="decision-buttons">
      <button disabled={disabled} data-testid="scope-cancel" onClick={() => setPreview(false)}>취소</button>
      <button disabled={disabled} className="primary" data-testid="scope-confirm"
        onClick={() => dispatch(() => window.room.changeFormat({
          taskId: work.taskId, attemptId: work.attemptId, format,
        }))}>변경 적용</button>
    </div>
  </section>;
}
