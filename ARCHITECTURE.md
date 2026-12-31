# 실행 구조와 데이터 계약

AI-Collab v1.2 · 2026-12-29 · Windows 11 개인용 · [계정 기준](ACCOUNT_POLICY.md) · [보안 설계](SECURITY.md) · [시험 계획](TEST_PLAN.md)

**목표는 최초 요청 한 번으로 두 구독 계정이 독립적으로 작업하고, 허용한 부분을 교환해 수정·재검토한 다음 앱이 원자료로 검산하는 것이다.** 자동 교환은 최초에 승인한 자료, 수신자, 역할, 필드와 시도 범위 안에서만 진행한다. 정상 경로에는 사용자의 중간 복사·붙여넣기가 없다. 비용 통제나 근거가 부족하면 해당 지점에서 멈춘다.

## 1. 모듈과 빌드

하나의 npm 프로젝트에서 TypeScript의 엄격 모드를 사용한다. 01의 콘솔과 03 이후의 Electron 앱이 같은 조정기와 검산기를 주입받게 한다. 실행 방식은 작업 생성 시 고정한다.

| 경로 | 책임 | 경계 |
|---|---|---|
| `src/core/` | 계약, 역할 배정, 단계 예약, 공유 필터, 조율, 독립 검산 | Electron·셸·인증·네트워크·DB 접근 없음 |
| `src/providers/` | 두 모의 응답기, 인계문 생성·반입, 버전별 신호 해석 | 계정 전환·도구 실행·중앙 사건 확정 금지 |
| `src/main/` | 신뢰 경계, 정책 판정, IPC, 실행기·저장소 조립 | 렌더러의 허용 주장과 AI 지시를 실행 권한으로 쓰지 않음 |
| `src/preload/` | 기능별 함수와 이벤트 구독·해제 | 전체 IPC 및 Node API 노출 금지 |
| `src/renderer/` | React의 3열 4창과 승인·복구·검토 화면 | 계정·DB·파일·시스템 직접 접근 없음 |
| `src/storage/` | SQLite 트랜잭션, 이관, 스냅숏과 복구 | 인증 비밀과 원시 실행 로그 저장 금지 |
| `src/tools/` | 승인한 입력 읽기, 새 결과 사본 생성, 외부 서비스 대역 | 실제 발송·게시·원본 변경·임의 실행 금지 |
| `tests/fixtures/` | 합성 업무, 공급사별 신호, 오류·한도·지연 대역 | 실계정·업무 원본 반입 금지 |

- **01~06 일반 빌드**는 `mock`과 `handoff`만 조립한다. `live`는 잠금 사유 조회만 지원한다. 실연동 구현·공급사 SDK·실행 파일을 의존성 그래프와 패키지에서 제외한다. 시작 인수·환경·설정·IPC·백업으로 변경할 수 없다. 개발 도구 설치와 앱의 외부 동작 계측을 구분한다.
- **07 별도 연구 빌드**는 공급사별 자격·격리·비용 통제를 먼저 모의 검증한다. [허용 기준](ACCOUNT_POLICY.md)을 모두 충족한 대상에만 별도 승인 범위에서 단독 시험을 허용한다. 개인용 원본 도구의 버전·프로토콜·설정·설치 출처를 고정한다.
- **08 자동 협업 인수**에서는 양쪽에 대해 07의 동일 조건이 유효한지 확인하고, 교환 규칙과 두 실행 환경의 상호 격리까지 입증한다. 일반 빌드로 실행 경로를 이식하거나 이전 시험 기록으로 활성화하지 않는다. 최종 평가는 [진행 대장](PROGRESS.md)에 대상 빌드와 함께 남긴다.

## 2. 공통 계약

아래 타입은 최소 설계다. 외부 응답과 IPC는 런타임에서 필드·형식·크기·소유권·상태를 별도로 검증한다. 타입 선언으로 권한을 부여할 수 없다.

