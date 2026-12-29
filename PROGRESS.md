# 개발 진행 대장

2026-12-27에 **04 모의 협업과 저장·복구**를 구현하고 Windows 11에서 T04-A~C를 통과했다. `npm run dev`로 3열 4영역 앱을 연다. `npm run demo`는 콘솔 예산 검산 전용이다. T02-L은 12월 28일 아홉 차례와 29일 00:16·00:44, 08:42~08:43 최초 및 재시도 3회, 09:25·16:54 별도 승인 각 1회 모두 첫 병렬 요청 중 중단했다. T04-L은 실행하지 않았다.

## 다음 작업

- 01·03은 완료했다. 02·04는 모의 경로 `PASS`, 전체 `PARTIAL`이다. 기본 시험 331개와 프로필 시험 11개를 통과했다. T02-L 첫 시험에서 모델 요청을 제공자별 1회씩 시도한 뒤 도구 관련 신호로 중단했다. [BUG-012](ISSUES.md)의 전용 홈 격리 문제를 보완했다.
- 기준 커밋은 01 `92c89c8`, 02 `cab54fb`, 03 `3548d35`, 04 `6abbbb3`이다. 04의 33개 변경 파일을 GitHub의 `main`에서 확인했다.
- 2026-12-28 03:08 KST 재시험은 [BUG-013](ISSUES.md)에서 중단했다. 이번 시험의 승인도 종료했다. T04-L은 T02-L 통과와 새 작업별 명시적 동의가 필요하다. 05는 별도 지시까지 보류한다.
- 17:11 KST의 [Q-02](ISSUES.md) 버전 차단은 Codex 0.180.0-alpha.5.1 호환성 검증으로 해소했다. 18:29 KST 새 빌드의 T02-L은 `FAIL`이다. Codex 미확인 표준 오류에서 두 프로세스가 종료됐다. 승인 1회는 종료됐으며 재호출과 05는 별도 지시 전까지 보류한다.
- 전체 제품 판정은 ‘개발 중’이며 배포할 설치 파일은 없다.
- 18:46 KST [BUG-013](ISSUES.md) 표준 오류 분류·중단 시험을 모의로 통과했다. 당시 구체적인 발신 원인은 미확인이다.
- 21:25 KST 세부 진단 적용 후 T02-L은 `FAIL`이다. Codex 표준 오류에서 일반 경고를 관측했다. 그때까지 검사가 끝난 응답 사건은 없었다. 이번 승인 1회는 종료했다.
- 21:43 KST [BUG-013](ISSUES.md) 초기 경고 유형·줄 경계·표준 출력 수신 구분을 모의 검증했다. 21:25의 실제 경고 원인은 미확인이다.
- 22:00 KST T02-L은 `FAIL`이다. Codex 설정 폐기 경고로 양쪽을 중단했다. 1회 승인은 종료했다. [BUG-013](ISSUES.md)의 첫 후보는 웹 검색 설정이며 정확한 키는 미확정이다. 사후 사용량·결제 화면 대조는 [Q-03](ISSUES.md)에서 관리한다.
- 22:13 KST [BUG-013](ISSUES.md)의 모델용 전용 옵션 전환과 빈 홈·모의 검증을 마쳤다. 실연동에서 경고가 사라졌는지는 미확인이다. T02-L 재시험과 05단계는 보류한다.
- 22:33 KST 전용 옵션 전환 후 T02-L은 `FAIL`이다. [BUG-014](ISSUES.md)의 Claude 표준 출력 하위 유형 검사에서 양쪽을 중단했다. 1회 승인은 종료했다. 양쪽 사용량 화면과 추가 과금 내역을 대조했다. 재호출과 05단계는 보류한다.
- 22:48 KST [BUG-014](ISSUES.md) 네 사건 구분과 최초 중단·개인정보 보호를 모의 검증했다. 22:33에 발생한 실제 사건은 미확정이다. T02-L 재호출과 05단계는 계속 보류한다.
- 23:07 및 별도 승인한 23:16 KST T02-L은 모두 `FAIL`이다. Claude 초기화 검사 완료 전에 미등록 시스템 사건에서 양쪽을 중단했다. 두 시험 합계 GPT 2건·Claude 2건 시도, 검증·교환·자동 재시도 0건이다. [BUG-014](ISSUES.md)의 정확한 유형은 미확정이다. 두 승인은 종료됐고 재호출과 05는 보류한다.
- 23:33 KST [BUG-014](ISSUES.md) CLI·SDK 차이를 대조하고 초기 MCP 오류와 중복 필드 차단을 검증했다. 두 결함이 실제 사건의 원인인지는 미확인이다. 추가 모델 요청 0건이다.
- 23:42 KST T02-L은 `FAIL`이다. 첫 병렬 단계에서 [BUG-014](ISSUES.md)의 미등록 시스템 사건을 확인해 양쪽을 중단했다. 1회 승인은 종료했다. 사용자가 [Q-03](ISSUES.md)의 양사 구독량 표시 변화와 추가 크레딧 차감·자동 충전·결제가 없음을 확인했다. 23:48 KST에 추가 구조 분류를 모의 검증했다. 재호출과 05단계는 보류한다.
- 2026-12-29 [BUG-014](ISSUES.md) 초기화 누락·반복 및 중단 후 격리 검사 누락을 보완했다. 미등록 사건은 모의로 후보 3개를 구분했으며 실제 발생 원인은 미확정이다. 비로그인 초기화 전용 점검에서 사건은 재현되지 않았다.
- 2026-12-29 00:09~00:10 KST 커밋 전 회귀·격리·구독 인증과 사용자 화면 확인을 마쳤다. 양쪽 자동 충전과 Claude 사용 크레딧은 꺼져 있고 Claude 5시간·주간 한도가 남아 있으며 Opus 5.6·Medium을 선택할 수 있다. 이번 점검은 실행 승인이 아니다. 재시험은 새 승인과 실행 직전 재확인이 필요하다.
- 2026-12-29 00:16 KST 별도 승인 T02-L은 `FAIL`이다. [BUG-014](ISSUES.md)의 최초 거부 사건은 초기화 전 `ui_invalidate`와 `ui.render`의 정확한 일치로 확인했다. 발생 주체는 미확정이다. 양쪽 각 1건 시도, 검산 완료·교환·자동 재시도 0건. 사후 대조 완료, 1회 승인 종료.
- 2026-12-29 00:32 KST [BUG-014](ISSUES.md)의 첫 갱신·초기화·세션 연속성 검사를 구현했다. 합성 시험은 통과했고 실제 사건의 전체 구조와 발생 주체는 미확인이다. 실연동 재호출과 05단계는 계속 보류한다.
- 2026-12-29 00:44 KST T02-L은 `FAIL`이다. [BUG-014](ISSUES.md)의 Claude 첫 갱신 구조 검사에서 중단했다. 각 1건 시도, 검산 완료·전달·추가 요청·재시도 0건이다. 00:45 사후 대조를 마쳤고 승인 1회는 종료했다.
- 2026-12-29 01:26 KST [BUG-014](ISSUES.md) 첫 갱신의 구조 불일치 원인 6종을 독립 분류하고 모의 검증했다. 00:44의 구체적인 원인은 미확정이다. 허용 기준은 유지했다. 실제 재호출과 05단계는 보류한다.
- 2026-12-29 08:27 KST `464b750`의 자동 사전 점검은 통과했다. 화면 확인과 재시도 범위를 기다리는 동안 T02-L은 `NOT_RUN`이었다. 이후 사용자가 직전 조건을 확인하고 이번 시험에만 제한된 재시도를 승인했다.
- 2026-12-29 08:42~08:43 KST T02-L은 `FAIL`이다. 최초와 재시도 3회 모두 Claude 첫 갱신에서 `extra`만 검출해 양쪽을 중단했다. GPT·Claude 각 4건 시도, 검산 완료와 상호 전달 0건이다. [BUG-014](ISSUES.md)에 회차별 근거를 남겼다. 이번 승인 종료, 실연동 재호출과 05단계 보류.
- 2026-12-29 09:01 KST [BUG-014](ISSUES.md)의 `extra`를 설치본의 빈 입력에서 재현했다. 선택적 출력 시각 검사와 위장 차단을 구현했다. 설치본 첫 갱신과 모의 검산은 통과했다. 이전 실연동 `FAIL` 유지, 수정 후 T02-L `NOT_RUN`.
- 2026-12-29 09:06~09:08 KST [BUG-014](ISSUES.md)의 코드와 네 회차 기록을 대조했다. 두 전용 계정 구독 인증·설치 격리 및 시각 검사 통과. 다음 T02-L의 자동 점검만 완료했으며 모델 요청 0건이다. 08:42~08:43의 재시도 예외는 끝났다. 기본 한도는 제공자별 2건·합계 4건이며 이상 신호 발생 시 자동 재시도 없이 양쪽을 중단한다.
- 2026-12-29 09:18 KST [Q-03](ISSUES.md)의 08:42~08:43 사후 대조 완료. 09:07 자동 점검과 사용자 확인을 합쳐 다음 T02-L의 준비 항목을 모두 확인했다. 당시 `433f34d` 기준 수정 후 실연동은 `NOT_RUN`이었다.
- 2026-12-29 09:25 KST T02-L은 `FAIL`이다. [BUG-014](ISSUES.md)의 첫 화면 갱신과 기록 시각 검사를 통과한 뒤 [BUG-015](ISSUES.md)의 실행기 또는 작업 공간 정리 확인 실패로 종료했다. GPT·Claude 각 1건 시도, 검산 완료·교환·재시도 0건. 사후 Claude 전용 프로필은 로그인 필요로 표시됐다. 1회 승인 종료, 실제 재호출과 05단계 보류.
- 2026-12-29 10:29 KST [Q-03](ISSUES.md)의 09:25 시험 사후 화면 대조 완료. [BUG-015](ISSUES.md) 최초 신호·정리 실패 분리와 Claude 미로그인 판정 근거 5종을 모의 검증했다. 실제 최초 원인은 미확인이다. 이번 보완 후 실연동 `NOT_RUN`.
- 2026-12-29 13:15~13:16 KST [Q-02](ISSUES.md) Claude 전용 프로필의 공식 상태가 미로그인으로 확인됐다. 판정 근거는 `status`다. 실연동 준비 `BLOCKED`. 재로그인·모델 요청·05단계 보류.
- 2026-12-29 13:44~14:13 KST 사용자 요청으로 Claude 전용 구독 로그인 창을 열었다. 본인이 로그인한 뒤 [Q-02](ISSUES.md)의 Claude 구독 인증과 연속 2회 대조, [BUG-010](ISSUES.md)의 정상 종료 후 격리 검사를 통과했다. 모델 요청과 05단계는 계속 보류한다.
- 2026-12-29 16:54 KST T02-L `FAIL`. [BUG-014](ISSUES.md)의 Claude 기록 시각 범위 오류가 최초 신호였다. [BUG-015](ISSUES.md) 정리 실패 보고 없이 양쪽 종료. GPT·Claude 각 1건 시도, 교환·재시도 0건, 최종 검산 미실행. 양사 사후 인증·격리와 [Q-03](ISSUES.md) 화면 대조 완료. 1회 승인 종료, 실제 재호출과 05단계 보류.
- 2026-12-29 17:40 KST [BUG-014](ISSUES.md)의 `write_order` 사건·시각 방향 분류와 [BUG-015](ISSUES.md) 정리 실패 시 최초 신호 보존을 모의 검증했다. 16:54의 실제 사건과 이탈 방향은 미확정이다. 변경 후 T02-L `NOT_RUN`. 실제 AI 호출과 05단계는 계속 보류한다.
- 2026-12-29 17:50 KST [BUG-014](ISSUES.md) 비로그인 설치본 네 번째 시험에서 `refresh / after_check` 재현. 첫 이상에서 중단했다. 별도 정리 확인 실패 후 잔류는 미검출. [시계 대조](ISSUES.md)에서 프로세스 간 시각 차이를 확인했다. 이번 작업의 실제 모델 요청 0건. 05단계 보류.
- 2026-12-29 19:09 KST [BUG-014·015](ISSUES.md) 공통 Windows UTC와 종료 확인 순서 보완. 비로그인 설치본 5/5 통과, 합성 트리 종료·닫힘 확인. 수정 후 T02-L `NOT_RUN`. 실제 모델 요청과 05단계 보류.
- 2026-12-29 20:07 KST [BUG-015](ISSUES.md)의 전용 계정 점검 중 임시 상위 폴더 보존을 보완했다. 두 전용 계정의 구독·한도·추가 과금 차단·격리 사전 점검을 통과했다. 실행 승인은 없으며 수정 후 T02-L은 `NOT_RUN`이다.
- 다음 T02-L은 새 1회 승인과 실행 직전 조건 재확인이 필요하다. 승인 전에는 모의 실행을 유지하고 05단계를 보류한다.

05를 별도 요청할 때만 사용할 입력문

> VS Code에서 이 프로젝트의 prompts/05-tools.md를 읽고 05단계만 구현해 줘. 임시 작업 폴더와 모의 커넥터로 권한 경계를 검증하고 결과를 기록한 뒤 멈춰 줘.

## 단계별 현황

| 단계 | 전체 상태 | 모의·필수 시험 | 실연동 시험 | 마지막 확인 및 다음 행동 |
|---|---|---|---|---|
| [01 환경](prompts/01-environment.md) | DONE | PASS | — | 2026-12-27 · T01-A~C 20/20 재확인 |
| [02 실행기](prompts/02-cli.md) | PARTIAL | PASS | FAIL | 2026-12-29 · T02-A 32개, T02-B 237개 및 합성 프로필 11개 통과. 16:54 실연동 시각 범위 오류. 17:50 비로그인 설치본에서 첫 갱신의 시각 초과 재현. 19:09 공통 UTC 적용 후 빈 입력 5/5 통과. 수정 후 실연동 미실행 |
| [03 화면](prompts/03-ui.md) | DONE | PASS | — | 2026-12-27 · T03-A~C 11개 및 Windows 앱 모의 시험 통과. 실기 입력기와 시스템 설정은 Q-06 참조 |
| [04 협업](prompts/04-collaboration.md) | PARTIAL | PASS | NOT_RUN | 2026-12-27 · T04-A 8개·B 7개·C 16개 및 화면·디스크 복구 시험 통과. T04-L 보류 |
| [05 도구](prompts/05-tools.md) | TODO | NOT_RUN | — | 임시 폴더와 모의 커넥터 사용 |
| [06 설치본](prompts/06-release.md) | TODO | NOT_RUN | NOT_RUN | Windows 시험 환경과 산출물 확인 |

상태는 [개발 계획](DEVELOPMENT_PLAN.md)에서 정의한다. 별도 실연동 시험이 없으면 대시를 쓴다. `-L`만 미검증이면 해당 단계는 `PARTIAL`이며 모의 시험 상태를 별도로 남긴다.

## 시험 기록

아래 표에 시험별로 한 행씩 추가한다. 실행되지 않은 명령에 성공 시각을 적지 않는다. 이전 실패 기록을 지우지 말고 다시 시험한 행을 추가한다.

01의 환경은 Windows 11 x64 26H2 빌드 26300, PowerShell, Node.js 24.16.0 LTS(Krypton), npm 11.13.0이다. 빌드 0.1.0은 로컬 TypeScript 5.9.3, `@types/node` 24.19.1, 간접 의존성 `undici-types` 7.24.6, Node 내장 시험 도구를 쓴다. 시간대는 KST(UTC+09:00)다.

