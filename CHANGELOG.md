# 변경 이력

최신 변경부터 기록한다. 문서 묶음 버전과 앞으로 생성할 앱 버전을 별도로 관리한다. 개발 작업을 실제로 실행한 날짜와 변경 범위를 사용한다.

## 미출시 앱

### 2027-01-02 · C-2 19항 복합 관측 P0 보완

- [복합 검사](src/qualification/compound.ts)를 이력 조회 직전과 직후에 적용한다. 양쪽 실행 조건·비용·경보·요청 계수와 공유 승인을 대조한다. 최초 위험에 즉시 양쪽을 취소하며 같은 객체가 정상화되거나 조회가 실패해도 앞선 원인과 실행별 차감 증거를 보존한다. 승인 발급, 독립 정산, SQLite 확정 권한과 스키마는 그대로다.
- [Claude CLI·SDK 합성 시험](tests/selection07.test.ts) 24건과 [복구 부모](tests/restart07.mjs)·[제한된 자식](tests/restart07-child.mjs)의 강제 종료 10곳을 추가했다. [진행 대장](PROGRESS.md)에 전후 결과를, [이슈](ISSUES.md)에 진단 개선 2건을 남겼다.
- 되돌릴 때는 19항 1~4단위를 유지한 채 위 구현·시험 네 파일에서 이번 보완분만 복원하고 연구 빌드를 다시 만든다. 기존 원장과 사용자 기록은 보존한다. 복귀 시 이 P0를 다시 열고 재검증 전까지 해당 후보 확정을 보류한다.

### 2027-01-02 · C-2 08-1 검토 진전 표시

- [진단 모듈](src/core/review-progress.ts)을 추가해 역할별 누락, 표현 변화, 원자료로 확인한 수정·새 근거와 남은 이견을 구분했다. [공동조율](src/renderer/Panels.tsx)과 [표시 양식](src/renderer/style.css)에 회차별 결과를 연결했다. 새 버튼·자동 종료 규칙·원장 필드·상대 전달 항목은 추가하지 않았다.
- [일반 컴파일 대상](tsconfig.build.json)과 [일반 허용 목록](scripts/local-build.mjs)에 복구 시험에서도 불러올 진단 모듈 한 개를 추가했다. 화면은 기존 렌더러 번들에서 사용한다. 연구 빌드와 설치 후보는 변경하지 않았다.
- [신규 시험](tests/review-progress08.test.ts) 45건, [일반 복구](tests/restart.mjs)와 [시험 자식](tests/restart.e2e.mjs)에 강제 종료 4곳, [예산·공지](tests/collaboration.e2e.mjs)와 [문서 비교](tests/flows.e2e.mjs)에 화면 확인을 추가했다. [설계](reference/C2-Design.md), [개발 계획](DEVELOPMENT_PLAN.md), [시험 계획](TEST_PLAN.md), 진행 대장과 이슈에 결과를 반영했다.
- 되돌릴 때는 이 단위에서 추가한 진단·화면·시험·일반 빌드 목록과 관련 문서만 함께 복원한다. 새 진단 파일이 남은 기존 `dist`는 별도 보존하고 빈 출력 폴더에서 이전 일반 빌드를 다시 만든다. SQLite 원장, 앞선 1~3단위, 사용자 변경과 설치 후보는 유지한다.

### 2027-01-02 · C-2 07-2 지연 정산과 정정 복구

- [합성 정산](src/qualification/settlement.ts)과 [계정 이력](src/qualification/usage-history.ts)을 네 연구 경로에 연결했다. [메모리 대역](src/qualification/memory.ts)과 [실행 판정](src/qualification/trial.ts)은 종료 후 미반영과 독립 영수증 귀속을 구분한다. [진단](src/qualification/diagnose.ts)에 미반영 보류와 재송신 0건을 추가했다.
- [SQLite 원장](src/qualification/journal.ts)은 정정 대상이 처음 기록될 때 같은 거래 안에서 `research_adjustments`를 만든다. 실행의 원판정과 후속 정산을 구분하고 재시작 시 정정 순서·중복·충돌·귀속을 다시 대조한다. 기존 승인 발급과 성공 확정 권한을 유지했다.
- [신규 시험](tests/settlement07.test.ts) 78건, [복구 부모](tests/restart07.mjs)와 [자식](tests/restart07-child.mjs)에 강제 종료 8곳을 추가했다. [연구 빌드](scripts/research-build.mjs)와 [진단](scripts/research-diagnostic.mjs)의 허용 목록, [최신성 시험](tests/research-current.mjs), 설계·계획·진행·이슈 문서를 맞췄다. 일반 빌드와 의존성은 유지했다.
- 되돌릴 때는 정정 원장이 포함된 연구 DB를 그대로 보존하고 이전 코드에는 3단위 도입 전 별도 시험 사본을 사용한다. 정정 행과 표를 지우지 않는다. 이 단위의 코드·시험·허용 목록·문서 변경만 함께 되돌린 뒤 연구 빌드를 다시 만든다. 1·2단위와 과거 검증 기록은 보존한다.

### 2027-01-02 · C-2 07-2 Claude 실행 인증원·결제원 검사

- [실행 조건](src/qualification/runtime.ts)에 CLI 비대화형 실행과 SDK 하위 실행의 합성 선택 표본을 추가했다. [자격 판정](src/qualification/policy.ts)과 [단독 대역](src/qualification/trial.ts)에서 요청·로그인·선택·청구 표본의 발행 원본을 대조하고 기존 복합 검사에 거절 사유를 전달한다. [진단](src/qualification/diagnose.ts)에 두 경로의 동시 충돌 및 생성 전 거부 결과를 추가했다.
- [신규 시험](tests/selection07.test.ts) 152건, [최신성](tests/research-current.mjs) 입력 변경 1종, [복구 부모](tests/restart07.mjs)와 [시험 자식](tests/restart07-child.mjs)에 강제 종료 6곳을 추가했다. [설계](reference/C2-Design.md)·[시험 계획](TEST_PLAN.md)·[개발 계획](DEVELOPMENT_PLAN.md)과 진행 대장·이슈의 상태를 맞췄다.
- 되돌릴 때는 이번 선택 검사와 진단·시험·문서 차이만 함께 되돌리고 연구 빌드를 다시 만든다. 앞 단위의 한도 이력, 최신성 검사 8종과 강제 종료 127곳, 사용자 변경과 이전 기록은 보존한다. DB 형식·정산 및 성공 확정 권한·일반 빌드·의존성에는 변경이 없다.

### 2027-01-01 · C-2 07-2 한도·잔액 이력 대조

- [연구용 관측기](src/qualification/usage-history.ts)와 [복합 대역](src/qualification/compound.ts)에 합성 계정 이력 비교와 공통 중단을 추가했다. [무전송 진단](src/qualification/diagnose.ts)에 동시 감소와 초기화 후 반영을 표시한다. 기존 승인 발급, 정산, SQLite 확정, 일반 앱과 자동 협업 코드는 유지했다.
- 연구 빌드·진단의 허용 목록과 입력 지문, [최신성 시험](tests/research-current.mjs), [복구 부모](tests/restart07.mjs)와 [시험 자식](tests/restart07-child.mjs)을 맞췄다. 신규 오류 주입 72건과 강제 종료 5곳을 추가했다. [진행 대장](PROGRESS.md)에 동일 후보 회귀 결과와 중지 지점을 기록했다.
- 되돌릴 때는 이번에 추가한 관측기·시험 및 연결 부분과 연구 허용 목록·지문 검사를 한 묶음으로 되돌린 뒤 연구 빌드를 다시 만든다. 이번 상태 기록만 구분해 정리하고 `a198856` 이후 기존 문서 변경, 과거 기록, 사용자 자료와 실행 DB는 유지한다. DB 형식과 의존성은 바꾸지 않았다.

### 2027-01-01 · C-2 공개 사례 대조와 후속 설계

- `a198856` 기준으로 [사례 대조표](reference/C2-Cases.md)를 추가했다. [판정표](reference/C2-Decision.md)에서 공식 문서·담당자 공개 답변·공개 구현·사용자 보고가 입증하는 범위를 나누고 기존 문의 17개와 잔여 조건 네 가지를 연결했다. 한·영 문의 원문은 보존했다.
- [개발 계획](DEVELOPMENT_PLAN.md)과 [시험 계획](TEST_PLAN.md)에 조사 종료 기준과 후속 무전송 설계 네 건을 반영했다. 07·08 프롬프트에서 완료된 인수와 이후 선택할 범위를 구분했다. 앱·의존성·설치 후보·실행 권한은 변경하지 않았다.
- 되돌릴 때는 `a198856`과 비교해 이번 문서 차이만 역으로 적용한다. 새 사례 문서는 추가 참조와 후속 편집이 없는지 확인한 뒤 별도 보존한다. 사용자 변경, 과거 시험 이력, 설치 자료와 실행 DB는 그대로 둔다.

### 2027-01-01 · 08-1 문서 비교 인수 지적 3건

- [저장 계약](src/core/room.ts)과 [세션](src/main/session.ts)에서 승인 철회·취소의 대상을 보존한다. [SQLite](src/storage/sqlite.ts)는 두 기록 경로를 함께 막는 잠금에 대비해 DB 옆에 프로젝트별 중단 표식을 배타 생성한다. 승인 원문·답변을 기록하지 않는다. 단계별 중단과 종료 미확정 판정은 기존 원장으로 처리한다.
- [비교 모듈](src/core/comparison.ts)과 [실행 대역](src/providers/room-mock.ts)의 발행 규칙을 [복구 검사](src/storage/ledger.ts)에 적용했다. 각 성공 시도의 실행 진입 증거도 최초 복원과 거래 마지막에 대조한다. 독립 원자료 검증, 기존 DB 스키마와 빌드별 허용 목록은 유지한다.
- [중단](tests/comparison-stop.test.ts) 10건, [원본](tests/comparison-origin.test.ts) 4건, [실행 증거](tests/comparison-proof.test.ts) 13건 및 [강제 종료](tests/restart.mjs)·[복구](tests/restart.e2e.mjs) 8곳을 추가했다. P2 세 항목은 [이슈](ISSUES.md)에 이관했다.
- **되돌리기**　앱을 종료하고 작업 DB·보조 원장과 인접한 모든 중단 표식을 한 묶음으로 보존한다. 미반영 중단이 있으면 표식을 지우거나 구버전에서 해당 DB를 열지 않는다. 이번 세 수정과 관련 시험·기록만 함께 되돌리고 이전 개발 절차·문서 비교 구현·사용자 변경은 유지한다. 구버전 확인에는 별도 빈 시험 DB를 쓴다.

### 2027-01-01 · 08-1 합성 문서 두 판본 비교