```ts
type Provider = "codex" | "claude"
type Mode = "mock" | "handoff" | "live"
type Assignment = "auto" | "manual"
type Workflow = "parallel" | "cross" | "consensus"
type TaskStatus = "queued" | "running" | "waiting_handoff"
  | "waiting_decision" | "waiting_approval" | "stopping"
  | "paused" | "uncertain" | "completed" | "failed" | "cancelled"
type Scope = { projectId: string; taskId: string; revision: number }
type Plan =
  | { workflow: "parallel"; maxRounds: 0; maxAttempts: 2 }
  | { workflow: "cross" | "consensus"; maxRounds: 1; maxAttempts: 4 }
  | { workflow: "cross" | "consensus"; maxRounds: 2; maxAttempts: 6 }
type Task = Scope & Plan & {
  mode: Mode
  assignment: Assignment
  writer: Provider
  reviewer: Provider
  request: string
  inputVersion: string
  used: number
  status: TaskStatus
}
type Invocation = Scope & {
  stepId: string
  attemptId: string
  provider: Provider
  role: "writer" | "reviewer"
  phase: "initial" | "revise" | "recheck"
  round: 0 | 1 | 2
  inputVersion: string
  shareGrantId: string
  input: string
}
type RawSignal = {
  sourceId: string
  kind: "delta" | "candidate" | "end" | "error" | "warning"
  body: unknown
}
type WorkEvent = Scope & {
  stepId?: string
  attemptId?: string
  eventId: string
  seq: number
  at: string
  source: Provider | "system" | "user"
  origin: "synthetic" | "user_input" | "provider" | "local"
  kind: "status" | "proposal" | "evidence" | "objection" | "revision"
    | "decision" | "approval" | "artifact" | "error" | "result"
  summary: string
}
interface Runner {
  run(job: Invocation, signal: AbortSignal): AsyncIterable<RawSignal>
}
```

- `projectId`는 소유 범위, `taskId`는 시도 예산의 지속 단위다. `revision`은 지시·자료·수신자·역할 변경 시 증가시킨다. 바뀐 버전으로 이전 응답을 승격하거나 `used`를 초기화하지 않는다. 모드·워크플로·신원 변경은 별도 작업이며 자동 대체나 한도 우회에 사용하지 않는다.
- `stepId`는 논리 단계, `attemptId`는 개별 발행·실행이다. 같은 단계 재시도에는 새 시도 ID가 필요하다. 최초 두 작업의 회차는 0이다. 작성자와 검토자는 서로 다른 제공자다. 승인한 별칭과 실제 신원의 일치 근거는 별도 정책 기록으로 조인한다.
- `Runner`는 모의 응답 또는 자격이 확인된 연구용 실행기에 한정한다. `handoff`는 발행과 사용자 입력을 분리하고 외부 실행 완료를 추정하지 않는다. 메인이 신호를 해당 실행 문맥에 묶는다. 모델 본문에서 읽은 ID·발신자·권한을 적용하지 않는다.
- `RawSignal`은 공급사별 어댑터가 변환한 임시 신호다. `WorkEvent`는 메인이 검증을 마친 뒤 발급한다. 시각은 UTC ISO 8601, 표시만 현지 시각이다. 공급사 시각으로 정렬하지 않는다. 사용자 반입은 `source=user`, `origin=user_input`으로 남기고 선택한 전달 대상은 별도 시도에 기록한다.

## 3. 역할·협업과 결과 검증

1. **배정**　`assignment=auto`는 업무와 가용 권한을 확인하고 검산 업무는 Codex 작성, 문안 업무는 Claude 작성으로 제안한다. `manual`은 지정한 작성자와 검토자를 고정한다. 권한 부족 시 사유를 표시하고 사용자 판단을 기다린다.
2. **독립 준비**　중앙에서 두 입력을 별개로 생성한다. 각자에게 필요한 허용 필드와 근거 ID만 넣는다. 두 최초 결과가 확정될 때까지 상대의 답변을 노출하지 않는다. 08에서는 두 실행의 시작·종료가 겹친 근거를 남긴다. 수동 인계에서는 실제 동시 실행 여부를 알 수 없다.
3. **제안 교환**　원자료 버전과 근거 ID를 참조하는 제안·이견·수정 요청·검산 결과를 분리한다. 허용된 필드만 새로운 입력으로 투영한다. 임의 경로·도구 요청·본문 전체·숨겨진 지시문은 제외한다. 필드가 모호하면 자동 전송을 중단한다.
4. **수정과 재검토**　검토자의 독립 의견을 반영해 작성자가 수정하고 검토자가 그 수정본을 재검토해야 한 회다. 새 응답은 바로 전 단계의 승인된 결과 ID와 입력 버전에 연결한다. 모의 응답도 실제 직전 입력을 사용한다.
5. **검증과 결정**　근거 스냅숏을 기준으로 로컬 검산한다. 양쪽 일치, 검산 결과, 미해결 쟁점, 저장 여부를 각각 기록한다. 증거가 부족하거나 합의에 실패하면 `waiting_decision`으로 보낸다. 사용자의 선택은 검산 통과나 새 파일 승인으로 간주하지 않는다.