| 일시·시간대 | 단계·시험 ID | 모드·환경·빌드 | 명령 또는 수행 절차 | 기대값 | 관찰값 | 판정 | 근거·이슈 |
|---|---|---|---|---|---|---|---|
| 2026-12-27 20:45 KST | 01 환경 | Windows · 착수 전 | `Get-Location`, `Get-Command`, Node·npm·Git 버전, Git 작업 트리 확인 | 도구별 출처·유무 구분 | Node·npm은 Node.js 설치 폴더, Git 2.54.0.windows.1은 Git 설치 폴더. VS Code와 확장 내 Codex 발견, Claude 명령 미발견. Git 저장소 없음 | PASS | Q-01, Q-02 |
| 2026-12-27 20:46 KST | 01 설치 | 오프라인 · 0.1.0 | 잠금 전 `npm install --offline`, 날짜 제한 추가 재시도 | 캐시 설치 | 두 번 모두 `ENOTCACHED` | FAIL | BUG-001 |
| 2026-12-27 20:47 KST | 01 설치 재시험 | 오프라인 · 0.1.0 | 캐시 출처·무결성 검증, 잠금 파일 생성 후 `npm install --offline --ignore-scripts --no-audit --no-fund` | 3개 설치 | 설치 성공, `npm ls --all` 버전 일치 | PASS | BUG-001 |
| 2026-12-27 20:47~20:48 KST | 01 작성 중 정적 검사 | mock · 0.1.0 | `tsc --noEmit --pretty false`에서 오프라인 시험 진단 확인 | 모듈·타입 확인 | 진입점 생성 전 TS2307과 파생 TS7006 발생 | FAIL | `src/demo.ts` 구현 후 재검사 |
| 2026-12-27 20:49 KST | 01 정적 검사·첫 데모 | mock · 0.1.0 | `dist` 없음 확인 후 `npm run typecheck`, `npm run demo` | 오류 없이 자동 컴파일 및 A 완료 | 두 명령 종료 0, 9명·18,000,000원 | PASS | 진입점 구현 후 오류 해소 |
| 2026-12-27 20:50 KST | 01 공통 검사 | mock · 0.1.0 | `npm run typecheck`, `npm test`, `npm run build`, `npm run demo` | 4개 성공 | 모두 종료 0, 시험 20/20 | PASS | T01-A~C |
| 2026-12-27 20:51 KST | 01 재설치 | 오프라인 · 0.1.0 | `npm ci --offline --ignore-scripts --no-audit --no-fund`, `npm ls --all` | 잠금 파일 재현 | 3개 설치 및 버전 일치 | PASS | BUG-001 종료 |
| 2026-12-27 20:51 KST | T01-A | mock · 0.1.0 | `npm test`에서 빈 실행 경로·계정 환경, 자식 프로세스와 네트워크 함수 차단·집계 | 두 실행기 완료, 실제 호출 0건 | 모의 완료, 프로세스 0건·모델 포함 외부 요청 0건 | PASS | [오프라인 시험](tests/offline.test.ts) 1개 |
| 2026-12-27 20:51 KST | T01-B | mock · 0.1.0 | `npm test`에서 예산 A·B, 전원 취소, 취소 없음, 오류 입력 11건 | 작업 ID 공유·시도 분리, 정수 검산, 잘못된 입력 거부 | A 9명·18,000,000원, B 5명·1,500,000원, 전원 취소 0원. 잘못된 입력은 응답·결과 없음 | PASS | [예산 시험](tests/budget.test.ts) 15개 |
| 2026-12-27 20:51 KST | T01-C | mock · 0.1.0 | `npm test`에서 중복, 잘못된 작업·시도, 취소 뒤 완료, 검토 누락 재현 | 중복 반영 0건, 종료 상태 유지 | 순번 연속, 초안·기존 산출물 유지, 늦은 응답 무시. 검토 누락 시 실패 | PASS | [작업 시험](tests/task.test.ts) 4개 |
| 2026-12-27 20:51 KST | 01 최종 공통 검사 | mock · 0.1.0 | 재설치 후 `npm run typecheck`, `npm test`, `npm run build`, `npm run demo` | 모두 성공, 초안과 수정 구분 | 모두 종료 0, 20개 통과·실패 및 건너뜀 0개. 20,000,000원에서 취소 1명분 2,000,000원 감소 | PASS | [콘솔](src/demo.ts) |
| 2026-12-27 20:52 KST | T01-B 추가 확인 | mock · 0.1.0 | `npm run demo -- 7 2 300000` 후 `node dist/demo.js`로 경계 5건 실행, 전후 파일 목록·크기·수정 시각 비교 | B 통과, 정상 종료 0·잘못된 입력 종료 1, 산출 파일 없음 | B 통과. 전원 취소·취소 없음 종료 0, 취소 초과·소수·곱셈 초과 종료 1. 경계 실행 중 파일 변동 0건 | PASS | 빌드 이후 콘솔 직접 실행 |
| 2026-12-27 20:58 KST | 02 착수 전 · 01 재검증 | mock · Windows · 0.1.0 | 오프라인 `npm test`, `npm run typecheck`, `npm run build`, `npm run demo` | T01-A~C 및 공통 검사 통과 | 20/20 통과, 명령 모두 종료 0, 취소 1명 제외 후 9명·18,000,000원 | PASS | 02 시험과 분리 |
| 2026-12-27 20:58~20:59 KST | 02 착수 전 · Git 설정 | Windows · Git 2.54.0 | `git init --initial-branch=main` 후 `git remote add origin`, `git ls-remote` | 원격 등록·조회 | 초기화 성공. 첫 등록은 설정 쓰기 제한, 첫 조회는 네트워크 제한으로 실패 | FAIL | 각 명령의 실행 권한 확인 후 재시도 |
| 2026-12-27 20:59 KST | 02 착수 전 · Git 재확인 | Windows · Git 2.54.0 | 원격 등록 재시도, `git remote -v`, `git ls-remote --symref`, `git check-ignore` | 지정 주소와 원격 상태 확인, 생성물 제외 | 등록·조회 성공. 기본 브랜치 이름 main, 원격 브랜치·태그 0개. 로컬 대상 34개, ZIP·의존성·빌드 제외 | PASS | Q-01, 푸시 미실행 |
| 2026-12-27 21:03 KST | 02 착수 · T01-A~C | mock · Windows · 92c89c8 | `npm test`, `npm run demo` | 01 기준 재현 | 20개 통과, 9명·18,000,000원 | PASS | 착수 전 Git 변경 없음 |
| 2026-12-27 21:10 KST | 02 정적 검사 | mock · Windows · 02 작업본 | `npm run typecheck` | 오류 0건 | 시험의 Array.fromAsync가 ES2023 선언에 없어 TS2550 | FAIL | BUG-002 |
| 2026-12-27 21:11 KST | 02 정적 검사 재시도 | mock · Windows · 02 작업본 | 반복문으로 수정 후 `npm run typecheck` | 오류 0건 | TS2550 해소, 통합 시험 대역의 순환 추론 TS7022·TS7024 | FAIL | BUG-002 |
| 2026-12-27 21:11 KST | 02 공통 검사 | mock · Windows · 02 작업본 | 대역 타입 명시 후 정적 검사·시험·빌드·데모·준비 안내 | 모두 성공 | 59/59 통과, 모든 명령 종료 0 | PASS | BUG-002 종료 |
| 2026-12-27 21:12 KST | T02-A·B 추가 재현 | mock · Windows · 02 작업본 | 정상 결과와 표준 오류를 함께 주입하고 두 인증 직후 과금 조건 변경 | 양쪽 오류 검출 및 요청 0건 | 오류를 놓친 사례 2개, 다른 쪽 모의 요청 1건 발생. 추가 시험 3개 실패 | FAIL | BUG-003·004, 실제 요청 없음 |
| 2026-12-27 21:13 KST | T02-A·B 재시험 | mock · Windows · 02 작업본 | Node 내장 시험으로 [프로세스](tests/process.test.ts)와 [통합](tests/trial.test.ts)에서 ‘두 인증 직후’ 및 ‘표준 오류의 실패’만 선별, 정적 검사 | 회귀 3개 통과 | 표준 오류가 있으면 실패, 과금 조건 변경 시 양쪽 요청 0건, 정적 검사 통과 | PASS | BUG-003·004 종료 |
| 2026-12-27 21:14 KST | T02-A | mock · Windows · 92c89c8 + 02 | `npm test`에서 두 JSONL 형식, 지연·중단·실패·검산과 정리 시험 | UTF-8 분할·마지막 줄 복구, 잘못된 성공 차단, 대역 정리 | 32개 통과. 출력 합계 4MiB 경계, 축소한 제한 시간 10ms와 기본 120초 설정 확인. Windows 종료 성공·실패 구분 | PASS | [파서](tests/stream.test.ts) · [프로세스](tests/process.test.ts) · [Windows 대역](tests/windows.test.ts) |
| 2026-12-27 21:14 KST | T02-B | mock · Windows · 92c89c8 + 02 | `npm test`에서 경로·인증·과금·자동 도구·승인 변형 주입 | 차단 후 실행·대체·결제 없음 | 14개 통과. 사전 조건 차단 시 조회·모델 요청 0건, 인증 실패 시 모델 요청 0건, 중간 변경 시 완료분 보존 | PASS | [인증·조건](tests/readiness.test.ts) · [통합](tests/trial.test.ts) |
| 2026-12-27 21:14 KST | 02 최종 검사 | mock · Windows · 92c89c8 + 02 | `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm run check:live` | 모두 종료 0, 데모 모의 전용, 준비 안내만 출력 | 5개 성공. 01 20개와 02 46개 통과, 실패·건너뜀 0개. 데모 9명·18,000,000원, 안내에서 계정 조회 0건 | PASS | TypeScript 5.9.3 · Node 24.16.0 |
| 2026-12-27 21:14 KST | T02-A 빌드 확인 | mock · Windows · 92c89c8 + 02 | Node 읽기 제한 상태로 빌드된 runMockTrial과 합성 대역 실행 | 모의 4건 이내, 최종 검산 일치 | 10명·20,000,000원 초안에서 9명·18,000,000원으로 정정, 4건, 남은 대역 0개 | PASS | [합성 응답](tests/fixtures/cli.ts) |
| 2026-12-27 KST | T02-L | live · Windows · 02 작업본 | 미실행 | 별도 동의 후 실제 병렬 응답·교환과 비용 검증 | 승인 없음. 공식 설치·버전·인증·과금 차단 근거 미확보 | NOT_RUN | Q-02·Q-03 |
| 2026-12-27 21:19 KST | 02 커밋 전 재검증 | mock · Windows · 02 작업본 | 오프라인 정적 검사·시험·빌드·데모·준비 안내 | 5개 명령 종료 0 | 모두 성공, 66/66 통과. 데모 9명·18,000,000원. 실제 CLI와 계정은 사용하지 않음 | PASS | T02-L 보류 유지 |
| 2026-12-27 21:21 KST | 02 형상 관리 | Git · main | 선별 커밋, 일반 푸시, 로컬·원격 SHA 대조 | 원격에 두 단계 반영 | 02 구현 `cab54fb` 일치, 추적 시작, 원본 ZIP·의존성·빌드 제외 | PASS | GitHub 원격 조회 |
| 2026-12-27 21:22 KST | Q-02 Codex | Windows · CLI 도구 점검 | 서명·번들 대조, 임시 프로필로 버전·도움말 확인 | 지원 옵션 식별 | 서명 유효, 0.178.0-alpha.5, JSON·읽기 전용·표준 입력·인증 상태 명령 확인 | PASS | 모델 미호출 |
| 2026-12-27 21:23 KST | Q-02 Windows 격리 | Windows · cab54fb · 합성 입력 | 실행기에서 공급자 대신 Node 시험 자식으로 교체 | 격리 폴더에서 시작 | 경로 대소문자가 달라 실행 전 차단. 프로세스 0건 | BLOCKED | 실제 파일의 정규 경로로 재시도 |
| 2026-12-27 21:24 KST | Q-02 Windows 격리 재확인 | Windows · cab54fb · 합성 입력 | Windows 어댑터에 정규 경로 전달, 별도 Git 루트·표준 입력 검증, 정상 종료와 취소 | 하위 프로세스·작업 폴더 잔여 0개 | Node 시험 자식 정상 종료, 취소 시 자식과 그 하위 PID 모두 종료. 두 작업 폴더 정리 확인 | PASS | 실제 OS 시험, 공급자 동작은 대체 |
| 2026-12-27 21:25~21:26 KST | Q-02 Claude Code | Windows · CLI 도구 점검 | 공식 WinGet 사용자 범위 설치본 해시·서명 대조, 임시 프로필로 버전·도움말 확인 | 지원 옵션 식별 | 2.1.356, 해시 일치·서명 유효, 비대화형 출력·stream-json·verbose·tools·구독 로그인 명령 확인 | PASS | 모델 미호출 |
| 2026-12-27 21:59 KST | 03 착수 전 · 01~02 회귀 | mock · Windows · 0.1.0 | 오프라인 `npm run typecheck`, `npm test`, `npm run build` | 기존 검사 모두 성공 | 종료 0, 시험 66/66 통과 | PASS | 의존성·실행기 변경 없음 |
| 2026-12-27 22:00 KST | R05 배치 미리보기 | 로컬 HTML · Chrome | 1120×650에서 각 영역의 경계 대조 → 530×560에서 네 탭 순차 선택 → 다시 확대 | 왼쪽·가운데 전체 높이, 오른쪽만 상하 분할. 좁은 창에서 선택 영역 한 개 표시 | 처음과 복원 후 3열 일치, 탭 4개 모두 전환 성공 | PASS | [미리보기](docs/layout.html)만 확인. 앱 T03-A는 [Q-06](ISSUES.md) |
| 2026-12-27 22:01 KST | R05 문서 대조 | 로컬 · Node.js | 루트 문서 14개와 프롬프트 6개의 영역 번호·이전 배치 표현·내부 링크·표 검사 | 배치 일치, 링크와 표 오류 0건 | 내부 링크 198개, 표 33개 확인. 불일치 0건 | PASS | R05, T03-A, T04-A 기준 대조 |
| 2026-12-27 22:05 KST | 03 착수 전 | Windows · 4574f15 | Git 변경과 02 계약 확인, `npm test` | 기존 시험 통과 | 변경 없음, 66/66 | PASS | 02 모의 경로 사용 |
| 2026-12-27 22:06~22:07 KST | 03 개발 환경 | Windows x64 | npm 오프라인 조회와 esbuild 자식 실행 | 도구 확인 | Electron 캐시 없음, 샌드박스에서 자식 실행 EPERM | BLOCKED | 아래 설치 후 재시험 |
| 2026-12-27 22:07 KST | 03 개발 환경 재시험 | Electron 45.8.2 · React 19.3.1 | 공식 npm 패키지 설치, Electron 설치 도구와 압축 파일 SHA-256 대조, esbuild 0.28.2 변환 | 버전·무결성 일치 | 잠금 항목에 npm 출처·무결성 포함, Windows ZIP 일치, 변환 성공. 개발용 실행 파일 서명 없음 | PASS | Q-05 배포 검증 별도 |
| 2026-12-27 22:13 KST | 03 첫 화면 시험 | Windows · Electron | `npm run test:ui -- --capture` | 앱 창 열기 | Node 모드에서 BrowserWindow를 찾지 못해 시작 전 종료 | FAIL | BUG-005 |
| 2026-12-27 22:14~22:15 KST | 03 실행 재시험 | Windows · 전용 시작 스크립트 | `npm run test:ui -- --capture` | 앱 창과 모의 실행 | 초기·좁은 창·결과 캡처와 T03-A~C 성공 | PASS | BUG-005 해소 |
| 2026-12-27 22:17 KST | 03 개발 실행 | Windows 11 · 0.1.0 | `npm run dev`로 시작한 자식 창의 제목·응답 확인 후 닫기 | 모의 창 정상 시작·종료 | ‘AI 협업실 · 모의 실행’ 응답, 종료 0 | PASS | [실행 방법](README.md) |
| 2026-12-27 22:18 KST | T03-A | Windows 11 · Electron | [앱 배율 125%·150%](TEST_PLAN.md)에서 예산 A, 긴 한글·파일명, 합성 조합 Enter, Tab, 경계 드래그·방향키, 1240→680→1240 폭 전환 | 3열, 4탭, 양쪽 독립 단계와 결과 유지 | 두 배율에서 실행·중지 접근, 오른쪽만 높이 변경, 결과 복원. ①·② 모두 9명·18,000,000원 | PASS | [화면 시험](tests/room.e2e.mjs), Q-06 |
| 2026-12-27 22:18 KST | T03-B | mock · Windows | 두 번 클릭, 일시정지·재개, 중지, 역할 변경, 실패·재시도, 인증·거절·승인 | 중복·허위 완료 없음 | 기록 1건, 취소 후 상태 유지, 실패한 검토자만 시도 교체, 인증 차단과 승인 분리 | PASS | [실행 흐름](tests/flows.e2e.mjs) · [세션](tests/session.test.ts) |
| 2026-12-27 22:18 KST | T03-C | mock · Electron | 잘못된 IPC·권한, 새 창, HTML 합성 출력, 렌더러 요청 계수 | 명령·스크립트·외부 전송 0건 | 잘못된 입력 거부, 새 창과 태그 생성 없음, 문자 그대로 표시, 외부 요청 0건 | PASS | [IPC](tests/ipc.test.ts) · [실행 흐름](tests/flows.e2e.mjs) |
| 2026-12-27 22:19 KST | 03 공통 검사 | mock · 오프라인 | `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm ls --depth=0` | 모두 종료 0 | 기존 66개 + T03-A 2개·B 5개·C 4개 = 77/77 통과. 콘솔 9명·18,000,000원 | PASS | [변경 이력](CHANGELOG.md) |
| 2026-12-27 23:04~23:05 KST | 03 커밋 전 회귀 | mock · Windows 11 | 공통 검사·데모와 화면 시험을 125%·150%에서 재실행 | 77개와 T03-A~C 통과 | 모두 성공. 9명·18,000,000원, 렌더러 외부 요청 0건 | PASS | 03 변경 29개 파일 |
| 2026-12-27 23:05 KST | Q-04 환경 점검 | 별도 Electron 시험 프로세스 | 임시 스크립트에서 모듈 로드 중 앱 준비 대기 | 임시 DB 열기 | 준비 대기 시간 초과. DB 생성 전 종료 | BLOCKED | 임시 검사 시작 순서 수정 |
| 2026-12-27 23:05 KST | Q-04 환경 재점검 | Electron 45.8.2 · SQLite 3.54.1 | 초기 모듈 로드 후 준비 이벤트 처리. 임시 DB에 합성 자료 기록, 롤백·중복 거부 후 별도 프로세스에서 읽기 전용으로 열기 | 커밋한 1건만 보존 | 1건·18,000,000원, 두 프로세스 모두 무결성 정상. 임시 자료 정리 | PASS | [Q-04](ISSUES.md) · T04-C 미실행 |
| 2026-12-27 23:19 KST | 04 착수 전 | 03 · Windows 11 | `npm test`, `npm run test:ui -- --scale=1.25` | 기준 상태 재현 | 77/77 및 T03-A~C 통과 | PASS | 3548d35 |
| 2026-12-27 23:24~23:25 KST | 04 통합 중 | mock | 타입 검사 및 03 세션·IPC 선별 시험 | 새 계약 연결 | 화면 연결 중 타입 오류, 종전 고정 순서·호출 수 기준 등 4개 불일치 | FAIL | 03 회귀 항목 보완 |
| 2026-12-27 23:26 KST | 04 통합 재검사 | mock | 타입 검사 및 세션·IPC 재시험 | 기존 화면 기능 유지 | 타입 오류 해소, 초안·피드백 전달과 실패 누적 횟수 대조 11/11 | PASS | [세션](tests/session.test.ts) |
| 2026-12-27 23:27 KST | T04-C 저장 오류 주입 | 메모리 SQLite | 상태 저장 1회 거부 후 정상화 | 예약 실행 0건 | 취소·일시정지·프로젝트 전환 후 모의 요청 발생, 5/8 통과 | FAIL | BUG-006 |
| 2026-12-27 23:30 KST | T04-C 오류 처리 재시험 | 메모리 SQLite | [세션 복구](tests/recovery.test.ts) 선별 실행 | 실행 중단 후 재시작 대기 | 8/8 통과, 세 중단 경로 모두 추가 호출 0건 | PASS | BUG-006 종료 |
| 2026-12-27 23:32 KST | T04-A 배정 확인 | mock | `npm test` | 권한 부족 시 기존 작성자 유지 | 직접 지정한 Claude를 확인 전 GPT로 기대한 시험 불일치. 105/106 통과 | FAIL | 변경 전·후 검사를 분리 |
| 2026-12-27 23:34 KST | 04 공통 검사 | Windows · 오프라인 | `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm ls --depth=0` | 통과 및 지급 없음 | 77개 회귀 + 31개 추가 = 108/108. 콘솔 9명·18,000,000원 | PASS | [변경 이력](CHANGELOG.md) |
| 2026-12-27 23:34~23:36 KST | T04-A | mock · Windows | 자동·직접 × 병렬·교차 검토·의견 조율, 작성 권한 충돌 | 6개 조합, 사용자 확인 전 0건 | 수동 역할 유지, 재배정 동의 1회 소비. GPT 위·Claude 아래 유지 | PASS | [배정](tests/collaboration.test.ts)·[세션](tests/session.test.ts) |
| 2026-12-27 23:34~23:36 KST | T04-B | mock · Windows | 상대 입력 변경, 오답 합의, 예산 A·공지 A/B, 이견 지속 | 독립 검증과 판단 대기 | 10명→9명, 3월 12일→19일 제목·본문 일치. 효력 미확인 시 선택. 이견 2회·6건 후 추가 호출 0건 | PASS | [협업](tests/collaboration.test.ts) |
| 2026-12-27 23:35 KST | T04-C | Electron 45.8.2 · SQLite 3.54.1 | `npm run test:recovery`로 임시 DB에서 실행 중·승인 대기 강제 종료 | 재시작 시 대기, 중복 0건 | 3회 기동, 2회 중단. 응답 2건 보존 후 재개 2건만 추가. 자동 전송 0건, 이전 승인 거부. v1 사본·이관·무결성 확인 | PASS | [재시작](tests/restart.e2e.mjs)·[저장소](tests/storage.test.ts) |
| 2026-12-27 23:35~23:36 KST | T03-A~C·T04-A~C 화면 | Windows 11 · Electron | `npm run test:ui -- --capture --scale=1.25`와 `npm run test:ui -- --scale=1.5` | 배치·판단·격리 확인 | 두 배율 통과. 3열·탭, 역할 교체, 기한 선택, 표시 변경 추가 호출 0건, 공지 A 검색 B 0건·A 1건, 렌더러 외부 요청 0건 | PASS | [화면](tests/collaboration.e2e.mjs)·Q-06 |
| 2026-12-27 23:36 KST | T04-L | live | 별도 실행 보류 | T02-L 및 작업별 동의 필요 | 실제 계정 조회·모델 호출·유료 API 설정 없음 | NOT_RUN | Q-02·Q-03 |
| 2026-12-27 23:42 KST | 04 커밋 전 회귀 | mock · Windows 11 | `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm run check:live` | 공통 검사 성공 및 실연동 보류 | 108/108 통과, 예산 9명·18,000,000원. 준비 안내에서 CLI·모델 실행 0건 | PASS | [준비 안내](src/check-live.ts) |
| 2026-12-28 00:15 KST | T02-B 재현 | mock · 6abbbb3 | 제공자 2종 × 변경 시점 6종 × 과금 가능·한도 불명·훅 활성 | 조건 변경 후 요청 0건 | 36개 중 12개에서 상대에게 모의 요청 1건 추가 | FAIL | BUG-007 |
| 2026-12-28 00:17 KST | T02-B 회귀 시험 추가 | mock · Windows | [실행 시험](tests/trial.test.ts) 14개 선별 | 조건 변경 시 완료분만 보존 | 수정 전 9/14 통과. 새 시험 5개 실패 | FAIL | BUG-007 |
| 2026-12-28 00:17~00:18 KST | T02-B 수정 후 | mock · Windows | 선별 시험과 소스·빌드 각각 36가지 변경 조건 재시험 | 조건 변경 후 요청 0건 | 14/14 통과. 두 환경 모두 36/36 차단, 추가 모의 요청 0건. 정상 병렬 실행 2건, 누적 4건 | PASS | BUG-007 종료 |
| 2026-12-28 00:17 KST | 05 착수 전 공통 검사 | mock · 오프라인 | `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm run check:live` | 정상 경로 유지 및 실연동 보류 | 113/113 통과, 지급 대상 9명·18,000,000원. 준비 안내에서 상태 조회·모델 요청 0건 | PASS | [변경 이력](CHANGELOG.md) |
| 2026-12-28 00:47 KST | T02-B 계정 진단 | Windows · 빈 프로필 | Codex 초기화와 조회 요청 후 즉시 입력 종료 | 조회 응답 확인 | 초기 시험 코드 오류 수정 뒤에도 두 번째 응답 누락 | FAIL | [Windows 실행기](src/providers/windows.ts) |
| 2026-12-28 00:49 KST | T02-B 계정 진단 | Windows · 빈 프로필 | 초기화 응답 뒤 조회, 두 번째 응답 뒤 입력 종료 | 계정 없음 | Codex 계정 없음, Claude 비로그인 확인 | PASS | [계정 대조](src/providers/account.ts) |
| 2026-12-28 00:49~00:51 KST | T02-B 신호 검사 | mock | 추가 사용과 도구 개입 합성 사건 주입 | 차단 | 수정 전 12/15 통과, 새 시험 3개 실패 | FAIL | BUG-008 |
| 2026-12-28 00:51~00:54 KST | T02-B 수정 후 | mock · Windows | 스트림·계정 대조 회귀 시험 및 `npm run test:isolation` | 신호 차단과 빈 프로필 판정 | 스트림 15/15, 계정 시험 7/7, 서명된 두 CLI의 비로그인과 상위 지침 차단 확인 | PASS | [격리 시험](tests/isolation.win.mjs) |
| 2026-12-28 00:58~00:59 KST | T02-B 완료 직전 | mock | 마지막 계정 조회 중 상대 과금 가능으로 변경 | 최종값 보류 | 모의 4건 후 완료로 처리 | FAIL | BUG-009 |
| 2026-12-28 01:00 KST | T02-B 수정 후 | mock | 최초·최종 대조 직후 조건 검사 및 승인 재사용 시험 | 변경 시 승인 폐기 | 변경 시 확정하지 않음. 전체 149/149 통과 | PASS | [계정 회귀](tests/account.test.ts) |
| 2026-12-28 01:03~01:06 KST | 전용 프로필 진단 | Windows · 승인된 로그인 및 조회 | 공식 로그인 후 `npm run check:accounts` | 두 CLI에서 구독 로그인 및 연속 일치 | 각각 2회 일치, 모델 요청 0건. 임시 폴더 회수는 별도 확인 | PASS | [진단](scripts/profiles.mjs) |
| 2026-12-28 01:06 KST | 로그인 종료 정리 | Windows | 임시 작업 경로 회수 | 잔여 0개 | Chrome 임시 자료 2곳 잔류 | FAIL | BUG-010 |
| 2026-12-28 01:07~01:12 KST | 정리 및 사후 대조 | Windows | 접근 제한 후 승인된 임시 자료만 정리, `npm run check:accounts` 재실행 | 임시 폴더 0개, 전용 인증 유지 | 잔여 0개. 두 전용 프로필 권한 확인 및 각각 2회 일치. 변경 후 신규 로그인은 미시행 | PASS | [격리 도우미](scripts/isolation.ps1) · BUG-010 |
| 2026-12-28 01:12 KST | 05 착수 전 공통 검사 | mock · dcdb017 + 로컬 변경 | `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm run check:live` | 정상·차단 사례 통과 | 152/152 통과. 모의 9명·18,000,000원. 준비 안내에서 CLI·모델 요청 0건 | PASS | [변경 이력](CHANGELOG.md) |
| 2026-12-28 01:13 KST | T02-B 격리 재시험 | Windows · 빈 프로필 | `npm run test:isolation` | 생성 시 접근 제한, 로그인 도움말 확인, 자동 지침 차단 | 두 서명·버전·격리 인수 확인. 각각 비로그인 2회 확인, 지침 차단과 임시 폴더 회수. 모델 요청 0건 | PASS | [Windows 시험](tests/windows.test.ts) |
| 2026-12-28 01:15 KST | 로그인 완료 후 재확인 | Windows · 전용 프로필 | `npm run check:accounts` 및 폴더 권한·정리 검사 | 각 구독 인증 및 연속 대조 일치 | 양쪽 각각 2회 일치. 전용 폴더 소유자·접근 권한 확인, 임시 폴더 0개, 모델 요청 0건. 과금 조건은 별도 확인 | PASS | [진단](scripts/profiles.mjs) |
| 2026-12-28 01:31~01:32 KST | T02-B 합성 프로필 초기 시험 | Windows · 합성 파일 | 임시 디렉터리에서 읽기 시험 | 새 폴더 접근과 회수 | 샌드박스에서 초기 임시 디렉터리 접근 실패. 시험이 만든 빈 폴더 10개 확인 후 정리 | FAIL | [합성 시험](tests/codex_preferences_test.py) |
| 2026-12-28 01:33 KST | T02-B 합성 프로필 재시험 | Windows · 합성 파일 | `npm run test:profile` | 지정 경로·허용 필드·지침 우선순위·링크 차단 | 작업 경로 아래 고유 시험 폴더를 사용해 11/11 통과 | PASS | [읽기 도구](scripts/codex_preferences.py) |
| 2026-12-28 01:33 KST | T02-B 선택 적용 | Windows · 모의 | `npm run check:profile` 및 `npm test` | GPT 모의 요청에만 적용 | 합성 예산의 초안·수정 2건에 적용. 검산 9명·18,000,000원, CLI·계정 조회·실제 모델 요청 0건. 신규 TS 시험 5/5 | PASS | [설정 시험](tests/preferences.test.ts) |
| 2026-12-28 01:33 KST | 05 착수 전 공통 검사 | mock · 로컬 변경 | `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm run check:live` | 기존 경계 유지 | 기본 157/157 통과. 예산 검산 일치, 실연동 보류 | PASS | [변경 이력](CHANGELOG.md) |
| 2026-12-28 01:44 KST | T02-B 위임과 과금 신호 재현 | 합성 스트림 | 추가 회귀 시험 | 위험 신호가 있으면 결과 거부 | 수정 전 19개 중 4개 실패. 위임과 사용 보고의 추가 신호 누락 | FAIL | [BUG-011](ISSUES.md) |
| 2026-12-28 01:44~02:00 KST | T02-B 응답 검증 | 합성 스트림 | [스트림 시험](tests/stream.test.ts) 및 `npm test` | 오류·위임·모델 변경·Fast·한도 소진 차단 | 19개 재시험 후 조건 확대. 정상 본문과 제어 신호 분리 확인 | PASS | [파서](src/providers/stream.ts) |
| 2026-12-28 01:52 KST | 사용량 화면 점검 | Claude 데스크톱 | 로그인된 공식 화면 읽기 | 세션·주간 한도 및 사용 크레딧 확인 | 자동 재충전의 독립 표시와 전용 CLI 모델 선택 자격은 확인 불가. 설정 변경 없음 | PARTIAL | [Q-03·Q-07](ISSUES.md) |
| 2026-12-28 01:58 KST | T02-B Windows 격리 | 서명된 CLI · 빈 홈 | `npm run test:isolation` | 고정 옵션과 비로그인 확인 | Codex 유효 설정에서 모델·강도, 하위 에이전트와 18개 기능 차단 확인. Claude 제한 인수 수락, 양쪽 비로그인 반복 확인과 임시 경로 회수 | PASS | [격리 시험](tests/isolation.win.mjs) |
| 2026-12-28 01:58 KST | T02-B 구독 점검 | 동의한 전용 프로필 | `npm run check:subscription` | 계정과 작업 공간 대조 및 Codex 모델·추론·한도·크레딧 조회 | 양쪽 연속 2회 대조 및 Codex 판정 통과. 계정 원문·잔액·식별자 저장 없음. 자동 충전과 Claude 추가 확인은 별도 | PASS | [진단](scripts/profiles.mjs) |
| 2026-12-28 01:59~02:00 KST | 05 착수 전 회귀 | Windows · 모의 | `npm run test:profile`, `npm run check:profile`, `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm run check:live` | 검산과 차단 경계 유지 | 합성 파일 11/11, 기본 184/184. 검산 9명·18,000,000원. 실제 모델 요청 0건 | PASS | [시험 계획](TEST_PLAN.md) |
| 2026-12-28 02:00 KST | T02-L·T04-L | 실제 모델 | 실행하지 않음 | 사용 조건과 별도 승인 필요 | 미승인 상태 유지. 실제 모델 응답, 실행 중 차단 효과와 사용량·과금 전후 대조 미실시 | NOT_RUN | [계정 정책](ACCOUNT_POLICY.md) |
| 2026-12-28 02:13 KST | T02-L 전제 | 전용 계정 | `npm run check:subscription` | 구독 인증과 계정·한도 대조 | 두 계정 반복 확인, Codex 목록·한도·크레딧 점검 통과. 직접 확인 항목은 실행 전 작업별 확인 | PASS | [계정 정책](ACCOUNT_POLICY.md) |
| 2026-12-28 02:15~02:16 KST | T02-B 중단 처리 | 합성 시험 | 첫 병렬 요청 직후 과금 조건 변경 | 미확정 응답 폐기 | 기존 기대값과 충돌 1건. 미확정 응답을 남기지 않도록 검증 후 관련 시험 46개 통과 | PASS | [실행 시험](tests/trial.test.ts) |
| 2026-12-28 02:20~02:21 KST | T02-L 환경 | Windows · 빈 프로필 | `node dist/check-live.js --check-host` | 서명·버전·격리·경로 일치 | 최초 경로 대소문자 차이로 차단. 실제 경로와 대소문자만 다를 때 보정하고 서명·해시 대조 후 재시험 통과 | PASS | [시험 환경](src/providers/trial-host.ts) |
| 2026-12-28 02:23 KST | T02-L 예산 A | Windows · 실연동 | `node dist/check-live.js --live` | 첫 두 요청 중첩, 교차 검토와 최종 9명·18,000,000원 | GPT·Claude 각각 1건 시작. 두 프로세스 모두 종료 전에 시작됨. 도구 신호로 중단, 검증된 응답·교차 전달·재시도 0건. 종료 코드 1 | FAIL | [BUG-012](ISSUES.md) |
| 2026-12-28 02:23~02:24 KST | T02-L 사후 확인 | 전용 프로필 및 사용자 직접 확인 | `npm run check:subscription` | 양쪽 대조와 추가 차감 확인 | Codex 대조 통과. Claude 전용 홈에서 plugins 경로가 발견돼 조회 차단. 사용자 확인 시점에 양쪽 추가 차감·결제 없음 | BLOCKED | [이슈](ISSUES.md) |
| 2026-12-28 02:25 KST | T02-B 중단 분류 회귀 | 모의 | `npm run typecheck`, `npm test`, `npm run build`, `npm run test:profile`, `npm run check:profile`, `npm run demo`, `npm run check:live` | 원문 없이 중단 사유 분리 | 193/193 및 합성 파일 11/11 통과. 모의 검산 9명·18,000,000원. 실연동 재시도 없음 | PASS | [시험](tests/trial.test.ts) |
| 2026-12-28 02:36 KST | BUG-012 보관 | Windows · 사용자 지정 전용 경로 | `scripts/claude-plugin-record.ps1 archive` | 기존 기록 한 개만 이동 | 같은 이름의 실행 프로세스가 있어 처음에 중단. 서명된 데스크톱 앱을 구분하고 전용 CLI 미실행 확인 후 이동. 이름·크기·시각·권한 대조 통과 | PASS | [보관과 복구](docs/profile-isolation.md) |
| 2026-12-28 02:40 KST | T02-B 형식 검사 | 모의 | `npm run typecheck` | 제공자별 변수 검사 | 시험에서 Claude 전용 변수를 공용 형식으로 접근해 TS2339 발생. 속성 존재와 Codex에서의 부재를 별도로 검사하도록 수정 | FAIL | [환경 시험](tests/windows.test.ts) |
| 2026-12-28 02:41 KST | T02-B 격리 | Windows · 서명된 CLI와 빈 홈 | `npm run test:isolation` | 설정·차단 유지, 임시 자료 회수 | Codex 고정 모델·강도와 위임 차단 확인. Claude 내장 6개 기본 활성→세션에서 3개 차단·보호 3개 유지→기본 활성 복귀. 기존 폴더 생성은 재현되지 않음. 모델 호출 0건 | PASS | [빈 홈 시험](tests/isolation.win.mjs) |
| 2026-12-28 02:42 KST | T02-B 및 전체 회귀 | 모의 · 오프라인 | `npm run test:profile`, `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm run check:live` | 위험 신호 분류와 결과 채택 차단 | 204/204 및 합성 파일 11/11 통과. 모의 검산 9명·18,000,000원. 기본 실연동 보류 | PASS | [스트림 시험](tests/stream.test.ts) |
| 2026-12-28 02:42 KST | BUG-012 경로 재검사 | Windows · 파일 메타데이터와 빈 홈 | `node dist/check-live.js --check-host`, `node --check scripts/profiles.mjs`, 보관 도우미 `inspect` | 활성 경로 없음, 보관 한 건 | 서명·설치 파일·전용 경로·빈 홈 검사 통과. 보관 한 건 확인. 기존 로그인 조회와 모델 요청 0건 | PASS | [보관 도우미](scripts/claude-plugin-record.ps1) |
| 2026-12-28 02:55 KST | T02-B 및 전체 회귀 | 모의 · 오프라인 | `npm run test:profile`, `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm run check:live` | 게시 전 모의 검증 | 204/204 및 합성 파일 11/11 통과. 9명·18,000,000원 일치. 기본 경로에서 모델 요청 0건 | PASS | `e401f9b` |
| 2026-12-28 02:56 KST | T02-B 전용 구독 재점검 | Windows · 모델 요청 없음 | `npm run check:subscription` | 양쪽 인증, 계정 및 작업 공간 일치 | 두 제공자 모두 연속 2회 일치. Codex에서 지정 모델·강도 확인, 한도와 크레딧 차단 기준 충족. Claude 상태 조회 정상 완료 | PASS | [계정 대조](src/providers/account.ts) |
| 2026-12-28 02:55~02:58 KST | BUG-012 조회 전후 격리 | Windows · 빈 홈 및 전용 경로 | `node dist/check-live.js --check-host` 2회, 보관 도우미 `inspect` | 구독 조회 전후 모두 경로 검사 통과 | 서명·설치 파일·격리·차단 경로 검사 통과, 원본 한 건 보관 유지. 검사 중 모델 요청 0건 | PASS | [격리 절차](docs/profile-isolation.md) |
| 2026-12-28 02:58 KST | T02-L 사전 확인 | 사용자 직접 확인 | 양사 사용량 화면과 전용 Claude 모델 선택 여부 확인 | 자동 충전과 추가 사용 차단, Claude 한도·선택 조건 충족 | 사용자 확인 완료. 실행 승인은 포함하지 않음 | PASS | [Q-03·Q-07](ISSUES.md) |
| 2026-12-28 02:58 KST | T02-L 재시험 | 실연동 보류 | 별도 승인 전 실행하지 않음 | 모델 요청 0건 | 두 제공자 모두 0건. 첫 시험 판정 유지 | NOT_RUN | [BUG-012](ISSUES.md) |
| 2026-12-28 03:01 KST | T02-L 재시험 전 구독 대조 | Windows · 전용 계정 | `npm run check:subscription` | 양쪽 구독 경로와 계정 안정성 확인 | 양쪽 구독 인증·계정·작업 공간 연속 2회 일치. Codex 모델·강도·한도와 크레딧 조건 충족. 모델 요청 0건 | PASS | [계정 대조](src/providers/account.ts) |
| 2026-12-28 03:03 KST | T02-B 즉시 중단 | 모의 · 형식 검사 | `npm run typecheck` | 예상 밖 예외 처리 | TS2345. 분류되지 않은 예외를 원문 없는 중단 사유로 변환하도록 수정 | FAIL | [시험 실행기](src/providers/trial.ts) |
| 2026-12-28 03:03 KST | T02-B 및 전체 회귀 | 모의 · 오프라인 | `npm run test:profile`, `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm run check:live` | 미확인 신호 즉시 차단, 정상 응답 보존 | 206/206 및 합성 파일 11/11 통과. 모의 검산 9명·18,000,000원. 모델 요청 0건 | PASS | [프로세스 시험](tests/process.test.ts) |
| 2026-12-28 03:04 KST | T02-B 재시험 전 격리 | Windows · 빈 홈 | `npm run test:isolation` | 승인 대상 버전·기능·격리 대조 | Codex 0.178.0-alpha.5, Claude Code 2.1.356 확인. 상위 지침 및 위임 차단, 임시 자료 회수. 모델 요청 0건 | PASS | [Windows 격리](tests/isolation.win.mjs) |
| 2026-12-28 03:07 KST | T02-L 재시험 직전 확인 | 전용 계정·사용자 직접 확인 | 양사 사용량 화면, 모델 선택과 실행기의 계정 대조 | 월정액 구독 조건 충족 | 양쪽 자동 충전 꺼짐. Claude 세션·주간 한도 여유, 사용 크레딧 꺼짐, Opus 5.6·Medium 선택 가능 재확인. Codex 대조와 두 계정 고정 통과 | PASS | [계정 정책](ACCOUNT_POLICY.md) |
| 2026-12-28 03:08 KST | T02-L 재시험 1회 | Windows · 합성 예산 A · 실연동 | `node dist/check-live.js --live` | 첫 요청 중첩, 교차 검토, 9명·18,000,000원 확정 | Claude·Codex 각 1건 시작 후 모두 종료. Codex 미확인 신호에서 중단. 검증된 응답·교차 전달·추가 요청 0건. 종료 코드 1 | FAIL | [BUG-013](ISSUES.md) |
| 2026-12-28 03:08~03:09 KST | T02-L 중단 후 대조 | 전용 계정·빈 홈 | `npm run check:subscription`, 보관 도우미 `inspect`, `node dist/check-live.js --check-host` | 구독 경로와 전용 홈 확인 | 두 제공자 모두 인증과 연속 2회 대조 통과. Codex 한도 여유·보유 크레딧 없음. 전용 홈 차단 재발 없음. 보관 한 건 유지 | PASS | [격리 절차](docs/profile-isolation.md) |
| 2026-12-28 03:08~03:09 KST | 중단 후 합성 대조 | 로컬 · 프로세스 대역 | `verifyBudget` 및 `execute` 합성 시험 | 예산 기댓값과 신호 분류 확인 | 로컬 기준 9명·18,000,000원. 표준 오류·미확인 사건·미확인 항목 3종 모두 같은 중단 문구. 원인 특정 불가 | PASS | [응답 검사](src/providers/stream.ts) |
| 2026-12-28 03:10~03:11 KST | T02-L 사후 화면 확인 | 사용자 직접 대조 | 두 구독 사용량·추가 차감 확인 | 양쪽 화면에서 추가 차감·결제 여부 구분 | GPT·Claude 모두 구독량 표시 변화 없음, 추가 차감·결제 없음. 실제 소모량과 반영 지연 여부 미확인 | PASS | [Q-03](ISSUES.md) |
| 2026-12-28 03:15 KST | BUG-013 수정 전 재현 | 합성 프로세스 대역 | 이전 빌드에 세 종류의 신호 주입 | 모호한 진단 재현 | 표준 오류·미확인 응답 사건·미확인 항목 모두 같은 Codex 중단 문구 | PASS | [BUG-013](ISSUES.md) |
| 2026-12-28 03:17~03:18 KST | T02-B 진단 구분 | 모의 · 외부 프로세스 실행 차단 | 프로세스·병렬·스트림·Windows 대역 시험 | 첫 신호와 제공자 보존, 원문 미노출 | 108/108 통과. 수정한 빌드에서 같은 세 신호가 서로 다른 검사 위치로 표시됨 | PASS | [병렬 시험](tests/trial.test.ts) |
| 2026-12-28 03:18 KST | T02-B 수정 전후 대조 | 로컬 합성 입력 | 이전 빌드와 수정 소스의 판정·오류 코드 비교 | 기존 차단 기준 유지 | 응답 3,750개 중 474개 허용·3,276개 차단. 표준 오류 분할 71개 포함 총 3,821개에서 허용·차단 및 오류 코드 차이 0건 | PASS | [스트림 검사](src/providers/stream.ts) |
| 2026-12-28 03:18 KST | T02-B 및 전체 회귀 | 모의 · 오프라인 | `npm run test:profile`, `npm run typecheck`, `npm test`, `npm run build`, `npm run demo`, `npm run check:live` | 차단·정상 흐름과 기본 실행 확인 | 210/210, 합성 파일 11/11 통과. 검산 9명·18,000,000원. 실계정 조회·모델 호출 0건 | PASS | [프로세스 시험](tests/process.test.ts) |
| 2026-12-28 03:24~03:25 KST | T02-B 실행 환경 재검사 | Windows · 빈 홈 및 경로 검사 | `npm run test:isolation`, `node dist/check-live.js --check-host`, 보관 도우미 `inspect` | 버전·격리·경로 확인 | Codex 0.178.0-alpha.5, Claude Code 2.1.356 서명과 고정 옵션 확인. 전용 홈 검사 통과, 기존 기록 한 건 보관 유지. 모델 요청 0건 | PASS | [격리 절차](docs/profile-isolation.md) |
| 2026-12-28 03:25 KST | BUG-013 게시 전 검토 | 합성 대역 및 고정 인수 대조 | 빌드한 실행기의 `execute`, `TrialLimit`, `confirmTrialUsage`, `cliArgs` 검사 | 확인 누락·초과 호출 거부, 진단 구분 | 제공자별 2건·총 4건 제한, 확인 누락 차단, 표준 오류·사건·항목 구분 재확인. 분할 경고도 첫 비공백 문자에서 중단 | PASS | [BUG-013](ISSUES.md) |
| 2026-12-28 03:26 KST | T02-B 및 전체 회귀 | 모의 · 오프라인 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `npm run demo`, `npm run check:live` | 분할 경고의 최초 취소 시점 및 정상 흐름 확인 | 210/210 및 합성 파일 11/11 통과. 모의 검산 9명·18,000,000원. 기본 실연동 보류 | PASS | [시험](tests/process.test.ts) |
| 2026-12-28 03:33 KST | T02-L 구독 재확인 | 전용 계정 · 모델 요청 없음 | `npm run check:subscription` | 양쪽 구독 경로와 계정 안정성 확인 | 두 제공자 모두 각각 계정·작업 공간 연속 2회 일치. Codex 모델 목록에서 GPT-6.3 Astra·Ultra 확인, 한도 여유·보유 크레딧 없음 | PASS | [구독 검사](src/providers/subscription.ts) |
| 2026-12-28 03:33~03:34 KST | T02-L 과금 차단 재확인 | 사용자 직접 확인 | 공식 사용량 및 Claude 선택 조건 대조 | 자동 충전·추가 사용 차단 및 잔여 한도 | 양쪽 자동 충전과 Claude 사용 크레딧 꺼짐, Claude 5시간·주간 한도 남음, Opus 5.6·Medium 구독 내 선택 가능. 구체적인 잔여율은 미확인 | PASS | [Q-03·Q-07](ISSUES.md) |
| 2026-12-28 03:33 KST | T02-B 환경 및 모의 회귀 | Windows · 빈 홈 및 합성 자료 | `node dist/check-live.js --check-host`, `npm run typecheck`, `npm test`, `npm run test:profile`, `node dist/demo.js`, `node dist/check-live.js` | 격리와 기본 보류 확인 | 서명·전용 경로·격리 통과. 210/210 및 11/11 통과. 모의 검산 9명·18,000,000원. 모델 요청 0건 | PASS | [시험 계획](TEST_PLAN.md) |
| 2026-12-28 17:11 KST | T02-L 실행 직전 점검 | 전용 계정 | `npm run check:subscription` | 두 계정과 구독 조건 재확인 | Claude 구독 인증 및 계정·작업 공간 연속 2회 일치. Codex 준비 조건 미충족으로 구독·한도·크레딧 확인 불가. 모델 요청 0건 | BLOCKED | [Q-02](ISSUES.md) |
| 2026-12-28 17:12~17:14 KST | T02-B 격리 진단 | Windows · 빈 홈 | `npm run test:isolation`, `scripts/isolation.ps1 test` | 서명과 승인 버전 확인 | Codex 서명 유효. 버전 표준 출력에서 0.180.0-alpha.5 부분 판독. 승인 기준 0.178.0-alpha.5와 불일치. 이후 격리 옵션 검증 미진행 | BLOCKED | [격리 시험](tests/isolation.win.mjs) |
| 2026-12-28 17:16~17:17 KST | T02-B 및 전체 회귀 | 오프라인 · 합성 자료 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `node dist/demo.js`, `node dist/check-live.js`, 격리 시험 구문 검사와 진단 대역 | 원문 비노출 및 기본 보류 | 210/210, 프로필 11/11, 일회성 진단 대역 16/16 통과. 모의 검산 9명·18,000,000원. 실연동 기본 보류 | PASS | [시험 계획](TEST_PLAN.md) |
| 2026-12-28 17:25~17:30 KST | Q-02 버전 불일치 분석 | 서명된 Codex · 빈 홈 | `scripts/isolation.ps1 test` 안에서 버전·옵션·설정 비교 | 변경 전 차단 확인 | 설치본 전체 버전 0.180.0-alpha.5.1, 종전 승인값 0.178.0-alpha.5. 기능 목록과 설정 조회에서 내부 실행 백엔드 표시 차이 확인. 별도 탐색한 엄격 검사 인수는 기능 목록 명령에서 미지원 | BLOCKED | [Q-02](ISSUES.md) |
| 2026-12-28 17:36 KST | T02-B 설치본 호환성 | Windows · 빈 홈 | `npm run test:isolation` | 두 서명·버전, 승인 옵션, 상위 지침, 비로그인 확인 | Codex 0.180.0-alpha.5.1에서 Astra·Ultra, 차단 설정 50개 및 기능 목록 확인. Claude Code 2.1.356 확인. 비로그인 대조 각 2회, 임시 자료 회수 | PASS | [격리 기준](docs/profile-isolation.md) |
| 2026-12-28 17:36 KST | T02-B 로그인 인수 모의 회귀 | 합성 인수 | `npm test` | 키 인증 거부 | API 키 모델 탐색을 비활성화하는 인수 이름도 키 사용으로 오인함. 해당 비활성화 인수 쌍만 구분하도록 보완 | FAIL | [인수 시험](tests/isolation.test.ts) |
| 2026-12-28 17:36~17:37 KST | T02-B 및 전체 회귀 | 오프라인 · 모의 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, 두 mjs 구문 검사, `node dist/demo.js`, `node dist/check-live.js` | 설정 변화·빌드 변경 차단 및 정상 모의 검산 | 214/214, 프로필 11/11 통과. 승인 후 빌드 변경 시 양쪽 요청 0건, 정상 모의 4건 9명·18,000,000원. 기본 실연동 보류 | PASS | [대역 시험](tests/account.test.ts) |
| 2026-12-28 17:37 KST | T02-B 실행 환경 점검 | Windows · 전용 경로 및 빈 홈 | `node dist/check-live.js --check-host` | 서명·해시·권한·설치 파일 일치 | 전용 경로와 빈 홈 격리 재확인. 실제 계정 조회와 모델 요청 0건 | PASS | [실행 환경](src/providers/trial-host.ts) |
| 2026-12-28 17:44 KST | T02-B 게시 전 검토 | Windows · 모의 및 빈 홈 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, 두 mjs 구문 검사, `node dist/demo.js`, `node dist/check-live.js`, `node dist/check-live.js --check-host` | 전체 회귀와 설치본 대조 | 214/214, 프로필 11/11, 모의 9명·18,000,000원. 서명·해시·전용 경로·빈 홈 격리 통과 | PASS | [격리 기준](docs/profile-isolation.md) |
| 2026-12-28 17:44~17:45 KST | T02-L 재시험 전 조건 | 전용 구독 · 사용자 직접 확인 | `npm run check:subscription` 및 공식 사용량 화면 확인 | 두 계정 안정성·모델·강도·잔여 한도·추가 사용 차단 | 각 계정·작업 공간 연속 2회 일치. Codex 공식 목록과 한도·크레딧 검사 및 CLI 밖의 사용자 확인 항목 충족. 모델 요청 0건 | PASS | [Q-02·03·07](ISSUES.md) |
| 2026-12-28 17:51 KST | T02-L 실행 전 자동 점검 | 새 빌드 · 전용 구독과 빈 홈 | `npm run check:subscription`, `node dist/check-live.js --check-host`, `npm run typecheck`, `npm test`, `npm run test:profile` | 구독 인증·격리·회귀 | 각 계정·작업 공간 연속 2회 일치, Codex Astra·Ultra 목록 및 잔여 한도·크레딧 기준 통과. 서명·해시·격리 및 214/214, 11/11 통과 | PASS | [계정 기준](ACCOUNT_POLICY.md) |
| 2026-12-28 18:02 KST | T02-L 1회 조건부 승인 | 실행 직전 화면 대조 | 사용자 확인 대기 | 자동 충전·사용 크레딧 차단, Claude 한도·모델 선택 확인 | 이전 사전 점검을 승계하지 않음. 실연동 명령 미실행. 양쪽 요청·검산값 교환·재시도 0건 | BLOCKED | [Q-03·07](ISSUES.md) |
| 2026-12-28 18:27~18:29 KST | T02-L 실행 직전 확인 | 전용 구독 · Windows | 사용자 화면 재확인, `npm run check:subscription`, 실연동 진입부 검사 | 계정·한도·크레딧·격리 조건 충족 | 양쪽 구독 인증과 작업 공간 연속 대조 통과. Codex 모델·강도·한도·크레딧 기준 충족. Claude 모델·강도·두 한도 및 양쪽 추가 사용 차단 사용자 확인. 서명·해시·빈 홈 격리 재검증 | PASS | [계정 정책](ACCOUNT_POLICY.md) |
| 2026-12-28 18:29 KST | T02-L 새 빌드 재시험 1회 | 합성 예산 A · 실연동 | `node dist/check-live.js --live` | 병렬 실행, 검토·수정 후 9명·18,000,000원 | 각 1건 시작 후 Codex `unexpected` · `stderr`에서 양쪽 종료. 검증 응답·교차 전달·후속 요청·재시도 0건. 종료 코드 1 | FAIL | [BUG-013](ISSUES.md) |
| 2026-12-28 18:29~18:30 KST | T02-L 중단 후 환경·구독 | Windows · 상태 조회만 | `npm run check:subscription`, `node dist/check-live.js --check-host` | 계정·한도·전용 경로 재확인 | 양쪽 구독 인증 및 각 2회 연속 대조 통과. Codex 한도 여유·보유 크레딧 없음. 설치 파일·전용 경로·빈 홈 격리 통과. 모델 추가 요청 0건 | PASS | [Q-02·03](ISSUES.md) |
| 2026-12-28 18:29 KST | BUG-013 중단 분류 재현 | 오프라인 · 합성 대역 | `node --permission --allow-fs-read=. --test`로 process·trial 시험 선별 | 최초 사유 구분 및 양쪽 취소 | 선별 16/16 통과. 표준 오류, 사건, 항목을 구분하며 분할 신호는 첫 비공백에서 중단 | PASS | [진단 시험](tests/trial.test.ts) |
| 2026-12-28 18:37 KST | 18:29 T02-L 사후 화면 대조 | 사용자 직접 확인 | 양사 사용량·결제 표시 비교 | 전후 표시 변화와 추가 차감 여부 확인 | GPT·Claude 모두 구독량 표시 변화 없음. 추가 크레딧 차감·자동 충전·결제 없음. 실제 소모량은 미확정 | PASS | [Q-03](ISSUES.md) |
| 2026-12-28 18:46 KST | T02-B · BUG-013 | 합성 입력 · Windows 프로세스 대역 | [선별 시험](TEST_PLAN.md) | 세부 분류·첫 사유 보존·원문 비노출·즉시 취소 | 8/8 통과. 첫 병렬 중단 후 후속 요청 0건. 마지막 수정 실패 시 결과 미확정. 트리 종료와 폴더 회수 확인 | PASS | [원인 대조](ISSUES.md) |
| 2026-12-28 18:46 KST | T02-B 회귀 | 오프라인 · 모의 | `npm run typecheck`, `npm test`, `npm run test:profile`, 두 mjs 구문 검사, `npm run build`, `node dist/demo.js`, `node dist/check-live.js` | 기존 차단·정상 경로 유지 | 모의 옵션 생략 시의 타입 오류 수정 후 221/221, 프로필 11/11, 빌드 통과. 데모 9명·18,000,000원. 안내만 표시. CLI·계정 조회·모델 요청 0건 | PASS | [변경 이력](CHANGELOG.md) |
| 2026-12-28 18:48 KST | T02-B 빌드 결과 | Node 읽기 전용 · 합성 대역 | `dist`의 `runMockTrial`과 `MockProcess` | 설정 오류·한 글자·한도 경고의 최종 표시 | 3/3 통과. 대화 시작 사건 후 설정과 미확인 조각 구분, 한도 우선 차단. 각 사례 첫 두 모의 요청 후 추가 요청·검증 응답·남은 실행기 0건 | PASS | [병렬 시험](tests/trial.test.ts) |
| 2026-12-28 21:17 KST | T02-B 커밋 전 재검증 | Windows · 합성 대역 | BUG-013 선별 시험, `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, 모의 데모와 인수 없는 준비 안내 | 첫 신호 중단·원문 비노출·기록 대조 | 선별 8/8, 전체 221/221, 프로필 11/11 통과. 모의 검산 9명·18,000,000원. 계정 조회·모델 요청 0건. 이전 T02-L 실패 유지 | PASS | [시험 계획](TEST_PLAN.md) |
| 2026-12-28 21:23~21:25 KST | T02-L 실행 전 확인 | Windows · 전용 구독 및 빈 홈 | `npm run check:subscription`, `node dist/check-live.js --check-host`, 사용자 화면 재확인 및 진입부 검사 | 구독·고정 조합·한도·크레딧 차단·격리 | 두 계정 각각 연속 2회 일치. Codex 한도 남음·보유 크레딧 없음. 양쪽 자동 충전 꺼짐, Claude 지정 조합·세션 및 주간 여유·사용 크레딧 꺼짐 직접 확인. 모의 시험 149/149 통과 | PASS | [계정 정책](ACCOUNT_POLICY.md) |
| 2026-12-28 21:25 KST | T02-L 세부 진단 적용 후 재시험 1회 | 합성 예산 A · `c3a45cf` | `node dist/check-live.js --live` | 병렬 검산 후 검토·수정 및 9명·18,000,000원 확인 | 양쪽 각 1건 시작. Codex 표준 오류에서 일반 경고 감지 후 양쪽 종료. 검증 응답·교차 전달·후속 요청·재시도 0건. 종료 코드 1 | FAIL | [BUG-013](ISSUES.md) |
| 2026-12-28 21:25~21:26 KST | T02-L 중단 후 구독·격리 | Windows · 상태 조회 | `npm run check:subscription`, `node dist/check-live.js --check-host` | 계정 대조·한도·격리 유지 | 양쪽 구독 인증·각 2회 일치. Codex 한도 남음·보유 크레딧 없음. 설치 파일·전용 경로·빈 홈 격리 통과. 모델 재호출 0건 | PASS | [계정 정책](ACCOUNT_POLICY.md) |
| 2026-12-28 21:26 KST | BUG-013 일반 경고 원인 대조 | 합성 대역 · 읽기 전용 Node | 빌드의 `runMockTrial`로 동일 접두사의 분할·채널 순서 대조 | 즉시 차단과 중단 시점 분류 | 9/9 통과. 각 사례 검증 응답·추가 요청·남은 대역 0건. 경고의 앞부분만으로 발신 원인 구분 불가 | PASS | [진단 분석](ISSUES.md) |
| 2026-12-28 21:31 KST | 21:25 T02-L 사후 화면 대조 | 사용자 직접 확인 | 양사 사용량·결제 표시 비교 | 전후 표시 변화와 추가 차감 여부 확인 | GPT·Claude 모두 구독량 표시 변화 없음. 추가 크레딧 차감·자동 충전·결제 없음. 실제 소모량 미확정. 실연동 실패 유지 | PASS | [Q-03](ISSUES.md) |
| 2026-12-28 21:43 KST | T02-B 초기 경고 분류 | 합성 대역 · Windows | [BUG-013 선별 시험](TEST_PLAN.md), 빌드 결과의 `runMockTrial` 대조 | 경고 종류·줄 경계·표준 출력 수신 구분 및 즉시 중단 | 선별 12/12, 승인 경고 분할 62개 위치 통과. 빌드 결과 15/15 양쪽 종료. 검증 응답·후속 요청·남은 대역 0건 | PASS | [분석](ISSUES.md) |
| 2026-12-28 21:43 KST | T02-B 회귀 | 모의 · 오프라인 | `npm run typecheck`, `npm test`, `npm run test:profile`, 두 mjs 구문 검사, `npm run build`, `node dist/demo.js`, `node dist/check-live.js` | 차단 유지·정상 검산 | 전체 225/225, 프로필 11/11. 모의 9명·18,000,000원. 준비 안내만 확인. 실제 CLI 실행·계정 조회·모델 요청 0건 | PASS | [변경 이력](CHANGELOG.md) |
| 2026-12-28 21:51 KST | T02-B 커밋 전 재검증 | Windows · 합성 대역 | BUG-013 선별 시험, `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, 빌드 결과의 병렬 모의 시험 | 첫 경고에서 양쪽 중단·원문 비노출·기록 대조 | 선별 12/12, 전체 225/225, 프로필 11/11, 병렬 모의 15/15 통과. 계정 조회·모델 요청 0건. 21:25 실연동 실패와 21:31 사후 화면 대조 결과 유지 | PASS | [시험 계획](TEST_PLAN.md) |
| 2026-12-28 21:58 KST | T02-B 실행 전 준비 | Windows · 합성 대역 · `bd8a230` | BUG-013 선별 시험, `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, 빌드 결과 대조 | 첫 경고 차단·원문 비노출·정상 검산 | 선별 12/12, 전체 225/225, 프로필 11/11, 병렬 모의 15/15 통과 | PASS | [시험 계획](TEST_PLAN.md) |
| 2026-12-28 21:58~21:59 KST | T02-L 실행 전 자동 확인 | Windows · 전용 구독 및 빈 홈 | `npm run check:subscription`, `node dist/check-live.js --check-host` | 구독·모델·잔여 한도·크레딧·격리 대조 | 양쪽 구독 인증과 계정·작업 공간 각 연속 2회 일치. GPT-6.3 Astra / Ultra 확인, 한도 남음·보유 크레딧 없음. 서명·설치 파일·전용 경로·빈 홈 격리 통과 | PASS | [계정 정책](ACCOUNT_POLICY.md) |
| 2026-12-28 21:59 KST | T02-L 직전 화면 대조 | 사용자 직접 확인 | 양사 사용량·충전 설정과 Claude 조합 확인 | 이번 승인에 한정한 구독 조건 확인 | GPT 한도 남음·보유 크레딧 없음, 양쪽 자동 충전 꺼짐, Claude 5시간·주간 한도 남음·사용 크레딧 꺼짐·Opus 5.6 / Medium 선택 가능 | PASS | [Q-03](ISSUES.md) |
| 2026-12-28 22:00 KST | T02-L 초기 경고 진단 적용 후 1회 | Windows · 합성 예산 A · `bd8a230` | `node dist/check-live.js --live` | 병렬 초안·검산, 검토·수정 후 9명·18,000,000원 일치 | 각 1/2건, 총 2/4건 시도. Codex 표준 오류의 설정 폐기 경고, 줄바꿈 확인, 표준 출력 수신 전 양쪽 종료. 검증 응답·교환·후속 요청·재시도 0건. 종료 코드 1 | FAIL | [BUG-013](ISSUES.md) |
| 2026-12-28 22:00~22:01 KST | T02-L 중단 후 자동 확인 | Windows · 상태 조회 | `npm run check:subscription`, `node dist/check-live.js --check-host` | 구독·격리 재검사 | 두 구독 인증과 계정·작업 공간 각 연속 2회 일치. Codex 모델·강도 확인, 한도 남음·보유 크레딧 없음. 설치·격리 통과. 모델 재호출 0건. 사용량 변화와 청구 여부는 별도 대조 | PASS | [Q-03](ISSUES.md) |
| 2026-12-28 22:02~22:04 KST | T02-B 설정 경고 대조 | Windows · 병렬 모의 대역 | 빌드 전후 동일한 합성 경고 7종으로 `runMockTrial` 비교 | 기존 분류의 한계와 수정 후 세부 분류 확인 | 기존 7/7 동일한 서버 옵션 표시. 수정 후 7/7 고정 유형과 줄 경계·표준 출력 단계 일치. 각 사례 두 대역 종료. 기존 15/15 모의 시나리오도 통과 | PASS | [원인 분석](ISSUES.md) |
| 2026-12-28 22:04 KST | T02-B 회귀 | 모의 · 오프라인 | BUG-013 선별 시험, `npm run typecheck`, `npm test`, `npm run test:profile`, 두 mjs 구문 검사, `npm run build`, `node dist/demo.js`, `node dist/check-live.js` | 즉시 중단·위험 우선 검사·원문 비노출 | 선별 13/13, 전체 226/226, 프로필 11/11 통과. 데모 9명·18,000,000원. 안내만 확인. 실제 모델 재호출 0건 | PASS | [병렬 시험](tests/trial.test.ts) |
| 2026-12-28 22:06 KST | 22:00 T02-L 사후 화면 대조 | 사용자 직접 확인 | 실행 직전과 양사 사용량·추가 사용 내역 비교 | 구독량 표시 변화 및 추가 차감 여부 확인 | GPT와 Claude 모두 표시 변화 없음. 추가 크레딧 차감·자동 충전·결제 없음. 정확한 소모량 미확정. T02-L 실패 판정 유지 | PASS | [Q-03](ISSUES.md) |
| 2026-12-28 22:12 KST | T02-B 전용 옵션 회귀 | Windows · 합성 대역 | [BUG-013 선별 명령](TEST_PLAN.md), `npm run typecheck`, `npm test`, `npm run test:profile`, 두 mjs 구문 검사, `npm run build`, `node dist/demo.js`, `node dist/check-live.js` | 중복·변조 거부, 원문 비노출·즉시 중단 유지 | 선별 16/16, 전체 228/228, 프로필 11/11 통과. 15가지 인수 변조에서 프로세스 시작 0건. 데모 9명·18,000,000원. 무인수 실행은 안내만 표시 | PASS | [변경 이력](CHANGELOG.md) |
| 2026-12-28 22:13 KST | T02-B 빌드 결과 대조 | 읽기 전용 Node · 합성 대역 | `cliArgs`의 전용 옵션을 조회 설정에 대응시켜 비교하고 `runMockTrial` 실행 | 고정 모델·차단 설정 동등성, 경고 시 양쪽 종료 | 모델 인수에서 세 키의 `-c` 지정 0개, `--disable` 50개 유지. 설정 경고 7/7, 기존 병렬 모의 15/15 통과. 각 사례 검증 응답·후속 요청·남은 대역 0건 | PASS | [BUG-013](ISSUES.md) |
| 2026-12-28 22:13 KST | T02-B 설치본·격리 | Windows · 서명된 CLI · 임시 빈 홈 | `npm run test:isolation`, `node dist/check-live.js --check-host` | 버전·옵션 선언·차단 설정·프로필 경로 대조 | Codex 0.180.0-alpha.5.1, Claude 2.1.356 통과. 빈 홈 비로그인 각 2회, 설치 파일·권한·상위 지침 차단·임시 자료 회수 확인. 실제 계정 조회와 모델 호출 0건 | PASS | [격리 기준](docs/profile-isolation.md) |
| 2026-12-28 22:18~22:19 KST | T02-B 커밋 전 재검증 | Windows · 모의 및 임시 빈 홈 | [BUG-013 선별 시험](TEST_PLAN.md), `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `npm run test:isolation` | 설정 경고와 전용 옵션 검토·즉시 중단 유지 | 선별 16/16, 전체 228/228, 프로필 11/11, 빌드 결과의 합성 경고 7/7 및 병렬 모의 15/15, 빈 홈 격리 통과. 실제 계정 조회·모델 호출 0건. 22:00 T02-L 실패 기록 유지 | PASS | [BUG-013](ISSUES.md) |
| 2026-12-28 22:31 KST | T02-B 실행 전 대조 | Windows · `9461ff5` · 합성 대역 | [BUG-013 선별 시험](TEST_PLAN.md), 빌드 인수와 경고 재현 | 세 구식 설정 제거·즉시 중단 유지 | 선별 16/16, 합성 경고 7/7 통과. 기능 차단 인수 50개, 모델용 구식 지정 0개, 조회 경로 유지 | PASS | [BUG-013](ISSUES.md) |
| 2026-12-28 22:31~22:32 KST | T02-L 직전 자동 검사 | Windows · 전용 계정과 빈 홈 | `npm run check:subscription`, `node dist/check-live.js --check-host`, 실행기의 계정 대조 | 구독·잔여 한도·설치 파일과 전용 경로 검증 | 양쪽 구독 인증 및 계정·작업 공간 각 연속 2회 일치. GPT-6.3 Astra / Ultra 지원, 한도 남음·보유 크레딧 없음. 설치본 서명·해시·경로 권한·빈 홈 격리 통과 | PASS | [Q-02](ISSUES.md) |
| 2026-12-28 22:31 KST | T02-L 직전 화면 확인 | 사용자 직접 대조 | 양사 사용량·추가 사용 차단과 Claude 모델 선택 확인 | 이번 실행의 조건 충족 | GPT 한도 남음·보유 크레딧 없음, 양쪽 자동 충전 꺼짐, Claude 5시간·주간 한도 남음·사용 크레딧 꺼짐·Opus 5.6 / Medium 선택 가능 | PASS | [계정 정책](ACCOUNT_POLICY.md) |
| 2026-12-28 22:33 KST | T02-L 전용 옵션 전환 후 1회 | 합성 예산 A · `9461ff5` | `node dist/check-live.js --live` | 검증된 인원·금액만 교환하고 9명·18,000,000원 일치 | 각 1/2건, 총 2/4건 시도. Claude `unexpected / event_subtype`으로 첫 병렬 단계에서 양쪽 종료. 검증 응답·교차 전달·후속 요청·자동 재시도 0건. 종료 코드 1 | FAIL | [BUG-014](ISSUES.md) |
| 2026-12-28 22:33 KST | T02-L 사후 자동 검사 | Windows · 상태 조회 | `npm run check:subscription`, `node dist/check-live.js --check-host` | 구독 및 격리 유지 | 두 구독 인증 및 계정·작업 공간 각 연속 2회 일치. Codex 지정 조합·한도 남음·보유 크레딧 없음. 설치·격리 통과. 모델 재호출 0건 | PASS | [Q-02](ISSUES.md) |
| 2026-12-28 22:35 KST | BUG-014 원인 대조 | 빌드 결과 · 읽기 전용 Node · 합성 대역 | 엄격한 `runMockTrial`에서 Claude 출력만 바꿔 병렬 비교 | 같은 분류의 범위와 별도 위험 신호 검증 | 동일 분류 12/12, 다른 사유 10/10, 정상 대조 4/4. 중단 사례 모두 후속 요청과 검증 응답 0건. 실제 하위 유형 미확정 | PASS | [재현 조건](ISSUES.md) |
| 2026-12-28 22:36 KST | 22:33 T02-L 사후 화면 확인 | 사용자 직접 대조 | 양사 구독량 표시와 추가 사용 내역 전후 비교 | 추가 차감 여부 확인 | GPT·Claude 모두 구독량 표시 변화 없음. 추가 크레딧 차감·자동 충전·결제 없음. 정확한 소모량 미확정. 실연동 실패 판정 유지 | PASS | [Q-03](ISSUES.md) |
| 2026-12-28 22:48 KST | T02-B · Claude 하위 유형 | [BUG-014 선별 시험](TEST_PLAN.md) | 네 사건·직전 단계·줄 경계·위험 신호·알림과 병렬 취소 | 원문 없이 첫 원인만 보고하고 양쪽 중단 | 9/9. 32개 조합의 UTF-8 분할 3,264건 일치. 정규식 입력과 캡처 초기화, Windows 대역 트리 종료 및 폴더 회수 확인 | PASS | [BUG-014](ISSUES.md) |
| 2026-12-28 22:48 KST | T02-B · 빌드 대조 | 메모리 내 합성 출력과 `runMockTrial` | 22:33 기록의 26건 재검증 | 기존 판정과 정상 검산 유지 | 하위 유형 거부 12/12, 다른 사유 10/10, 정상 4/4. 정상은 9명·18,000,000원. 실제 요청 0건 | PASS | [BUG-014](ISSUES.md) |
| 2026-12-28 22:48 KST | 회귀 검사 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build` | 오프라인 검사·모의 프로필·빌드·모의 데모 | 기존 시험 통과 및 기본 실연동 보류 | 기본 237/237, 프로필 11/11, BUG-013 선별 16/16. 빌드·데모 통과. 인수 없는 `node dist/check-live.js`에서 CLI·계정 조회·모델 요청 0건 | PASS | [BUG-013·014](ISSUES.md) |
| 2026-12-28 22:53 KST | BUG-014 커밋 전 검토 | Windows · 합성 대역 | 22:33 기록 대조, 타입 검사·전체 시험·빌드·모의 데모 재실행 | 실제 중단 이력과 모의 결과 구분, 차단 유지 | 기본 237/237, 프로필 11/11, BUG-014 선별 9/9, BUG-013 선별 16/16. 빌드 대조 26건 및 분할 3,264건 통과. 실제 요청 0건. T02-L 실패 판정 유지 | PASS | [BUG-014](ISSUES.md) |
| 2026-12-28 23:06 KST | T02-L 직전 | Windows 11 · `57e9b42` | 모의 회귀·빌드, `--check-host`, `isolation.ps1 subscription` | 격리·구독·한도·차단 확인 | 기본 237/237, 프로필 11/11. 설치·격리 및 두 계정 대조 통과. Codex 한도 남음·보유 크레딧 없음. 화면 항목은 이번 시험의 사용자 확인 적용 | PASS | [Q-02·03](ISSUES.md) |
| 2026-12-28 23:07 KST | T02-L 1회 | 합성 예산 A · `57e9b42` | `node dist/check-live.js --live` | 양쪽 최대 2건씩, 검증한 인원·금액만 교환 | Claude 시스템 상태·기타 문자열·이전 검사 완료 사건 없음·줄바꿈 확인. 양쪽 각 1건 시작 후 중단. 종료 코드 1 | FAIL | [BUG-014](ISSUES.md) |
| 2026-12-28 23:08 KST | T02-L 사후 | 상태 전용 조회와 격리 검사 | 구독·크레딧·전용 경로 대조 | 두 계정 유지 확인 | 양쪽 인증·연속 조회·격리 통과. Codex 한도 남음·보유 크레딧 없음. 이후 사용자 확인에서 양사 표시 변화·추가 차감·자동 충전·결제 없음 | PASS | [Q-03](ISSUES.md) |
| 2026-12-28 23:11 KST | Claude 빈 홈 대조 | 비로그인·일회용 폴더 | `doctor` 기본 격리 및 고정 옵션 병행 | 설정 오류·셸 도구 경고 구분 | 양쪽 종료 0, 표준 오류 없음, 대상 경고 미재현. 임시 자료 회수. 모델 호출 0건 | PASS | [BUG-014](ISSUES.md) |
| 2026-12-28 23:15~23:16 KST | 별도 승인 직전 | `57e9b42` 및 시스템 안내 진단 추가 | 전체 검사·빌드·합성 비교, 서명·격리·두 계정 재대조 | 추가 시험 전 조건 대조 | 기본 240/240, 프로필 11/11, BUG-014 12/12. 격리와 두 구독 통과. Codex 한도 남음·보유 크레딧 없음. 화면 조건은 사용자가 동일 조건으로 확인 | PASS | [Q-02·03](ISSUES.md) |
| 2026-12-28 23:16 KST | T02-L 별도 승인 1회 | 동일 모델·합성 예산 A | `node dist/check-live.js --live` | 동일 상한·중단 조건 | 양쪽 각 1건 시작. 새 진단에서도 Claude 시스템 상태·기타 문자열·이전 검사 완료 사건 없음·줄바꿈 확인. 검증·교환·후속 요청 없이 종료 코드 1 | FAIL | [BUG-014](ISSUES.md) |
| 2026-12-28 23:17 KST | 추가 시험 사후 | 상태 전용 조회와 격리 검사 | 두 구독·설치 파일·격리 대조 | 전후 조건 유지 | 인증과 연속 조회, 격리 통과. Codex 한도 남음·보유 크레딧 없음. 사용자 별도 대조에서 양사 표시 변화와 추가 차감·자동 충전·결제 없음. 정량 소모 미확정 | PASS | [Q-03](ISSUES.md) |
| 2026-12-28 23:21 KST | T02-B 미등록 사건 진단 | 모의 전용 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, 모의 데모 및 빌드 대조 | 중단·개인정보 보호 유지 | 시험 코드 타입 오류 수정 후 기본 242/242, 프로필 11/11, BUG-013 16/16, BUG-014 14/14. 공개 유형 29개 대조, 합성 26건 및 분할 3,264건 통과. 추가 호출 0건 | PASS | [BUG-014](ISSUES.md) |
| 2026-12-28 23:28 KST | T02-B 입력 누락 재현 | 수정 전 빌드 | 합성 오류와 중복 키 뒤에 허용 값 배치 | 즉시 거부 | MCP 설정 오류 2건, 앞선 하위 유형이 가려진 2건이 해당 줄을 통과함 | FAIL | [BUG-014](ISSUES.md) |
| 2026-12-28 23:31~23:33 KST | T02-B CLI·SDK 대조 | TypeScript 5.9.3, `57e9b42`와 현 빌드 | 공개 선언과 동일한 29개 이름을 각 버전에 입력 | 명시적 분류와 기타 문자열의 범위 구분 | SDKMessage 41개 중 system 29개. 기타 문자열은 과거 16개, 현 빌드 0개. 과거 사건명 미확정 | PASS | [BUG-014](ISSUES.md) |
| 2026-12-28 23:33 KST | T02-B 회귀·격리 | Windows 11 · 빈 홈 및 합성 대역 | 공통 검사·빌드·프로필·데모, `scripts/isolation.ps1 test` | 설치본 선언 대조, 첫 오류 중단 | 기본 248/248, 프로필 11/11, BUG-014 20/20, BUG-013 16/16. 정상 키 380건 통과, 중복 380건 차단. 빌드 대조 26건·분할 3,264건 통과. 비로그인 격리 통과 | PASS | [BUG-014](ISSUES.md) |
| 2026-12-28 23:40~23:41 KST | T02-L 직전 | Windows 11 · `876ff8f` | 빌드·BUG-014 선별·`node dist/check-live.js --check-host`·`scripts/isolation.ps1 subscription` | 격리·인증·모델·한도·추가 과금 차단 | 빌드 및 20/20, 합성 오류·정상 6/6, 설치본·빈 홈·전용 경로·양사 인증 대조 통과. Codex 한도 남음·보유 크레딧 없음. 화면 항목은 이번 사용자 확인 적용 | PASS | [Q-02·03·07](ISSUES.md) |
| 2026-12-28 23:42 KST | T02-L 승인 1회 | 합성 예산 A · `876ff8f` | `node dist/check-live.js --live` | 각 2건 이하, 이상 즉시 양쪽 중단 | Claude 첫 미등록 시스템 사건. GPT 1건·Claude 1건 시도, 검산 완료·교환·재시도 0건. 종료 코드 1 | FAIL | [BUG-014](ISSUES.md) |
| 2026-12-28 23:42 KST | T02-L 사후 CLI | 상태 전용 | `scripts/isolation.ps1 subscription` 및 `--check-host` | 구독·격리 재대조 | 두 구독 인증·연속 대조 및 격리 통과. Codex 한도 남음·보유 크레딧 없음 | PASS | [Q-02·03](ISSUES.md) |
| 2026-12-28 23:42 KST 시험 | T02-L 사후 화면 | 양사 사용량·청구 내역 | 실행 직전 표시와 비교 요청 | 구독량 변화·크레딧 차감·자동 충전·결제 확인 | 사용자 확인 대기. 수치와 추가 결제 여부 미확정 | BLOCKED | [Q-03](ISSUES.md) |
| 2026-12-28 23:46~23:48 KST | T02-B 구조 대조 | 수정 전후 빌드 · 합성 입력 | 미등록 사건 8개와 LF·CRLF·개행 없는 종료 대조 | 구조 분류와 즉시 차단 | 동일 진단 8건을 5가지로 구분. 별도 두 오류 필드 동시 존재도 구분. 분할 1,647건 통과 | PASS | [BUG-014](ISSUES.md) |
| 2026-12-28 23:48 KST | T02-B 회귀 | 합성 대역 · 네트워크 미사용 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `node dist/demo.js` | 위험 우선·병렬 취소·정상 모의 검산 유지 | 기본 250/250, 프로필 11/11, BUG-014 22/22, BUG-013 16/16. 빌드 대조 26건·기존 분할 3,264건·SDK 이름 29개 통과. 모의 9명·18,000,000원 | PASS | [시험 계획](TEST_PLAN.md) |
| 2026-12-28 23:42 KST 시험 후속 확인 | T02-L 사후 화면 | 사용자 확인 | 직전과 양사 구독량 표시·추가 과금 내역 대조 | 사후 확인 대기 해소 | GPT·Claude 모두 표시 변화 없음. 추가 크레딧 차감·자동 충전·결제 없음. 정확한 소모량 미확정, 실연동 실패 유지 | PASS | [Q-03](ISSUES.md) |
| 2026-12-28 23:57~23:59 KST | T02-B 수정 전 | 엄격 모의 스트림·Windows 대역 | 누락·중복·순서 역전 및 취소 후 경로 검사 | 거부·종료 후 격리 확인 | 잘못된 순서 3건 모두 통과. 정상적으로 트리가 종료된 중단 사례 6건에서 회수 전 격리 확인 누락 | FAIL | [BUG-014](ISSUES.md) |
| 2026-12-29 00:01 KST | T02-B 수정 후 | 합성 대역·빌드 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `node dist/demo.js` | 위험 신호 우선·초기화 1회·취소 후 검사 | 기본 261/261, 프로필 11/11, BUG-014 33/33, BUG-013 16/16. 잘못된 3건 거부, 정상 순서 통과. 세 후보 구분·즉시 거부. 모의 9명·18,000,000원 | PASS | [시험 계획](TEST_PLAN.md) |
| 2026-12-29 00:01~00:02 KST | T02-B 빌드 대조·격리 | Windows 11 · 합성 입력·비로그인 임시 홈 | `scripts/isolation.ps1 test` 및 선별 시험 | 고정 인수와 내장 보호 기능 유지·임시 자료 회수 | T02-B 167/167. 빌드 대조 26건, 분할 3,264건과 1,647건, SDK 이름 29개 통과. 서명·격리와 빈 프로필 대조 통과 | PASS | [격리 절차](docs/profile-isolation.md) |
| 2026-12-29 00:02 KST | BUG-014 원인 대조 | 서명된 Claude Code 2.1.356 · 별도 빈 홈 | 일회성 `--init-only` · 사용자 훅·입력 차단 | 초기화 전 미등록 사건 재현 여부 확인 | 종료 0, 표준 출력·오류 없음. 해당 사건의 실제 원인 확인 불가. 전용 계정 조회·모델 요청 0건 | BLOCKED | [BUG-014](ISSUES.md) |
| 2026-12-29 00:09 KST | BUG-014 커밋 전 검토 | 합성 입력·Windows 대역 | 타입 검사·전체 및 선별 시험·빌드·모의 검산, 23:42 사후 기록 대조 | 즉시 차단 유지·사후 화면 확인과 실연동 실패 구분 | 기본 261/261, 프로필 11/11, BUG-014 33/33, BUG-013 16/16. 초기화 3종 거부·정상 통과, 후보 3종 구별·거부. 모의 9명·18,000,000원 | PASS | [BUG-014·Q-03](ISSUES.md) |
| 2026-12-29 00:09 KST | T02-L 준비 · 자동 확인 범위 | 설치본·전용 프로필 | `node dist/check-live.js --check-host` 및 `scripts/isolation.ps1 subscription` | 서명·경로·빈 홈 격리와 구독 인증 점검 | 양사 구독 및 계정·작업 공간 연속 대조 통과. Codex Astra·Ultra 목록 확인, 한도 남음·보유 크레딧 없음. Claude 모델 선택과 화면 조건은 별도 확인. 모델 요청 0건 | PASS | [계정 기준](ACCOUNT_POLICY.md) |
| 2026-12-29 00:10 KST | T02-L 준비 · 사용자 확인 범위 | 동일 전용 계정의 사용량 화면 및 모델 선택 | 양사 자동 충전, Claude 사용 크레딧·두 한도와 모델 선택 대조 | 세 설정 꺼짐·잔량 있음·지정 조합 선택 가능 | 사용자가 이번 점검에서 모두 충족함을 확인했다. 정확한 잔량 및 전체 시험 소요량은 미확정. 추가 호출과 05는 보류 | PASS | [계정 기준](ACCOUNT_POLICY.md) |
| 2026-12-29 00:13~00:14 KST | T02-L 직전 회귀 | Windows 11 · `cfdbfd2` | 타입 검사·전체 및 선별 시험·빌드·프로필·모의 데모 | 초기화 순서 및 세 후보 검사 | 기본 261/261, BUG-014 33/33, 프로필 11/11. 잘못된 초기화 3종과 세 후보 거부, 정상 순서 통과. 모의 검산 9명·18,000,000원 | PASS | [시험 계획](TEST_PLAN.md) |
| 2026-12-29 00:14~00:16 KST | T02-L 직전 대조 | 공식 CLI 및 사용자 화면 | `--check-host`, `scripts/isolation.ps1 subscription`, 실행기 내 재확인 | 양사 구독·격리·고정 모델·잔여 한도·추가 과금 차단 | 설치·격리·양사 인증 대조 통과. GPT 한도 남음·보유 크레딧 없음. 사용자가 양쪽 자동 충전과 Claude 사용 크레딧 꺼짐, 5시간·주간 잔량 및 Opus 5.6·Medium 선택 가능을 다시 확인 | PASS | [Q-02·03·07](ISSUES.md) |
| 2026-12-29 00:16 KST | T02-L 승인 1회 | `cfdbfd2` · 합성 예산 A | `node dist/check-live.js --live` | 첫 병렬 실행 후 검증된 인원·금액만 교환 | Claude `system / text / none / lf` · `token / render / other`. 양쪽 각 1건 시도 후 종료 1. 검산 완료·교환·후속 요청·재시도 0건. 전용 홈 통과, 임시 플러그인 폴더 없음 | FAIL | [BUG-014](ISSUES.md) |
| 2026-12-29 00:17 KST | T02-L 사후 | 상태 전용 조회·사용자 확인 | 구독·격리 재검사, 양사 화면 대조 | 구독량 표시 및 과금 내역 변화 확인 | 구독 인증 및 각 점검 내 연속 일치, GPT 한도 남음·보유 크레딧 없음, 격리 통과. 사용자가 양사 표시 변화·추가 차감·자동 충전·결제 없음을 확인. 실제 소모량 미확정 | PASS | [Q-03](ISSUES.md) |
| 2026-12-29 00:18 KST | T02-B 사후 합성 대조 | `cfdbfd2` 빌드 · 메모리 내 합성 입력 | 화면 무효화 표지와 검사 순서, 병렬 취소 대조 | 첫 사건 거부·위험 신호 우선·전달 금지 | 4개 구조·1,152개 분할점·병렬 4건·비교 6건 통과. 모델 재호출 0건 | PASS | [BUG-014](ISSUES.md) |
| 2026-12-29 00:23~00:32 KST | T02-B 화면 갱신 | Windows · 엄격 모의 실행기 | [선별 시험](TEST_PLAN.md), `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `node dist/demo.js` | 첫 갱신 검증·초기화 필수·위장 차단·정상 응답 | BUG-014 43/43, BUG-013 16/16, T02-B 177/177, 전체 271/271 및 프로필 11/11 통과. 형식 검사·빌드·데모 통과. 네 번의 모의 요청에서 9명·18,000,000원 확정 | PASS | [BUG-014](ISSUES.md) 실연동 재시험은 NOT_RUN |
| 2026-12-29 00:32 KST | T02-B 빌드 대조 | 메모리 내 합성 출력 | 갱신 관련 19개 흐름을 CRLF 또는 LF와 마지막 개행 생략으로 분할 | 최초 거부 위치 보존·판정 일치·원시 값 미노출 | 26,000개 분할점 중 정상 2,824개와 차단 23,176개 일치. 기존 32개 조합 3,264개 분할점과 SDK 29개 이름도 통과 | PASS | 원본 재생·계정 조회·실제 모델 요청 0건 |
| 2026-12-29 00:36 KST | T02-B 커밋 전 재검증 | Windows · 합성 입력 | 00:16 시험 기록 대조와 형식 검사·전체 모의 시험·프로필 시험·빌드·데모 재실행 | 00:16 실연동 중단과 보완 후 모의 결과 구분 | 전체 271/271, BUG-014 43/43, 프로필 11/11 및 빌드 분할점 26,000개 재확인. 검산 결과 9명·18,000,000원 | PASS | T02-L 재호출·05단계 보류 |
| 2026-12-29 00:42 KST | T02-B 종료 진단 | Windows · 엄격 모의 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build` 및 선별 시험 | 통과 단계만 표시하고 중단 사유 보존 | 전체 272/272, 프로필 11/11, BUG-014 44/44, BUG-013 16/16 통과. 형식 검사·빌드 통과 | PASS | [종료 진단 시험](tests/claude-startup.test.ts) |
| 2026-12-29 00:42~00:43 KST | T02-L 직전 | 두 전용 계정·빈 홈·공식 화면 | `npm run test:isolation`, `npm run check:subscription`, 실행 직전 사용자 대조 | 구독·한도·추가 과금 차단·격리 재검사 | 양쪽 구독 인증·계정 연속 일치, Codex 모델·강도·한도·크레딧 확인. Claude 모델·한도와 양사 화면 조건 확인. 격리 통과 | PASS | 승인 1회 범위 |
| 2026-12-29 00:44 KST | T02-L 승인 1회 | `20bf06b` 및 종료 진단 · 합성 예산 A | `npm run check:live -- --live` | 첫 갱신·초기화·세션 확인 후 검증한 숫자만 교환 | Claude `system / text / none / lf` · `token / render / other`. 첫 갱신 구조 거부, 양쪽 각 1건 시도 후 종료 1. 검산 완료·교환·재시도 0건 | FAIL | [BUG-014](ISSUES.md) |
| 2026-12-29 00:44~00:45 KST | T02-L 사후 | 상태 전용 조회·사용자 확인 | 격리·구독 재검사, 양사 사용량 대조 | 구독량 표시 및 과금 내역 변화 확인 | 전용 홈 통과, 중단 직후 임시 플러그인 폴더 없음. 양쪽 구독 인증, GPT 한도 남음·보유 크레딧 없음. 사용자가 양사 표시 변화·추가 차감·자동 충전·결제 없음을 확인 | PASS | [Q-03](ISSUES.md) 실제 소모량 미확정 |
| 2026-12-29 00:45~00:46 KST | T02-B 사후 합성 대조 | 빌드한 실행기·메모리 내 합성 자료 | 첫 갱신의 동일 분류와 비교군 재현 | 최초 거부 지점과 전달 차단 확인 | 여섯 원인 후보, 분할점 2,098개, 병렬 차단 6건, 별도 분류 8건, 정상 2건 및 T02-B 178/178 통과 | PASS | 모델 재호출 0건 |
| 2026-12-29 01:23~01:26 KST | T02-B 첫 갱신 진단 | Windows · 합성 사건 | [원인 분리 시험](tests/claude-refresh.test.ts)과 `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `node dist/demo.js` | 6종 동시 진단·비공개·양쪽 중단 | 전체 278/278, BUG-014 50/50, BUG-013 16/16, T02-B 184/184, 프로필 11/11 통과. 형식 검사·빌드·데모 통과 | PASS | [BUG-014](ISSUES.md) |
| 2026-12-29 01:25~01:26 KST | T02-B 설치·빌드 대조 | 서명된 CLI 빈 홈 및 메모리 내 합성 입력 | `npm run test:isolation`, 빌드의 전후 진단·판정 비교 | 격리 유지와 첫 갱신의 허용·차단 기준 일치 | 2.1.356 출력 옵션 확인. 48개 조합, 2,098개 분할점, 병렬 중단 6건 및 기준 대조 7,776건 통과. 이전 19개 흐름의 26,000개 분할점도 일치 | PASS | 전용 계정 조회·모델 호출 0건 |
| 2026-12-29 07:20~07:21 KST | T02-B 커밋 전 재검증 | Windows · 합성 입력 | 00:44 중단 기록 대조, 형식 검사·모의 시험·프로필 시험·빌드·데모 재실행 | 실연동 실패와 신규 진단의 모의 통과 구분 | 전체 278/278, BUG-014 50/50, T02-B 184/184, 프로필 11/11 통과. 빌드에서 거부 사유 6종과 병렬 중단 6건 확인. 기존 판정 기준 7,776건 일치 | PASS | 실연동 재호출·05단계 보류 |
| 2026-12-29 08:21~08:22 KST | T02-L 직전 자동 점검 | `464b750` · 서명된 CLI와 두 전용 프로필 | `npm run test:isolation`, `npm run check:subscription`, BUG-014 선별 모의 시험 | 설치·격리·구독 대조와 진단 회귀 확인 | 양쪽 격리 통과, 각 계정·작업 공간 연속 2회 일치, GPT-6.3 Astra·Ultra 목록 확인, GPT 한도 남음·보유 크레딧 없음. BUG-014 50/50 통과. 이 점검 중 모델 요청 0건 | PASS | 화면 확인·재시도 범위와 별개인 자동 점검 결과 |
| 2026-12-29 08:40~08:41 KST | T02-B 일회성 실행 조건 | 합성 자료, 프로세스 대역 | `npm run typecheck`, `npm test`, `npm run build` 및 인메모리 조건 대조 | 중단·동반 취소 및 누적 상한 | 278/278, 추가 모의 사례 12개와 재시도 조건 조합 23,520개 일치. 실제 전송 없음 | PASS | 이번 시험에만 적용 |
| 2026-12-29 08:41 KST | T02-L 직전 재검사 | 전용 프로필·공식 사용량 화면 | `npm run test:isolation`, `npm run check:subscription` 및 사용자 확인 | 고정 모델·구독·격리·추가 과금 차단 | Codex 0.180.0-alpha.5.1, Claude 2.1.356 서명·빈 홈 격리 통과. 양쪽 구독·계정 대조 일치, GPT 한도 남음·보유 크레딧 없음. 화면 전용 항목은 사용자가 확인 | PASS | [Q-02](ISSUES.md) |
| 2026-12-29 08:42~08:43 KST | T02-L 최초와 재시도 3회 | 합성 예산 A, 이번 승인 범위에서만 재시도 | `npm run check:live -- --live` | 검증한 인원·금액만 교환하고 최종값 일치 | 4회 모두 초기화 전 `extra`로 양쪽 종료. 누적 각 4/5건, 총 8/10건. 검산·전달 0건. 종료 코드 1 | FAIL | [BUG-014 회차별 기록](ISSUES.md) |
| 2026-12-29 08:44 KST | T02-L 사후 자동 대조 | 전용 프로필·모델 요청 0건 | `npm run test:isolation`, `npm run check:subscription` | 계정·격리·확인 가능한 한도 대조 | 양쪽 전용 홈과 격리 통과, 계정·작업 공간 연속 2회 일치, GPT 한도 남음·보유 크레딧 없음 | PASS | [Q-03](ISSUES.md) 화면 내역과 구분 |
| 2026-12-29 08:44~08:45 KST | T02-B 기본 실행기 복원 | 원래 소스와 재빌드 결과, 합성 사건 | `npm run typecheck`, `npm test`, `npm run build`, `node --permission --allow-fs-read=. dist/demo.js` 및 인메모리 대조 | 임시 기능 제거, 원인 분리와 정상 처리 유지 | 278/278, 데모 9명·18,000,000원. 추가 필드 거부 780개 분할점, 병렬 취소 4건, 위험 우선 차단 4건, 정상 비교군 2건 통과 | PASS | 실연동 재호출 0건 |
| 2026-12-29 08:47 KST | T02-B 복원 후 재검사 | 기본 소스·빌드·문서 | `npm run test:profile`, BUG-014 선별 시험, `git diff --check` 및 변경 범위 확인 | 기본 경로와 비식별 기록 유지 | 프로필 11/11, BUG-014 50/50 통과. 실행 소스 변경 없음. 임시 재시도·추가 출력 제거와 문서 변경분의 민감정보 패턴 검사 통과 | PASS | 문서 3개 변경 |
| 2026-12-29 08:42~08:43 KST 시험 · 09:18 기록 | T02-L 사후 화면 대조 | 양사 공식 사용량 화면 · 사용자 확인 | 최초 및 재시도 3회 전후 비교 | 표시 변화와 추가 과금 내역 확인 | GPT·Claude 모두 구독량 표시 변화 없음. 추가 크레딧 차감·자동 충전·결제 없음 | PASS | [Q-03](ISSUES.md) 표시만으로 정확한 소모량은 미확정. 시험 자체는 FAIL |
| 2026-12-29 08:53~08:57 KST | T02-B 원인 분리 | 서명된 Claude 2.1.356 · 빈 홈 | 초기화 요청 없이 입력 0바이트, 기존 검사와 메모리 대조군 비교 | 추가 필드 거부 분리 | 출력 시각이 붙은 첫 갱신에서 `extra`만 검출. 시각 제외 대조군은 첫 갱신 통과 | PASS | [BUG-014](ISSUES.md) 실계정 재현과 구분 |
| 2026-12-29 09:00~09:01 KST | T02-B 기록 시각 검사 | 합성 시험 및 빌드 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, 모의 데모 | 정상 협업·위장 차단 | 전체 282/282, BUG-014 54/54, T02-B 188/188, 프로필 11/11. 모의 검산 9명·18,000,000원 | PASS | 계정·모델 요청 0건 |
| 2026-12-29 09:01 KST | T02-B 설치본 검증 | Windows 11 · 임시 빈 프로필 | `npm run test:isolation`, `npm run test:refresh` | 서명·버전·격리 유지 및 첫 갱신 검사 | Codex 0.180.0-alpha.5.1과 Claude 2.1.356 격리 통과. 별도 무입력 시험에서 기록 시각 포함 갱신 통과, 초기화 없는 종료를 `missing_init`으로 거부. 임시 자료 회수 | PASS | 전용 계정·모델 요청 0건 |
| 2026-12-29 09:02 KST | T02-B 빌드 대조 | `dist` 실행기와 메모리 내 합성 사건 | 19종 × LF·CRLF의 모든 바이트 분할점 | 정상·거부 결과 일치와 비공개 | 33,516개 분할점 중 정상 6,892개, 차단 26,624개 모두 일치 | PASS | 실제 전송 0건 |
| 2026-12-29 09:04 KST | T02-B 실행 경로 분리 | 로컬 시작 조건 | `node --permission --allow-fs-read=. dist/check-live.js`, 시험 호스트와 선택 검사 동시 지정, `npm run demo` | 실연동 기본 차단 유지 | 기본 안내 모델 요청 0건. `trial-host`와 `-CheckRefresh`를 함께 지정하면 계정 접근 전 차단. 모의 데모 통과 | PASS | 05 보류 |
| 2026-12-29 09:06~09:08 KST | T02-B 커밋 전 대조 | Windows · 합성 입력 및 빈 홈 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, 모의 데모, `npm run test:isolation`, `npm run test:refresh` | 시각 검사·위장 차단·경로 분리 유지 | 전체 282/282, BUG-014 54/54, BUG-013 16/16, T02-B 188/188, 프로필 11/11, 빌드 분할점 33,516개 일치. 설치본 첫 갱신 통과, 초기화 누락 거부. 선택 검사와 실계정 호스트 동시 지정 차단 | PASS | 실제 AI 호출 0건 |
| 2026-12-29 09:07 KST | T02-L 준비 자동 점검 | 전용 프로필 · 공식 상태 명령 | `npm run check:subscription` | 구독 인증, 계정 일치와 확인 가능한 한도·크레딧 대조 | 두 계정·작업 공간 연속 2회 일치. GPT-6.3 Astra·Ultra 목록 확인, 한도 남음·보유 크레딧 없음. Claude Opus 5.6·Medium 실행 인수 확인 | PASS | 화면 항목과 실연동 승인 별도. 수정 후 T02-L은 NOT_RUN |
| 2026-12-29 09:18 KST | T02-L 준비 화면 대조 | 사용자 확인 · `433f34d` | 09:07 자동 점검과 화면 전용 항목 대조 | 양사 자동 충전, Claude 사용 크레딧·한도와 모델 확인 | 양쪽 자동 충전 및 Claude 사용 크레딧 꺼짐. Claude 5시간·주간 한도 충분, Opus 5.6·Medium 구독 내 선택 가능 | PASS | 준비 확인만 완료. 실제 AI 호출 0건, 05 보류 |
| 2026-12-29 09:21~09:22 KST | T02-L 실행 전 자동 재검사 | `433f34d` · 서명된 CLI와 전용 프로필 | `npm run test:isolation`, `npm run test:refresh`, `npm run check:subscription`, `node dist/check-live.js --check-host` 및 모의 선별 시험 | 구독·격리·출력 검사와 중단 조건 확인 | 양쪽 구독 인증, 계정·작업 공간 연속 2회 일치. GPT-6.3 Astra·Ultra 목록, 한도 남음·보유 크레딧 없음 확인. 빈 입력 첫 갱신 시각 통과, 초기화 없는 종료 거부. 호스트 검사 및 선별 58/58 통과 | PASS | 자동 검사 중 모델 요청 0건. 화면 대조 및 실제 시험과 구분 |
| 2026-12-29 09:24 KST | T02-L 실행 직전 화면 대조 | 사용자 확인 · 두 전용 계정 | 양사 사용량 화면 및 Claude 모델 선택 확인 | 구독 한도와 추가 과금 차단 유지 | GPT 한도 남음·보유 크레딧 없음, 양쪽 자동 충전 꺼짐. Claude 사용 크레딧 꺼짐·5시간과 주간 한도 남음·Opus 5.6 및 Medium 선택 가능 | PASS | 이번 승인 1회에 한정 |
| 2026-12-29 09:25 KST | T02-L 실연동 | `433f34d` · GPT-6.3 Astra / Ultra · Claude Opus 5.6 / Medium | `npm run check:live -- --live` · 합성 예산 A | 제공자별 최대 2건, 합계 최대 4건. 검산한 인원·금액만 교환 | Claude 시작 → GPT 시작 → Claude 종료 → 첫 갱신 시각 포함 통과 보고 → GPT 종료. `cleanup`으로 종료 코드 1. 각 1건 시도, 검산 완료·교환·자동 재시도 0건 | FAIL | 초기화·세션 연속성·실제 최종 검산 미확인. 승인 종료 |
| 2026-12-29 09:26 KST | T02-L 사후 격리 | 프로세스·전용 임시 루트 개수와 `--check-host` | 시험 시간대 시작·생성분 확인 후 호스트 재검사 | 잔류 여부와 현재 격리 대조 | 해당 시간대 시작한 두 CLI 및 종료 도구 잔류 0개, 임시 루트 0개. 서명·설치 파일·전용 경로·빈 홈 검사 통과 | PASS | 관측 시점 기준. 중단 당시 프로세스 트리·임시 플러그인 상태는 미확정 |
| 2026-12-29 09:26~09:30 KST | T02-L 사후 인증 | `npm run check:subscription` 및 `scripts/isolation.ps1 check-claude` | 공식 상태 조회만 수행 | 구독 상태 재확인 | GPT 구독 인증·계정과 작업 공간 연속 2회 일치·한도 남음·보유 크레딧 없음. Claude는 두 조회 모두 전용 프로필 로그인 필요 | BLOCKED | 재로그인·설정 변경·모델 추가 요청 0건. [Q-02](ISSUES.md) |
| 2026-12-29 09:25 KST 시험 | T02-L 사후 화면 | 양사 공식 사용량·청구 내역 · 사용자 확인 | 실행 직전과 사후 표시 대조 | 사용량 표시·크레딧·자동 충전·결제 확인 | GPT·Claude 모두 구독량 표시 변화 없음. 추가 크레딧 차감·자동 충전·결제 없음 | PASS | [Q-03](ISSUES.md) 정확한 소모량 미확정. 09:25 실연동 FAIL 유지 |
| 2026-12-29 09:29~09:30 KST | BUG-015 중단 진단 대조 | Node 권한 제한 · 합성 대역 | `npm run typecheck`, `npm test`, `npm run build` 및 일회성 모의 시험 | 정리 오류가 최초 신호에 미치는 영향 | 형 검사·282/282·빌드 통과. 신호 5종 × 정리 조건 3종과 Windows 종료 순서 4건 통과 | PASS | 모의 19건은 기본 시험 수에 합산하지 않음. 실제 원인 미확정 |
| 2026-12-29 10:28~10:29 KST | T02-B BUG-015 | Windows 대역·합성 상태 및 응답 | [선별 명령](TEST_PLAN.md)과 `node --check scripts/profiles.mjs` | 최초 신호·정리 실패·인증 판정 근거 분리 | 30/30 및 구문 검사 통과. 동시 정리 실패, 최초 위험·사용자 취소, 마지막 행, 미로그인 5종 및 정보 배제 확인 | PASS | 필수 인증 실패·정리 미확인 시 후속 요청과 결과 확정 금지 |
| 2026-12-29 10:28~10:29 KST | BUG-015 회귀 | 합성 자료만 사용 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `npm run demo`, `node --permission --allow-fs-read=. dist/check-live.js` | 기본 차단과 정상 협업 유지 | 형 검사·312/312·합성 프로필 11/11·빌드 통과. T02-A 32건과 T02-B 218건은 전체에 포함. 모의 9명·18,000,000원, 기본 안내 종료 코드 0 | PASS | 실제 계정·CLI 조회, 재로그인, 모델 요청 0건. 05 보류 |
| 2026-12-29 13:15 KST | BUG-015 커밋 전 검토 | 기준 `433f34d` · 합성 시험 | 형 검사·전체 및 선별 시험·합성 프로필·빌드·모의 데모·기본 안내 | 09:25 사후 대조와 안전장치 회귀 확인 | 전체 312/312, BUG-015 30/30, T02-A 32/32, T02-B 218/218, 프로필 11/11. 모의 검산 9명·18,000,000원. 기본 안내 모델 요청 0건 | PASS | 선별 시험은 전체에 포함 |
| 2026-12-29 13:15~13:16 KST | Q-02 Claude 전용 인증 | 공식 상태 전용 조회 | `powershell.exe -NoProfile -NonInteractive -File scripts/isolation.ps1 check-claude` | 미로그인 판정 근거 구분 | `signed_out` · `status`. 명시적 미로그인으로 종료 코드 1. 계정·조직·플랜 대조 전 차단 | BLOCKED | [BUG-015](ISSUES.md) 실제 모델 호출·재로그인 0건. 05 보류 |
| 2026-12-29 13:44~13:48 KST | Q-02 · BUG-010 Claude 전용 로그인 준비 | `000bf1a` · Windows | `npm run build`, `scripts/isolation.ps1 login-claude`, 전용 경로 권한 검사, `node dist/check-live.js --check-host` | 전용 로그인 경로와 설치 격리 확인 | 사용자용 로그인 창 실행. 전용 경로 5곳 소유자·접근 권한·링크 검사 통과. 서명·설치 파일·빈 홈·격리 통과. 형 검사 및 모의 312/312 통과 | PASS | 로그인 준비에 한함. 인증 복구와 계정 연속성은 별도 판정. 모델 요청 0건 |
| 2026-12-29 14:12~14:13 KST | Q-02 Claude 전용 프로필 인증 복구 | 본인 로그인 완료 · 공식 CLI | `npm run build`, `powershell.exe -NoProfile -NonInteractive -File scripts/isolation.ps1 check-claude` | 공식 구독 인증과 로그인 후 계정 연속성 확인 | 도우미 정상 종료. Claude 구독 인증 통과, 사용자·조직·플랜 연속 2회 일치 | PASS | 과거 계정과의 동일성은 소급 대조하지 못함. GPT 계정 조회·모델 요청 0건 |
| 2026-12-29 14:13 KST | BUG-010 정상 종료 후 격리 | 전용 경로 및 임시 작업 폴더 | `node dist/check-live.js --check-host`, 권한·잔류 개수 확인 | 로그인 후 격리와 작업 폴더 회수 | 서명·설치 파일·전용 경로·빈 홈 검사 통과. 경로 5곳 소유자·권한·링크 검사 통과. 로그인 시작 이후 생성된 전용 임시 루트 및 실행된 Claude 프로세스 잔류 각각 0개 | PASS | 로그인 브라우저 자료 유지. 비정상 종료 시험 미실행 |
| 2026-12-29 16:47~16:48 KST | T02-L 실행 전 자동 재검사 | `6fde35b` · BUG-015 진단 및 Claude 인증 복구 후 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `node dist/check-live.js --check-host`, `npm run check:subscription` | 격리·구독·중단 조건 대조 | 서명·설치 파일·전용 경로·빈 홈 통과. 양쪽 구독 인증과 각 계정·작업 공간 2회 일치. GPT-6.3 Astra·Ultra 목록, 한도 남음·보유 크레딧 없음 확인. 전체 312건, 합성 프로필 11건 통과 | PASS | 이 행은 자동 점검만 기록. 별도 모의 차단 10건 및 정상 1건 통과. 실제 모델 요청 0건 |
| 2026-12-29 16:49 KST | T02-L 중단 분류 모의 검증 | Node 권한 제한 | BUG-013·014·015 이름으로 선별 | 표준 오류·화면 갱신·최초 중단 및 정리 실패 구분 | 각각 17/17, 54/54, 30/30 | PASS | 전체 시험에 포함되며 분류 간 중복 있음 |
| 2026-12-29 16:52~16:53 KST | T02-L 실행 직전 화면 대조 | 1회 승인 · 예산 A | 사용자 화면 확인 및 실행기 재검사 | 양사 구독·한도·과금 차단·격리 | GPT 한도 남음·보유 크레딧 없음, Claude 5시간·주간 한도 남음·사용 크레딧 꺼짐·Opus 5.6 Medium 선택 가능, 양쪽 자동 충전 꺼짐. 첫 전송 전 양쪽 계정과 실행 환경 대조 통과 | PASS | 이번 1회에 한정 |
| 2026-12-29 16:54 KST | T02-L 실연동 · 예산 A | `6fde35b` · GPT-6.3 Astra / Ultra · Claude Opus 5.6 / Medium | `npm run check:live -- --live` 1회 | 검증된 인원과 금액만 교환 후 최종 검산 | 첫 병렬 요청에서 Claude 표준 출력 `unexpected / write_order`. 양쪽 중단, 종료 코드 1. 갱신·초기화·세션 대조·결과 통과 기록 없음 | FAIL | GPT 1/2, Claude 1/2, 총 2/4 시도. 교환·재시도 0건, 최종 검산 미실행. 승인 종료 |
| 2026-12-29 16:54~16:55 KST | BUG-015 · Q-02 사후 검사 | 전용 프로필 2개 | `npm run check:subscription`, `node dist/check-live.js --check-host`, 잔류 개수 검사 | 인증 변화와 정리 오류 확인 | 양쪽 구독 인증 및 조회 내 계정·작업 공간 연속 2회 일치. GPT 한도 남음·보유 크레딧 없음. 격리 통과, 시험 시간대 관련 프로세스와 전용 임시 루트 잔류 각 0개 | PASS | 정리 실패 보고 없음. Claude 전용 홈 통과, 임시 플러그인 폴더 없음 |
| 2026-12-29 16:54 KST 시험 사후 | Q-03 사용량·청구 대조 | 동일한 두 전용 계정 | 사용자 화면 전후 비교 | 구독량 표시와 추가 과금 내역 확인 | GPT·Claude 모두 표시 변화 없음. 추가 크레딧 차감·자동 충전·결제 없음 | PASS | 정확한 소모량과 서버 접수 여부 미확인 |
| 2026-12-29 16:57 KST | BUG-014 시각 경계 모의 진단 | 권한 제한 Node · 합성 입력 | `CliStream` 엄격 모드, 고정 시계 | 첫 갱신과 바로 온 초기화 각각의 경계 및 형식, 선행 갱신 후 역순 대조 | 11/11 통과. 양쪽 경계 밖 4건 모두 동일한 최초 신호와 통과 기록 없음 재현 | PASS | 실제 사건 종류·이탈 방향은 미확정. 재호출 없음 |
| 2026-12-29 17:37~17:40 KST | BUG-014 · BUG-015 시각 거부와 정리 오류 | 합성 입력 · 고정 시계 | [시작 사건](tests/claude-startup.test.ts)과 [병렬 정리](tests/cleanup.test.ts), 빌드본 판정 대조 | 경계와 우선순위 유지, 최초 신호 구분 | 시각 10,125건 기존 허용 여부와 일치. 시각 생략 675건 하한 유지. 두 요청 즉시 취소, 양쪽 정리 실패에도 최초 사건·사유 보존 | PASS | 입력 조합 수는 시험 수와 별도. 실제 CLI 실행·모델 요청 0건 |
| 2026-12-29 17:40 KST | T02-A·B 회귀 검사 | Windows · 모의 전용 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `npm run demo` | 정상 검산·차단·격리 기본값 유지 | 형 검사·빌드, 기본 319/319, 프로필 11/11 통과. 합성 예산 A 9명·18,000,000원. 기본 준비 안내에서 계정 조회·모델 요청 0건 | PASS | 기본 시험 내 T02-A 32건, T02-B 225건. BUG-014 61건, BUG-015 31건은 일부 중복 |
| 2026-12-29 17:49~17:50 KST | BUG-014 비로그인 빈 입력 실시간 대조 | Windows · Codex 0.180.0-alpha.5.1 · Claude Code 2.1.356 | `npm run test:refresh` · 매회 새 임시 홈 | 종료 전 첫 갱신 단일 행과 시각 검사 | 1~3회 통과. 4회 종료 신호 전 `write_order / refresh / after_check`로 중단. 별도 트리 정리 확인 실패 | FAIL | 5회 미실행. 실제 계정 조회·모델 요청 0건. T02-L과 별도 |
| 2026-12-29 17:51 KST | BUG-015 중단 후 잔류 검사 | 시험 시간대 대상 개수만 조회 | 관련 프로세스·임시 루트 확인 | 잔류 여부 대조 | 관련 프로세스·미식별 후보와 전용 임시 루트 각각 0개 | PASS | 종료 명령의 성공 여부와 당시 정리 실패의 세부 원인은 미확정 |
| 2026-12-29 17:51~17:53 KST | BUG-014 프로세스 간 시계 대조 | 로컬 Windows UTC·Node · 합성 갱신 | [시각 출처별 메모리 대조](ISSUES.md) | 먼저 만든 기록도 다른 프로세스에서 미래로 판정될 수 있는지 확인 | Windows 시계 두 종류와 별도 Node에서 재현. 같은 프로세스 대조군에서는 미발생 | PASS | 재현 실험 결과. 시각 차이 원값 미보관. 설치본 통과로 간주하지 않음 |
| 2026-12-29 17:54 KST | BUG-014·015 모의 회귀 검사 | 권한 제한 Node | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `npm run demo` | 실시간 수신·폐기·최초 사유와 정리 오류 분리 | 형 검사와 빌드 통과, 전체 324/324, 프로필 11/11. 모의 검산 9명·18,000,000원 | PASS | BUG-014 66건, BUG-015 32건은 일부 중복. 정리 세부 분류 보완 후 설치본 재실행 없음 |
| 2026-12-29 19:06~19:07 KST | BUG-014·015 회귀 검사 | Windows x64 · Node 24.16.0 | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `npm run demo` | 1ms 이탈·역행·읽기 실패·정리 실패 거부와 정상 검산 | 형 검사·빌드 통과. 기본 330/330, 합성 프로필 11/11. 모의 예산 9명·18,000,000원 | PASS | 초회에 정책 대역 2건에서 네이티브 시계 호출 차단. 대역에만 모의 시계 적용 후 통과. BUG-014 70건·BUG-015 34건은 일부 중복 |
| 2026-12-29 19:07~19:08 KST | 시계별 동일 합성 입력 비교 | 독립 자식·Windows UTC | [시각 대조](ISSUES.md) | 허용 범위 유지 및 미래 시각 오판 확인 | 일반·고정밀 각 768건에서 기존 776건, 새 시계 0건 거부 | PASS | 입력 시각·개별 차이 원값 미보존 |
| 2026-12-29 19:08~19:09 KST | 비로그인 빈 입력 | Codex 0.180.0-alpha.5.1 · Claude Code 2.1.356 | `npm run test:refresh` | 매회 서명·격리·미로그인 상태와 수신 중 첫 시각 대조 | 5/5 통과, 종료 신호 전 단일 갱신 확인, 초기화 없는 응답 거부. 사후 관련 프로세스·임시 루트 잔류 0개 | PASS | 실제 계정 및 모델 요청 0건. T02-L과 별도 |
| 2026-12-29 19:09 KST | BUG-015 합성 Windows 트리 정리 | 시험 전용 Node 자식과 하위 프로세스 | 빌드본 `stopTree` | 종료 도구 성공과 상속 파이프 닫힘 확인 | 두 조건 모두 통과 | PASS | 실패·시간 초과는 모의 검증 |
| 2026-12-29 20:03~20:06 KST | BUG-014·015 검토·회귀 | Windows x64 · Node | `npm run typecheck`, `npm test`, `npm run test:profile`, `npm run build`, `npm run demo` | 시각 경계·정리·검산 대조 | 추가 보완 후 기본 331/331, 합성 프로필 11/11, 형 검사와 빌드 통과. 모의 예산 A 9명·18,000,000원 | PASS | BUG-014 70건과 BUG-015 35건은 일부 중복. 로컬 시계 연속 1,000회 비교에서 역행 없음 |
| 2026-12-29 20:06 KST | BUG-015 점검 스크립트 | 권한 제한 Node · 합성 모듈 대역 | [계정 점검](scripts/profiles.mjs) 일회성 모의 검사 | 인증 상태·계정 대조 중 닫힘 미확인과 정상 종료 구분 | 실패 2건에서 후속 조회·상위 폴더 삭제 0건, 정상 1건에서 회수 1회 | PASS | 실제 계정·프로세스·파일 변경 없는 대역 시험 |
| 2026-12-29 20:07 KST | T02-L 사전 점검 | 두 전용 프로필 및 사용자 화면 대조 | `node dist/check-live.js --check-host`, `npm run check:subscription`, 잔류 개수 확인 | 구독·계정 연속성·고정 모델·한도·과금 차단·격리 | 서명·빈 홈·전용 경로, 각 계정·작업 공간 연속 2회 일치. GPT 한도 남음·보유 크레딧 없음. 사용자 확인 항목까지 충족. 관련 프로세스·임시 루트 잔류 각 0개 | PASS | 준비 점검에 한함. 실제 AI 요청 0건, 05단계 보류 |

