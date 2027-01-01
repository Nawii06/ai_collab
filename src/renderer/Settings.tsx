import { useState } from "react";
import type { ManualAliases, ManualView } from "../core/manual.ts";
import type { Provider } from "../core/contracts.ts";
import { localPolicy } from "../providers/local-policy.ts";
import { targets } from "./ManualPanels.tsx";
import { names } from "./presentation.ts";
import { ToolsPanel } from "./ToolsPanel.tsx";
import type { ToolRef, ToolView } from "../core/tools.ts";

export type Assignment = "auto" | Provider;
export type SettingsPage = "계정" | "역할" | "도구" | "설정";
export function RolePicker({ value, change, disabled, id }: {
  value: Assignment; change: (value: Assignment) => void; disabled: boolean; id: string;
}) {
  return <label className="line">역할 배정
    <select id={id} value={value} disabled={disabled} onChange={e => change(e.target.value as Assignment)}>
      <option value="auto">자동 배정</option>
      <option value="codex">직접 지정 · GPT 작성</option>
      <option value="claude">직접 지정 · Claude 작성</option>
    </select>
  </label>;
}

type Options = {
  scope: ToolRef | undefined;
  onTools: (view: ToolView) => void;
  page: SettingsPage;
  editable: boolean;
  manual: ManualView | undefined;
  assignment: Assignment;
  aliases: ManualAliases;
  maxRounds: 1 | 2;
  muted: boolean;
  apply: (aliases: ManualAliases, assignment: Assignment, rounds: 1 | 2, muted: boolean) => void;
  reset: () => void;
};
export function Settings(props: Options) {
  const [page, select] = useState<SettingsPage>(props.page);
  const [aliases, rename] = useState(props.aliases);
  const [assignment, assign] = useState(props.assignment);
  const [rounds, setRounds] = useState(props.maxRounds);
  const [muted, mute] = useState(props.muted);
  return <div className="options">
    <div className="setting-tabs">{(["설정", "계정", "역할", "도구"] as const).map(tab =>
      <button key={tab} aria-pressed={tab === page} onClick={() => select(tab)}>{tab === "설정" ? "일반" : tab}</button>)}</div>
    {page === "계정" && <>
      <p className="hint">별칭은 인계 대상을 구분하는 로컬 표시입니다. 로그인이나 계정 전환은 하지 않습니다.</p>
      {targets.map(p => <section key={p}>
        <label className="line">{p === "codex" ? "ChatGPT · Codex" : "Claude Code"}
          <select disabled={!props.editable} id={"alias-" + p} aria-label={names[p] + " 별칭"}
            onChange={e => rename({ ...aliases, [p]: e.target.value })} value={aliases[p]}>
            <option value="A">대상 A</option><option value="B">대상 B</option>
          </select>
        </label>
        <p>인계 시 사용자 확인 · {props.manual?.cards[p].ticket ? "직접 확인함" : "미확인"}<br />
          실제 인증·구독·추가 차감 차단 · 미확인</p>
        <details><summary>확인하지 않은 계정·권한 항목</summary>
          {localPolicy(p).checks.map(item => <div className="policy-row" key={item.field}>{item.label}<small>미확인</small></div>)}
        </details>
      </section>)}
      <p className="approval">구독 자동 연계 잠김 · 추가 요금과 잔액 차감의 사전 차단이 입증되지 않았습니다.</p>
    </>}
    {page === "역할" && <>
      <RolePicker id="settings-assignment" value={assignment} change={assign} disabled={!props.editable} />
      <p>자동 배정은 예산을 GPT에, 안내문과 문서 비교를 Claude에 맡깁니다. 다른 쪽이 검토하며 두 창의 위치는 고정됩니다.</p>
      <label className="line">최대 조율 회차
        <select id="max-rounds" disabled={!props.editable || !!props.manual} value={rounds}
          onChange={e => setRounds(e.target.value === "1" ? 1 : 2)}>
          <option value="1">1회 · 최대 4건</option><option value="2">2회 · 최대 6건</option>
        </select>
      </label>
      <p className="hint">병렬 비교는 2건까지입니다. 실패와 재시도도 포함합니다. 수정 후 재검토까지 끝난 회차만 표시합니다.</p>
    </>}
    {page === "도구" && <ToolsPanel scope={props.scope} onChange={props.onTools} />}
    {page === "설정" && <>
      <h3>화면 배치</h3>
      <button data-testid="reset-layout" onClick={props.reset}>기본 3열 배치 복원</button>
      <p className="hint">왼쪽 30% · 중앙 34% · 오른쪽 36%를 위아래로 균등 분할합니다.</p>
      <h3>알림</h3>
      <label className="tick"><input id="mute" type="checkbox" checked={muted}
        onChange={e => mute(e.target.checked)} />일반 상태 알림 끄기</label>
      <p className="hint">승인 요청과 위험 경고는 계속 표시합니다.</p>
      <h3>저장과 복구</h3>
      <p>모의 작업은 이 PC의 SQLite에 저장하며 재시작 후 미결 작업은 일시정지합니다.
        인계 시도와 검증 결과는 복구됩니다. 인계 원문·복사 동의와 화면 설정은 창을 닫으면 사라집니다.</p>
      <button disabled>백업 복원 · 검증 전</button>
      <h3>앱 정보</h3><p>AI 협업실 0.1.0 · 일반 빌드 · 실연동 잠김</p>
    </>}
    {!props.editable && page !== "설정" && page !== "도구" && <p className="hint">작업 중에는 변경할 수 없습니다. 새 작업에서 설정하세요.</p>}
    {props.manual && props.editable && <p className="approval">변경하면 이전 확인이 만료됩니다. 재개 후 대상별로 다시 확인하세요.</p>}
    {page !== "도구" && <button className="primary" data-testid="apply-settings"
      data-authority={props.manual && JSON.stringify([props.manual.taskId, props.manual.revision,
        assignment === "auto" ? "auto" : "manual", assignment === "auto"
          ? (props.manual.subject === "budget" || props.manual.subject === "budgetB" ? "codex" : "claude")
          : assignment, aliases.codex, aliases.claude])}
      onClick={() => props.apply(aliases, assignment, rounds, muted)}>
      설정 적용</button>}
  </div>;
}