| 방식 | 최초 2건 | 그다음 | 상한 |
|---|---|---|---|
| `parallel` | 독립 제안 또는 분리한 하위 업무 | 비교 후 검증하거나 이견을 사용자에게 전달 | 2건 |
| `cross` | 작성자 초안과 검토자 독립 확인 | 수정 → 재검토 → 로컬 검산 | 1회 4건, 2회 6건 |
| `consensus` | 독립 제안과 근거 | 쟁점별 수정 → 상대 재검토 → 근거 대조 | 1회 4건, 2회 6건 |

예산은 신청·취소·단가를 안전한 정수로 검증한다. 취소는 신청 이하, 인원은 0 이상, 단가는 양수여야 한다. 차감 인원과 정수 곱셈 결과도 범위를 검증한다. 10명 중 1명 취소, 200만 원이면 1,800만 원이다. 두 응답이 2,000만 원으로 같아도 불합격이다. 공지는 승인 문서의 효력·적용 범위·대체 관계와 제목·본문의 기한을 대조한다. 3월 12일에서 19일로 변경한 근거가 없으면 보류한다.

## 4. 예약, 신호 수신과 상태 복원

### 시도 수와 동시 실행

- 한 작업의 상한은 `2 + 2 × maxRounds`다. 실패·중단·사용자 선택 재시도도 예약된 순간부터 소모한다. 단계·시도 수로 공급사 내부 요청 수, 사용량 또는 비용을 계산하지 않는다.
- SQLite에 쓰기 트랜잭션을 열어 소유권·버전·모드·허가·중복 요청·남은 수·공급사 점유 상태를 확인한다. 새 시도 생성과 `used` 증가, 예약 사건을 함께 커밋한 뒤 실행한다. 같은 요청 ID는 기존 접수 결과를 돌려준다. 최초 병렬 단계는 두 자리를 함께 확보하고, 같은 공급사의 활성 실행은 전체 앱에서 1건으로 제한한다. 외부 실행 중 DB 잠금을 잡지 않는다.
- 수동 인계는 사용자가 새 전달문을 발행할 때 해당 시도만 예약한다. 동일 문구를 재열람·재복사하면 같은 발행 ID를 쓴다. 대기 중인 인계가 외부 앱에서 실행 중이라는 의미는 없다. 앱 안에서는 같은 공급사의 미결 단계를 중복 발행하지 않는다.
- 새 회차에는 두 자리가 필요하다. 2회 계획의 2번이 실패하고 3번에 사용자가 재시도했다면 4번 수정·5번 재검토 후 1자리만 남는다. 이견이 남아도 다음 회차를 시작하지 않는다. 전송 여부 불명, 인증 변경, 한도·비용 위험에는 재시도를 제안하지 않는다.

### 실행기별 완료 판정

| 경로 | 결과를 검증할 최소 근거 |
|---|---|
| 모의·수동 | 합성 응답의 스키마와 현재 시도 일치 또는 사용자가 지정한 단계·수신자·입력 범위의 일치. 수동으로 가져온 답변은 출처 미검증 |
| Codex 단발 | 버전별 JSONL 파서, 유일한 최종 응답, 성공한 `turn.completed`, 오류 없음, 전체 스트림 종료와 프로세스 종료 코드 0 |
| Codex App Server 별도 후보 | 연결·스레드·턴 ID와 `turn/completed`의 `turn.status=completed`를 확인한다. 중단 요청 응답만으로 중단 확인 금지. `willRetry`가 있으면 추가 실행 동결 |
| Claude Code 단발 | 유일한 `result`, `subtype=success`, `is_error=false`, 허용한 종료 사유와 스키마, 전체 출력 종료·코드 0. 거부·잘림·추가 턴·모델 대체·결과 중복은 보류 |