## 대화 인계 기록

### 2026-12-29 · 20:07 KST T02-L 재시험 사전 점검

- 자동 검사에서 GPT-6.3 Astra·Ultra의 목록과 잔여 한도, 보유 크레딧 없음을 확인했다. 사용자는 양쪽 자동 충전과 Claude 사용 크레딧이 꺼져 있고, Claude 5시간·주간 한도가 남아 있으며 Opus 5.6·Medium을 구독 내 선택할 수 있다고 확인했다.
- 마지막 실연동은 16:54 `FAIL`이다. 19:09 비로그인 시험의 5/5 통과는 첫 갱신과 초기화 누락 거부까지다. 실제 세션 유지·교환·검산 및 재시험 전체에 충분한 잔여량은 미확인이다. 이번 점검 결과를 실행 승인으로 재사용하지 않는다.

### 2026-12-29 · 19:09 KST Windows 공통 UTC와 프로세스 정리

- [시계](src/providers/windows-utc.ts)는 Windows 고정밀 UTC를 직접 읽고, 사용할 수 없으면 중단한다. 허용 범위·즉시 중단·재시도 금지를 유지한다. [Windows 종료 처리](src/providers/windows.ts)는 닫힘 미확인 시 해당 폴더를 자동 회수하지 않는다.
- 모의 및 빈 입력 검증을 통과했다. 16:54 당시 사건 종류와 17:50 종료 실패의 세부 원인은 소급 판정하지 않는다. 실제 계정의 초기화·세션·교환·최종 검산은 별도 승인과 조건 재확인 전까지 보류한다.

