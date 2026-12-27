# 실행 구조와 데이터 계약

Windows 11 개인용 데스크톱 앱을 기준으로 한다. 하나의 npm 프로젝트에서 시작하고, 모든 경로는 프로젝트 루트를 기준으로 한다. Electron을 붙이기 전에도 조정 로직과 실행기 시험이 가능하도록 분리한다.

## 모듈별 책임

| 경로 | 책임 | 금지할 의존 |
|---|---|---|
| `src/core/` | 작업 상태, 배정, 조율 상한, 독립 검산 및 결과 계약 | Electron, 셸, 계정 저장소 직접 접근 |
| `src/providers/` | 모의 제공자, Codex·Claude Code 표준 입출력 변환 | 렌더러 직접 제어, 다른 계정 자동 선택 |
| `src/main/` | Electron 창, IPC 수신, 요청 검증, 실행기·저장소 조립 | 모델 출력의 임의 코드 실행 |
| `src/preload/` | 유형이 정의된 최소 권한 함수와 이벤트 구독 해제 | 원시 IPC 객체, 파일·셸 전체 API 노출 |
| `src/renderer/` | React 기반 [3열 4영역 화면](UI_DESIGN.md), 상태·승인·결과 표시 | Node 및 DB 직접 접근 |
| `src/storage/` | SQLite 저장, 트랜잭션, 마이그레이션, 작업 복구 | 로그인 정보와 원시 공급사 로그 저장 |
| `src/tools/` | 허용된 파일 작업과 모의 외부 커넥터 | 임의 실행, 자동 승인, 무제한 경로 |
| `tests/fixtures/` | 합성 사례, 스트림 조각, 모의 오류 | 실계정 또는 실무 데이터 복사 |

`src/core`는 계약을 내보낸다. 구체적인 실행기와 저장소는 메인 또는 콘솔 진입점에서 주입한다. 01의 콘솔 예제는 03 이후에도 회귀 시험에 남긴다.

## 공통 계약

아래는 앱 내부에서 사용할 최소 형태다. 공급사별 응답은 어댑터에서 검사하고 변환한다. 이 속성들이 공식 CLI 출력에 그대로 들어 있다고 가정하지 않는다.

```ts
type Provider = "codex" | "claude"
type Mode = "mock" | "live"
type Status = "queued" | "running" | "waiting_approval" | "paused"
  | "completed" | "failed" | "cancelled"
type Workflow = "parallel" | "review" | "debate"
type Task = {
  projectId: string
  taskId: string
  mode: Mode
  assignment: "auto" | "manual"
  workflow: Workflow
  writer: Provider
  reviewer: Provider
  request: string
  maxRounds: 1 | 2
}
type WorkEvent = {
  taskId: string
  attemptId: string
  eventId: string
  seq: number
  at: string
  source: Provider | "system" | "user"
  kind: "status" | "proposal" | "evidence" | "objection" | "decision"
    | "approval" | "artifact" | "error" | "result"
  summary: string
}
type Invocation = {
  taskId: string
  attemptId: string
  provider: Provider
  role: "writer" | "reviewer"
  input: string
}
interface Runner {
  run(job: Invocation, signal: AbortSignal): AsyncIterable<WorkEvent>
}
```

`at`은 UTC ISO 8601로 저장하고 화면에는 현지 시각을 표시한다. 작업별 `seq`는 중앙에서 증가시킨다. 어댑터에서 생성하는 사건은 중앙에 전달할 때 번호를 배정받는다. `eventId`는 중복 검사용이다. 프로세스 출력 중 단순 토큰 조각은 일시 표시만 하고 검증된 메시지 단위로 저장한다. 원문 전체를 자동 전달하지 않는다.

## 상태 전이와 실패 처리

