# 변경 이력

최신 변경부터 기록한다. 문서 묶음 버전과 앞으로 생성할 앱 버전을 별도로 관리한다. 개발 작업을 실제로 실행한 날짜와 변경 범위를 사용한다.

## 미출시 앱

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