### 2026-12-29 · 17:54 KST BUG-014 비로그인 실시간 시험

- 로그인이나 모델 응답 없이 첫 갱신 기록이 검사 시각보다 늦은 사례를 확인했다. 프로세스 간 시계 비교가 유력한 원인이다. 16:54 당시 사건이나 Claude 내부 시계 구현은 확정할 수 없다.
- 최초 오류 뒤 정리 확인 실패가 따로 있었다. 후속 모의 시험으로 정리 사유와 닫힘 대기 만료를 추가로 구분했다. 실제 시험은 다시 시작하지 않았다. 시간 허용 범위·즉시 중단·실연동 승인 절차는 유지한다.

### 2026-12-29 · 17:40 KST BUG-014 시각 오류 분류 보완

- `write_order`의 오류 코드와 즉시 중단은 유지했다. 화면 갱신·초기화·사용 한도·AI 답변·최종 결과를 구분하고 기록이 생성 전인지, 검사 시각 이후인지, 직전 기록보다 앞섰는지 표시한다. 허용 구간 자체가 역전되면 따로 구분한다. 시각과 차이 원값은 남기지 않는다.
- [빈 입력 시험](tests/isolation.win.mjs)은 프로세스 종료 후 검사하므로 실시간 출력에서만 드러나는 시각 차이를 놓칠 수 있다. 별개 모의 스트림에서 이 차이를 재현했다. 실제 원인이 같은지는 확인되지 않았다. 이번에는 설치본·계정·실연동 시험을 실행하지 않았다.