- [판본과 로컬 검증기](src/core/comparison.ts)에 합성 6종을 추가했다. [조율](src/core/collaboration.ts)·[작업 상태](src/core/room-state.ts)에서 독립 초안·검토 지적·수정·재검토를 선행 시도로 연결하고 승인한 조항의 전체 차이 집합을 별도로 계산한다.
- [시작 승인](src/preload/index.cts)·[실행](src/main/session.ts)·[대역](src/providers/room-mock.ts)·[복원](src/storage/ledger.ts)에서 비교 순서, 자료·검증기 판본, 적용일, 방향별 허용 필드와 기한을 검사한다. 대역별 확인 표식과 발행한 변경표를 대조하며 표식은 상대 입력과 작업 이력에 싣지 않는다.
- [업무요청](src/renderer/app.tsx)과 [공동조율·제공자 화면](src/renderer/Panels.tsx)에 승인 조항 미리보기, 양쪽 위치, 누락 보완과 미결 사유를 표시한다. 문서 비교는 모의 전용이다. 일반 빌드와 향후 일반 패키지의 허용 목록에 `core/comparison.js`만 추가했다. 기존 설치 후보·연구 실행 권한·DB 스키마는 변경하지 않았다.
- [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 기존 시험과 신규 55건, 재시작 8곳을 구분했다. [사용 안내](README.md)와 [08-1](prompts/08-autonomy.md)의 현재 위치를 실제 작업 범위에 맞췄다.
- **복구**　`48810e5`와 이번 변경분을 대조해 비교 모듈·연결부·허용 목록 두 곳·화면·관련 시험과 이번 문서 항목만 함께 되돌린다. 이전 개발 절차 정비분과 사용자 변경을 유지한다. 문서 비교 기록이 있는 DB는 보조 원장과 함께 보존하고, 이 업무를 모르는 구버전에는 별도 빈 시험 DB를 사용한다. 기존 DB를 초기화하거나 이전 버전에서 재개하지 않는다.

### 2027-01-01 · 48810e5 이후 개발 절차와 재개 위치 정리

- [진행 대장](PROGRESS.md)에 C-2 무전송 1~3단위 검토 종료와 GitHub 확정 이력을 추가했다. `cf0c650`·`48810e5`의 무전송 1,930건과 강제 종료 106곳은 기존 기록이다. [이슈](ISSUES.md)에 미해결 외부 조건과 재개 근거를 구분했다.
- [개발 계획](DEVELOPMENT_PLAN.md)·[프로젝트](PROJECT.md)·[안내](README.md)에 A~E의 병행 범위, 최신 일반 설치 후보, 공급사별 자격·어댑터 순서와 실제 자동 협업 인수 조건을 반영했다. 00~08 프롬프트에서 최초 착수와 현재 재개 범위를 구분했다.
- [요구사항](REQUIREMENTS.md)·[구조](ARCHITECTURE.md)·[화면](UI_DESIGN.md)·[시험 계획](TEST_PLAN.md)·[기술 대조](reference/C2-Design.md)에 합성 문서 비교부터 시작하는 업무 확장과 필수 회귀를 연결했다. 기존 v1.2 단계·요구사항·시험 ID와 검증 기록은 유지했다.
- **복구**　문서만 변경했다. 되돌릴 때는 `48810e5`와 대조해 이번 문서 편집 부분만 선별한다. 이후 사용자 변경과 과거 대장을 보존한다. 소스·설치본·저장 자료·VM에 복구 작업은 필요 없다.

### 2027-01-01 · C-2 07-2 무전송 1~3단위 인수 보완

- [연구 원장](src/qualification/journal.ts)에 성공 거래 수신 확인표를 추가했다. 거래 반환이 불확실하거나 취소되면 격리 쓰기가 모두 실패해도 재시작에서 성공을 인정하지 않는다. 격리 쓰기 실패도 독립 정리 오류로 보고한다.
- [실행 조건](src/qualification/runtime.ts)·[청구](src/qualification/billing.ts)·[단독 시도](src/qualification/trial.ts)에서 실행별 비용 신호와 측정 표본의 귀속을 대조한다. [복합 대역](src/qualification/compound.ts)·[사건 관측](src/qualification/observation.ts)은 중단 후 실행을 재개하지 않고 후발 위험과 정리 상태만 추가로 관측한다.
- [판정 시험](tests/decision07.test.ts) 43건과 [복합 시험](tests/compound07.test.ts) 15건, [복구 부모](tests/restart07.mjs)·[시험 자식](tests/restart07-child.mjs)에 강제 종료 5곳을 추가했다. 기존 성공 직후 시험은 수신 완료를 대조하고 종전 본 거래 직후에는 별도로 중단한다.
- [시험 계획](TEST_PLAN.md)·[구조](ARCHITECTURE.md)·[설계](reference/C2-Design.md)의 현재 상태를 정리했다. 이전 시험 기록은 [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 유지했다.
- 되돌릴 때는 이번 수정 6개 연구 모듈과 대응하는 4개 시험 파일의 변경분만 함께 분리한다. 기존 미커밋 작업과 버전별 DB는 그대로 보존한다. 구형 코드가 미확정 성공을 채택하지 않도록 서로 다른 판본의 연구 DB는 재사용하지 않는다. 해당 소스에서 연구 빌드를 다시 만들고 새 합성 DB로 검증한다.

### 2027-01-01 · C-2 07-2 사후 판정과 복원 일치, 연구 빌드 최신성

- [청구](src/qualification/billing.ts)·[단독 시도](src/qualification/trial.ts)·[복합 대역](src/qualification/compound.ts)에서 정상 측정 원본을 유지한 채 뒤늦은 차감·구매 신호를 별도 실패 근거로 반영했다.
- [연구 SQLite](src/qualification/journal.ts)의 `research_finalized.verdict`에 단계별 비식별 판정을 추가했다. 직접 기록과 확정 판정 갱신을 제한하고 COMMIT 전후 취소와 복원 일관성을 검사한다. 앱의 DB·UI·일반 실행기는 변경하지 않았다.
- [npm 명령](package.json), [연구 빌드](scripts/research-build.mjs), [격리 진단](scripts/research-diagnostic.mjs)에 재빌드 없는 `check:research:current` 및 [최신성 사본 시험](tests/research-current.mjs)을 추가했다. 패키지 설치나 의존성 변경은 없다.
- [판정 시험](tests/decision07.test.ts) 66건 및 [복구 부모](tests/restart07.mjs)·[제한된 자식](tests/restart07-child.mjs)에 강제 종료 8곳을 추가했다. [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 수정 전후 결과와 구형 연구 DB 처리 원칙을 남겼다.
- 되돌릴 때는 첫 두 단위 변경을 보존하고 이번 판정·원장·진단·시험 및 npm 명령 변경만 함께 분리한다. 버전별 연구 DB는 서로 재사용하지 않고 보존한다. 이전 코드와 일치하는 연구 빌드를 다시 생성한 뒤 별도 시험 DB로 확인한다. 기존 설치 후보·사용자 DB·VM은 그대로 둔다.

### 2027-01-01 · C-2 07-2 복합 위험과 동시 중단

- [실행 조건](src/qualification/runtime.ts)과 [복합 대역](src/qualification/compound.ts)을 추가했다. [자격 검사](src/qualification/policy.ts)에는 합성 위험 거절 조건을 추가하고 [메모리 실행기](src/qualification/memory.ts)와 [단독 시도](src/qualification/trial.ts)는 각자의 권한을 유지한 채 공통 취소에 응답하게 했다. 기존 관측기는 위험만 분류한다.
- [무전송 진단](src/qualification/diagnose.ts)에 잔액 발생·인증 만료·공유 철회를 함께 넣었다. [연구 빌드](scripts/research-build.mjs)와 [진단 격리](scripts/research-diagnostic.mjs)는 기존 20개와 새 2개만 허용한다. 일반 빌드·GUI·앱 DB·연구 원장 형식은 그대로다.
- [단위 시험](tests/compound07.test.ts) 157건과 [복구 부모](tests/restart07.mjs)·[제한된 자식](tests/restart07-child.mjs)의 강제 종료 8곳을 추가했다. [진행 대장](PROGRESS.md)과 [미확인 조건](ISSUES.md)에 각각 합성 검증 결과와 실제 증명 범위를 구분했다.
- 되돌릴 때는 첫 개발 단위의 미커밋 변경을 보존하고 이번 합성 조건·취소 연결·진단·시험·허용 목록 변경만 함께 분리한다. 새 연구 산출물 2개는 별도 보관한 뒤 이전 20개 목록으로 다시 빌드한다. 사용자 자료·과거 기록·설치 후보·VM은 유지한다.

### 2027-01-01 · C-2 07-2 합성 사건 관측과 거절 시험

- [관측기](src/qualification/observation.ts), [경로별 사건](src/qualification/observed-events.ts), [한도·크레딧 검사](src/qualification/observed-usage.ts)를 추가했다. 네 실행 경로의 합성 부분집합만 처리한다. 실제 응답 수집·권한 발행·DB 저장 코드를 추가하지 않았다.
- [진단](src/qualification/diagnose.ts), [연구 빌드](scripts/research-build.mjs), [격리 진단](scripts/research-diagnostic.mjs)에 반영했다. 일반 빌드, 기존 07-2 시행·정산 계약과 SQLite 스키마는 유지했다.
- [단위 시험](tests/observation07.test.ts) 111건과 연구 복구 [부모](tests/restart07.mjs)·[자식](tests/restart07-child.mjs)의 강제 종료 4곳을 추가했다. 기존 1,538건과 강제 종료 81곳을 포함한 [검증 결과](PROGRESS.md)를 기록하고 [미확인 조건](ISSUES.md)을 구분했다.
- 되돌릴 때는 `f74f5a9` 이후 변경과 대조해 이번 관측 모듈·시험 및 진단·허용 목록·강제 종료 지점 변경만 함께 분리한다. 연구 빌드에 남은 추가 산출물은 별도 보관한 뒤 기존 17개 목록으로 다시 빌드한다. 사용자 문서·과거 기록·설치 후보·사용자 DB는 유지한다.

### 2027-01-01 · C-2 공식 기술 근거와 07-2 후속 설계

- [18개 항목 대조](reference/C2-Design.md)를 추가해 양사 공개 규격·구현·담당자 답변과 사용자 질의를 구분했다. 기존 T02-L, 07-2 메모리 대역, 08-1 조율 엔진의 재사용 범위와 합성 문서 비교 계획을 기록했다.
- 계정·구조·개발·시험 기준과 07·08 프롬프트에 합성 사건 검사, 동시 소진·인증 전환 차단, 독립 정산·복구 조건을 연결했다. README, 정책 검토·회신 판정표와 대장에 미확인 범위와 다음 입력문을 반영했다.
- 앱·의존성·기존 시험 및 실제 권한은 변경하지 않았다. 되돌릴 때는 `f74f5a9`와 대조해 이번 추가 문단·링크만 제거하고 이후 편집이 없는지 확인한 뒤 새 기술 대조 문서를 제외한다. 기존 문의문·과거 기록·사용자 변경은 유지한다.

### 2027-01-01 · C-2 07-1 공개 정책 검토와 회신 판정 절차

- [경로별 검토](reference/C2-Policy.md), [한·영 초안](reference/C2-Inquiries.md), [회신 판정표](reference/C2-Decision.md)를 추가했다. OpenAI 8문항과 Anthropic 9문항을 단독 사용·교차 전달·청구 차단·정산 근거와 연결했다.
- README, 개발 계획, 계정 정책, 시험 계획, 07 프롬프트와 진행·이슈 대장을 갱신했다. B 기준선 `5d294bb`의 구현, 과거 문헌과 시험 이력을 보존했다. 실행 권한과 시험 ID에는 변경이 없다.
- 되돌릴 때는 새로 작성한 세 문서와 이번에 연결한 Markdown 문단만 `5d294bb`과 비교한다. 이후 받은 회신의 비식별 기록과 사용자 변경을 보존한 뒤 해당 문서 변경만 분리해 되돌린다.

### 2027-01-01 · B구간 무전송 기준선 확정과 개발 절차 정비

- 08-1 `ebce9d8` 위에 07-2 자격·승인·정산·복구 계약, 연구 빌드 분리와 대역 시험 39개 파일을 `090a4a6`으로 기록했다. 후속 문서 커밋에 기준서·프롬프트·기록 22개 파일을 묶어 A~E 진행 순서, 독립 검토 종료 기준과 C 재개 지점을 반영했다. 기존 단계와 시험 ID, 과거 검증 기록을 유지한다.
- 되돌릴 때는 사용자 변경을 따로 보존하고 승인된 범위에서 문서 커밋부터 역순으로 되돌린다. 이전 기준점 비교만 필요하면 별도 사본에서 `ebce9d8`을 사용한다. 기존 설치 후보와 사용자 자료는 그대로 둔다.

### 2026-12-31 · 07-2 두 P0 보완 및 B 독립 검토 종료

- [trial.ts](src/qualification/trial.ts), [transfer.ts](src/qualification/transfer.ts)에서 BUG-112·118의 마지막 시각 조회 중 자격·공유 승인 교체를 검사한다. 이미 관측한 거절과 고정 유효기간은 보존한다.
- [journal.ts](src/qualification/journal.ts)와 단독 실행 경계에서 BUG-103·117의 예약 중첩 상태를 최종 준비 검사와 대역 생성·송신 사이에 확인한다. 중첩 거절을 숨겨도 성공 확정을 허용하지 않는다.
- [guard-edge07.test.ts](tests/guard-edge07.test.ts)를 추가하고 [restart07.mjs](tests/restart07.mjs)·[restart07-child.mjs](tests/restart07-child.mjs)에 종료 직전 계수와 복구 지점 6곳을 추가했다. [진행 대장](PROGRESS.md)에 수정 전후 결과와 [이슈](ISSUES.md)의 C구간 이관 내용을 연결했다. 전체 1,538건과 강제 종료 81곳 통과. 기준 커밋·푸시는 보류했다.
- **복구**　작업 전 후보 60개를 기준으로 이번 세 소스의 확인·예약 변경과 두 복구 시험의 추가 지점만 함께 되돌리고 신규 시험은 별도 보존한다. 이 경우 두 P0를 다시 열고 B 기준선 확정을 보류한다. 이전 07-2 미커밋 구현과 사용자 변경·대장을 보존하고 연구 산출물은 해당 소스에서 다시 빌드한다. `ebce9d8`로 파일 전체를 초기화하지 않는다.

### 2026-12-31 · v1.2 단계와 A~E 개발 절차 연결

- [개발 계획](DEVELOPMENT_PLAN.md)에 구간별 선행·완료·보류·재개와 우선순위, 독립 인수 종료·재개 및 P0~P2 조치를 정리했다. [목표](PROJECT.md)에는 범용 업무별 입력·권한·검증·재인수 절차를 추가했다.
- README, REQUIREMENTS, TEST_PLAN, CLAUDE, ACCOUNT_POLICY, ARCHITECTURE, SECURITY, UI_DESIGN에 기존 ID의 적용 범위, 일반 설치본·연구 후보 구분, 경로별 자격·어댑터·실증 조건을 연결했다. 상위 AGENTS 지침은 그대로 유지했다.
- `prompts/00-resume.md`부터 `prompts/08-autonomy.md`까지 최초 착수와 하위 단계 재개를 구분했다. [대장](PROGRESS.md)과 [이슈](ISSUES.md)에 B구간 07-2 기준선 확정 직전의 상태와 미해결 조건을 추가했다. 이전 결과와 실패 기록은 유지했다.
- **검증 범위**　`node checks/validate.mjs`로 기준서·프롬프트·링크·ID 구조를 확인했다. 앱 실행·빌드·설치·실계정·청구 확인·외부 전송·Git 커밋과 푸시는 수행하지 않았다.
- **복구**　문서 변경분 중 이 절과 같은 날짜의 A~E 안내 및 인계 문구만 되돌린다. 기존 07-2 미커밋 코드·시험·대장과 BUG-117~122까지의 기록을 보존한다. 기준 커밋으로 파일 전체를 덮어쓰지 않는다.

### 2026-12-31 · 07-2 최종 승인과 재시작 일치 검증 (BUG-117~122)

- [실행 판정](src/qualification/trial.ts)과 [공유 승인](src/qualification/transfer.ts)에서 마지막 관측에 걸린 시간과 시계 예외를 확인한다. 공유 동결 COMMIT 반환만 유실된 경우 읽기 거래로 저장 여부를 검증한다.
- [연구 원장](src/qualification/journal.ts)은 최종 행의 INSERT RETURNING 커서를 닫기 전에 승인 상태와 중첩 여부를 대조한다. 실행·복원 시 경로별 수신 수와 판정 조합을 검사한다. 연구 연결은 시험에서 주입하는 전용 생성자를 사용한다. 기존 앱 DB·설치 후보·의존성은 변경하지 않았다.
- [메모리 대역](src/qualification/memory.ts), [응답 계약](src/qualification/protocol.ts), [공용 대역](src/providers/mock-protocol.ts)에 다른 대역의 동일 신호 진입 거절, 발행 원본 단발 소비, 본문·답변 변경 감지, CLI 위험 사건 형식 확인을 적용했다.
- 신규 시험은 [최종 확인](tests/seal07.test.ts), [응답 귀속](tests/origin07.test.ts), [공유 동결](tests/ack07.test.ts)이다. [시험 전용 연결](tests/research-db.ts)을 추가하고 기존 07 시험 13개 파일의 DB 생성자 가져오기를 변경했다. [복구 부모](tests/restart07.mjs)와 [복구 자식](tests/restart07-child.mjs)은 복합 종료 9곳을 추가하고 종료 전후 직접 계측을 강화했다.
- **복원 방법**　현재 미커밋 변경 전체를 먼저 보존한다. 직전 작업 사본에서 이번 소스 6개와 관련 시험 변경만 함께 복원하고 연구 빌드와 시험을 다시 수행한다. 전용 연결 생성자와 시험 가져오기는 같은 버전으로 유지한다. 이력이 불명확한 연구 DB의 승인 재사용을 금지한다. 기존 DB는 보존하고 새 시험 DB에서 시작한다. 전체 작업 트리를 초기화하지 않는다.

### 2026-12-31 · 07-2 승인 발급·실행·계량과 SQLite 확정 보호 (BUG-109~116)

- `src/qualification/`의 `memory.ts`, `billing.ts`, `protocol.ts`, `trial.ts` 및 `src/providers/mock-protocol.ts`에 생성권 단발 소비, 관측 전 실행 신호 선점, 공용 대역 계측, 발행 원본·전체 계량값 대조, 위험 사건 세부 분류와 시계 조회 전후 자격 확인을 적용했다.
- `src/qualification/journal.ts`는 발급 의도, 실행권의 원장·세대·경로·시도·실행 결속, 모든 결과의 단계별 증거와 최종 확인 행을 검증한다. `transfer.ts`는 최종 시각 양쪽의 송신·수신·사용자 승인을 확인하며 철회 상세와 정리 판정을 별도 대조한다. 두 연구 원장 모두 동일 연결의 거래 제어를 제한하고 시작·정리·확정 오류를 처리한다. 전용 SQLite 연결은 `DatabaseSync.setAuthorizer`가 필요하며 기능을 사용할 수 없으면 잠금 안의 시험을 허용하지 않는다. 일반 앱 DB 형식과 설치 후보는 유지했다.
- `package.json`, `scripts/research-build.mjs`, [격리 진단 진입점](scripts/research-diagnostic.mjs), `src/qualification/diagnose.ts`를 정리했다. `npm run check:qualification`과 `npm run check:research`는 고정 모듈과 허용한 파일만 읽고 직접 실행·추가 인수·통신 수단을 차단한다. 새 패키지 설치는 없다.
- `tests/`의 `issuer07`, `ownership07`, `last-observation07`, `share-ownership07` 시험 파일을 추가했다. `atomic07`, `boundaries07`, `journal07`, `ledger-hardening07`, `research07`, `trial07`의 기존 합성 자료와 관측 수 검사를 새 계약에 맞췄다. `restart07.mjs`와 `restart07-child.mjs`에서 11개 중단 지점과 공용 대역 양성 대조를 추가했다. [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 1,340건과 강제 종료 66곳의 결과를 구분했다.
- **복원 방법**　기존 작업 트리와 연구 DB를 보존한다. 직전 07-2 파일 이력이 확보된 경우 이번 변경과 해당 시험만 함께 복원하고 일반·연구 빌드를 각각 다시 만든다. 새 증거를 갖추지 못한 이전 연구용 실행·공유 DB의 복구는 거부한다. 원본을 변경하거나 옛 승인을 가져오지 않고 별도 새 시험 DB를 사용한다. `ebce9d8`으로 작업 트리를 통째로 초기화하면 앞선 미커밋 변경도 잃게 된다.

### 2026-12-31 · 07-2 실행 인스턴스·정산·확정 권한 및 복구 보호 (BUG-101~108)

- `src/qualification/memory.ts`, `billing.ts`, `protocol.ts`, `trial.ts`에서 네 합성 경로의 생성·송신·종료 함수와 계량 관측자를 같은 실행에 묶고 최종 진입 전 재확인한다. 실제 합성 송신과 종료를 거친 요청의 영수증을 즉시·최종 관측과 대조한다. 실행·정리·저장 오류 및 App Server·Agent SDK의 위험 사건을 구분한다.
- `src/qualification/journal.ts`에서 성공 확정을 일회용 권한과 해당 실행의 필수 검사로 한정한다. 발급 격리 표식, 복구 세대·소유권, 성공·실패 결과와 비식별 6종 판정의 원자적 저장 및 복구 검사를 추가했다. 발급 후 미확정 동결도 표시한다. `transfer.ts`에서 공유 기록 확정 직전 만료·시각 역전·철회를 재검사하고 최초 원인과 저장·정리 결과를 분리한다.
- `scripts/research-build.mjs`와 `tests/restart07.mjs`, `tests/restart07-child.mjs`에서 연구 빌드 입력·출력을 대조하고 제한된 자식에서 검증한 코드만 실행한다. 부모는 연구 코드를 로드하지 않는다. 재시작 후 신규 승인 직전까지 대역을 직접 계측한다.
- `tests/`에 `binding07.test.ts`, `atomic07.test.ts`, `final-share07.test.ts`를 추가했다. `boundaries07`, `journal07`, `ledger-hardening07`, `policy07`, `research07`, `restart07`, `trial07`, `withdraw07`의 기존 시험을 보완했다. [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 수정 전 재현 및 1,197건·강제 종료 55곳의 결과를 기록했다. 일반 앱 저장 형식과 실연동 잠금은 유지했다.
- **복원 방법**　연구 시험을 종료하고 현재 변경과 기존 연구 DB를 별도 보존한다. 직전 07-2 파일 이력이 확보된 경우에만 이번 변경 부분과 대응 시험을 함께 되돌리고 일치하는 연구 빌드를 다시 만든다. `ebce9d8`으로 작업 트리 전체를 초기화하면 기존 07-2 수정도 잃게 된다. 구형 연구 원장은 증거가 부족하면 복구를 거부한다. 기존 원장과 승인을 재사용하거나 덮어쓰지 않고 독립된 새 시험 DB에서 다시 검증한다.

### 2026-12-31 · 07-2 독립 인수 검토 BUG-093~100

- `src/qualification/billing.ts`·`trial.ts`·`memory.ts`에 조회 단계별 독립 대조표·관측 번호·실행 후 시각 검증을 연결했다. 확정 보류 중 관측된 차감 위반도 별도로 남긴다.
- `src/providers/mock-policy.ts`의 결속 타입과 `src/qualification/policy.ts`·`protocol.ts`에서 네 합성 규격 및 실행별 사건 검사를 분리했다. SIWC는 실행에서 제외한다.
- `src/qualification/journal.ts`에 승인 선발급·변경 금지 이력·경로별 최고 번호·동결 검사·생성 및 제출 잠금과 PASS 직전 재판정을 적용했다. `transfer.ts`에 별도 합성 DB의 공유 철회·시각 역전·재시작 동결을 추가했다. 일반 앱 DB와 설치 후보는 그대로다.
- `tests/trial07.test.ts`·`research07.test.ts`의 대역을 새 계약에 맞추고 `boundaries07.test.ts`·`ledger-hardening07.test.ts`·`withdraw07.test.ts`·`restart07.test.ts`를 추가했다. `tests/restart07.mjs`에서 `restart07-child.mjs`를 분리하고 실제 COMMIT 경계와 쓰기 불가·공유 철회 복구를 추가했다. [검증 수치](PROGRESS.md)와 [이슈별 결과](ISSUES.md)를 기록했다.
- **되돌리기**　직전 07-2 작업 사본을 별도 보존한 뒤 위 파일의 이번 변경만 함께 되돌린다. `ebce9d8`의 일반 앱 소스는 유지한다. 연구 산출물은 해당 소스로 다시 빌드한다. 발급 근거가 없는 구형 연구 원장이나 다른 시험 사본에서 승인을 승계하지 않는다. 기존 DB를 보존하고 독립된 빈 합성 DB에서 새 시험을 시작한다.

### 2026-12-31 · 07-2 경로별 증거와 무전송 연구 빌드

- `src/qualification/routes.ts`·`research.ts`·`transfer.ts` 추가. Codex CLI, 기존 App Server, SIWC, Claude Code CLI, Agent SDK의 문서 근거와 자격을 분리했다. SIWC에 대역 실행 경로를 주지 않는다. 각 방향의 송신·수신·사용자 승인과 유효기간은 독립 판정한다.
- `src/providers/mock-policy.ts`의 결속 타입과 `src/qualification/policy.ts`·`memory.ts`·`trial.ts`·`diagnose.ts`를 보완했다. 제공자·경로·검토 버전과 시도에 합성 근거를 고정하고 실행 전후의 소진·기존 크레딧·자동 구매·대체 인증 위험을 검사한다. 실제 자격은 BLOCKED로 유지한다.
- `src/qualification/journal.ts`와 `tests/restart07.mjs` 추가. 합성 연구 원장에서 사전 확인·예약·종료를 구분하고 저장 실패·종료 미확정 뒤 모든 경로를 동결한다. 앱 SQLite 스키마와 기존 복구 기록을 변경하지 않았다.
- `package.json`·`.gitignore`와 신규 `scripts/research-build.mjs`에 별도 연구 빌드와 검사 명령을 추가했다. `research-dist/`는 로컬 생성물로 제외한다. 의존성 추가, 설치 후보 재생성 및 실연동 경로 개방은 없다.
- `tests/research07.test.ts`·`tests/transfer07.test.ts`·`tests/journal07.test.ts`에 48건을 추가했다. [진행 대장](PROGRESS.md)에 검증 범위와 잔여 조건, [이슈](ISSUES.md)에 BUG-089~092 및 공급사별 확인 대상을 기록했다.
- 재현은 `npm run check:research`와 `npm run test:research-recovery`로 한다. 일반 빌드는 `npm run build`와 `npm run check:live`로 별도 검사한다. Node 의존성은 기존 로컬 설치를 쓰고 외부 통신은 차단한다.
- 복원 시 사용자 변경과 새 시험 기록을 우선 보존한다. 기준선 `ebce9d8`과 비교해 이번 수정 부분만 되돌리고 신규 연구 파일은 분리 보관한다. 일반 빌드를 다시 검증한다. 기존 DB·설치 후보·VM·인증 자료나 미추적 원본은 복원 대상에서 제외한다.

### 2026-12-31 · 08-1 무전송 개발 기준선 정리

- `PROGRESS.md`와 `ISSUES.md`의 설치 검증표 링크 6곳을 06단계 인수 기준에 연결하고 `README.md`의 예제 기록 링크를 참조 검사 소스로 바꿨다. 로컬 파일의 이름과 기존 결과는 남겼다.
- `reference/OpenAI.md`의 줄 끝 공백 14쌍을 Markdown 줄바꿈 기호로 바꿨다. Git 검사에서 찾은 `reference/GapAudit.md`의 중복 CR 140곳을 정리했다. 본문과 143개 줄의 순서는 유지했다. `tests/restart.e2e.mjs`에서 T04-C 기본 4곳과 전체 36곳의 관계를 출력한다. 시험 조건과 판정은 유지했다.
- 구현·시험과 문서·참조 자료를 두 묶음으로 선별했다. 두 묶음을 함께 적용한 사본에서 전체 시험과 복구를 확인했다. 이전 상태를 비교할 때는 별도 작업 사본에서 문서 변경과 구현 변경을 역순으로 검토한다. 원본 개정안, 기존 실행 자료, 새 형식 DB를 덮어쓰지 않는다.

### 2026-12-31 · 08-1 복구 계측과 통합 보완 BUG-078~088

[이슈와 우선순위](ISSUES.md) 및 [재현·검증 기록](PROGRESS.md)을 갱신했다. 이번 작업은 소스 13개, 시험 15개, 문서 4개에 한정했다. 종전 미커밋 변경·기존 시험 기록·설치 후보를 보존했다.

- `src/preload/index.cts`, `src/renderer/{app.tsx,presentation.ts}`에서 연속 클릭과 키 반복을 차단하고 예약 포함 시도·실행 확인 수를 분리했다.
- `src/providers/{mock-process,stream}.ts`에서 잘못된 응답 직후의 공통 위험과 취소 뒤의 종료 미확정을 독립적으로 처리한다.
- `src/core/{collaboration,room,room-state}.ts`, `src/main/session.ts`, `src/storage/{ledger,sqlite}.ts`에서 공통 철회 사유의 별도 보존과 재반영, 실행 고정·진입·확정 대조, 재승인 대기 표본 및 정지 시점 검사를 추가했다. 실행 직전에도 양쪽 상태를 확인한다.
- `src/main/tools.ts`, `src/tools/files.ts`에서 원본 확인 후 사본을 생성하기 직전에 권한과 기한을 다시 확인한다.
- `tests/{clocks08,dispatch08,fence08,interlock08,ipc,storage,store04,store08,timeline08,tools05,wait08}.test.ts`에서 시도 증거를 반영하고 오류를 주입했다. `tests/wait08.test.ts`는 새 파일이다. `tests/{flows.e2e,restart.e2e,restart,restore06}.mjs`에 배율별 입력·이력, 복구 전 구간 직접 계측, 강제 종료 6곳과 파일 DB 잠금 검사를 반영했다.
- `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에 실행 수 해석과 미반영 철회 기록의 보호 방법을 남겼다. 의존성과 빌드 설정은 변경하지 않았다.

**복원 방법**　앱을 종료한 뒤 원본 DB와 동반 파일을 함께 보존한다. v4의 새 실행 증거·대기 표본과 DB 옆 `.risk-hold`를 삭제하거나 이전 DB만 덮어쓰지 않는다. 별도 작업 사본에서 이번 변경 구간만 되돌리고 앞선 사용자 편집은 유지한다. 이전 빌드 검증에는 이전 형식의 별도 합성 DB를 사용한다. 새 원장을 이전 빌드에서 실행하거나 과거 승인을 재사용하지 않는다. 현재 빌드로 복구할 때는 잠금 해제 후 철회 반영과 미확정 동결을 확인하고 형 검사·전체 시험·빌드·재기동 시험을 다시 수행한다.

### 2026-12-31 · 08-1 독립 인수 후속 보완 11건

[BUG-067~077](ISSUES.md)과 [수정 전후 검증](PROGRESS.md)을 반영했다. 이번 편집 범위는 소스 13개, 시험 11개, 문서 4개다. 기존 미커밋 변경과 과거 시험 기록을 유지했다.

- `src/preload/index.cts`, `src/renderer/{app,ManualPanels,Panels}.tsx`에서 같은 세션의 재개·재시도, 인계 재개와 답변 반입을 해당 작업의 직접 입력에 연결했다. 실제 시도 없는 상태의 식별자를 숨겼다.
- `src/providers/mock-process.ts`에서 취소 확인, 후발 공통 위험과 미확정 종료를 분리했다. 최초 오류와 후발 철회를 함께 보존한다.
- `src/storage/sqlite.ts`에서 v4의 실행 원장과 시도별 표식을 대조한다. 양쪽 프로젝트의 동결과 요약 원장을 검증한다. 기존 실행 원장의 이관과 미결 실행의 동결은 한 트랜잭션으로 처리한다.
- `src/core/{collaboration,room-state,room}.ts`, `src/main/session.ts`, `src/storage/ledger.ts`에서 자격 판정·응답·최종 결과의 공통 시계와 승인 누적 시간을 검사한다. 새 승인 형식은 최초 단조 시각과 정지·복구·재승인 시점의 누적 표본을 요구한다.
- `src/main/tools.ts`, `src/storage/copies.ts`에서 사본 미리보기 이후 관측한 시각을 대조한다. 소비·의도와 쓰기 시작은 먼저 커밋하고, 최종 검증과 로컬 배타 생성 동안에만 별도 쓰기 잠금을 유지한다. 결과 기록은 파일 내용 대조 후 별도로 남긴다.
- `tests/{clocks08,dispatch08}.test.ts`를 추가했다. `tests/{ipc,interlock08,tools05,evidence08}.test.ts`, `tests/{flows,handoff,restart}.e2e.mjs`, `tests/{copies05,restart}.mjs`에 오류 주입, 구형 자료와 현행 표본 누락 구분, Windows 경쟁 쓰기, 강제 종료 4곳과 복구 구간 직접 계측을 추가했다. 시험용 Chromium 캐시는 프로세스마다 분리하고 SQLite는 유지한다.
- `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에서 재개 방식·보완 내역·검증 근거와 남은 인수 조건을 갱신했다.

**되돌리기**　앱을 종료하고 현재 DB와 관련 파일·사본을 별도 보존한다. 이번 변경 전 작업 사본을 기준으로 위 파일의 해당 변경만 선별해 되돌린다. 변경 전부터 미커밋인 파일이 있어 저장소 전체를 초기화하지 않는다. 구형 앱이 새 시간 필드나 실행 표식을 이해하지 못하므로 변경 전 DB의 별도 사본으로만 확인한다. 현행 DB의 원장·동결을 삭제하거나 미확정 작업을 재실행하지 않는다. 형 검사·무전송 시험·일반 빌드 잠금과 복구 시험을 다시 확인한다. 기존 설치 후보와 VM은 변경하지 않았다.

### 2026-12-31 · 08-1 독립 인수 후속 보완 8건

[BUG-059~066](ISSUES.md)과 [회귀 기록](PROGRESS.md)에 해당하는 변경 범위는 소스 14개, 시험 11개, 문서 4개다. 기존 미커밋 작업을 유지하고 시험 파일 3개를 추가했다.

- `src/preload/index.cts`, `src/renderer/app.tsx`, `src/renderer/ManualPanels.tsx`에서 기본 설정의 최초 지시를 포함한 신뢰 입력과 수동 인계의 개별 확인을 검증한다.
- `src/providers/{stream,room-mock,mock-process}.ts`, `src/main/session.ts`에서 응답 본문과 제어 사건을 구분하고 최초 오류 보존, 정리 중 확인한 위험의 전파, 응답 저장 장애와 확정 시각 이상을 처리한다.
- `src/core/{room,room-state,collaboration}.ts`, `src/storage/{sqlite,ledger}.ts`에서 실행 시작과 종료의 기록, 공통 철회 대상과 보조 명세, 최초 승인부터 누적한 시간, 제공자별 상태와 실패 단계를 대조한다. v4에서 첫 실행·중단 시 필요한 표와 색인을 해당 트랜잭션에서 만든다.
- `src/main/tools.ts`, `src/storage/copies.ts`에서 사본을 쓰기 직전 전체 동결과 원장·시각·대상을 재검증한다.
- 신규 `tests/{interlock08,group08,timeline08}.test.ts`에서 복합 오류·철회 명세·누적 시간과 표시를 다룬다. `tests/{ipc,evidence08,tools05}.test.ts`에서 입력·최초 승인 시각·사본 검증을 강화했다.
- `tests/{collaboration,flows,handoff,restart}.e2e.mjs`, `tests/restart.mjs`에서 화면 조작과 26개 강제 종료 지점을 검증한다. 기존 중단 처리 중 종료 시험은 이미 확정한 답을 유지하면서 종료를 확인하지 못한 시도를 동결하도록 강화했다.
- `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에 사용 절차·수정 전후·시험 결과·복구 경계를 기록했다. 의존성, 일반 빌드 설정, 설치 후보, VM과 보안 설정은 변경하지 않았다.

**되돌리기**　앱을 닫고 원본 DB와 백업을 보존한다. `run_fence`, `stop_manifest`, 중단·정리 원장 및 새 시각 증거를 해석하지 못하는 이전 빌드로 해당 DB를 열지 않는다. 미확정 실행과 사본을 먼저 대조하고 호환성은 별도 시험용 사본에서만 확인한다. 이번 편집분만 작업 전 사본과 비교해 소스·시험·문서를 함께 복원한다. 미커밋 사용자 변경이나 원장 행을 삭제하지 않는다.

### 2026-12-31 · 08-1 최종 인수 후속 보완 8건

[BUG-051~058](ISSUES.md)의 합성 재현과 [회귀 결과](PROGRESS.md)를 반영했다. 기존 미커밋 작업 위에서 소스 18개, 시험 18개, 문서 4개를 다뤘다. 이번에 새로 만든 파일은 `tests/closure08.test.ts`와 `tests/consent.e2e.mjs`다.

- `src/preload/index.cts`, `src/renderer/{app,Review,ManualPanels,Settings,ToolsPanel}.tsx`에서 역할·승인·권한 변경과 현재 입력을 연결하고, 종료 미확정 시 실행과 도구 접근을 제한한다. 정상 자동 진행에 추가 승인을 넣지 않았다.
- `src/main/session.ts`, `src/core/room.ts`, `src/storage/sqlite.ts`에서 자격 철회와 시각 역전을 두 프로젝트에 일괄 처리한다. 기존 v4 DB에서 최초 필요 시 종료 미확정 보조 원장을 만들고 직전 사건과 최초 위험을 확인한다.
- `src/main/tools.ts`, `src/storage/copies.ts`에서 승인 소비·시각·대상과 작업 소유권을 파일 쓰기 직전에 재확인한다. `src/core/{room-state,collaboration}.ts`, `src/storage/ledger.ts`에서 병렬 실행·승인 기한·응답 시각과 공급자별 표시 상태를 대조한다.
- `src/providers/{failure,mock-process,room-mock,stream}.ts`에서 합성 사건의 예약·공급자·순서를 확인하고 최초 오류, 한도 경고와 소진, 초과 비용 가능성을 구분한다. 오류를 복사할 때도 정해진 분류만 보존한다.
- `tests/{closure08,collaboration,compound08,evidence08,fence08,ipc,recovery,resume08,signals08,store08,tools05}.test.ts`에 대역·SQLite 경계 검증을 추가하고 기존 대역 입력과 중단 기대값을 새 계약에 맞췄다. `tests/{collaboration,consent,flows,handoff,restart,tools05}.e2e.mjs`, `tests/restart.mjs`에서 Windows 승인·재시작 경로를 검증한다.
- `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에 사용법·실패 재현·회귀 결과·재개 조건을 기록했다. 이전 BUG-013~016, 기존 설치 후보·VM·호스트 보안 설정과 빌드 의존성은 그대로 두었다.

**되돌리기**　앱을 닫고 DB와 백업을 보존한다. 미반영 중단·종료 미확정 원장이나 시각 증거가 있는 DB는 해당 계약을 모르는 이전 빌드에 직접 열지 않는다. 원장과 파일을 먼저 대조하고 미확정 항목이 없는 별도 검증용 사본에서만 호환성을 확인한다. 코드·시험·문서는 이번 편집분만 변경 전 작업 사본과 대조해 함께 복원한다. 기존 미커밋 작업과 원장 행은 삭제하지 않는다.

### 2026-12-31 · 08-1 추가 인수 보완 8건

[BUG-043~050](ISSUES.md)과 [수정 전후 대조](PROGRESS.md)를 반영했다. 변경 범위는 기존 미커밋 작업 위의 소스 12개, 시험 10개, 문서 4개다.

- `src/core/room.ts`, `src/preload/index.cts`, `src/renderer/app.tsx`에서 재승인 필요 여부와 내부 확인값을 분리했다. 현재 재개·재시도 버튼의 신뢰된 입력 처리 중 해당 작업·시도 한 건만 허용한다. 최초 지시 후 정상 흐름은 그대로다.
- `src/main/session.ts`, `src/storage/sqlite.ts`에서 복구 전 시계 역전을 검사하고 미결 프로젝트의 철회 의도를 함께 저장한다. 본 기록도 일괄 갱신한다. 저장 장애 후 실행은 잠그고 후속 철회만 처리한다. 행 변경 건수와 트랜잭션 마지막 대조를 추가했다.
- `src/core/{collaboration,room-state}.ts`, `src/storage/ledger.ts`에서 기한 안의 최초 실행 증거, 최신 확정 시도, 재구성 가능한 공동조율 문구와 등록된 중단 사유를 확인한다.
- `src/providers/{stream,mock-process,room-mock}.ts`에서 오류 전용 사건에 예약 번호를 대조한다. `src/main/tools.ts`에서 사본 쓰기 전 반환 시각 누락을 거절한다.
- `tests/{atomic08,fence08}.test.ts`를 추가했다. `tests/{ipc,compound08,signals08,evidence08,storage,tools05}.test.ts`의 합성 입력과 주입 시험을 보완했다. `tests/{restart,restart.e2e}.mjs`에서 사본 전이 시각을 그대로 반환하고 Electron 종료 지점 다섯 곳을 추가했다.
- `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에 사용법·재현·결과·인수 경계를 기록했다. 기존 실연동 기록과 설치 후보, 의존성, 빌드 설정, VM·호스트 보안은 변경하지 않았다.

**되돌리기**　앱을 닫고 현 작업 트리와 SQLite 본체·동반 파일을 보존한다. 이번 26개 파일의 변경분만 작업 전 로컬 이력과 대조한다. 이전 사용자 변경이 섞여 있으므로 저장소 전체를 되돌리지 않는다. 추가한 두 시험은 이번에 만든 파일임을 확인하고 제외한다. DB 스키마 버전은 v4를 유지했다. 미반영 중단 행과 과거 승인을 삭제하거나 실행 권한으로 복원하지 않는다. 이전 코드 확인은 분리된 합성 DB에서만 진행하고 형 검사·회귀·일반 빌드 잠금과 복구 시험을 다시 실행한다.

### 2026-12-31 · 08-1 최종 인수 검토 지적 6건과 추가 개선 4건

기존 07:10 기록 이후의 무전송 보완이다. [BUG-033~042](ISSUES.md)와 [전후 시험 기록](PROGRESS.md)에 대응한다.

- `src/core/{contracts,room,room-state,collaboration}.ts`에서 요청 버전별 역할 권한, 만료·재승인 사건, 최초 실행 구간, 중간 사건을 다시 계산하는 규칙을 추가했다.
- `src/main/{session,ipc,tools}.ts`에서 작업별 생명주기와 프로젝트별 철회 처리를 연결했다. 방향별 허용 시간은 시스템 시각과 단조 시계로 판정한다. 재개·재시도만 새 확인값을 받을 수 있으며 창의 확인값은 DB에 저장하지 않는다. 사본을 쓰기 직전에 승인과 시각을 다시 확인한다.
- `src/providers/{mock-process,room-mock,pair-policy,stream}.ts`에서 대역이 수신한 제어 사건을 종료 코드보다 먼저 확인한다. 최초 위험과 정리 결과를 구분하고 정상 종료 후 응답을 다시 대조한다.
- `src/storage/{sqlite,ledger,copies}.ts`에서 중단 의도 선기록, 저장 실패 후 복원, 이관·격리 ID 중복 처리, 병렬 실행 구간과 공동조율 사건의 교차검사, 사본 시간 순서를 적용했다. v4의 기존 데이터를 유지하며 첫 중단 때 보조 테이블 `stop_fences`를 추가한다. 중단을 본 원장에 반영할 때 같은 트랜잭션에서 해당 보조 행을 지운다.
- `src/renderer/{app,Panels}.tsx`에서 3열 4영역과 정상 경로를 유지하고 복구 후 범위 재승인, 이관 기록과 병렬 입증 상태를 표시한다.
- `tests/{resume08,compound08,evidence08}.test.ts`를 추가했다. `tests/{auto04,store04,store08,recovery,tools05}.test.ts`에서 재승인·복합 중단·증거 및 사본 검사를 강화했다. `tests/{restart,restart.e2e,restore06}.mjs`에서 저장 오류 직후 실제 프로세스 종료와 이전 승인 거부를 확인한다.
- `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에 사용법, 수정 전후 결과, 미확인 사항과 재개 조건을 기록했다. 종전 실연동 기록과 설치 후보, VM, 잠금 파일, 빌드 설정은 변경하지 않았다.

**되돌리기**　앱을 종료하고 현재 DB·백업과 미반영 중단 기록을 함께 보존한다. 이전 실행 파일에 새 DB를 연결하지 않는다. 별도 개발 사본에서 이번 변경만 선별해 되돌리고, 수정 전 합성 시험 DB를 사용해 형 검사·일반 빌드·회귀를 다시 수행한다. 이전부터 있던 미커밋 파일을 일괄 복원하거나 보조 원장을 임의로 삭제하지 않는다. 쓰기 결과가 불분명한 사본은 대조 전 다시 만들지 않는다.

### 2026-12-31 · 08-1 정밀 검토 10개 항목 반영

- `src/core/{contracts,room,collaboration,room-state}.ts`, `src/main/{ipc,session}.ts`에서 작업과 요청 버전별로 두 발신 방향의 동의·필드·기한을 고정한다. 재개·승인·재시도·결정 직전 양쪽 자격을 재판정한다. 승인 범위가 없는 구형 작업은 재개할 수 없다. 중단 의도와 최초 위험을 보존한다.
- `src/providers/{mock-process,room-mock,stream}.ts`에서 08-1 메모리 대역의 수신 중 위험을 양쪽에 즉시 알린다. 정리 실패·비정상 종료와 최초 위험을 구분한다. 두 대역이 실제 실행된 구간의 겹침만 기록한다.
- `src/storage/{ledger,sqlite,copies}.ts`, `src/core/tools.ts`, `src/main/tools.ts`에서 중복 요청의 최초 ID를 조회하고 SQLite v4의 중단·최종 판정·사본을 소유 작업과 대조한다. 새 사본은 승인 시점의 사건과 대상 경로의 해시를 사용한다.
- `src/renderer/{app,Panels,Review}.tsx`, `src/renderer/style.css`에 양방향 승인, 기한, 요청문의 로컬 저장, 중복 접수, 구형 재개 제한, 동시 실행 증거와 검산 결과를 표시한다. 기존 30/34/36 배치를 유지한다.
- 새 시험은 `tests/{safeguards08,signals08}.test.ts`, 공용 합성 승인 입력은 `tests/sharing-fixture.ts`에 있다. 기존 `tests/{auto04,autonomy08,collaboration,ipc,mock03,recovery,session,session-manual,storage,store04,store08,tools05}.test.ts`, `tests/{collaboration,flows,restart}.e2e.mjs`, `tests/{copies05,restart,restore06}.mjs`의 합성 입력과 검증을 갱신했다. `README.md`, `PROGRESS.md`, `ISSUES.md`에 사용법과 검증 범위를 기록했다.
- **되돌리기**　앱을 닫고 현재 DB와 사본은 별도 보존한다. 이번 변경만 이전 작업 트리 사본과 파일별로 대조해 역적용하고 로컬 빌드와 회귀 시험을 다시 수행한다. 이전 앱에는 함께 보관한 변경 전 DB의 독립 사본만 사용한다. 신규 승인·중단 필드 삭제 또는 과거 승인 승계는 금지한다. 기존 미커밋 변경, 설치 후보, VM, 의존성과 보안 설정은 유지한다.

### 2026-12-31 · 08-1 모의 자동 협업

- `src/core/{room,room-state,collaboration}.ts`, `src/main/{session,ipc}.ts`, `src/providers/room-mock.ts`에서 작업 시작 전후 양쪽의 합성 자격과 역할·시도·공유 범위를 대조한다. 독립 실행, 승인된 발췌 전달, 반영과 재검토, 검산, 중단과 정리 확인을 연결했다. 자격 위험을 주입하는 세션 메서드는 IPC로 노출하지 않는다.
- `src/providers/{mock-policy,mock-protocol,mock-records,pair-policy}.ts`와 `src/qualification/{memory,policy,protocol,records}.ts`에서 07-2와 08-1의 순수 판정·메모리 대역을 공유한다. 예산과 공지의 항목은 구분하고 제공사별 사건 순서와 성공 종료를 함께 검사한다. `package.json`의 진단 읽기 범위와 `scripts/local-build.mjs`, `scripts/release/package.mjs`의 향후 빌드 허용 목록만 맞췄다. 의존성·잠금 파일·기존 설치 매체 변경은 없다.
- `src/storage/ledger.ts`에서 v4 스키마를 유지하고 신규 작업의 시도 순서, 공유 승인, 반영 근거, 중단 사유와 결과를 복원 시 검증한다. `src/renderer/{app.tsx,Panels.tsx,presentation.ts,style.css}`에서 전달 범위·동시 실행·양방향 근거·독립 검산과 자격 중단 상태를 표시한다.
- `tests/{autonomy08,pair-policy08,store08,offline07}.test.ts`, `tests/{collaboration,restart}.e2e.mjs` 및 README·진행 대장·이슈의 해당 항목을 추가하거나 보완했다. 기존 01~07 작업과 시험 이력을 보존했다.
- **되돌리기**　앱을 닫고 새 형식의 작업 DB와 변경분을 먼저 별도 보존한다. 08-1 이전 작업 사본을 기준으로 위 파일의 이번 수정만 분리해 07-2의 독립 구현·기존 빌드 목록을 함께 복원한다. 이전 코드로 확인할 때는 08-1 이전 DB의 사본이나 새 임시 DB를 사용한다. 새 기록에서 자동 표식·근거만 지워 과거 기록으로 바꾸지 않는다. 일반 빌드와 잠금·복구 시험을 다시 진행한다. VM이나 계정 변경은 필요 없다.

### 2026-12-31 · 07-2 구독 자격과 무전송 단독 대역

- `src/qualification/`에 합성 자격·승인 판정, 공급사별 사건 계약, 메모리 대역, 중단·정리·검산과 청구 대조, 조회 없는 진단을 추가했다. 기존 일반 빌드의 진입점·허용 목록·실연동 잠금과 BUG-013~016 처리기를 유지했다.
- `package.json`에 `check:qualification`을 추가했다. `tests/offline07.test.ts`, `policy07.test.ts`, `protocol07.test.ts`, `trial07.test.ts`에서 합성 관측, 미채택 경로 거절 및 일반 앱과의 분리를 검증했다. README·진행 대장·이슈에 사용법과 한계를 기록했다. 의존성·DB·설치 후보 변경은 없다.
- 복구할 때는 이번에 추가한 연구 폴더와 네 시험 파일만 별도 보관하고 npm 진단 항목과 그 앞의 구분 쉼표, 관련 안내만 되돌린다. 기존 미커밋 파일 전체를 덮어쓰지 않는다. 시험 이력은 남기고 일반 빌드·시험·잠금 진단을 다시 확인한다. VM·계정·프로필 조작이나 DB 이관은 필요 없다.

### 2026-12-30 · 06 Clean01의 복구 지점 생성 및 가상 디스크 부팅

- 23:52 KST에 사용자가 확인한 Clean01의 오프라인 선택지 부재와 설치 시험 재개 조건을 진행 대장·이슈·검증표에 반영했다. 이번 확인에서는 VM이나 앱 설정을 변경하지 않았다. 기록을 되돌릴 때는 23:52 추가분만 구분한다.

- 23:48 KST에 사용자 확인으로 Windows 초기 설정의 네트워크 화면 도달을 기록했다. 장치 상태만 조회했다. 이 확인 기록만 되돌리려면 진행 대장·이슈·검증표의 23:48 내용과 이 항목만 구분한다. 부팅 복구 기록과 VM 상태를 유지한다.

- `AI-Collab-T06-010-Clean01`을 일시정지하고 `T06-Clean01-BeforeDiskBoot-20261230` 스냅샷을 만들어 검증했다. 새 변경분은 `artifacts/t06-offline/AI-Collab-T06-010-Clean01/Snapshots/`의 차등 디스크에 기록한다. 이 폴더에는 메모리와 펌웨어 상태도 있으므로 외부로 공유하지 않는다. 스냅샷은 원본 VDI에 의존한다.
- Clean01의 SATA 1만 비우고 디스크 단독 부팅으로 변경했다. 기존 ISO 파일, SATA 2 시험 DVD, 기존 세 VM, 호스트 보안·네트워크 설정, 앱 소스·설치본은 변경하지 않았다. 관찰 결과는 진행 대장·이슈·로컬 검증표에 기록했다.
- 매체 설정만 되돌릴 때는 허용 범위를 확인하고 Clean01이 정상 종료된 후 SATA 1에 기존 Windows ISO를 다시 읽기 전용으로 연결하고 두 번째 부팅 장치를 DVD로 지정한다. 전체 상태를 되돌릴 때는 먼저 이후 변경을 별도로 보존하고 승인 후 VirtualBox에서 해당 스냅샷을 복원한다. 검은 화면 당시의 실행 상태로 돌아가므로 복원을 자동 실행하지 않는다. 기본 VDI와 차등 VDI를 개별 삭제·이동하지 않는다.

### 2026-12-30 · 06 저장 상태 재개 후 약 3시간 경과 관측

- 사용자가 확인한 검은 화면과 Clean01의 디스크·가상 CPU·화면 갱신 관측을 `PROGRESS.md`, `ISSUES.md`, `release/VALIDATION.md`에 기록했다. 23:16~23:17의 관측은 읽기 전용이다. 이 기록만 되돌릴 때는 20시의 설치 경과와 저장 상태 재개 기록을 유지한다.

### 2026-12-30 · 06 Clean01 검은 화면 진단 및 저장 상태 재개

- Windows 설치 자동 재시작 후의 검은 화면을 11:38의 DVD 부팅과 구분해 `PROGRESS.md`, `ISSUES.md`, `release/VALIDATION.md`에 기록했다. 정체 확인 후 Clean01만 일시정지·재개하고, 상태를 저장한 뒤 사용자 선택에 따라 같은 VM의 저장 상태를 재개했다.
- 새 VM이나 복구 사본을 만들지 않았다. 기존 세 VM, 설치 DVD 연결, 보안 설정, 앱·설치 후보는 변경하지 않았다. 검토 기록만 되돌릴 때는 이번 20시 이후 항목만 구분한다. 재개한 실행 상태는 이전 시점의 별도 백업이 아니다. 설치 진행분을 보존하려면 강제 종료하지 않는다.

### 2026-12-30 · 06 신규 격리 VM Clean01 생성 및 Windows 설치 매체 부팅

- `artifacts/t06-offline/AI-Collab-T06-010-Clean01/`에 독립 구성·96GiB 동적 VDI·UEFI 저장소를 새로 만들고 VirtualBox에 등록했다. 기존 두 ISO는 읽기 전용으로 연결했다. 펌웨어 정체와 DVD 입력 시간 초과를 분리해 기록했다. 최종 구성은 4 vCPU·8GiB, 보안 부팅·TPM 2.0이며 NIC·공유 수단을 차단했다.
- `PROGRESS.md`, `ISSUES.md`, `release/VALIDATION.md`에 확인 범위와 재개 지점을 남겼다. 앱 소스와 설치 후보는 그대로이며 VM 구성·디스크·펌웨어는 Git에서 제외했다.
- 현재 작업을 보관할 때는 새 VM의 설치 진행을 확인하고 정상 종료 또는 VirtualBox의 상태 저장을 사용한다. 등록 해제가 필요한 경우 별도 승인 후 전원이 꺼진 Clean01의 등록만 해제하고 파일은 보존한다. 기존 세 VM의 저장 상태와 두 ISO는 변경하지 않는다.

### 2026-12-30 · 06 별도 환경 확보 통보 이후 시험 대상 확인

- 09:17 KST에 사용자가 지정한 시험 환경 유형을 신규 VirtualBox VM으로 좁혔다. 진행 대장과 이슈에 등록 목록·가상 디스크 대조 결과를 추가했다. VM 등록·기동·디스크 변경은 없었다. 이 점검만 되돌릴 때는 해당 시각의 추가 기록만 분리한다.

- `PROGRESS.md`, `ISSUES.md`, `release/VALIDATION.md`에 대상 식별 상태와 호스트 매체 재검증 결과를 기록했다. 기존 VM·설치본·시험 ISO·앱 소스를 변경하지 않았다. 되돌릴 때는 이번 08:51 이후 기록만 구분하고 이전 기록은 유지한다.

### 2026-12-30 · 06 초기 설정 완료 환경의 확보 조건과 인수 확인

- `PROGRESS.md`와 `ISSUES.md`에 추가 VM 탐색 범위와 사전 구성 이미지의 적용 조건을 기록했다. `release/VALIDATION.md`에 시험 전용 PC·VM 준비 요청문, 매체 확인, 시도 횟수 계측, 복구용 사본 준비 조건을 추가했다. 요청문은 로컬 문서에만 작성했다.
- 세 VM과 호스트의 설정, 기존 0.1.0 설치 후보 및 시험 ISO를 변경하지 않았다. 되돌릴 때는 이번 검토에 해당하는 문단과 이슈 행만 구분해 제거하고 이전 시험 기록을 보존한다.

### 2026-12-30 · 06 Windows 11 개인용 오프라인 초기 설정 조건 대조

- `PROGRESS.md`에 Microsoft 요구 사항 및 배포 문서 근거를, `ISSUES.md`와 `release/VALIDATION.md`에 Home·개인용 Pro의 설치 시험 보류 사유와 재개 조건을 남겼다. 원본과 두 사본은 모두 저장 상태를 유지했다. 앱·설치본·VM·설정 변경이 없어 실행 환경 복구가 필요 없다.
- 기록을 되돌릴 경우 이번 검토 문단과 이슈 현황 행만 이전 내용으로 복구하고 08:06까지의 보존·부팅 기록은 유지한다.

### 2026-12-30 · 06 두 번째 독립 사본 새 부팅과 오프라인 중단 지점

- 첫 복구 사본을 상태 저장하고 `artifacts/t06-offline/AI-Collab-T06-010-Recovery02/`에 전체 사본을 만들었다. 두 번째 사본에서만 복제된 저장 상태를 해제하고 부팅해 입력 반응 회복을 확인했다. 오프라인 선택지가 보이지 않는 네트워크 초기 설정 화면에서 다시 저장했다.
- `PROGRESS.md`, `ISSUES.md`, `release/VALIDATION.md`에 시점별 근거와 남은 설치 시험을 기록했다. 앱 소스·설치 후보·두 ISO·호스트 보안 설정은 변경하지 않았다. VM과 저장 상태는 로컬에만 보존한다.
- 복귀가 필요하면 사용자 허용 범위와 격리를 재확인하고 해당 VM 한 대의 저장 상태만 재개한다. 원본과 첫 사본은 새 부팅 전 상태를 각각 보유한다. 두 번째 사본을 기존 디스크에 덮어쓰거나 저장 상태를 삭제하지 않는다. 문서 복구 시 이번 시점의 추가 기록과 현황 행만 구분한다.

### 2026-12-30 · 06 Windows 설치 중단 의심 구간의 원본 보존과 독립 사본

- 사용자 승인에 따라 `AI-Collab-T06-010`을 상태 저장하고, `artifacts/t06-offline/AI-Collab-T06-010-Recovery01/`에 전체 사본을 등록해 이 사본에서만 설치를 재개했다. 두 VM의 가상 디스크·펌웨어·상태 파일은 분리하고 두 ISO만 읽기 전용으로 공유했다. 상태 파일과 디스크는 Git·외부 공유 대상에서 제외한다.
- 복귀가 필요한 경우 현재 VM의 설치 진행과 사용자 의사를 확인한 뒤 사본을 정상 종료하거나 별도로 상태 저장한다. 두 VM을 동시에 시작하지 않는다. 원본을 다시 사용할 때는 VirtualBox에서 원본의 저장 상태를 재개한다. 사본의 변경은 원본에 반영하지 않으며 어느 디스크도 덮어쓰지 않는다.
- 사본에서만 일시정지 후 재개 두 차례와 상태 저장 후 재개 한 차례를 수행했다. 네트워크 설정 화면에서 응답이 돌아오지 않고 CPU 사용이 지속돼 05:43 사본을 일시정지했다. 일시정지한 사본은 전원이 유지되므로 원본을 동시에 실행하지 않는다. 다시 진행할 때는 현 상태부터 확인한다.
- `PROGRESS.md`, `ISSUES.md`, `release/VALIDATION.md`에 이번 시험 범위와 관찰을 기록했다. 기존 코드와 설치 후보는 변경하지 않았다.

### 2026-12-29~30 · 06 기존 VM에 Windows 설치 매체 연결 및 가상 디스크 설치 시작

- 기존 `AI-Collab-T06-010` VM의 빈 SATA 1 광학 드라이브에 사용자가 제공한 Windows 11 한국어 x64 ISO를 읽기 전용으로 연결했다. SATA 0 시험 디스크와 SATA 2의 앱 시험 DVD 연결을 유지했다. 호스트에서 Windows 설치 프로그램이나 AI 협업실 설치 후보를 실행하지 않았다.
- 사용자가 VM의 96GiB 가상 디스크에서 Windows 설치를 시작했다. 첫 자동 재시작 후 Windows 부팅 관리자 로드와 격리 상태를 확인했다. 이 작업으로 가상 디스크와 VM 상태가 변경됐다. ISO 연결을 해제하더라도 디스크의 설치 내용은 그대로 남는다.
- `PROGRESS.md`, `ISSUES.md`, `release/VALIDATION.md`에 매체 확인, VM 부팅과 게스트 시험 범위를 분리해 기록했다. 가상 머신 구성·로그는 로컬에만 둔다. 앱 코드·빌드 및 두 ISO는 수정하지 않았다.
- 연결을 되돌리려면 게스트 설치 작업이 끝나고 VM이 정상 종료된 상태에서 해당 VM의 SATA 1만 빈 광학 드라이브로 바꾼다. 설치 중 전원을 끄거나 가상 디스크를 초기화하지 않는다. 내려받은 원본 ISO 및 앱 시험 매체와 기록은 보존한다.

### 2026-12-29 · 06 오프라인 설치 시험용 VM과 매체

- 사용자 승인으로 Windows 11 Home 호스트에 Oracle VirtualBox 7.2.24 본체와 필수 드라이버를 설치했다. [Oracle이 공개한 SHA-256](https://download.virtualbox.org/virtualbox/7.2.24/SHA256SUMS)과 서명 유효성을 확인했다. 설치 파일은 `artifacts/t06-offline/VirtualBox-7.2.24-175303-Win.exe`다. 호스트 재부팅과 Windows 보안 설정 변경은 없었다.
- `artifacts/t06-offline/AI-Collab-T06-010/`에 VM을 등록하고 `AI-Collab-0.1.0-T06-data.iso`를 읽기 전용 DVD로 연결했다. 매체에는 기존 0.1.0 설치 후보, 해시·안내 자료, 검사 도구 및 합성 DB 3종만 담았다. VM과 매체 및 로컬 확인용 사본은 Git 제외 대상이다.
- `scripts/release/guest06.ps1`은 매체 사본에서 후보·설치 목록·제거 전후 DB 세트를 읽기 전용으로 대조한다. `release/VALIDATION.md`, `PROGRESS.md`, `ISSUES.md`에 기동 경로별 결과와 미실행 범위를 기록했다. 앱·의존성·기존 설치 EXE는 그대로다.
- 전역 저장 실패 후 유휴 서비스만 종료하고 같은 VM을 다시 등록했다. 비어 있던 VirtualBox의 마지막 선택값에 시험 VM을 지정했다. 새 프로세스에서도 저장과 기동을 확인했다.
- 되돌릴 때는 검사 기록을 먼저 보존한다. 전원이 꺼진 해당 VM에서 시험 DVD를 분리하고 VirtualBox 관리자에서 해당 VM만 등록 해제한다. 가상 디스크와 합성 자료는 보존한다. 마지막 선택값이 아직 시험 VM을 가리킬 때만 이 선택을 해제한다. 다른 VM의 사용 여부를 확인한 뒤 필요한 경우에만 별도 승인으로 Windows 설치된 앱에서 Oracle VirtualBox를 제거한다. 코드와 문서는 이번 검사 도구와 관련 기록만 되돌린다.

### 2026-12-29 · 06 설치 환경 재점검

- `PROGRESS.md`, `ISSUES.md`, `release/VALIDATION.md`에 0.1.0 후보의 전달 전 해시 일치와 별도 환경 미확보에 따른 T06-B 및 설치 환경 T06-C 미실행을 기록했다. 설치본·앱·의존성·사용자 자료 변경은 없다.
- 되돌릴 때는 이 항목과 이번 재점검 기록만 이전 상태로 돌린다. 검증표의 재점검 전 내용은 `build/ai06-bt3l8T/release/VALIDATION.md`에 남아 있다. 기존 개발 환경 시험 기록과 해시 목록은 유지한다.

### 2026-12-29 · v1.2 06 Windows x64 로컬 설치 후보

- `package.json`, `.gitignore`에 별도 사본 빌드·패키지 시험 명령을 추가하고 설치 산출물은 제외하되 `scripts/release/` 소스는 추적 대상으로 두었다. 패키지 설치를 추가하지 않았고 기존 잠금 파일을 보존했다.
- `scripts/release/{common,copy,runtime,package,compiler,dist,verify,guide,setup-test}.mjs`, `scripts/release/{Pack.cs,Setup.cs,setup.manifest}`에서 오프라인 Electron 원본 검사, 파일별 허용 목록, 통신·연구 모듈 배제, 내장 ZIP 검사와 일반 사용자용 확인식 설치·제거를 구현했다. Windows에 있던 Microsoft .NET Framework C# 컴파일러와 압축 라이브러리를 사용했다. 자동 설치·외부 게시·업데이트 기능은 없다.
- `src/main/index.ts`에서 설치본과 개발 앱의 저장 위치를 분리하고 설치본 시작 인수와 자동 연계 환경 설정을 차단했다. `src/storage/{sqlite,ledger}.ts`에서 기존 빈 파일 및 미등록 실행 속성이 포함된 현행 모의 기록을 거부한다. 스키마는 v4를 유지한다.
- `tests/{inventory06,packaged06,packaged06.e2e,restore06}.mjs`, `tests/setup06.cs`로 모의·인계·잠금, 동일 패키지 재시작, 손상·이관 실패, 중복 실행, 권한 거부, 설치 엔진과 보존을 시험했다. `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`와 로컬 `release/`의 안내·검증표·빌드 정보·목록·해시를 갱신했다.
- 복구가 필요하면 우선 앱을 종료해 현재 코드와 사용자 자료, 정상 백업 및 해당 설치 파일을 별도 보관한다. 06에서 추가한 소스·시험·스크립트와 기존 파일의 06 변경분만 05 종료 시점과 비교해 되돌린다. 기존 미커밋 변경과 BUG-013~016은 보존한다. 개발 앱에 설치본 DB를 덮어쓰지 않는다. 실제 설치한 경우 같은 후보의 확인 창에서 해당 버전만 제거한다. 예상과 다른 파일이 있으면 임의로 지우지 않고 [복구 조건](ISSUES.md)을 따른다.

### 2026-12-29 · v1.2 05 합성 파일과 개별 승인

- `src/core/{room,tools}.ts`, `src/main/{ipc,tool-ipc,tools,window}.ts`, `src/preload/index.cts`에 완료 작업·역할·버전·허용 형식·등록 파일 검증과 일회성 승인을 연결했다. 사용자 조작으로만 합성 폴더를 준비하고 사본을 저장한다. 기한 판단·공유 동의는 저장에 사용할 수 없다.
- `src/tools/{files,workspace,formats,connectors}.ts`에 Windows 핸들 기반 입력 조회·배타적 새 사본 생성, 사용자와 SYSTEM 전용 생성 권한, UTF-8 Markdown·CSV와 외부 도구 6종의 메모리 대역을 추가했다. 기존 Koffi 3.6.0만 사용하며 종속성과 잠금 파일 변경은 없다.
- `src/storage/{sqlite,copies}.ts`에서 v3의 작업·시도 원장을 보존하고 v4에 합성 자료 등록, 승인 대상과 상태 사건을 추가했다. 승인 소비와 실행 의도는 함께 커밋하고, 재시작 시 기록 중이던 대상은 읽기 대조만 한다. DB에는 절대 경로와 파일 본문, 모의 서비스 초안을 기록하지 않는다.
- `src/renderer/{app,ManualPanels,Panels,Settings,ToolsPanel}.tsx`, `src/renderer/{style,tools}.css`에 검토 완료·사본별 승인 사용·저장 결과, 경로·내용 미리보기, 거절·취소·재열람 및 서비스별 모의 권한을 표시했다. 3열 4영역은 유지했다.
- `package.json`, `scripts/local-build.mjs`에 `test:tools`와 빌드 허용 목록을 적용했다. `tests/{connectors05,files05,formats05,tools05,ipc,storage,store04}.test.ts`, `tests/{files05,copies05,restart}.mjs`, `tests/{restart,room,tools05}.e2e.mjs`에서 접근 제한, 복구·이관, 화면 조작과 승인 경계를 시험했다. 합성 화면 7장은 `artifacts/v12-05-*.png`에 분리했다. 로컬 경로가 표시되는 도구 화면은 캡처하지 않았다.
- `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에 실행·한계·복구 조건을 남겼다. 05 이전 미커밋 작업과 BUG-013~016 기록, 개정안 원본은 유지했다.
- 되돌리려면 앱을 닫고 현재 소스·DB·저널·이관 사본·입출력 폴더를 별도 로컬 위치에 먼저 보존한다. 위 경로의 05 변경분만 04 종료 시점과 비교해 코드·시험·허용 목록을 함께 복원한다. 04 앱으로 v4 DB를 열거나 버전 숫자만 바꾸지 않는다. 이관 전 v3 사본을 별도 경로에서 검증하고 [복구 절차](ISSUES.md)에 따라 같은 시점의 자료로 복원한다. 이후 승인 기록은 이전 사본에 없으므로 v4 원본도 유지한다. 기존 산출물을 따로 보관하고 빈 출력 경로에서 다시 빌드·시험한다.

### 2026-12-29 · v1.2 04 모의 자동 협업과 사용자 인계

- `src/core/{contracts,room,collaboration,room-state}.ts`, `src/providers/room-mock.ts`에서 병렬·교차 검토·의견 조율을 구분한다. 두 독립 입력을 겹쳐 실행하고, 둘 다 확정된 후에만 허용 근거를 넘긴다. 수정과 상대 재검토를 한 회로 센다. 직전 시도 연결, 잔여량, 동일 오답과 공지 효력을 원자료로 검사한다.
- `src/core/{manual,handoff}.ts`, `src/providers/handoff.ts`, `src/main/{ipc,manual,session}.ts`에서 수동 발행과 재공유 확인, 권한·쟁점 선택, 실패 대상 재시도, 중단 확인과 원문 없는 복구를 연결했다. 실제 모델·계정 조회는 일반 빌드에서 계속 잠근다.
- `src/storage/sqlite.ts`, 새 `src/storage/ledger.ts`, `scripts/local-build.mjs`에 v3 이관과 검증을 추가했다. 이전 기록은 조회 전용, 알 수 없는 모드·방식은 격리한다. 작업과 사건, 시도 원장, 공급사별 미결 1건 제약을 하나의 트랜잭션으로 관리한다. 새 패키지는 없다.
- `src/renderer/{app,Panels,ManualPanels,Review,Settings}.tsx`, `src/renderer/presentation.ts`, `src/renderer/style.css`에서 3열 4창을 유지하고 예산 B, 동일 오답, 권한 부족, 수동 수정·재검토·재공유, 승인 만료와 남은 횟수를 표시한다.
- 새 `tests/{auto04,manual04,store04}.test.ts`, 기존 `tests/{collaboration,ipc,manual,mock03,recovery,session,session-manual,storage}.test.ts`, `tests/{collaboration,flows,handoff,restart,room}.e2e.mjs`, `tests/restart.mjs`에서 순서·오류·상한·경합·변조·재시작과 화면을 검증했다. 이전 캡처와 분리해 합성 화면 7장만 `artifacts/v12-04-*.png`에 남겼다. `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에 실행·판정·복원 조건을 기록했다.
- 되돌릴 때는 현재 소스와 DB·저널·사본을 별도 로컬 경로에 먼저 보관한다. 위 경로에서 04 변경분만 03 종료 시점과 비교해 코드·시험·빌드 목록을 함께 복원한다. 03 이전 미커밋 작업과 BUG-013~016 기록은 유지한다. 03 앱으로 v3 DB를 열거나 버전 번호만 낮추지 않는다. 이전 버전이 필요한 경우 이관 직전 같은 시점의 v1·v2 사본을 별도 경로에서 검증한다. 이관 이후 기록은 그 사본에 없으므로 v3 원본도 유지한다. 이전 빌드 산출물을 따로 보존하고 빈 출력 경로에서 형 검사·시험·빌드를 다시 실행한다. [DB 복구 절차](ISSUES.md)를 따른다.

### 2026-12-29 · 21:33 KST v1.2 03 작업창과 설정

- `src/renderer/{app,Panels,Settings,ManualPanels,Workspace}.tsx`, `src/renderer/presentation.ts`, `src/renderer/{style,workspace}.css`에 모의·인계 구분, 30·34·36% 배치, 개별 확대·복귀, 초점·스크롤 유지, 설정과 상태·근거·잔여 시도 표시를 연결했다. 기존 배정과 진행 방식은 유지한다. 화면의 cross·consensus는 기존 저장값 review·debate에 대응한다.
- `src/core/{room,manual,collaboration,room-state}.ts`에서 수동 인계 계약, 모의 회차 설정과 2·4·6건 상한을 적용했다. 완료 회차는 수정 뒤 상대 검토가 관찰된 경우에만 집계한다. 과거 DB의 수정 횟수는 그대로 보존한다.
- `src/main/{index,window,ipc,session,manual}.ts`, `src/preload/index.cts`에 대상·작업·버전·승인·발행 ID 대조, 명시적인 복사와 수동 반입을 추가했다. 인계 원문은 해당 창의 메모리에만 보관한다. 실연동은 잠긴 상태다.
- `scripts/desktop.mjs`, `scripts/local-build.mjs`에 메모리 DB로 실행하는 기동 검사와 빌드 파일 2개를 추가했다. 새 의존성, 사용자 설정 변경, SQLite 스키마 변경은 없다.
- `tests/{manual,session-manual,mock03,ipc,recovery,collaboration}.test.ts`, `tests/{room,layout03,handoff,flows,collaboration}.e2e.mjs`에서 개별 확대, 인계 및 모의 실패·권한·복구 회귀를 시험했다. 기존 캡처와 구분해 합성 화면만 `artifacts/v12-03-*.png`에 저장했다. `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에 사용법과 검증 범위를 기록했다.
- 복구 시 현재 작업본과 02까지의 미커밋 변경을 먼저 별도 보관한다. 위 경로에서 03 추가분만 비교해 화면·공유 타입·메인·preload 및 시험·빌드 목록을 함께 02 상태로 복원한다. 기존 02 인계 세션, 실연동 잠금, BUG-013~016과 과거 기록은 보존한다. 03 dist는 별도 보관하고 빈 출력 경로에 `npm run build` 후 02의 형 검사·전체 시험·두 데모·잠금 진단을 확인한다. 개인 DB는 교체하거나 지우지 않는다.

### 2026-12-29 · 21:15 KST v1.2 02 합성 스트림과 수동 인계

- `package.json`, `tsconfig.build.json`, `scripts/local-build.mjs`에 합성 인계 진입점과 31개 일반 빌드 파일 목록을 반영했다. 계정 관련 기존 명령의 실행 거부를 유지했다. 패키지 설치와 의존성·잠금 파일 변경은 없다.
- `src/core/contracts.ts`, `src/providers/{process,cli,trial}.ts`에서 인계와 실행기 모드의 타입을 분리했다. 연구 경로의 실행 허가나 배포 대상을 늘리지 않았다.
- `src/core/handoff.ts`, `src/providers/handoff.ts`, `src/handoff-demo.ts`에 발췌·확인·발행·텍스트 반입·재공유와 시도 원장을 추가했다. `src/providers/local-policy.ts`와 `src/check-live.ts`에서 미확인·위험 조건을 공급사별로 표시하고 모든 실연동을 잠갔다.
- `src/providers/stream.ts`, `src/providers/room-mock.ts`에 최종 응답·성공 턴·종료 사유·메시지 연결 검사를 적용했다. BUG-013~016의 위험 신호와 진단 순서를 유지했다. `tests/fixtures/cli.ts`와 `tests/{claude-refresh,claude-startup,claude-subtype,process,trial,windows}.test.ts`의 합성 성공 표본을 맞췄다.
- `tests/{handoff,local-policy,offline,room-offline,stream}.test.ts`에서 비용·인계·실행 경계와 실패 후 정리를 검증했다. `README.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에 사용법과 시험·실패·재개 근거를 기록했다.
- 복구 시 현재 작업본과 01까지의 미커밋 변경을 별도로 보관한다. 위 파일에서 02의 추가분만 비교해 인계 예제·신규 모듈과 시험, 모드 타입, 성공 표본·파서, 잠금 안내와 빌드 목록을 함께 01 상태로 되돌린다. 기존 BUG-013~016과 01의 실연동 차단을 유지한다. 02의 dist는 빌드 대상 밖으로 별도 보관하고 빈 출력 경로에 다시 빌드한다. `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`와 잠금 거부를 확인한다. 인계 자료는 디스크에 저장하지 않아 DB 복구가 필요 없다.

### 2026-12-29 · 20:58 KST v1.2 01 일반 빌드와 합성 예산

- `package.json`, `tsconfig.json`, `tsconfig.build.json`, `scripts/local-build.mjs`, `src/check-live.ts`에서 일반 빌드 진입점과 파일 목록을 제한했다. 기존 연구 코드와 잠금 파일을 보존하고 계정·CLI 관련 명령은 잠금 사유만 반환한다. 구버전 dist는 이 작업 공간의 `artifacts/dist-before-v12-20261229/`에 실행 대상 밖으로 분리했다.
- `src/core/{budget,contracts,task}.ts`, `src/demo.ts`, `src/providers/mock.ts`에서 단가 양수, A 한정 고의 오류, 구조화된 인원과 금액 대조, 작업·요청·단계·시도별 사건 순번과 활성 오류 중단을 적용했다.
- `src/providers/{stream-contract,process,mock-process,room-mock,claude-startup,isolation,stream}.ts`에서 공통 상수와 모의 전용 판독을 분리했다. 기존 BUG-013~016의 설정·진단과 SQLite 형식, GUI 배치는 보존했다.
- `tests/fixtures/budgets.ts`, `tests/{budget,task,trial,offline,room-offline}.test.ts`에 경계와 회귀 시험을 반영했다. [시험 원장](PROGRESS.md)에서 BUG-017·018의 초기 실패 및 수정 뒤 전체 349건 통과를 확인할 수 있다. 실계정과 외부 모델은 사용하지 않았다.
- 복구 시 이번 변경 단위만 기존 작업 사본과 비교하고 `isolation.ts`·`stream.ts`의 미커밋 BUG-016 변경을 유지한다. 공통 상수·호출부와 연관 시험은 함께 복구한다. 구버전 dist를 재사용하지 않고 일반 빌드 잠금을 유지한 상태로 다시 형 검사·시험·빌드한다. DB 이관이나 계정 변경은 없다.

### 2026-12-29 · 통합 개발 기준 1.2

- 기준서 13종과 시작 안내, 00~08 프롬프트를 기존 저장소에 통합한다. [기술 검토](reference/Review.md)와 60개 화면 시안은 참고 자료로 보존한다. 44개 참조 예제와 [보완 시험 53건](reference/TestCatalog.md)을 앱 시험과 구분한다.
- 기존 진행·실패 기록과 BUG-013~016을 유지하고 신규 확인 항목은 V12-Q 번호로 구분한다. 01~06 일반 빌드와 07 공급사별 자격·08 자동 협업의 별도 후보를 분리한다. 구독·실행기·신원·공유 범위 변경 시 재판정하며 이전 실험 승인을 승계하지 않는다.
- 문서 복구 시 개정안 원본 및 기존 작업 사본을 파일별로 비교한다. 이전 실연동 절차를 활성화하거나 미커밋 변경·시험 이력을 초기화하지 않는다.

### 2026-12-29 · 20:29 KST BUG-016 초기 플러그인 목록 진단과 세션 격리

- [Claude 세션](src/providers/isolation.ts)의 계정 플러그인·스킬 동기화 및 사용자 훅을 명시적으로 차단했다. [설치본 검사](tests/isolation.win.mjs)에 고정 모델·도구 인수를 포함한 빈 홈 목록 대조를 추가했다. 보호 기능과 비어 있지 않은 초기 목록 차단을 유지했다.
- [진단](src/providers/claude-plugins.ts)은 내장 이름 일치, 비표준 활성·비활성 표시, 도구 요청·결과·사용 보고를 구분한다. 정상 정리와 정리 오류 모두에서 최초 신호와 고정 분류만 전달한다. 비로그인·모의 시험을 통과했다. 인증된 환경의 발생 원인과 해결 여부는 미확인이다.
- 되돌리려면 이번 격리·진단·보고 코드와 연관 시험, [격리 안내](docs/profile-isolation.md) 및 검증 기록 변경만 함께 복원한다. 20:13 시험과 사후 확인 기록을 보존한다. 의존성·개인 설정·저장 형식 변경은 없다. 복원 후 검증 전까지 실연동은 보류한다.

### 2026-12-29 · 20:13 KST T02-L 공통 UTC 적용 후 재시험

- [실연동 1회](PROGRESS.md)에서 Claude 첫 갱신 시각을 통과한 뒤 초기 플러그인 목록 신호로 양쪽을 중단했다. 교환·재시도 없이 승인을 종료했다. 별도 정리 오류는 보고되지 않았다.
- [BUG-016](ISSUES.md)에 최초 신호와 초기화·세션 검사의 한계, 격리·사용량 사후 대조 및 합성 시험 11건을 기록했다. 사용자가 양쪽 모두 표시 변화와 추가 차감·충전·결제가 없음을 확인했다.
- 이번 변경은 진행 대장·이슈·변경 이력에 한정한다. 기록 정정 시 해당 항목만 이전 문서와 대조한다. 코드·설정 변경은 없고 이미 시도한 요청과 종료된 승인은 되돌릴 수 없다.

### 2026-12-29 · 20:07 KST BUG-014·015 검토와 T02-L 준비 점검

- 16:54 실연동 중단 및 사후 확인, 17:50 비로그인 재현, 19:09 공통 UTC 적용 후 비로그인 5회 통과를 [진행 대장](PROGRESS.md)에서 대조했다. 새 실연동은 실행하지 않았다.
- 계정 조회 중 프로세스 닫힘을 확인하지 못하면 [점검 스크립트](scripts/profiles.mjs)도 후속 조회와 상위 폴더 삭제를 중단한다. [격리 도우미](scripts/isolation.ps1)는 폴더 회수 오류를 경로 없이 알린다. 기본 시험 331건, 합성 프로필 11건과 구독·격리 사전 점검을 통과했다.
- 이 보완만 되돌리려면 공통 닫힘 판정의 호출부를 기존 개별 검사로 복원하고 점검 스크립트 두 개와 관련 시험·문서를 함께 되돌린다. 계정·구독 설정 변경은 없다. 상위 폴더 보존을 재검증하기 전에는 계정 조회와 실연동을 보류한다.

### 2026-12-29 · 19:09 KST Windows 공통 UTC 및 트리 종료 확인

- [공통 시계](src/providers/windows-utc.ts)를 Claude 엄격 검사와 비로그인 빈 입력 시험에 적용했다. Windows 고정밀 UTC 읽기에 필요한 [koffi 3.6.0](https://www.npmjs.com/package/koffi/v/3.6.0)을 로컬 의존성과 잠금 파일에 고정했다. 설치 스크립트는 실행하지 않았다.
- [트리 종료 처리](src/providers/windows.ts)가 자식 닫힘을 확인하기 전에 작업 폴더 회수가 시작될 수 있던 문제를 보완했다. 종료 실패와 닫힘 미확인을 구분한다. 기존 즉시 중단과 시간 제한을 유지한다.
- 전체 330건, 합성 프로필 11건, 비로그인 빈 입력 5회 및 합성 Windows 트리 종료 통과. 실제 AI 요청 0건이다.
- 되돌리려면 이번 시계 연결·종료 처리·시험·문서와 `package.json`·`package-lock.json`을 함께 이전 상태로 복원한다. 기존 16:54·17:50 기록과 실시간 빈 입력 수신기는 보존한다. 프로필·구독·저장 형식 변경은 없다.

### 2026-12-29 · 17:54 KST Claude 빈 입력 실시간 수신과 시각 오류 재현

- [설치본 시험](tests/isolation.win.mjs)에서 첫 갱신 한 줄을 수신 즉시 검사한다. [시험용 수신기](tests/fixtures/empty-refresh.ts)는 표준 입력을 비워 닫고 이상이 있으면 기존 Windows 트리 종료 절차를 호출한다. 실제 모델 실행 경로와 허용 인수는 바꾸지 않았다.
- 빈 프로필 3회 통과 뒤 4회에 시각 초과와 정리 확인 실패를 관측했다. 잔류는 검출되지 않았다. 정리 세부 사유 보완 후 [모의 시험](tests/empty-refresh.test.ts) 5건과 전체 시험을 통과했다. 설치본은 다시 실행하지 않았다.
- 되돌리려면 이번 수신기·모의 시험과 `tests/isolation.win.mjs` 변경, `src/providers/windows.ts`의 종료 함수 내보내기 및 관련 문서 변경만 복원한다. 이전 BUG-014 시각 분류와 16:54 실연동 기록은 보존한다.

### 2026-12-29 · 17:40 KST BUG-014 기록 시각 오류 분류

- Claude의 `write_order`에 검사한 사건과 거부 사유를 붙였다. 기존 시간 범위와 즉시 중단을 유지한다. 정리 실패가 겹쳐도 최초 진단에는 원시 시각이나 응답 없이 고정 분류만 남는다.
- [시험 계획](TEST_PLAN.md)과 [보안 문서](SECURITY.md)를 갱신했다. 모의 시험 7개를 추가했다. 전체 319건과 합성 프로필 11건이 통과했다. 실제 AI와 계정 조회는 실행하지 않았다.
- 되돌리려면 이번 `src/providers`의 시각 검사·진단·보고 변경과 관련 시험·문서만 함께 복원한다. 16:54 시험 기록은 유지한다. 설정·저장 형식 변경은 없다.

### 2026-12-29 · 16:54 KST Claude 인증 복구 후 T02-L 재시험

- [진행 대장](PROGRESS.md)에 실행 직전 구독·격리·과금 차단 확인과 시험 결과를 기록했다. GPT·Claude 각 1건 시도 후 Claude 기록 시각 오류로 양쪽을 중단했다. 교환·재시도 0건, 최종 검산 미실행. 양쪽 사용량 표시 변화와 추가 차감·자동 충전·결제는 없었다고 사용자가 확인했다.
- [이슈 대장](ISSUES.md)에 BUG-014 시각 경계 모의 대조 11건과 BUG-015 최초 신호·정리 결과·사후 인증을 구분해 기록했다. 사건 원문, 시각 원값과 개인 식별자는 저장하지 않았다.
- 문서 3개만 변경했다. 정정하려면 이 항목과 두 대장의 이번 시험 관련 변경만 되돌린다. 실행 코드와 계정 설정은 변경하지 않았다. 이번 1회 승인은 종료했고 05단계는 보류한다.

### 2026-12-29 · 13:44~14:13 KST Claude 전용 로그인과 인증 복구

- [Q-02와 BUG-010](ISSUES.md)에 사용자 요청으로 연 전용 로그인 창, 본인 로그인 뒤 구독 인증과 연속 2회 대조, 정상 종료 후 격리 검사 결과를 기록했다. 개인 프로필·구독 설정과 실행 코드는 변경하지 않았다. 실제 모델 호출과 05단계 진행은 없었다.
- 기록을 정정할 때는 이번 점검 항목만 수정한다. 로그인 자료를 삭제하거나 기존 설정으로 덮어쓰지 않는다.

### 2026-12-29 · 13:16 KST BUG-015 검토와 Claude 전용 인증 확인

- [진행 대장](PROGRESS.md)과 [Q-02 및 BUG-015](ISSUES.md)에 공식 상태 필드에서 미로그인으로 확인한 결과를 기록했다. 09:25 시험 직후의 판정 근거나 중단 원인은 미확정이다.
- 계정 상태와 09:25 사후 사용량 대조를 구분했다. 재로그인이나 실제 모델 호출은 하지 않았다. 이번 확인을 정정할 때는 해당 시점의 판정과 근거만 수정한다.

### 2026-12-29 · 10:29 KST BUG-015 최초 중단 신호와 정리 실패 분리

- [실행기](src/providers/process.ts)와 [Windows 종료 처리](src/providers/windows.ts)에서 최초 중단 신호를 보존한다. [시험 보고](src/providers/trial.ts)에 제공자별 정리 오류를 따로 표시한다. 계정 대조 중의 동시 오류, 마지막 개행이 없는 사건, 프로세스 트리와 폴더의 동시 실패도 구분한다.
- [인증 판독](src/providers/readiness.ts)과 [전용 프로필 도우미](scripts/profiles.mjs)에 Claude 미로그인 근거 5종을 추가했다. 로그인 방식이나 실행 허용 기준은 바꾸지 않았다. [Q-03](ISSUES.md)에 09:25 시험 후 두 서비스의 구독량 표시 변화와 추가 크레딧 차감·자동 충전·결제가 없다는 사용자 확인을 기록했다.
- [시험 계획](TEST_PLAN.md)에 합성 검증 절차를 추가했다. 이번 작업 중 실제 계정 조회·모델 호출·재로그인은 없었다. 05단계는 계속 보류한다.
- 되돌릴 때는 이번 진단에 해당하는 `src/providers` 변경, `scripts/profiles.mjs`, 시험과 시험 계획만 함께 되돌린 뒤 다시 빌드하고 모의 검증한다. 당시 실연동 결과와 사후 확인은 유지한다. 이전 코드로 돌아가면 정리 실패가 최초 신호를 가릴 수 있다.

### 2026-12-29 · 09:25 KST T02-L 기록 시각 검사 후 첫 실연동 시험

- [진행 대장](PROGRESS.md)에 직전 구독·과금 차단·격리 대조와 승인한 1회의 결과를 기록했다. GPT·Claude 각 1건 시도 후 양쪽 종료. 검산 완료·교환·자동 재시도 0건, 05단계 보류.
- [BUG-014와 BUG-015](ISSUES.md)에 첫 갱신 시각 검사 통과와 정리 확인 실패를 구분했다. 정리 오류가 최초 신호를 가릴 수 있음을 모의 검증했다. 사후 Claude 전용 프로필의 로그인 필요 판정은 실제 중단 원인과 별도로 관리한다.
- 문서만 변경했다. 정정 시 09:25 시험에 해당하는 대장·이슈·이력만 수정한다. 앞선 시험과 사용자 확인 기록을 유지한다. 외부 요청 시도와 소모된 승인은 되돌릴 수 없다.

### 2026-12-29 · 09:18 KST T02-L 사후 화면 대조 및 다음 시험 준비

- [Q-03](ISSUES.md)에 08:42~08:43 시험 후 두 구독의 사용량 표시 변화와 추가 차감·자동 충전·결제가 없었다는 사용자 확인을 기록했다.
- [진행 대장](PROGRESS.md)에 현재 양쪽 자동 충전과 Claude 사용 크레딧 꺼짐, Claude 5시간·주간 한도 충분 및 Opus 5.6·Medium 선택 가능을 반영했다. 직전 자동 점검과 구분했다. 모델 요청과 05단계 진행은 없었다.
- 문서만 변경했다. 정정이 필요하면 이번 확인 기록과 판정만 수정하고 기존 시험 결과와 실행 설정은 유지한다.

### 2026-12-29 · 09:02 KST BUG-014 첫 화면 갱신의 기록 시각 검사

- Claude Code 2.1.356의 빈 입력에서 출력 시각 때문에 기존 첫 갱신 검사가 실패하는 현상을 재현했다. [시작 검사](src/providers/claude-startup.ts)와 [스트림](src/providers/stream.ts)에서 선택적 UTC 기록 시각의 형식·위치·순서를 검증한다. [진단](src/providers/failure.ts)과 [시험 실행기](src/providers/trial.ts)에는 고정 분류만 남긴다.
- [선택 시험](tests/isolation.win.mjs) `npm run test:refresh`와 [위장·정상 응답 시험](tests/claude-startup.test.ts)을 추가했다. [보안 기준](SECURITY.md), [시험 계획](TEST_PLAN.md), [실행 안내](README.md)와 [근거](ISSUES.md)를 갱신했다. 전용 계정·모델 요청과 05단계 작업은 없었다.
- 09:06~09:08 KST 커밋 전 검토에서 네 회차의 시도·중단 기록과 재시도 예외 제거를 대조했다. 별도 상태 조회에서 전용 구독 인증과 계정 일치, GPT 한도 남음·보유 크레딧 없음을 확인했다. 모델 요청은 없었다. [시험별 결과](PROGRESS.md)에 자동 확인 범위를 구분했다.
- 되돌릴 때는 이번 시각 검사와 진단, 합성 시험 및 `package.json`·`scripts/isolation.ps1`·Windows 시험의 선택 경로만 함께 되돌리고 빌드한다. 기본 다섯 필드 검사에서는 기록 시각이 붙은 첫 갱신이 다시 차단된다. 기존 시험 기록과 사용자 설정은 유지한다.

### 2026-12-29 · 08:42~08:43 KST BUG-014 첫 갱신 추가 필드와 제한 재시도 기록

- [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 T02-L 최초 시험과 이번에만 승인한 재시도 3회의 중단·정리·계정 대조 결과를 기록했다. 모두 초기화 전 `extra`로 종료했다. 총 8건을 시도했고 검증된 응답과 AI 간 전달은 없었다.
- [시험 실행기](src/providers/trial.ts)와 [스트림](src/providers/stream.ts)에 사용한 일회성 재시도·진단 코드는 시험 직후 제거했다. 임시 터미널 출력에서 보안 지침 범위를 벗어난 추가 필드 개수는 저장소 기록에서 제외했다. 원래 소스와 재빌드 결과에서 임시 기능 제거를 확인하고 모의 시험 278개와 별도 합성 대조를 통과했다.
- 되돌리려면 이번 문서 세 곳의 해당 기록만 정정한다. 앱 코드와 기본 재시도 금지 정책은 기존 상태다. 실행 이력은 보존하고 시험 승인을 재사용하지 않는다.

### 2026-12-29 · 01:26 KST BUG-014 첫 갱신 구조 불일치 세부 진단

- [갱신 검사](src/providers/claude-startup.ts)와 [스트림](src/providers/stream.ts)은 거부한 첫 갱신의 추가 필드·길이 초과·이스케이프·사건 식별자 형식·세션 식별자 형식·두 식별자 동일 여부를 분리한다. [실패 진단](src/providers/claude-subtype.ts)은 검증한 분류만 복사해 표시한다. 허용 조건, 위험 신호 우선순위, 즉시 중단과 재시도 금지를 유지했다.
- [새 합성 시험](tests/claude-refresh.test.ts), [시험 계획](TEST_PLAN.md), [보안 기준](SECURITY.md), [규격 차이와 판단 근거](ISSUES.md), [진행 대장](PROGRESS.md)을 갱신했다. 공식 CLI는 빈 홈에서만 점검했다. 실제 계정 조회와 모델 호출은 없었다.
- 되돌릴 때는 이 항목에 해당하는 세 소스의 원인 분류와 신규 시험·검사 문서 변경만 제외한다. 00:44의 통과 지점 진단 및 시험 기록은 보존한다. 형식 검사·모의 시험·빌드를 다시 실행한다. 되돌린 상태에서는 6종이 다시 같은 분류로 표시될 수 있다.

### 2026-12-29 · 00:44 KST T02-L 재시험 및 첫 갱신 통과 여부 확인

- [스트림](src/providers/stream.ts)에 첫 갱신 통과 여부·마지막 검사 단계·결과 사건 검사 여부만 남겼다. [프로세스 처리](src/providers/process.ts)에서 요청 종료 후 이 세 값만 전달하고 [시험 실행기](src/providers/trial.ts)에서 고정 문구로 표시한다. 원문·식별자는 출력하지 않는다. 실패한 제어행의 검증 전 값은 통과 단계에 반영하지 않는다.
- [모의 시험](tests/claude-startup.test.ts)에서 거부·세션 변경·정상 경로와 진단 알림 실패를 대조했다. 호출·중단·격리 조건은 유지했다. [시험 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 한 번의 실연동 중단, 사후 구독량·과금 확인과 여섯 원인 후보의 모의 검증을 기록했다.
- 되돌릴 때는 `20bf06b` 이후 위 세 소스 파일의 종료 진단과 대응 시험만 함께 제거한다. 첫 갱신·초기화·세션 검사 및 실제 시험 기록을 보존하고 형식 검사·모의 시험·빌드를 다시 수행한다. 이미 시도한 두 요청은 되돌릴 수 없다.

### 2026-12-29 · 00:32 KST BUG-014 초기화 전 화면 갱신 검사

- [시작 사건 검사](src/providers/claude-startup.ts)와 [스트림 처리](src/providers/stream.ts)에 첫 화면 갱신·즉시 이어지는 초기화·동일 세션과 사건 식별자 검사를 추가했다. 도구·확장·과금 조건을 확인하고, 정상 사건에 섞인 제어 필드와 입력 변경 표지를 거부한다. 모델·격리 옵션과 계정 설정은 유지했다.
- [실행기](src/providers/process.ts)는 실패·취소·완료 시 요청별 임시 상태를 버린다. [오류 위치](src/providers/failure.ts)와 [거부 사건 분류](src/providers/claude-subtype.ts)에 순서·초기화·세션 오류와 화면 요소·훅·입력 검사·식별 필드 누락 단서를 추가했다. 원문·식별자 값은 기록하지 않는다.
- [신규 시험](tests/claude-startup.test.ts)과 [하위 유형 시험](tests/claude-subtype.test.ts), [보안 기준](SECURITY.md), [시험 계획](TEST_PLAN.md), [진행 대장](PROGRESS.md), [이슈](ISSUES.md)을 갱신했다. BUG-014 모의 43개가 통과했다. 실제 AI 호출은 없었다.
- 되돌릴 때는 이 항목의 코드·시험·정책 변경만 함께 되돌려 초기화 전 사건을 전부 차단한다. 신규 검사 모듈과 시험도 함께 제외하고 형식 검사·전체 모의 시험·빌드를 다시 수행한다. 위장 표지 차단 보완도 같이 사라지므로 실연동은 보류한다. 00:16의 시험과 사후 확인 기록은 보존한다.

### 2026-12-29 · 00:16 KST T02-L 재시험 및 BUG-014 중단 원인 확인

- `cfdbfd2`에서 합성 예산 A를 한 번 시험했다. 최초 거부 사건은 Claude 초기화 전 화면 무효화와 렌더링 표시 일치였다. 양쪽 각 1건을 시도하고 중단했다. 검산 완료·교환·자동 재시도는 없었다.
- [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 중단 직후 격리 상태, 사후 구독·과금 화면 대조와 합성 검증을 기록했다. 개인정보와 원시 응답은 남기지 않았다.
- 이번 변경은 문서 세 개에만 해당한다. 정정할 때는 해당 시험 항목만 수정하고 이력은 보존한다. 실행기·계정 설정 변경은 없으며 이미 시도한 요청과 사용량은 되돌릴 수 없다.

### 2026-12-29 · BUG-014 초기화 순서 및 중단 후 격리 검사

- 12월 28일 23:42 시험의 [사후 화면 확인](ISSUES.md)을 마쳤다. 사용자 확인 결과 양쪽 구독량 표시 변화 및 추가 크레딧 차감·자동 충전·결제는 없었다. 실제 소모량 미확정과 T02-L 실패는 유지한다.
- [엄격 스트림](src/providers/stream.ts)에 초기화 선행·단일 실행 검사를 추가하고 [정상 대역](tests/fixtures/cli.ts)에도 초기화를 포함했다. [미등록 사건](src/providers/claude-subtype.ts)은 화면 무효화·화면 로그·개발 작업 감지 후보를 각각 구분하고 즉시 차단한다.
- [Windows 실행기](src/providers/windows.ts)에서 플러그인 변경 감시를 끄고 트리 종료 후 임시 폴더 회수 전의 격리 상태를 [실행 화면](src/providers/trial.ts)에 고정 문구로만 알린다. 비로그인 시험에서 고정 인수와 보호 기능을 다시 대조했다. 실제 계정 조회·모델 요청·05단계 진행은 없었다.
- 복구 시 이번 초기화 순서·후보 분류·중단 후 검사 변경과 대응 시험만 되돌린다. 12월 28일의 구조 분류와 실연동 이력, 사후 확인 기록은 보존한다. 검사 누락이 다시 생기므로 실연동 보류를 유지하고 타입 검사·전체 시험·빌드·빈 홈 격리 시험을 다시 수행한다.

### 2026-12-28 · 23:42 KST T02-L 중단과 23:48 KST BUG-014 구조 분류

- 합성 예산 A를 GPT와 Claude에 한 번씩 요청했다. Claude 미등록 시스템 사건에서 양쪽을 중단했다. 검산 완료·교환·자동 재시도는 없었다. [사후 구독·격리 검사](PROGRESS.md)를 통과했고 [사용량·청구 내역](ISSUES.md)은 이후 사용자가 양사 표시 변화와 추가 차감·자동 충전·결제 없음을 확인했다.
- [미등록 사건 진단](src/providers/claude-subtype.ts)에서 종류·하위 유형만 있는 경우, 공통 식별 필드만 추가된 경우, 기타 필드, MCP·플러그인 오류 필드의 단독·동시 존재를 구분한다. [단위 시험](tests/claude-subtype.test.ts)과 [병렬 시험](tests/trial.test.ts)으로 즉시 중단과 기존 위험 판정 우선순위를 확인했다. 새로 허용한 사건은 없다.
- 복구가 필요하면 위 소스와 두 시험, [보안 기준](SECURITY.md)과 [시험 계획](TEST_PLAN.md)의 이번 변경분만 `876ff8f` 기준으로 되돌리고 타입 검사·전체 시험·빌드를 재실행한다. 구조 세분화는 사라지고 차단은 유지된다. 시험 이력은 보존한다. 이미 시도한 요청과 사용량은 되돌릴 수 없다.

### 2026-12-28 · 23:33 KST BUG-014 CLI·SDK 대조와 입력 검사

- [공개 SDK 선언과 CLI의 차이](ISSUES.md)를 확인했다. 설치본에서 출력 형식과 상세 출력 선언, 고정 인수 전체를 확인한다. 초기화의 MCP 설정 오류와 동일 객체의 중복 JSON 필드를 고정 진단으로 차단한다. 원문·키 이름은 기록하지 않는다.
- [회귀 검사](TEST_PLAN.md)에 도움말 오인, 필수 제어 필드가 있는 합성 사건, 중첩 객체의 중복 키, 병렬 취소와 늦은 정상 응답 차단을 추가했다. 이번 분석에서 모델을 재호출하지 않았다.
- 되돌릴 때는 `src/providers/{isolation,stream,failure}.ts`와 대응 시험의 이번 형식 검사 변경분만 되돌린다. 23:07·23:16 기록과 기존 하위 유형 진단은 보존한다. 두 입력 누락이 다시 생기므로 실연동을 보류하고 공통 검사와 빈 홈 격리 시험을 다시 실행한다.

### 2026-12-28 · 23:07·23:16 KST T02-L 중단과 BUG-014 추가 진단

- 두 번의 별도 승인으로 합성 예산 A를 시험했다. 두 번 모두 첫 병렬 단계에서 Claude의 미등록 시스템 사건으로 양쪽을 중단했다. GPT·Claude 각각 총 2건 시도, 검증 완료·교차 전달·자동 재시도 0건이다. [전후 대조](PROGRESS.md)와 [관측의 한계](ISSUES.md)를 기록했다.
- [시스템 사건 분류](src/providers/claude-subtype.ts)와 [엄격 검사](src/providers/stream.ts)에서 첫 중단 후 고정 유형과 안내 단서를, 두 번째 중단 후 미등록 유형의 표기와 필드 종류를 구분했다. 기존 거부 기준과 즉시 중단은 유지했다. [단위 시험](tests/claude-subtype.test.ts)과 [병렬 모의 시험](tests/trial.test.ts)을 보강했다.
- 코드 복구가 필요하면 위 소스 두 파일과 시험 두 파일의 이번 변경분만 `57e9b42` 기준으로 되돌리고 `npm run typecheck`, `npm test`, `npm run build`로 확인한다. 두 시험 이력은 보존한다. 추가 분류가 사라져도 미등록 출력은 계속 차단한다. 이미 시도한 요청과 사용량은 되돌릴 수 없다.

### 2026-12-28 · 22:48 KST BUG-014 Claude 하위 유형 진단

- [출력 검사](src/providers/stream.ts)에서 시스템 상태·사용 한도·AI 답변·최종 결과를 구분한다. [새 분류 모듈](src/providers/claude-subtype.ts)과 [오류 복제](src/providers/failure.ts)는 하위 유형의 형태, 직전 검사 단계, 줄 경계를 고정된 값으로만 전달한다. 정규식에 남는 입력과 캡처도 비운다.
- [중단 알림](src/providers/process.ts)과 [시험 보고](src/providers/trial.ts)에 동일한 분류를 적용했다. [단위 시험](tests/claude-subtype.test.ts)·[병렬 시험](tests/trial.test.ts)·[Windows 대역](tests/windows.test.ts)에 총 9건을 추가했다. [시험 방법](TEST_PLAN.md)과 [진단 범위](SECURITY.md)를 기록했다. 실제 호출·계정 변경은 없었다.
- 되돌릴 때는 위 네 기존 소스 파일과 기존 시험 두 파일의 BUG-014 변경분만 함께 되돌리고 새 분류 모듈과 단위 시험을 제외한다. 22:33 시험 기록과 다른 변경은 보존한다. 정규식 입력 노출 방지와 상세 진단이 사라지므로 실연동 보류를 유지하고 `npm run typecheck`, `npm test`, `npm run build`로 재검증한다.

### 2026-12-28 · 22:33 KST T02-L 재시험과 BUG-014 원인 대조

- `9461ff5`에서 합성 예산 A로 양쪽 각 1회 시도했다. Claude 표준 출력의 미확인 하위 유형에서 양쪽을 중단했다. 검증 응답·교환·재시도는 없었다. [진행 대장](PROGRESS.md)에 실행 전후 구독·격리 검사와 사용자 확인 결과를 기록했다.
- [BUG-014](ISSUES.md)에 최초 분류와 일치하는 네 경로 및 합성 대조 26건을 기록했다. 실행 코드·정책·로그인·과금 설정은 바꾸지 않았다. T02-L은 실패 상태이며 추가 모델 요청과 05단계는 보류한다.
- 기록을 정정할 때는 이번 대장·이슈·변경 이력의 해당 부분만 수정한다. 이미 시도한 요청은 되돌릴 수 없으며 남은 횟수와 승인은 이월하지 않는다.

### 2026-12-28 · BUG-013 Codex 모델 실행 전용 옵션 적용

- [격리 설정](src/providers/isolation.ts)과 [실행기](src/providers/process.ts)에서 모델 실행에 `--web-search disabled`, `--no-subagents`, `--effort ultra`를 사용한다. GPT-6.3 Astra, 다중 에이전트·도구 차단, 경고 즉시 중단을 유지했다. [모의 미리보기](src/providers/preferences.ts)의 강도 지정도 전환했다. 로그인·계정·구독 조회와 Claude 설정은 그대로다.
- [Windows 격리 검사](tests/isolation.win.mjs), [옵션](tests/isolation.test.ts)·[미리보기](tests/preferences.test.ts)·[인수 변조](tests/windows.test.ts) 시험, [보안 기준](SECURITY.md)과 [격리 문서](docs/profile-isolation.md), [시험 계획](TEST_PLAN.md)을 갱신했다. [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 비로그인 검증 범위를 기록했다. 실제 모델 호출은 없었다.
- 되돌릴 때는 위 코드와 시험 파일, 관련 문서의 이번 옵션 전환 부분만 복원하고 다시 빌드한다. 22:00 시험 기록과 설정 경고 분류 보완은 보존한다. 복원 시 구식 설정 경고가 재발할 수 있으므로 자동으로 재실행하지 않는다.

### 2026-12-28 · 22:00 KST T02-L 재시험과 BUG-013 설정 경고 분류 정정

- [진행 대장](PROGRESS.md)에 `bd8a230`으로 실행한 1회와 사후 대조를 기록했다. 합성 예산 A로 양쪽 각 1회 시도한 뒤 Codex 설정 폐기 경고로 중단했다. 교차 전달·재시도는 없었다. 사용자 확인 결과 양사 구독량 표시 변화와 추가 차감·자동 충전·결제가 없었다.
- [원인 분석](ISSUES.md)에 실제 분류와 공개 소스에서 좁힌 후보를 구분했다. [분류기](src/providers/codex-stderr.ts)의 서버 옵션 표시가 대화 옵션까지 포함하던 문제를 수정하고 [첫 조각 검사](tests/process.test.ts)와 [병렬 중단 시험](tests/trial.test.ts)을 보강했다. [시험 계획](TEST_PLAN.md)에 고정 분류 기준을 반영했다. 실행 인수·권한·중단 정책은 그대로다. 변경 후 검증은 모의로만 진행했다.
- 되돌릴 때는 분류기·두 시험 파일과 시험 계획의 이번 변경만 `bd8a230` 기준으로 복원하고 다시 빌드한다. 실연동 시도 및 사후 대조 기록은 보존한다. 이미 전송을 시도한 요청은 취소하거나 승인 잔여분으로 재사용할 수 없다.

### 2026-12-28 · BUG-013 초기 일반 경고 원인별 진단

- [분류기](src/providers/codex-stderr.ts)에서 승인 정책·서버 옵션·진단 전송 도우미·마지막 응답 파일 경고를 구분한다. 별칭 생성과 임시 폴더 정리, 경고 형식과 줄 경계도 구분한다. [응답 검사](src/providers/stream.ts)는 표준 출력 미수신과 첫 사건 확인 전 바이트 수신을 구분한다.
- [실행기](src/providers/process.ts)는 첫 조각의 위험 검사를 유지하고 고정 분류만 전달한다. 프로세스·병렬 시험·Windows 대역에서 즉시 중단과 원문 비노출을 검증했다. 실제 AI 호출과 설정 변경은 없었다.
- 되돌릴 때는 위 구현 파일 세 개, `tests/process.test.ts`·`tests/trial.test.ts`·`tests/windows.test.ts`와 이번 진단 관련 문서 부분만 복원한 뒤 다시 빌드한다. 21:25 재시험과 21:31 사후 확인 기록을 보존한다.

### 2026-12-28 · 21:25 KST T02-L 세부 진단 적용 후 재시험

- 21:31 KST 사용자 확인을 반영해 양사 구독량 표시 변화 및 추가 크레딧 차감·자동 충전·결제 없음으로 사후 대조를 마쳤다. 실제 소모량은 미확정이며 T02-L 실패 판정을 유지했다.
- [진행 대장](PROGRESS.md)과 [BUG-013](ISSUES.md)에 실행 전후 구독·격리 확인, 첫 병렬 요청 중단, 일반 경고의 관측 범위 및 합성 대조 결과를 기록했다. 앱·계정·결제 설정과 차단 정책은 유지했다.
- 이번 세 문서의 해당 기록만 복원할 수 있다. 이미 시도한 양쪽 요청은 되돌릴 수 없으며 이번 승인이나 남은 횟수는 재사용하지 않는다.

### 2026-12-28 · BUG-013 Codex 표준 오류 세부 진단

- [분류기](src/providers/codex-stderr.ts)와 [응답 검사](src/providers/stream.ts)에서 첫 진단의 유형과 직전 응답 사건을 고정값으로 구분한다. [실행기](src/providers/process.ts)는 표준 오류 검사 시 정규식의 마지막 입력을 비운다. [오류](src/providers/failure.ts)와 [시험 보고](src/providers/trial.ts)에는 두 값만 추가했다. 차단 정책·계정·격리 옵션은 유지했다.
- [모의 시험](TEST_PLAN.md)에 세부 분류·과금 우선 검사·원문 비노출·양쪽 중단과 Windows 정리 검증을 추가했다. [BUG-013](ISSUES.md)에 발신 경로 후보와 판단 한계를 기록했다. 모델 요청 0건이다.
- 되돌릴 때는 위 다섯 구현 파일의 이번 변경과 `tests/process.test.ts`, `tests/trial.test.ts`, `tests/windows.test.ts` 및 문서의 해당 부분만 복원하고 다시 빌드한다. 이전 18:29 시험과 18:37 사후 확인 기록은 보존한다. 이전 방식도 모든 미확인 진단에서 중단한다.

### 2026-12-28 · 18:29 KST T02-L 새 빌드 재시험

- 18:37 KST에 사용자 확인을 반영해 양쪽 구독량 표시 변화 및 추가 크레딧 차감·자동 충전·결제 없음으로 사후 대조를 마쳤다. BUG-013과 실연동 실패 판정은 유지했다.
- [진행 대장](PROGRESS.md)과 [BUG-013](ISSUES.md)에 양쪽 첫 요청 후 종료, Codex 표준 오류 분류, 전후 구독 확인과 모의 진단 결과를 기록했다. 사용자 식별자와 원시 응답은 남기지 않았다. 실행기·안전장치·로그인·결제 설정은 변경하지 않았다.
- 세 문서의 이번 기록만 복원할 수 있다. 이미 시도한 모델 요청은 되돌릴 수 없고 승인과 잔여 횟수는 이월하지 않는다.

### 2026-12-28 · T02-L 조건부 승인 후 실행 전 점검

- 양쪽 전용 구독·격리 자동 검사와 화면 확인 대기를 구분해 기록했다. 모델 요청·과금 설정 변경은 없었다. 이 항목과 [진행 대장](PROGRESS.md)·[이슈](ISSUES.md)의 해당 시점만 복원해 되돌릴 수 있다.

### 2026-12-28 · 새 빌드의 T02-L 재시험 준비 점검

- 새 빌드의 모의 회귀와 Windows 격리 검사, 전용 구독 대조 및 사용자 확인 결과를 [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 기록했다. 모델 요청과 결제 설정 변경은 없었다.
- 점검 기록은 세 문서의 해당 항목만 복원해 되돌릴 수 있다. 설치본과 로그인에는 영향이 없다.

### 2026-12-28 · Codex 0.180.0-alpha.5.1 호환성 검증

- [격리 규칙](src/providers/isolation.ts)과 [전용 프로필 검사](scripts/profiles.mjs)에 제품명·전체 빌드 일치를 적용했다. 기존 차단 기능 18개를 유지하고 32개를 추가했다. 빈 홈에서 읽기 전용, 로그인 셸 금지, 하위 에이전트 차단과 기능 목록을 대조한다. [내부 실행 백엔드와 명령 도구 등록의 차이](docs/profile-isolation.md)를 기록했다.
- [Windows 통합 시험](tests/isolation.win.mjs), [합성 설정 시험](tests/isolation.test.ts)과 [계정 대역](tests/account.test.ts)을 보강했다. 검증 후 빌드 변경, 미확인 기능 활성, 도구 또는 임의 설정 누락 시 요청을 막는다. 설치본·개인 설정·관리 정책·기존 로그인은 변경하지 않았다.
- 되돌리려면 이번 빌드 대응에 해당하는 실행기·검사·시험과 문서 변경분만 함께 복원한 뒤 다시 빌드한다. 직전의 진단 보완과 사전 차단 기록은 유지한다. 이전 버전 기준에서는 현재 설치본이 다시 차단된다.

### 2026-12-28 · T02-L 실행 전 버전 불일치 진단

- [빈 프로필 격리 시험](tests/isolation.win.mjs)에서 진단 명령의 실패 단계와 표준 오류, 버전 표준 출력 불일치를 [기존 고정 분류](src/providers/failure.ts)로 구분했다. 원문과 경로는 출력하지 않는다. 승인 버전과 실제 실행기의 차단 기준, 계정·결제 설정은 유지했다.
- [진행 대장](PROGRESS.md)과 [Q-02](ISSUES.md)에 모델 호출 전 차단과 이전 실연동 실패를 분리해 기록했다. 되돌릴 때는 격리 시험의 진단 분기와 이번 세 문서의 해당 기록만 복원한다. 로그인이나 프로필 변경은 필요 없다.

### 2026-12-28 · T02-L 승인 전 전용 구독 재확인

- [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 공식 CLI 조회와 사용자 직접 확인을 구분하고 다음 시험의 승인 범위를 정리했다. 모델 요청과 설정 변경은 없었다.
- 이번 기록은 세 문서의 해당 점검 부분만 되돌릴 수 있다. 실행기나 전용 프로필에는 영향을 주지 않는다.

### 2026-12-28 · BUG-013 검토와 다음 실연동 조건 점검

- 기존 [표준 오류 시험](tests/process.test.ts)에 분할한 합성 결제 경고와 최초 취소 시점 검사를 추가했다. 실행 코드의 중단 정책은 유지했다. [진행 대장](PROGRESS.md)과 [이슈](ISSUES.md)에 점검 결과와 진단의 한계를 기록했다.
- 이번 점검만 되돌리려면 위 시험의 분할 경고·취소 시점 검사와 관련 기록만 분리한다. 앞선 재시험 중단 기록과 BUG-013의 진단 구분은 유지한다.

### 2026-12-28 · BUG-013 출력 경로와 검사 위치 구분

- [오류 분류](src/providers/failure.ts), [스트림 검사](src/providers/stream.ts), [프로세스 처리](src/providers/process.ts), [병렬 시험](src/providers/trial.ts)에 고정된 검사 위치를 추가했다. 표준 오류와 응답 사건·항목·하위 종류·단계 등을 구분한다. 실연동 모델의 표준 오류는 검사 후 누적하지 않는다.
- [모의 실행기](src/providers/mock-process.ts)에서도 실연동과 동일한 중단 조건을 적용해 시험할 수 있다. 실연동에는 항상 이 조건을 적용한다. [프로세스 시험](tests/process.test.ts)과 [병렬 모의 시험](tests/trial.test.ts)에서 차단·취소와 원문 미노출을 검증했다.
- 되돌릴 때는 위 파일의 검사 위치 추가와 모의 시험 변경만 분리한다. 앞선 재시험의 미확인 사건 차단과 양쪽 중단 처리를 유지한다. 두 작업이 같은 파일에 있으므로 직전 커밋으로 일괄 복원하지 않는다.

### 2026-12-28 · T02-L 미확인 신호 즉시 중단

- 승인된 합성 예산 A 재시험은 Codex의 미확인 신호로 중단했다. 두 제공자에 각 1건씩 시도했고 후속 전달은 없었다. 사후 사용자 화면 대조 결과와 미확인 범위는 [진행 대장](PROGRESS.md)과 [BUG-013](ISSUES.md)에 기록했다.

- [응답 검사](src/providers/stream.ts)에 실연동 전용 사건 검사를 적용했다. [실행기](src/providers/process.ts)는 알 수 없는 사건이나 표준 오류 진단을 받으면 상대 프로세스에도 중단을 요청한다. [병렬 시험](src/providers/trial.ts)에서 응답 손상·검산 불일치도 즉시 중단한다.
- [대역 시험](tests/process.test.ts)에 정상 흐름과 첫 신호 취소를 추가했다. [Windows 시험](tests/windows.test.ts)의 출력 합산 사례에서는 미확인 진단이 먼저 중단을 유발하지 않도록 두 채널의 순서를 바꿨다. 합산 한도와 기대 오류는 유지했다.
- 이전 동작은 별도 작업 폴더의 `3a0b292`에서 모의 실행으로만 비교한다. 이 변경을 되돌리면 알 수 없는 부가 사건도 즉시 중단해야 하는 재시험 조건을 충족하지 못한다.

### 2026-12-28 · T02-L 재시험 사전 점검

- [진행 대장](PROGRESS.md)과 [BUG-012](ISSUES.md)에 전용 구독 대조, 사용자 직접 확인과 조회 전후 격리 검사 결과를 구분해 기록했다. 실제 재시험을 실행하지 않았다.
- 이 기록만 되돌리려면 해당 문서 3개의 이번 점검 부분만 복원한다. 실행 코드와 로그인·구독 설정은 이 기록에 영향을 받지 않는다.

### 2026-12-28 · BUG-012 도구 신호 분류와 Claude 플러그인 격리

- [응답 검사](src/providers/stream.ts)와 [오류 표시](src/providers/failure.ts)에서 초기 목록과 상태, 요청, 권한 거부, 활동과 사용 보고를 구분한다. 도구 신호에 대한 중단 기준을 유지하고 중첩된 메시지와 두 제공자의 추가 사건 형식을 검사한다.
- [Claude 세션 설정](src/providers/isolation.ts)과 [Windows 실행기](src/providers/windows.ts)에 내장 확장 3개 비활성화, 자동 등록 차단, 임시 경로 분리와 결과 채택 전 재검사를 추가했다. [진단과 로그인](scripts/profiles.mjs), [시험 환경 검사](src/check-live.ts)에서도 차단 경로를 검사한다. 기존 로그인·구독·개인 설정은 유지했다.
- [사용자 승인 보관](scripts/claude-plugin-record.ps1)으로 전용 홈의 원본 폴더 한 개를 같은 전용 경로 안에 분리했다. 위치 확인과 복구 명령은 [격리 문서](docs/profile-isolation.md)에 기록했다. 원위치로 복구하면 전용 홈 검사가 다시 차단된다.
- 되돌릴 때는 모의 실행을 유지하고 위 코드와 관련 시험의 이번 변경 부분만 검토한다. 이전 T02-L 작업과 미커밋 파일을 함께 초기화하지 않는다. 코드 변경 철회와 원본 폴더 복구는 독립적이다.

### 2026-12-28 · T02-L 예산 A의 병렬 실행과 중단

- [Windows 시험 환경](src/providers/trial-host.ts)에 서명·해시·경로·격리 검사와 작업별 구독 확인을 연결했다. 예산 A만 허용하고 제공자별 최대 2건, 합계 최대 4건을 검사한다. 첫 두 프로세스가 겹치지 않으면 추가 요청을 중단한다.
- 분할된 표준 오류와 제어 사건의 위험 신호를 즉시 전달해 병렬 작업도 취소한다. 실제 시험은 2건 시도 후 중단했다. [BUG-012](ISSUES.md) 이후의 진단은 제공자와 고정 신호 종류만 표시한다. 재호출 없이 모의 시험으로 검증했다.
- 실제 시험을 중지하려면 기본 모의 앱 또는 `npm run demo`를 사용한다. 이전 코드 확인에는 별도 작업 폴더에서 `3cbff1c`를 모의 전용으로 사용한다. 코드 복원은 이미 보낸 요청과 CLI가 생성한 프로필 자료에 영향을 주지 않는다.

### 2026-12-28 · 구독 점검과 하위 에이전트 차단

- [고정 실행 조건](src/providers/isolation.ts)에 GPT-6.3 Astra·Ultra와 `agents.enabled=false`를 지정했다. Claude는 Pro 기본 조합인 Opus 5.6·medium을 고정하고 하위 에이전트, 분기, 보조 모델, 도구, Fast, 자동 대체와 추가 턴을 제한했다.
- `npm run check:subscription`으로 두 전용 계정의 인증과 일치 여부, Codex 모델·강도·한도·크레딧을 확인한다. [작업별 직접 확인](ACCOUNT_POLICY.md)이 빠지면 실제 시험을 보류한다. [BUG-011](ISSUES.md)의 위임·추가 사용 신호를 차단하고 Windows 격리와 모의 회귀 시험을 추가했다.
- 사용을 중지하려면 모의 앱이나 `npm run demo`를 사용한다. 코드 변경을 되돌릴 경우 별도 작업 폴더에서 기준 커밋 `17b7dd1`을 모의 전용으로 사용한다. 개발 설정, 전용 로그인과 앱 DB를 복원할 필요가 없다.

### 2026-12-28 · 기존 Codex 설정의 선택적 모의 적용

- [전용 프로필 격리 방안](docs/profile-isolation.md)에 개발·로그인·진단·모델 실행의 경계와 차단 시 확인 절차를 기록했다.
- `npm run check:profile`을 추가했다. 로컬 Python 표준 라이브러리로 모델·추론 강도와 등록한 지침만 선별한다. GPT 모의 요청에만 한 번 적용하며 실제 실행기와 개발 프로필은 변경하지 않는다. `npm run test:profile`은 합성 파일만 사용한다.
- 사용을 중지하려면 `npm run demo` 또는 기본 앱을 사용한다. 사용자 설정 파일, 프로필, DB를 복원할 필요가 없다. 코드만 되돌릴 때는 이번 명령·[전처리기](scripts/codex_preferences.py)·[모의 실행기](src/providers/preferences.ts)·관련 시험과 안내 변경을 분리해 제외하고 기존 전용 프로필 격리 변경은 유지한다.

### 2026-12-28 · 05 착수 전 Windows 실행 격리와 계정 변경 감지

- [실행 환경](src/providers/windows.ts)과 [고정 옵션](src/providers/isolation.ts)을 분리했다. 제공자별 프로필과 일회용 작업 폴더를 사용한다. 설치 경로 변경, 자동 설정, 상위 지침과 예상 밖 도구 개입을 차단한다.
- [계정 대조](src/providers/account.ts)에서 임시 키로 생성한 비교값을 한 작업 동안만 보관한다. 두 계정과 구독·과금 조건을 재확인해 변경이 있으면 요청과 확정을 차단한다. [출력 검사](src/providers/stream.ts)에서 추가 사용과 외부 도구 신호도 확인한다.
- `npm run test:isolation`은 빈 프로필 시험이다. 별도 허가를 받은 `npm run check:accounts`는 전용 프로필의 공식 인증과 연속 대조만 수행한다. 모델 요청은 계속 보류한다. 로그인 브라우저의 임시 폴더 잔류 문제와 조치 사항은 [BUG-010](ISSUES.md)에 기록했다.
- 되돌리려면 별도 작업 폴더에서 기준 커밋 `dcdb017`을 모의 전용으로 실행한다. 기존 앱 DB와 개인 개발 설정은 변경하지 않았다. Git 복원으로 별도 로그인은 해제되지 않는다. 전용 프로필을 쓰지 않으려면 해당 프로필의 진단 사용을 멈추고 필요한 경우 공식 계정 화면에서 세션을 확인한다.

### 2026-12-28 · 05 착수 전 협업 중 과금 조건 재검사

- `src/providers/trial.ts`에서 한쪽의 과금·한도·격리 조건 또는 실행 파일이 바뀌면 상대에게 보낼 다음 요청도 차단한다. 이미 확인된 응답은 유지한다.
- `tests/trial.test.ts`에 병렬 시작 사이와 검토·수정 인증 전후의 변경 시험 5개를 추가했다. 자동 시험 113개 통과. [진행 대장](PROGRESS.md)과 [BUG-007](ISSUES.md)에 재현·검증 근거를 남겼다. 실연동은 보류했다.
- 되돌릴 때는 별도 작업 폴더에서 04 기준 `6abbbb3`을 모의 전용으로 실행한다. 이전 버전은 조건 변경 누락이 있으므로 실연동을 활성화하지 않는다. DB와 계정 설정 변경은 없다.

### 2026-12-27 · 04 모의 협업과 SQLite 복구

| 구분 | 파일과 변경 사항 |
|---|---|
| 배정과 검토 | `src/core/room.ts`, `src/core/collaboration.ts`, `src/core/room-state.ts`, `src/providers/room-mock.ts`. 두 모의 실행기에 독립 입력과 검증한 상대 요약을 전달한다. 권한 부족 시 배정을 보류하고 예산과 공지 기한을 검증한다. 최대 2회·6건 후에는 사용자 판단을 기다린다. |
| 실행과 저장 | `src/main/index.ts`, `src/main/window.ts`, `src/main/session.ts`, `src/main/ipc.ts`, `src/preload/index.cts`, `src/storage/sqlite.ts`. 사용자별 SQLite, 프로젝트 분리, 중복 방지, 새 승인과 이전 응답 보존, 저장 오류 시 중단을 구현했다. |
| 화면 | `src/renderer/`의 `app.tsx`, `Panels.tsx`, `Review.tsx`, `presentation.ts`, `style.css`. 3열 4영역과 좁은 창의 탭을 유지했다. 프로젝트 전환·검색, 권한과 이견 선택, 재개 전 전달 범위 및 결과 표시 변경을 추가했다. |
| 실행 명령 | `package.json`, `scripts/desktop.mjs`, `scripts/electron.mjs`. 개발 창과 시험 창의 실행 환경을 분리된 자식 프로세스에서 구성하고 `test:recovery`를 추가했다. 새 패키지는 없다. |
| 검증 | `tests/`의 `collaboration.test.ts`, `storage.test.ts`, `recovery.test.ts`, `session.test.ts`, `ipc.test.ts`, `room.e2e.mjs`, `flows.e2e.mjs`, `collaboration.e2e.mjs`, `restart.mjs`, `restart.e2e.mjs`. 모의 입력, 상태 전이, DB 오류, 화면과 비정상 종료 복구를 시험한다. |
| 안내와 판정 | [실행 안내](README.md), [시험 계획](TEST_PLAN.md), [진행 대장](PROGRESS.md), [이슈 및 복구](ISSUES.md), 이 변경 이력. T04-A~C 통과, T04-L 미실행. |

**되돌리기** 앱을 닫고 [자료 복구 절차](ISSUES.md)에 따라 DB와 보조 파일을 보존한다. 사용자 변경을 유지하려면 03 커밋 `3548d35`를 별도 작업 폴더에서 빌드한다. 03은 DB를 읽지 않는다. 04로 돌아올 때 검증된 DB 사본의 프로젝트와 마지막 응답부터 대조한다. 앱 데이터와 시험 캡처는 커밋하지 않는다.

### 2026-12-27 · 03 Windows 모의 업무 화면

| 구분 | 파일과 변경 사항 |
|---|---|
| 실행과 빌드 | `package.json`, `package-lock.json`, `tsconfig.json`, `tsconfig.build.json`, `scripts/desktop.mjs`. Electron 45.8.2, React·React DOM 19.3.1, 타입 패키지, esbuild 0.28.2를 프로젝트에 고정했다. |
| 화면과 실행기 연결 | `src/core/room.ts`, `src/main/index.ts`, `src/main/window.ts`, `src/main/ipc.ts`, `src/preload/index.cts`. 창별 모의 세션, 발신자·채널·입력 검증, 로컬 자원 제한과 구독 해제를 적용했다. |
| 모의 작업 | `src/main/session.ts`, `src/providers/room-mock.ts`. 02의 모의 실행기와 스트림 형식을 재사용한다. 중복 방지, 일시정지·재개, 취소, 선택 재시도, 인증 필요와 승인·거절을 구분한다. |
| React 화면 | `src/renderer/`의 `index.html`, `app.tsx`, `Workspace.tsx`, `Panels.tsx`, `Icons.tsx`, `presentation.ts`, `style.css`, `workspace.css`. 왼쪽 업무요청과 가운데 공동조율은 전체 높이를 사용하며 오른쪽 위는 GPT, 아래는 Claude다. |
| 시험 | `tests/session.test.ts`, `tests/ipc.test.ts`, `tests/room.e2e.mjs`, `tests/flows.e2e.mjs`. 77개 자동 시험과 두 기기 배율의 앱 시험 통과. 검산 결과는 9명, 18,000,000원이다. |
| 안내와 기록 | `README.md`, `TEST_PLAN.md`, `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`. [설치·실행](README.md), [검증 범위](PROGRESS.md)와 [실행 오류 조치](ISSUES.md)를 기록했다. |

03 인계 전에 Windows 회귀 시험과 [Electron 내장 SQLite 점검](ISSUES.md)을 마쳤다. 점검을 위한 추가 패키지 설치나 앱 저장 방식 변경은 없었다. 04의 협업·저장·복구 구현은 다음 단계에 남겨 두었다.

되돌릴 때는 앱을 닫고 기준 커밋 `4574f15`와 대조해 이번 변경분만 복원한다. 새 파일은 이후 편집 내용을 보존한 뒤 위 목록에서 03에 추가된 것만 제외한다. 기존 소스와 [화면 미리보기](docs/layout.html)는 유지한다. 이전 잠금 파일로 재설치할 때는 별도 작업 사본에서 `npm ci --ignore-scripts` 후 01·02 시험 66개를 확인한다.

### 2026-12-27 · 03 착수 전 화면 배치 변경

- 왼쪽 ① 업무요청과 가운데 ② 공동조율은 전체 높이를 쓰고 오른쪽 열만 위 ③ GPT와 아래 ④ Claude로 나눈다. [배치 미리보기](docs/layout.html)는 브라우저에서 열 수 있다.
- `UI_DESIGN.md`, `prompts/03-ui.md`, `prompts/04-collaboration.md`에 위치와 역할 교체 기준을 맞췄다. `REQUIREMENTS.md`, `TEST_PLAN.md`, `CLAUDE.md`의 검수 기준과 `README.md`, `PROJECT.md`, `DEVELOPMENT_PLAN.md`, `ARCHITECTURE.md`의 안내를 갱신했다.
- `PROGRESS.md`와 `ISSUES.md`에 미리보기 검사와 남은 앱 검증을 구분했다. 01~02 시험 66개 통과. 앱 코드와 의존성 변경 없음.
- 되돌릴 때는 `ab679fb`와 비교해 위 문서와 이력에서 이번 배치 변경분만 복원하고 새로 추가한 `docs/layout.html`만 제거한다.

### 2026-12-27 · 03 착수 전 설치 및 Windows 동작 점검

- 01과 02 구현을 원격에 반영했다. 02 구현 커밋은 `cab54fb`다. 후속 점검 기록은 `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에 한정한다.
- Codex 0.178.0-alpha.5의 서명·옵션을 확인했다. [Anthropic 공식 설치 안내](https://code.claude.com/docs/en/setup)에 따라 WinGet 사용자 범위로 Claude Code 2.1.356을 설치하고 해시·서명·옵션을 확인했다. 설치 프로그램이 사용자 PATH에 명령 별칭 경로를 추가했다. 프로젝트 의존성과 전역 npm 설정은 그대로다.
- Windows에서 합성 자식으로 실제 작업 폴더와 프로세스 트리 정리를 확인했다. 공급자 모델 호출과 T02-L은 수행하지 않았다. 계정 원문·식별자·개인 경로는 기록하지 않는다.
- 점검 기록만 되돌릴 때는 이 항목과 두 대장의 대응 항목만 복구한다. Windows 설치를 별도로 취소하려면 본인이 원할 때 `winget uninstall --id Anthropic.ClaudeCode --exact`를 사용한다. 사용자 인증·설정 파일을 직접 지우지 않는다.

### 2026-12-27 · 02 CLI 실행기와 모의 양방향 검산

| 구분 | 내용 |
|---|---|
| 목적 | R03 모의 오류 분류·차단, R04 실연동 전 준비. 01 모의 데모 유지. 기준 커밋 `92c89c8`, 의존성 변경 없음 |
| 진입점 | `package.json`, `src/check-live.ts`. `npm run check:live` 기본 실행은 준비 안내만 출력하며, 승인된 설치 설정이 없어 실제 실행 옵션도 차단한다. |
| 실행기 | `src/providers/cli.ts`, `src/providers/process.ts`, `src/providers/windows.ts`, `src/providers/mock-process.ts`. 입력별 1회 실행, 표준 입력, 120초·출력 합계 4MiB 상한, Windows 전용 작업 공간과 프로세스 트리 정리, 합성 대역 분리 |
| 검증·교환 | `src/providers/readiness.ts`, `src/providers/stream.ts`, `src/providers/failure.ts`, `src/providers/trial.ts`. 인증·조건 검사, JSONL 파싱과 오류 분류, 합성 예산 A의 인원·금액만 교환하고 로컬에서 검산 |
| 시험 | `tests/fixtures/cli.ts`, `tests/fixtures/readiness.ts`, `tests/process.test.ts`, `tests/readiness.test.ts`, `tests/stream.test.ts`, `tests/trial.test.ts`, `tests/windows.test.ts` |
| 근거 | `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md` 갱신. 01 회귀 20개, T02-A 32개, T02-B 14개 통과. [중간 실패와 재시험](PROGRESS.md) 및 [BUG-002~004](ISSUES.md) 기록 |
| 계정·자료 | 실제 CLI 실행·계정 조회·모델 호출·외부 전송 없음. Codex 확장 내 파일은 버전 공란, Claude 명령 미발견으로 두 CLI 버전 미확인. T02-L은 Q-02·Q-03과 별도 승인 전까지 미실행 |
| 되돌리는 방법 | 01 기준과 대조해 이후 사용자 수정이 없는 02 추가 파일만 별도 보관하고 `package.json`의 추가 스크립트와 세 대장의 02 변경만 되돌린다. `dist/`의 02 생성물은 제외하고 다시 빌드한다. 잠금 파일과 01 소스는 그대로 둔다. |

### 2026-12-27 · 02 착수 전 Git 연결과 01 재검증

- 로컬 Git 저장소를 `main`으로 초기화하고 지정된 공개 저장소를 `origin`으로 등록했다. 첫 등록·조회 시 실행 환경의 제한이 있었으며 재시도 후 두 작업 모두 성공했다.
- 01의 문서·설정·소스·시험 34개를 로컬 첫 커밋 범위로 정했다. 준비 기록은 `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`에만 반영했다. 기존 앱 코드와 의존성은 그대로다.
- 01 공통 명령 4개 성공, 모의 시험 20개 통과. 원격 조회 당시 브랜치와 태그가 없었다. 소스 푸시, 계정 로그인, 모델 호출, 02 구현은 하지 않았다.
- 연결만 해제할 때는 `git remote remove origin`을 사용한다. 로컬 커밋과 파일은 유지된다. 준비 기록을 취소할 때는 위 세 문서의 이번 변경만 되돌린다.

### 2026-12-27 · 01 환경과 모의 예산 검산 · 0.1.0

| 구분 | 내용 |
|---|---|
| 변경 목적 | R01·R02 및 R06의 중복·취소 처리. `npm run demo`에서 두 모의 응답과 취소 인원을 뺀 지급 예정액을 표시한다. |
| 설정 추가 | `.gitignore`, `package.json`, `package-lock.json`, `tsconfig.json`, `tsconfig.build.json`. 프로젝트 로컬 개발 의존성과 Node 내장 시험을 사용한다. |
| 소스 추가 | `src/core/contracts.ts`, `src/core/budget.ts`, `src/core/task.ts`, `src/providers/mock.ts`, `src/demo.ts`. 별도 입력 없이 예산 A를 사용하며 인원과 단가를 변경할 수 있다. |
| 시험 추가 | `tests/fixtures/budgets.ts`, `tests/offline.test.ts`, `tests/budget.test.ts`, `tests/task.test.ts`. 합성 자료만 사용한다. |
| 기록과 생성물 | `PROGRESS.md`, `ISSUES.md`, `CHANGELOG.md`를 갱신했다. `node_modules/`와 `dist/`는 로컬 설치·빌드 생성물이다. |
| 검증 | T01-A~C 20개 통과. 정적 검사·빌드·기본 데모와 인원 변경 데모 통과. 초기 캐시 조회 실패와 진입점 작성 전 타입 오류는 [진행 대장](PROGRESS.md)에 재시험과 함께 기록했다. |
| 계정·데이터 영향 | 공식 CLI 실행·로그인·모델 요청·결제 설정·외부 전송 없음. DB와 사용자 자료는 사용하지 않았다. |
| 되돌리는 방법 | 이전 상태는 문서 묶음 1.0이다. 다른 수정이 없는지 확인한 뒤 위에 열거한 새 파일과 이 단계의 로컬 생성물만 별도 보관하고, 세 기록 문서에서 01 관련 변경만 되돌린다. 기존 폴더나 ZIP 전체를 덮어쓰지 않는다. |
| 남은 문제 | [이슈](ISSUES.md) BUG-001은 캐시와 잠금 파일로 해결했다. 실제 CLI 설치·구독·비용 경로(Q-02·Q-03)는 미검증이다. 02 구현은 시작하지 않았다. |

### 작성 양식

다음 표를 복사하고 제목을 ‘작업일 · 단계 · 변경 요약’으로 바꾼다. 같은 단계에서 여러 번 고쳤다면 변경 단위를 나눠 남긴다.

| 구분 | 남길 정보 |
|---|---|
| 변경 목적 | 사용자에게 달라지는 동작, 요구사항 ID |
| 적용 범위 | 실제 변경한 파일, 영향받는 기능, 빌드 식별자 |
| 검증 | 시험 ID와 실제 결과, 미실행 사유, [진행 대장](PROGRESS.md) 근거 |
| 계정·데이터 영향 | 새 권한, 외부 전송, 과금 가능성, DB 변경 및 백업 여부 |
| 되돌리는 방법 | 이전 호환 버전, 적용 취소 범위와 데이터 복원 방법 |
| 남은 문제 | [이슈](ISSUES.md) ID와 다음 단계 의존성 |

실패한 변경도 진단에 필요한 사실을 남긴다. 사용자의 다른 변경이 섞인 작업 트리 전체를 되돌리지 않는다. Git 커밋이 실제로 생성된 경우에만 커밋 식별자를 적는다. 원문 프롬프트·토큰·개인 식별정보를 복제하지 않는다.

## 2026-12-27 · 개발 기준서 1.0

- 프로젝트 기획과 구현 기준 13종, 단계별 실행 프롬프트 6종, [시작 안내](README.md)를 구성했다.
- Windows 개인용 앱, 제공자별 단일 활성 계정, 기본 모의 실행, 실사용 별도 점검을 기준으로 정했다.
- 두 가지 합성 사례와 단계별 인수 시험을 정의했다. 실행 결과는 최초 개발 시 [진행 대장](PROGRESS.md)에 남긴다.
- 적용 범위는 문서다. 계정 로그인, 프로그램 설치, 실제 업무 자료 처리는 수행하지 않았다.