| 현재 | 가능한 다음 상태 | 조건 |
|---|---|---|
| `queued` | `running`, `waiting_approval`, `paused`, `cancelled`, `failed` | 권한·프로필 점검 결과를 먼저 적용 |
| `running` | `waiting_approval`, `paused`, `completed`, `failed`, `cancelled` | 최종 검증 전에는 완료 금지 |
| `waiting_approval` | `running`, `paused`, `cancelled` | 범위 일치 시 1회 소비, 거절 시 실행하지 않음 |
| `paused` | `queued`, `cancelled` | 원인을 해소한 뒤 사용자가 재개 |
| `completed`, `failed`, `cancelled` | 해당 시도 종료 | 재시도 시 새 `attemptId`를 발급하고 이전 시도 이력은 보존 |

작업과 제공자별 시도를 구분한다. 한쪽 실패 시 다른 쪽의 완성된 답을 유지하되 작업 전체를 성공으로 판정하지 않는다. 취소 시 새 작업 예약을 멈추고 해당 자식 프로세스만 정리한다. 오래된 이벤트는 현재 결과·DB·파일에 적용하지 않는다. 일시정지는 다음 단계 예약을 먼저 막고 진행 중 호출이 끝났는지 화면에 구분한다.

## 두 AI의 조율

1. 메인에서 전송 가능한 자료를 정하고 역할을 배정한다. `mock`과 `live`를 한 작업에 섞지 않는다.
2. 각 제공자에게 독립 입력을 전달한다. 1차 초안과 독립 검토 결과를 수집하고 오류를 분류한다.
3. ② 공동조율에 표시할 메시지를 **제안, 근거, 문제점, 수정 요청, 결정**으로 분류한다. 공개 가능한 내용만 추출해 상대에게 전달한다. 사용자에게는 전달한 범위를 보인다.
4. 조율 1회는 검토 의견 전달과 그에 대한 작성자의 응답까지다. 최대 2회로 제한한다. 초기 독립 호출 2건과 조율 1회당 최대 2건으로 한 작업의 모델 요청은 최대 6건이다. 역할 배정·검산은 로컬 로직으로 수행하고 통신 실패도 호출 횟수에 포함한다. 동시 실행은 제공자별 1건이다.
5. 검증을 통과한 결과만 묶는다. 이견, 추가 호출 필요, 읽을 수 없는 자료는 이유와 선택지를 남기고 멈춘다. 추가 지시가 전송 범위를 바꾸면 재승인한다. 예산 합계는 정수 단위로 독립 계산한다.

## Electron 경계 및 저장

- `createTask`, `pauseTask`, `resumeTask`, `cancelTask`, `resolveApproval`, `getSnapshot`, `onEvent`처럼 목적이 한정된 함수만 공개한다. 요청 ID로 중복 클릭을 막고 발신자·형식·허용 상태를 메인에서 검사한다.
- 앱 사용자 데이터 폴더에 프로젝트·작업·시도·사건·결정·승인·산출물 메타데이터를 저장한다. 작업에는 모드, 역할, 요청 상한 및 사용 횟수를 둔다. 계정 비밀값을 저장하지 않는다. 프로젝트별 조회 시 소유 관계를 검증한다.
- SQLite에서 `eventId`와 `(taskId, seq)` 중복을 막는다. 사건 저장과 상태 변경을 한 트랜잭션으로 묶는다. 외부 동작은 실행 전 의도와 실행 후 결과를 별도로 적고, 결과 미확정 시 재실행하지 않는다.
- 비정상 종료 후 진행 중인 일은 `paused`로 복구한다. 승인 대기는 만료하고 확인을 새로 받는다. 저장소 스키마 변경 전 사용자 데이터를 백업하며, 복구 시험은 사본으로 한다.

실행기 옵션 및 Windows 경로는 [계정 기준](ACCOUNT_POLICY.md)과 [보안 설계](SECURITY.md)를 적용한다. Windows의 스크립트 실행 차이는 [Node.js 자식 프로세스 안내](https://nodejs.org/api/child_process.html)를 참고한다.