### 2026-12-29 · 16:54 KST T02-L 최초 중단 신호 확인

- Codex `0.180.0-alpha.5.1`과 Claude Code `2.1.356`을 사용했다. Claude와 GPT가 모두 시작된 뒤 Claude, GPT 순으로 종료했다. BUG-013의 Codex 표준 오류가 최초 신호로 보고되지 않았다. 이번 Claude 시각 거부는 [BUG-014](ISSUES.md)에 기록했다.
- 첫 두 요청이 모두 통과해야 교환이 시작된다. 이번에 상대에게 전달한 값은 없다. 예산 A의 로컬 기준은 신청 10명에서 취소 1명을 뺀 9명, 1인당 2,000,000원으로 총 18,000,000원이다. 모의 검산은 일치했다. 실제 AI의 합의와 최종 검산은 확인하지 못했다.
- 09:25에 관측한 정리 오류와 사후 미로그인 표시는 이번에 재현되지 않았다. 사용자가 시험 후 양쪽 구독량 표시 변화 및 추가 차감·자동 충전·결제가 없음을 확인했다. 실연동 승인은 종료됐으며 05단계는 보류한다.

### 2026-12-29 · 14:13 KST Claude 전용 구독 인증 복구

- 로그인 완료 후 공식 상태 조회와 연속 대조를 통과했다. 인증 정보와 비교값은 저장하지 않았다. 이전 로그인과의 동일성, 09:25 당시 최초 중단 원인과 미로그인 전환 원인은 확인하지 못했다.
- 이번 작업은 Claude 인증과 격리 확인까지다. 양사 잔여 한도와 추가 과금 차단 조건을 새로 확인하지 않았다. 기존 승인은 종료됐으며 T02-L과 05단계는 보류한다.