UTF-8 증분 디코더로 글자·개행 경계와 마지막 줄을 처리한다. 120초·4MiB는 합성 스트림 시험값이다. 실제 프로토콜별 제한은 검증 후 정한다. 사람의 응답 대기에는 이 시간을 적용하지 않는다. 조각은 임시 표시만 허용한다. 오류·취소 뒤의 정상 문구, 미지원 형식, 종료 미확인 결과는 다른 제공자나 파일로 전달하지 않는다.

### 업무·시도·산출물 구분

| 대상 | 전이와 불변 조건 |
|---|---|
| 업무 | `queued` → `running` → 검증 완료 시 `completed`. 필요에 따라 `waiting_handoff`, `waiting_decision`, `waiting_approval`로 전환하고 해당 조건을 확인한 뒤 남은 단계만 진행 |
| 보류·종료 | 실행 중 중단 요청은 `stopping`으로 신규 예약을 막는다. 중단 확인 후 `paused` 또는 `cancelled`, 결과 미상은 `uncertain`. 복구할 수 없는 업무 오류는 `failed`. 재개는 사용자 선택과 재검증 뒤 `queued`로 복귀 |
| 시도 | 예약, 시작, 수신, 검증, 성공·실패·중단·결과 미확정을 개별 기록한다. 한쪽 실패가 완료된 상대 결과를 삭제하지 않는다. 업무 종결 후 이전 사건으로 다시 열지 않는다. |
| 산출물 | 저장 미요청, 건별 승인 대기, 거절, 실행 의도 기록, 쓰기 중, 저장 확인, 실패·미확정을 별도 관리한다. 사본 생성이나 실패로 완료 업무를 재실행하지 않는다. |

### 영속화와 복구

프로젝트·작업 버전·단계·시도·사건·결정·자료 공유 동의·파일 승인·외부 효과·결과물·정책 근거를 구분한다. 동일 사건은 원천·시도·원천 ID로 중복을 제거한다. 서로 다른 완성 블록을 동일 메시지 ID 하나로 합치지 않는다. 메인에서 유효 상태·시도·버전을 검사하고 `eventId`와 작업별 `seq`의 유일성을 강제한다. 다음 순번 등록과 상태 갱신은 한 트랜잭션으로 커밋한다.

비정상 종료 시 진행 중 업무를 일시정지하고 미결 시도를 대조한다. 결과 불명은 확인 전까지 활성 슬롯을 다시 쓰지 않는다. 이미 소비한 횟수는 복원하고 승인·자동 실행 자격은 만료한다. DB 변경과 외부 파일 생성은 단일 트랜잭션이 될 수 없다. 승인 소비와 저장 의도를 먼저 기록하고, 복구 시 실제 대상의 존재와 내용 일치를 확인한다. 판정 불가 시 자동 재실행하지 않는다.

상세 실행기 자료는 [OpenAI 기술 검토](reference/OpenAI.md)와 [Anthropic 기술 검토](reference/Anthropic.md), 공유·비용 조건은 [연구 재개 절차](reference/ResearchGate.md)를 참고한다. 이전 자료의 협업 방식 `review`와 `debate`는 이관 시 각각 `cross`와 `consensus`로 매핑한다. 누락된 범위·모드·승인을 추정해 활성화하지 않는다.

## 5. 기존 앱과의 접점

- [콘솔 예제](src/demo.ts)는 화면 개발 이후에도 독립 회귀 대상으로 둔다. [IPC 경계](src/main/ipc.ts)와 [preload](src/preload/index.cts)의 목적별 허용 목록을 유지한다. 구독 해제를 포함해 화면에서 호출할 수 있는 함수만 공개한다.
- [기존 SQLite 저장소](src/storage/sqlite.ts)의 스키마 변경은 백업 사본으로 검증한다. `review`는 `cross`, `debate`는 `consensus`로 이관한다. 과거 완료분을 새 검토 절차의 통과로 승격하지 않는다. 이전 화면 스냅숏의 `revision`은 요청 버전을 입증하지 못한다.
- 기존 `eventId`와 `(taskId, seq)` 중복 방지 및 거래 단위 저장을 유지한다. 이전 기록에 버전·공유 승인·수신자 등 필수 근거가 부족하면 재전송 권한을 복원하지 않는다.

실행기 옵션 및 Windows 경로는 [계정 기준](ACCOUNT_POLICY.md)과 [보안 설계](SECURITY.md)를 적용한다. Windows의 스크립트 실행 차이는 [Node.js 자식 프로세스 안내](https://nodejs.org/api/child_process.html)를 참고한다.
