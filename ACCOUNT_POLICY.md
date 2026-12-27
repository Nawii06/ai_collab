# 계정과 구독 사용 기준

2026-12-28 기준 · Windows 11 개인용 · [개발 계획](DEVELOPMENT_PLAN.md) · [보안 기준](SECURITY.md)

**한 작업에서 본인의 ChatGPT 계정 하나와 Claude 계정 하나만 사용한다.** 첫 버전은 두 서비스가 작성과 검토를 하나씩 맡고 사용자가 역할을 서로 바꿀 수 있게 한다. Pro와 Plus는 선택지다. 두 계정에 한 업무를 나눠 보내거나 한도 소진 시 다른 계정으로 넘기지 않는다.

## 1. 연결 범위

| 구분 | 기기에서 확인할 상태 | 앱이 실행할 공식 도구 |
| --- | --- | --- |
| ChatGPT | `codex login status`에서 ChatGPT 로그인 확인 및 [공식 계정 조회](https://developers.openai.com/codex/app-server/)의 `account/read`로 사용자·작업 공간·플랜 대조 | `codex exec --json` |
| Claude | [공식 CLI](https://code.claude.com/docs/en/cli-reference)의 `claude auth status --json`에서 `claude.ai` 로그인과 `firstParty` 경로 확인 후 사용자·조직·플랜 대조 | `claude -p --output-format stream-json --verbose` |

사용자가 공식 CLI에서 직접 로그인한다. 앱은 이미 설치된 원본을 실행하고 표준 입출력만 연결한다. 앱에서 모델 API를 직접 호출하거나 API 키를 받지 않는다. CLI는 제공자의 서버와 통신한다. 기존 Dot의 기억·대화·클라우드 PC나 Cowork의 연결 권한이 이 앱에 승계된다고 표시하지 않는다.

전용 프로필 로그인, 계정 조회, 모델 호출에 대한 동의는 각각 구분한다. 상태 조회 중에도 공식 CLI가 서비스와 통신할 수 있다. 상태 명령의 종료 코드만으로 구독 여부를 판정하지 않는다. 앱은 계정 원문을 저장하지 않고 작업별 임시 키로 만든 비교값만 메모리에 유지한다. 계정 별칭은 사용자 표시용이다.

앱은 인증 파일을 직접 읽거나 기존 프로필의 인증 정보를 복사하지 않는다. 암호·토큰·쿠키를 읽거나 저장하는 기능, 자체 로그인 창, 계정 자동 전환 기능을 두지 않는다.

예산 A 시험에서는 모델 호출 승인 전에 양쪽의 비교값을 만들고, 첫 병렬 요청 전·검토 전·수정 전·최종 확정 시 다시 확인한다. 로그인 방식이 같아도 계정이 바뀌거나 필수 정보가 누락되면 후속 요청과 결과 확정을 보류한다. 원래 계정으로 돌아와도 이전 승인은 무효다. 조회 시점 사이의 일시적인 변경은 감지하지 못할 수 있다.

## 2. 실사용 전 확인

1. **실행 환경** — `npm test`와 데모는 모의 응답을 쓴다. Windows의 `npm run test:isolation`은 서명된 CLI를 빈 시험 프로필로 실행하며 모델을 호출하지 않는다. 실사용 전에 CLI 경로·버전과 인증 방식을 확인한다. 키, 외부 클라우드, 대체 서버, 별도 토큰 또는 불명확한 인증이 감지되면 보류한다.
2. **결제 경로** — 사용자가 양사 공식 사용량 화면에서 대상 계정, 구독 잔여량, 추가 크레딧 사용과 자동 충전 설정을 확인한다. 자동 충전만 꺼도 보유 크레딧이 차감될 수 있다. 추가 사용을 차단할 수 없거나 차감 가능성을 배제할 수 없으면 모의 실행만 허용한다.
3. **동의 범위** — 선택한 제공자, 각자 받을 자료, 결과 교환 범위와 최대 반복 횟수를 보여 준다. 사용자가 동의한 작업에서만 호출한다. 계정·실행 환경·공유 범위가 바뀌면 기존 확인을 무효화하고 새로 확인한다.
4. **실행 중단** — 매 호출 전 상태를 재확인한다. 로그인 만료·한도 도달·결제 안내·미확인 오류가 생기면 후속 요청을 멈춘다. 완료분과 사유를 남기고 사용자가 재확인한 뒤 남은 단계만 재개한다. 자동 재시도, 유료 전환, 다른 제공자 대체는 금지한다.

CLI 상태 조회로 실제 청구액을 확정할 수 없다. 화면에는 ‘구독 로그인 확인’과 ‘사용자가 추가 결제 설정 확인’을 구분한다. ‘추가 비용 0원 보장’ 문구는 사용하지 않는다.

### 예산 A의 모델과 추가 사용 차단

| 제공자 | 승인 대상 조합 | 모델 요청 없이 점검할 내용 |
| --- | --- | --- |
| Codex | GPT-6.3 Astra · Ultra | 전용 계정의 [공식 모델 목록과 한도](https://developers.openai.com/codex/app-server/)에서 모델·강도, 남은 한도와 보유 크레딧 없음을 확인한다. 자동 충전 꺼짐은 같은 계정의 사용량 화면에서 별도로 확인한다. |
| Claude Code | Opus 5.6 · `medium` | [Pro 기본값](https://code.claude.com/docs/en/model-config)을 적용 대상으로 정했다. `auth status`는 구독 인증을 대조한다. 본인 계정에서 해당 조합의 선택 가능 여부, [세션·주간 한도](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan), 사용 크레딧과 자동 재충전 꺼짐을 따로 확인한다. |

두 제공자 모두 하위 에이전트, 외부 도구, 자동 대체와 빠른 처리 모드를 허용하지 않는다. Claude [Fast 모드](https://code.claude.com/docs/en/fast-mode)는 포함 사용량이 남아도 크레딧을 쓸 수 있다. 어느 한쪽이라도 필수 근거가 빠지거나 조건이 바뀌면 두 쪽 모두 후속 요청과 결과 확정을 중단한다. 화면 확인은 해당 작업 범위에서만 유효하다. 앱은 개인 설정이나 이전 대화의 확인 내용을 실행 권한으로 재사용하지 않는다.

## 3. 적용 범위와 변경

OpenAI의 별도 연동 방식인 Sign in with ChatGPT는 구독으로 Responses API를 이용하며 사용량 분할·순환·합산을 금지한다. 현재 구현은 설치된 CLI를 사용하며 같은 제한을 앱 운영 기준으로 채택한다. Claude의 구독 사용은 공식 로그인과 원본 실행 파일에 한정한다. 제3자 로그인 중계는 지원하지 않는다.

향후 API 연결은 기본 비활성으로 유지한다. 유료 배포·기관 공용화·원격 실행 전에 양사 약관과 과금 방식을 재검토하고 변경 근거를 [변경 이력](CHANGELOG.md)에 남긴다.

## 공식 근거

- OpenAI [CLI 인증](https://developers.openai.com/codex/cli/reference) · [비대화형 실행](https://learn.chatgpt.com/docs/non-interactive-mode) · [크레딧](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business) · [별도 로그인 연동 약관 §3.1](https://openai.com/policies/sign-in-with-chatgpt-terms/)
- Anthropic [CLI 인증](https://code.claude.com/docs/en/cli-reference) · [구독 적용](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) · [사용 크레딧](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans) · [인증 및 배포 조건](https://code.claude.com/docs/en/legal-and-compliance)