### 2026-12-29 · 13:16 KST Claude 전용 인증 상태 확인

- 09:25 사후 사용량과 추가 과금 내역은 사용자 확인대로 기록했다. 새 빌드로 Claude 전용 프로필의 인증 상태만 조회했다. 현재 미로그인은 명시적으로 확인됐다. 당시 최초 중단 신호와 인증 변화의 인과관계는 미확정이다.
- 로그인이나 설정 변경은 하지 않았다. 인증 확인 전 실연동을 차단하며 이전 승인은 재사용하지 않는다.

### 2026-12-29 · 10:29 KST BUG-015 진단 분리와 09:25 사후 확인

- 사용자 확인으로 09:25 시험의 사용량 표시와 추가 과금 내역을 대조했다. 이 확인으로 Claude CLI 인증을 판단하지 않는다.
- 모의 대역에서 첫 갱신 후 이상 신호와 어느 쪽의 정리 실패가 겹쳐도 최초 신호와 정리 단계를 따로 보고했다. Claude 인증 변화는 미로그인 표시의 출처를 구분할 수 있게 했다. 이전 시험의 출력 원문은 없으며 실제 원인은 미확정이다.
- 다음 확인은 별도 동의가 있는 경우에만 전용 Claude의 상태 전용 경로로 진행한다. 현재 재로그인·실연동 재호출·05단계는 보류한다.

### 2026-12-29 · 09:25 KST 첫 화면 갱신 검사 통과 후 중단

- 합성 예산 A의 로컬 기준은 신청 10명에서 취소 1명을 뺀 9명, 1인당 2,000,000원으로 총 18,000,000원이다. 감액 2,000,000원은 로컬 검산에만 쓴다. 실연동에서는 검증된 응답이 없어 상호 전달과 최종 확정에 도달하지 않았다.
- [BUG-015](ISSUES.md)에 정리 오류와 중단 신호가 겹칠 때의 모의 대조를 기록했다. 사후 인증 판정과 사용량·청구 대조를 구분한다. 이번 승인은 종료했으며 재로그인이나 실연동을 자동으로 진행하지 않는다.

### 2026-12-29 · 09:18 KST 사후 확인과 다음 T02-L 준비 완료

- 09:07 공식 상태 조회 결과와 09:18에 기록한 사용자 확인을 구분했다. 이번에는 계정 조회나 모델 요청을 다시 하지 않았다.
- 실연동을 별도 승인하면 직전에 구독·한도·과금 차단·격리를 다시 확인한다. 합성 예산 A로 검산된 인원·금액만 교환하며 제공자별 최대 2건, 총 4건이다. 이상 신호가 발생하면 양쪽을 즉시 중단하고 자동 재시도하지 않는다.

### 2026-12-29 · 09:02 KST 기록 시각을 포함한 첫 갱신 검증

- [BUG-014](ISSUES.md)에 공개 규격과 서명된 설치본의 차이, 차단 원인, 재현 조건을 정리했다. `npm run test:refresh`는 프롬프트 없이 첫 갱신만 검증한다. `npm test`에서 정상 협업과 위장·변조 즉시 중단을 확인한다.
- 08:42~08:43 실제 사건의 필드명과 수정 후 실연동 결과는 미확정이다. 별도 승인 전 재호출 및 05단계는 보류한다.

### 2026-12-29 · 08:42~08:43 KST 첫 갱신의 추가 필드로 네 차례 중단

- [회차별 결과와 여섯 사유](ISSUES.md)에 시각·프로세스 중첩·양쪽 종료·중단 후 격리 상태를 기록했다. 매회 같은 유형이 검출돼도 해당 필드의 의미와 신뢰성을 알 수 없다. 초기화와 세션 연속성은 미확인이다.
- 08:41·08:44 KST 상태 전용 검사 결과가 일치했다. 양사 사용량 표시 변화와 추가 크레딧 차감·자동 충전·결제가 없다는 사용자 확인을 09:18 KST에 [Q-03](ISSUES.md)에 기록했다.
- 시험에만 사용한 재시도·추가 출력 코드를 제거했다. 기본 자동 재시도 금지와 호출 한도는 그대로다. 별도 승인이 없는 실연동과 05단계는 보류한다.

### 2026-12-29 · 01:26 KST 첫 갱신 거부 사유 6종 모의 검증

- [출력 규격 비교 및 대응 방안](ISSUES.md)에 설치본 도움말, 공식 문서, 다른 버전의 사례와 앱 제한을 구별했다. 첫 갱신을 거부하면 해당 원인을 모두 표시한다. 기존 `other` 단독으로 추가 키가 있었다고 단정하지 않는다.
- 00:44 실제 사건의 전체 구조는 복원하지 않았다. T02-L은 당시 `FAIL`을 유지하며 재승인 전 재호출과 05단계는 보류한다.

### 2026-12-29 · 00:44 KST 첫 갱신 구조 검사에서 중단

- [BUG-014](ISSUES.md)에 최초 거부 사유와 종료 시점의 검사 단계, 전후 대조를 기록했다. 첫 갱신의 두 식별 필드는 존재했다. 값·형식의 적합성과 미분류 추가 필드 존재는 알 수 없다. 초기화와 세션 연속성은 검증되지 않았다.
- 사용한 승인은 이월하지 않는다. 재시도 없이 양쪽을 중단했다. 다음 작업은 실제 호출 없이 구조 불일치 세부 분류를 검토하는 것이다. 05단계는 별도 지시까지 보류한다.

### 2026-12-29 · BUG-014 화면 갱신 검사 모의 통과

- [첫 갱신 검사](src/providers/claude-startup.ts)는 승인된 구조일 때만 같은 세션의 초기화를 기다린다. 초기화·최종 결과로 위장한 제어 표지와 입력 변경 가능성도 거부한다. 도구·과금·한도 등 기존 차단 사유가 우선한다.
- [병렬 모의 시험](tests/claude-startup.test.ts) 8가지 이상 조건에서 양쪽 종료와 전달·재시도 0건을 확인했다. 세 번째 요청의 세션을 바꾸면 네 번째 요청은 시작하지 않았다. 전체 실연동 판정은 직전 `FAIL`로 유지한다.
- 00:16에 기록한 고정 분류는 실제 갱신의 전체 필드를 담고 있지 않다. 두 식별자·추가 필드와 후속 초기화가 새 조건을 충족할지는 미확인이다. 이전 승인·계정 확인은 종료됐고 실연동과 05단계는 보류한다.

### 2026-12-29 · 00:16 KST T02-L 화면 무효화 사건으로 중단

- 고정 진단으로 최초 거부 사건과 렌더링 표지를 확인했다. [진단 기록과 해석 한계](ISSUES.md)를 참조한다. 이전 실패들의 원인이 같다고 추정하지 않는다.
- 직후 양쪽 구독량 표시 변화·추가 차감·자동 충전·결제는 없었다. 실연동 승인과 화면 확인은 이월하지 않는다. 05단계는 별도 지시까지 보류한다.

### 2026-12-29 · BUG-014 초기화 검사와 중단 후 격리 확인

- 사용자가 12월 28일 23:42 시험의 사후 화면 대조를 완료했다. 기존 승인과 화면 확인을 재사용하지 않는다.
- [공개 사례와 합성 시험](ISSUES.md)에서 화면 무효화가 우선 후보로 남았다. 이번에 검증한 것은 초기화 순서와 중단 시 검사, 고정 진단 구분이다. 사건의 실제 의미와 두 AI의 정상 교환은 미확인이다. 실연동 재호출과 05단계는 보류한다.

### 2026-12-28 · 23:42 KST T02-L 1회와 23:48 KST 모의 검증

- [최초 중단과 후속 진단](ISSUES.md)을 구분했다. 이번 관측은 `system / text / none / lf` 및 `token / other / other`까지다. 정확한 사건을 확인할 원문과 식별자는 보관하지 않는다.
- 직후 확인을 보류했던 양사 구독량 표시와 청구 내역을 사용자가 이후 별도로 확인했다. 양사 표시 변화와 추가 차감·자동 충전·결제는 없었다. 실연동 재시도 없이 모의 시험만 반복했다. 새 분류로도 미등록 사건은 즉시 중단한다.

### 2026-12-28 · 23:33 KST Claude 출력 형식 대조

- [공개 선언과 두 검사기 결과](ISSUES.md)를 비교했다. 표준 출력에만 남을 수 있는 MCP 오류와 JSON 중복 필드를 차단한다. 초기화 이외의 시스템 사건을 새로 허용하지 않았다.
- 빈 홈에서 설치된 CLI의 형식 지원을 확인했다. 실계정 조회·모델 호출과 05단계 진행은 없었다. 두 실연동 시험은 실패 상태로 유지한다.

### 2026-12-28 · 23:07·23:16 KST T02-L 별도 승인 두 건

- 두 번 모두 계정·설치·격리 확인 후 첫 병렬 단계에서 중단했다. 원문은 저장하지 않았다. 전후 두 서비스의 사용량 표시에 변화가 없어 정확한 소비량은 확인할 수 없다.
- 첫 중단 후 시스템 안내 분류를 보완했다. 두 번째 중단 후 추가한 미등록 이름 표기·분야·필드 단서는 모의로만 검증했다. [상세 진단과 재개 조건](ISSUES.md)을 확인한다.

### 2026-12-28 · 22:48 KST BUG-014 진단 보완

- 동일한 하위 유형 오류를 내던 시스템 상태·사용 한도·AI 답변·최종 결과를 구분했다. 기존 위험 검사와 즉시 중단 조건은 그대로 유지했다. [분류 기준과 한계](ISSUES.md)에 합성 사례를 기록했다.
- 이번 검증은 모의 경로만 사용했다. 당시 실제 사건은 과거 기록으로 구분할 수 없다. 실연동은 새 승인과 실행 직전 조건 재확인이 필요하다. 05단계는 보류한다.

### 2026-12-28 · 22:33 KST 전용 옵션 전환 이후 T02-L

- [BUG-014](ISSUES.md)에 로컬 프로세스 순서와 최초 중단 분류, 네 가지 가능한 경로, 합성 재현 조건과 한계를 기록했다. 실제 출력·계정 정보는 기록하지 않았다.
- 이번 승인은 종료했다. Codex 경고가 해소됐는지, Claude의 실제 하위 유형이 무엇이었는지 확정하지 않는다. 현재 실행 규칙을 유지하고 추가 실연동과 05단계는 보류한다.

### 2026-12-28 · 22:13 KST BUG-013 전용 옵션 전환

- GPT-6.3 Astra / Ultra를 유지하고 새 로컬 모델 요청의 웹 검색·하위 에이전트·추론 강도를 전용 옵션으로 전환했다. 로그인·계정·구독 조회 및 Claude의 인수는 유지했다.
- 변경 후 T02-L은 `NOT_RUN`이다. 22:00 실패 기록과 승인 종료 상태를 유지한다. 다음 실연동에는 별도 승인 및 직전 계정·구독·과금 차단·격리 확인이 필요하다. 05단계는 진행하지 않았다.

### 2026-12-28 · 22:00 KST BUG-013 설정 폐기 경고

- [사건 순서·분류 한계와 공식 소스 대조](ISSUES.md)를 기록했다. 실행 당시 `server_option`은 대화 설정도 포함했다. 세분화한 새 분류를 이번 실제 경고에 소급하지 않는다.
- 실행 인수·모델·격리·결제 설정을 바꾸지 않았다. 후속 모델 요청과 05단계는 보류한다. 이전 확인이나 남은 횟수를 새 승인으로 사용하지 않는다.

### 2026-12-28 · 21:43 KST BUG-013 초기 경고 분류

- 서명된 설치 파일의 고정 문구와 해당 버전의 공개 소스를 대조했다. 21:25의 `none`은 표준 출력 바이트 수신 여부를 구분하지 않았다. 새 분류값으로 당시 상황을 추정하지 않는다.
- 과금·한도·인증 신호 우선 검사와 첫 비공백 즉시 중단을 유지했다. T02-L은 이전 실패 판정이며 재호출과 05단계는 보류한다.

### 2026-12-28 · 21:25 KST BUG-013 세부 분류 확인

- GPT-6.3 Astra·Ultra, Claude Opus 5.6·Medium을 지정했다. 모델 프로세스를 제공자별 1/2건, 총 2/4건 시작했다. Codex의 최초 진단은 `unexpected / stderr`, `warning / none`이다. 양쪽 종료 후 검토·수정 요청은 없었다.
- 두 구독 모두 시험 전후 각 조회에서 연속 2회 일치했다. Codex 한도 여유와 보유 크레딧 없음은 전후 동일했다. 사용자가 양쪽 모두 구독량 표시 변화와 추가 크레딧 차감·자동 충전·결제가 없음을 확인했다. [Q-03](ISSUES.md) 사후 대조를 완료했으며 실제 소모량은 미확정이다.
- 원시 출력·계정 식별자는 기록하지 않았다. 최초 경고의 발신 원인과 서비스 내부 처리 여부는 미확인이다. 승인과 남은 횟수는 이월하지 않는다. 실제 재호출과 05단계를 보류한다.

### 2026-12-28 · 18:46 KST BUG-013 진단 보완

- 엄격한 Codex 모델 실행에서 `unexpected / stderr`에 고정된 문구 유형과 마지막 확인 사건을 추가했다. 경고·잘린 조각도 첫 비공백에 중단한다. 실제 CLI와 계정은 사용하지 않았다.
- 이전 T02-L의 최초 중단 경로만 확인됐다. 발신 원인과 실제 사용량은 미확인이다. 재호출·05단계는 보류한다.

### 2026-12-28 · 18:29 KST 새 빌드 재시험

- 기준 커밋은 `4f3dcdf`다. GPT-6.3 Astra·Ultra와 Claude Opus 5.6·Medium을 지정했다. 두 프로세스가 모두 시작된 뒤 첫 중단 사유가 Codex 표준 오류로 보고됐다. 두 프로세스 종료를 확인했다.
- 제공자별 1/2건, 합계 2/4건을 시도했다. 검증된 결과가 없어 상대에게 보낸 값은 없다. 서비스 내부 수락·처리 여부는 확인되지 않았다. 승인과 잔여 횟수는 재사용하지 않는다.
- 시험 전후 CLI에서 두 구독 인증, Codex의 모델·강도 지원과 한도 여유, 보유 크레딧 없음이 동일했다. 사용자는 양사 화면에서 구독량 표시 변화와 추가 크레딧 차감·자동 충전·결제가 없음을 확인했다. 정확한 소모량은 알 수 없다. 사후 대조만 통과했고 T02-L은 `FAIL`이다.

### 2026-12-28 · 새 빌드의 구독 인증 및 재시험 준비

- 두 전용 구독의 인증과 대조를 통과했다. GPT-6.3 Astra·Ultra는 공식 목록에서 확인했다. Claude Opus 5.6·Medium의 구독 내 선택 가능 여부와 세션·주간 잔여 한도, 양쪽 자동 충전 및 Claude 사용 크레딧 차단은 사용자가 확인했다.
- 이전 실행과 같은 계정인지는 실행 간에 비교하지 않는다. 정확한 잔여율, 4건 전체 수행 가능 여부, 실제 응답과 차감 결과는 미확인이다. 실연동 승인을 이월하지 않으며 BUG-013과 과거 T02-L 실패 기록은 유지한다. 05는 보류한다.

### 2026-12-28 · Codex 0.180.0-alpha.5.1 대응

- 이전 부분 판독에서 마지막 `.1`이 누락됐다. 빈 홈과 프로필 검사에서 단일 제품명·전체 빌드를 대조한다. 현재 서명본의 출처를 확인했으나 과거 설치 경위와 선택 경로는 확정할 수 없다.
- 기존 기능 18개를 포함해 50개 설정의 차단값을 검사한다. 내부 백엔드의 고정 상태와 명령 도구·터미널 비활성을 별도로 확인하며, 미확인 활성 기능은 차단한다. 모델 응답에 대한 중단 조건은 유지한다.
- T02-L 재시험과 05단계는 계속 보류한다. BUG-013의 실제 신호, 새 빌드에서의 실계정 인증·모델 자격·한도·과금 조건·실제 응답은 확인하지 않았다.

### 2026-12-28 · BUG-013 보완 후 T02-L 사전 차단

- 합성 예산 A 1건에 GPT-6.3 Astra·Ultra, Claude Opus 5.6·Medium을 지정했다. 양쪽 조건을 모두 확인할 수 없어 실연동을 시작하지 않았다. GPT 0/2건, Claude 0/2건, 총 0/4건이다. 합성 자료 전송과 인원·금액 교환, 자동 재시도는 없었다.
- 이번 차단은 빈 홈에서 재현한 CLI 버전 검사 단계다. 모델 응답 사건이 없으므로 03:08 KST의 BUG-013 발생 원인은 여전히 미확인이다. 구독 사용량의 전후 변화와 실제 추가 차감 여부도 이번 시험으로 판정할 수 없다. 05는 보류한다.

### 2026-12-28 · 두 전용 구독 재확인 및 승인 요청 준비

- 이번 T02-L은 `NOT_RUN`이다. 이전 두 차례의 실패와 [BUG-013](ISSUES.md)의 실제 원인 미확인 상태를 유지한다. 다음 시험은 따로 승인받아야 하며 실행 직전 조건을 다시 확인한다.
- 승인 대상은 합성 예산 A 한 건이다. GPT와 Claude가 모두 신청 10명·취소 1명·1인당 2,000,000원을 받고 초안과 독립 검산을 병렬로 시작한다. 상대에게 전달하는 값은 검증된 인원과 금액으로 제한한다. 각 2건·총 4건이 상한이며 구독 사용량이 소모될 수 있다.
- 도구·위임·계정 변경·추가 사용 가능성·미확인 신호가 나타나면 즉시 중단한다. 재시도하지 않고 원문 없이 제공자와 검사 위치를 확인한다. 전후 사용량과 추가 차감 여부는 별도로 대조한다. 05는 계속 보류한다.

### 2026-12-28 · BUG-013 게시 전 최종 점검

- 두 번의 중단 기록과 이번 진단 보완을 대조했다. 실제 원인은 여전히 미확인이다. 이번 점검에서 T02-L은 `NOT_RUN`이며 기존 실패 판정을 유지했다. 실연동 재호출과 05는 보류한다.
- 다음 시험은 [계정 정책](ACCOUNT_POLICY.md)에 따라 양쪽 전용 계정·한도·크레딧과 자동 충전, Claude 모델·강도·세션 및 주간 한도를 직전에 재확인한다. 기존 승인은 종료했다. 새 승인과 조건 확인이 모두 있어야 합성 예산 A를 실행할 수 있다. 중단 시 남은 횟수를 자동으로 이어서 사용하지 않는다.

### 2026-12-28 · BUG-013 진단 보완

- [변경 이력](CHANGELOG.md)에 검사 위치 구분과 대역 시험을 기록했다. 이전과 같은 `unexpected` 코드로 즉시 중단하며, 표준 오류·응답 사건·응답 항목은 서로 다른 고정 분류로 보고한다. 실제 공급자 출력이나 계정 정보는 사용하지 않았다.
- 과거 중단 원문은 남기지 않아 당시의 정확한 신호는 미확인이다. [02 실행기](prompts/02-cli.md)의 모의 검증은 `npm test`로 시작한다. 이번 보완 후 실제 재시험은 `NOT_RUN`이며 두 번의 이전 실패 판정은 유지한다. 05는 보류한다.

### 2026-12-28 · T02-L 재시험 1회 중단

- 재시험 직전 미확인 신호에 양쪽 모두 즉시 중단하도록 [변경](CHANGELOG.md)했다. 사용자가 재확인한 조건으로 1회 실행했고 Codex에서 미확인 신호가 발생했다. 사용하지 않은 두 요청을 재실행하지 않는다. 로컬 검산값은 모델 결과로 인정하지 않는다.
- 전용 CLI의 계정 조회는 시험 전후에 각각 통과했다. 사용자 확인 시점에 양쪽 모두 구독량 표시 변화와 추가 차감·결제는 없었다. 서비스 내부의 처리량은 알 수 없다. 새 승인 전에는 [02 실행기](prompts/02-cli.md)의 `npm test`로 재현하고 05는 진행하지 않는다.

### 2026-12-28 · T02-L 재시험 전 구독 확인

- `e401f9b`에 첫 시험과 BUG-012 보완을 담았다. 이번 구독 조회로 Claude 전용 홈 차단 해소를 확인했다. 두 계정 모두 구독 경로를 확인했고 사용자 직접 확인이 필요한 조건도 이번 점검 시점에 충족했다.
- 다음 작업은 별도 승인과 실행 직전 재확인 후에만 가능하다. 합성 예산 A의 신청 10명·취소 1명·1인당 2,000,000원을 두 제공자에 전달하고 상호 검토에는 인원과 금액만 공유한다. 각 2건·총 4건이 상한이다. 신호 재발 시 재시도하지 않는다. 계정 정보나 화면 확인값을 실행 권한으로 저장하지 않는다.

### 2026-12-28 · BUG-012 격리 보완과 실연동 보류

- [변경 이력](CHANGELOG.md)에 응답 진단, 세션 설정, 경로 검사와 시험을 기록했다. 사용자가 허용한 원본 한 건만 분리했다. [위치 확인과 복구](docs/profile-isolation.md)를 참고한다. 실계정 폴더 복구는 `NOT_RUN`이다. 복구하면 차단 조건이 다시 성립한다.
- 당시 신호를 낸 제공자와 실제 도구 사용 여부는 알 수 없다. 내장 기능의 기본 활성화는 확인했고 실제 모델 세션의 파일 생성 시점·보완 효과는 미확인이다. 추가 과금 및 사용량도 다시 확인하지 않았다.
- 실계정 조회·모델 재요청은 각각 새 동의가 필요하다. [02 실행기](prompts/02-cli.md)의 모의 확인은 `npm test`부터 시작한다. T02-L 재시험과 05는 보류한다.

### 2026-12-28 · T02-L 실연동 첫 시험

- 호출 전 양쪽 구독과 과금 조건을 확인했다. 첫 병렬 실행에서 도구 신호가 감지돼 중단했다. 이때의 출력만으로는 제공자와 세부 신호, 실제 도구 실행 여부를 구분할 수 없다. 첫 요청 중첩은 프로세스 시작·종료 순서에서 확인했다. 서비스 내부 처리 시각과 요청 수는 측정하지 않았다.
- 시험 이후 고정된 신호 분류와 제공자만 보고하도록 보완했다. 모의로만 검증했다. 전용 프로필을 임의로 정리하거나 허용 목록을 확대하지 않는다. 다음 실연동에는 별도 승인이 필요하다.

### 2026-12-28 · 05 착수 전 구독 범위와 위임 차단

- [전용 프로필 절차](docs/profile-isolation.md)에 두 모델의 고정 인수, 빈 홈 시험과 계정 조회의 차이를 기록했다. 구독 점검은 실제 실행을 승인하거나 계정 확인값을 저장하지 않는다.
- Codex 공식 목록에서 지정 모델과 추론 강도를 확인했다. Claude는 Pro의 공식 기본 조합을 사용하도록 준비했다. [Q-02·Q-03·Q-07](ISSUES.md)의 미확인 조건이 남아 있다. 승인된 호스트의 확인과 별도 전송 동의가 없으면 기본 진입점은 실제 모델 요청을 차단한다.

### 2026-12-28 · 05 착수 전 기존 개발 프로필 보존

- [전용 프로필 격리 방안](docs/profile-isolation.md)과 선택 실행 절차를 정리했다. 자동 지침 파일의 존재만으로 적용할 내용이 있다고 판정하지 않는다. 개인 설정값·원문은 기록하지 않는다.
- 모델·추론 강도와 지정 지침의 적용 여부는 모의 명령 구성에서 확인했다. 실사용 지원과 비용 판정은 [Q-07](ISSUES.md)에 남겼다. 실제 실행기는 계속 잠겨 있다.

### 2026-12-28 · 05 착수 전 계정 변경 감지와 격리 보완

- [실행 방법](README.md)을 참고한다. 두 전용 프로필에 대한 승인된 진단만 수행했다. 계정·조직·플랜 교체는 합성 시험에서 재현했다. 실제 계정을 교체하거나 인증 파일을 직접 읽지 않았다. 두 CLI의 비교값은 실행 종료 시 폐기한다.
- 개발 앱은 계속 모의 전용이다. 계정 진단은 모델 실행을 승인하지 않는다. 실사용 시 관리 정책·자동 도구와 사용량·추가 결제 차단을 확인하고 별도 승인을 받아야 한다. [Q-02·Q-03·BUG-010](ISSUES.md)을 참고한다. T02-L과 T04-L은 `NOT_RUN`이다.

### 2026-12-28 · 05 착수 전 두 제공자의 실행 조건 재검사

- [실행기](src/providers/trial.ts)와 [회귀 시험](tests/trial.test.ts)을 보완했다. 작업 도중 한쪽의 비용·한도·격리 조건이 바뀌면 상대에게 넘기는 요청도 중지한다.
- 로컬 조건 판정과 실제 서비스의 사용량 확인을 구분한다. 계정 설정과 잔액은 보관하지 않으며 사전 확인을 실제 호출 동의로 재사용하지 않는다. 실제 실행 환경 검증과 별도 승인이 남아 T02-L·T04-L은 `NOT_RUN`이다.
- 05는 미착수다. 다음 지시 후 [05 프롬프트](prompts/05-tools.md)를 읽고 `npm test`로 기준 상태를 확인한다.

### 2026-12-27 · 04 커밋 전 점검 및 05 착수 전 실연동 조건

- 개발 앱의 실행기는 모의 전용이다. 별도 승인된 로그인 상태 점검은 T02-L과 구분하며, 계정 정보·사용량·결제 화면을 저장소에 남기지 않는다.
- 실사용 설정을 등록하지 않았다. 실제 프로필의 자동 지침·훅·MCP·플러그인·도구 격리와 계정 변경 시 승인 무효화를 검증해야 한다. 추가 차감 가능성을 배제할 수 없다면 모의 실행을 유지한다. [Q-02·Q-03](ISSUES.md) 참조.
- T02-L은 별도 동의 후 합성 예산 A의 인원과 금액만 교환하며 최대 4건이다. 04 모의 작업의 상한 6건과 구분한다. T04-L은 T02-L을 통과하고 새로 동의를 받아야 한다. 05 구현은 시작하지 않았다.

### 2026-12-27 · 04 모의 협업 및 프로그램 재시작 복구 통과

- [변경 파일과 되돌리기](CHANGELOG.md)에 조율·실행기·화면·SQLite와 검증 스크립트를 기록했다. 개발 앱은 `%APPDATA%\AI-Collab\room.sqlite`에 저장한다. 중단 후 재개하기 전에 완료 응답과 다음 전달 내용을 확인한다. [복구 절차](ISSUES.md)를 따른다.
- 모의 작업은 합성 예산 A와 공지 A·B만 사용한다. 추가 지시는 요약·상세 표시 전환으로 제한했다. 결과물을 저장하거나 발송하는 도구는 구현하지 않았다.
- 자동 108개 및 Windows 개발 앱 시험을 통과했다. 실제 계정·비용은 Q-02·Q-03, 설치본 복구는 Q-04·Q-05, 시스템 배율·실제 입력기는 Q-06에 남겼다.
- 다음 지시가 오면 [05 프롬프트](prompts/05-tools.md)를 읽고 `npm test`로 기준 상태부터 확인한다.

### 2026-12-27 · 03 커밋 전 확인과 04 준비

- 04는 `TODO`다. [04 지시](prompts/04-collaboration.md)에 따라 T04-A에서 자동·직접 지정과 진행 방식 세 가지의 조합, 역할 교체 및 권한 충돌을 확인한다.
- 현재 모의 실행은 고정 예산 A를 사용한다. T04-B에서 허용한 상대 요약이 다음 입력에 실제 반영되는지, 예산·공지 기한 교정과 미합의 처리를 확인한다. 04의 상한은 조율 2회, 작업당 최대 6건이며 실패와 재시도도 누적한다.
- T04-C는 현재의 메모리 기록을 SQLite에 연결한 뒤 검증한다. 재시작 시 완료분과 호출 수를 보존하고 진행 중인 작업은 `paused`로 복구한다. 다른 프로젝트의 기록과 만료된 승인을 재사용하지 않는다.

### 2026-12-27 · 03 모의 화면 완료

- [변경 파일](CHANGELOG.md)은 Electron 메인과 IPC, preload, React 작업 화면, 예산 A 모의 실행기, 빌드 설정·시험·문서다. [3열 4영역 설계](UI_DESIGN.md)를 적용했다. 사용자 입력은 이 창에서만 표시한다. 모의 실행은 두 제공자의 합성 스트림을 사용한다.
- 실제 CLI 실행·인증·모델 호출·유료 설정·업무 전송은 하지 않았다. 기기 배율은 시험 창에만 적용했고 한글 조합은 합성 이벤트로 확인했다. [이슈](ISSUES.md)에 범위를 남겼다.
- 04는 시작하지 않았다. 다음 요청 시 [04 지시](prompts/04-collaboration.md)를 읽고 `npm test`와 `npm run test:ui`로 회귀를 확인한다. SQLite 저장, 상대 응답을 다음 입력으로 사용하는 협업과 재시작 뒤 복구는 04 범위다.

### 2026-12-27 · 03 화면 배치 확정

- 01~06 프롬프트를 대조해 03 화면과 04 협업의 배치 지시를 수정했다. 왼쪽 ① 업무요청과 가운데 ② 공동조율은 전체 높이로, 오른쪽 위는 ③ GPT, 아래는 ④ Claude로 유지한다.
- 미리보기에는 영역과 좁은 창 전환만 담았다. 03의 실제 작업 화면과 이벤트·보안 검증은 `NOT_RUN`이다. [변경 이력](CHANGELOG.md)에 수정 범위와 복구 방법을 기록했다.

### 2026-12-27 · 03 착수 전 확인

- 02 소스와 시험은 `cab54fb`에 포함했다. 두 CLI의 인증 점검과 합성 예산 전송은 서로 다른 승인 범위다. 계정별 로그인 결과와 식별 정보는 저장소에 기록하지 않는다.
- Windows 보조 시험은 합성 자식만 사용했다. 실제 제공자의 도구 제한·프로필 격리와 비용은 아직 증명되지 않았다. [Q-02·Q-03](ISSUES.md)에 확인 절차를 남겼다.
- `npm run check:live`는 앱에 등록된 실사용 설정이 없는 상태에서 안내만 한다. 03은 다음 지시 후 `npm test`로 시작할 수 있다.

### 2026-12-27 · 02 모의 경로 통과, 실계정 검증 보류

- [변경 파일](CHANGELOG.md)은 CLI 어댑터, 모의 대역, 인증·실행 조건 검사, 제한된 예산 A 교환, 준비 안내와 합성 시험이다. 패키지 의존성은 그대로다.
- PowerShell 명령 탐색과 파일 버전 메타데이터만 확인했다. Codex는 VS Code 확장 내 실행 파일 1개, 파일 버전 공란으로 CLI 버전은 미확인이다. Claude 명령은 발견되지 않아 버전 미확인이다. 도움말·로그인 상태·실제 요청은 실행하지 않았다.
- 앱에 신뢰된 실사용 설정을 등록하지 않았다. 실제 CLI 동작과 PID 트리 정리, 사용자 프로필·작업 공간 격리 및 과금 확인은 [Q-02·Q-03](ISSUES.md)에 따라 별도 점검이 필요하다. 대역 검증 결과로 실사용을 승인하지 않는다.
- [03 화면](prompts/03-ui.md)은 다음 지시 후 `npm test`로 시작할 수 있다. 02 변경 파일과 모의 전용 데모를 유지하고 실연동은 열지 않는다.

### 2026-12-27 · 02 착수 전 Git 연결과 재점검

- 01 기준으로 설정·문서·소스·합성 시험 34개를 로컬 첫 커밋 대상으로 승인받았다. `git status --short --branch`와 `git log -1 --oneline`으로 작업 상태와 기준 커밋을 확인한다.
- 원격은 공개 저장소다. 연결 시점에 원격 브랜치가 없어 추적 브랜치는 설정하지 않았다. GitHub에는 저장소 정보와 참조만 조회했다.
- 02 구현과 T02-A·B·L은 시작하지 않았다. 모의 개발의 선행 조건은 충족했다. Q-02·Q-03이 남아 있으며 로그인·과금 점검과 실제 AI 호출은 승인되지 않았다.
- 다음 지시 후 [02 실행기](prompts/02-cli.md)를 읽고 `npm test`로 01을 확인한다. 실제 CLI 시험용 격리 작업 공간은 이 개발 저장소와 별도로 검토한다.

### 2026-12-27 · 01 완료, 02 대기

- [변경 이력](CHANGELOG.md)에 설정·소스·합성 시험·기록 파일을 열거했다. 원래 ZIP과 기준서, 프롬프트를 보존했다. 01 완료 당시 이 폴더에는 Git 저장소가 없었다.
- `npm run demo`로 합성 A를 재현한다. 숫자 세 개를 추가하면 신청 인원, 취소 인원, 1인당 단가(원) 순으로 받는다. 예를 들어 `npm run demo -- 7 2 300000`은 합성 B다.
- 실계정·실제 CLI 호출·API 설정·외부 전송은 하지 않았다. 실연동 승인 없음. 01에는 실연동 시험이 없으며 이후 단계 시험은 미실행이다.
- 01의 차단 항목은 없다. [이슈](ISSUES.md) Q-02·Q-03은 실연동 전 확인 대상이다. 화면·저장·설치본은 후속 범위다.
- 다음 지시가 오면 [02 프롬프트](prompts/02-cli.md)를 읽고 `npm test`로 기존 모의 시험을 먼저 확인한다.

### 인계 작성 양식

단계가 끝나거나 멈출 때마다 다음 묶음을 새 날짜 제목 아래 작성한다. 현재 단계와 다음 입력문도 문서 상단에서 함께 바꾼다.

- 작업한 범위와 변경 파일
- 실행한 검사 및 미확인 조건
- 실계정 사용 여부와 별도 승인 상태
- 남은 문제, 재개 조건과 관련 이슈 ID
- 다음에 열 프롬프트와 최초 실행 명령

로그·캡처는 필요한 범위만 비식별화해 보관한다. [시험 계획](TEST_PLAN.md) · [변경 이력](CHANGELOG.md) · [이슈](ISSUES.md)
