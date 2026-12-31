# AI-Collab 개발 보완 검토서 v1.1

> 2026-12-29 조사 보관본 · 이전 문서의 단계 번호와 명령은 검토 당시 자료다. 실행은 [통합 기준 v1.2](../DEVELOPMENT_PLAN.md)와 현행 프롬프트를 따른다. 근거의 적용 범위와 최신성은 사용 전에 재확인한다.

2026-12-29 · Windows 11 개인용 · 공식 문서 비교와 적용 권고

## 01　AI-Collab 개발 보완 검토

> 3열 협업 화면과 독립 검산부터 구현할 수 있다. 두 구독 계정을 앱이 자동으로 호출하면서 추가 비용과 대체 청구까지 막을 수 있는지는 아직 확인되지 않았다.

**권고**　Windows 11 개인용 앱에서 기본 실행은 모의, 실제 구독을 쓰는 첫 작업은 사용자가 각 공식 앱에 직접 전달하는 방식으로 둔다. 자동 협업은 최종 목표로 유지하되 별도 검증 전까지 일반 빌드에서 실행할 수 없게 한다.

### 이전 설계에서 바꿔야 하는 세 가지

| 결정 | 확인한 사실과 적용 |
|---|---|
| 01　인증과 비용 분리 | Codex는 자동 충전을 꺼도 잔여 크레딧을 사용할 수 있다. Claude Code는 저장된 구독 인증이 만료되면 다른 인증으로 청구될 수 있다. 로그인 성공 표시만으로 실행하지 않는다. [R01](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business) [R24](https://code.claude.com/docs/en/authentication) |
| 02　자동화 경로 분리 | OpenAI는 개인 로컬 앱의 구독 연동을 문서화했다. 이 경로는 Responses API를 쓴다. Anthropic은 본인의 공식 도구 로그인과 타사 앱의 로그인 제공을 다르게 취급한다. [R03](https://learn.chatgpt.com/cookbook/articles/sign-in-with-chatgpt) [R05](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) [R22](https://code.claude.com/docs/en/legal-and-compliance) |
| 03　검증과 실행 분리 | 두 AI가 같은 결론을 내도 로컬 계산과 출처 검증을 통과해야 한다. 검토 완료와 저장·발송은 별도 상태로 기록한다. |

### 검토 범위

2026년 12월 29일 한국시간 기준으로 v1.0의 안내서·개발 기준 13종·단계별 프롬프트 6종과 3열 시안 60개의 화면 목록을 대조했다. 공급사 문서와 SDK, 인증·과금 정책, 운영체제 및 저장소 문서를 연결했다.

**판정 범위**　계정에 로그인하거나 모델을 호출하지 않았다. 개별 구독의 권한과 잔액, 실제 청구, 두 도구 간 실시간 협업, 설치본은 미검증이다. 본문에서 ‘권고’와 수치 기준은 AI-Collab의 설계안이다.

## 02　월정액 조건을 실행 규칙으로 바꾸기

> 기존 계정만 사용한다는 요구와 모델 API를 직접 호출하지 않는다는 요구를 모두 적용했다. 사용량이 구독에 포함되어도 제품이 직접 API를 호출한다면 현재 범위에서 제외한다.

| 경로 | 앱이 직접 하는 일 | 현재 판정 |
|---|---|---|
| mock | 예시 응답 생성, 검산, 합의·실패 재현 | 개발 가능. 모델 통신 0건 |
| handoff | 사용자별 전송문 준비, 직접 붙여넣은 결과 검증 | 개발 가능. 사용자 조작 필요 |
| 공식 CLI 자동 실행 | 원본 도구를 자식 프로세스로 실행하여 입출력 처리 | 연구 대상. 자동 호출 잠금 |
| OpenAI 구독 OAuth | 앱이 권한을 받아 Responses API를 사용 | 현 조건 제외. 구독 연동은 공식 지원 [R03](https://learn.chatgpt.com/cookbook/articles/sign-in-with-chatgpt) [R05](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) |
| Claude Agent SDK | 프로그램에서 Claude Code의 실행을 제어 | 개인 사용·제공 조건 분리. 일반 앱 잠금 [R21](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) [R22](https://code.claude.com/docs/en/legal-and-compliance) |
| 유료 키·연결 결제 | 모델 API 또는 고객의 Console 계정으로 청구 | 사용 제외. 키 입력이 없어도 결제 경로가 있을 수 있다. [R31](https://support.claude.com/en/articles/18467110-offer-linked-billing-in-your-platform) |

### 비용 판정의 단위

1. 신규 카드 결제와 이미 구매한 잔액의 소진을 모두 피한다. 자동 충전, 현재 크레딧 사용, 개인·조직 청구, 유료 기능을 따로 점검한다.

2. 구독 내 포함량은 소모될 수 있다. 메시지 수, 모델 토큰 수, 앱의 요청 단계 수와 비용은 서로 다른 값이다. 실패로 끝난 작업도 사용량을 소모할 수 있다. [R45](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan)

3. 실제 앱에 표시할 수 있는 사실은 ‘이 앱에서 모델 전송 없음’ 또는 ‘사용자가 결과를 입력함’이다. 사용자가 다른 앱에서 발생시킨 요금을 AI-Collab이 확인했다고 표시하지 않는다.

**해석을 변경하는 경우**　향후 조건이 ‘유료 키만 금지, 구독 기반 공식 API는 허용’으로 달라지면 OpenAI 구독 OAuth를 우선 재검토한다. Claude는 별도로 판정한다.

## 03　ChatGPT와 Codex의 권한 경계

> ChatGPT 웹의 계정, VS Code에서 코드를 작성하는 Codex, 완성될 앱이 기동하는 Codex는 각각 독립적으로 확인해야 하는 실행 환경이다.

| 구분 | 문서로 확인한 범위 | AI-Collab 적용 |
|---|---|---|
| 웹·모바일 | 두 계정 로그인과 활성 계정 한 개 전환을 지원한다. 플랜·기억·파일은 분리된다. [R14](https://help.openai.com/en/articles/20001068-using-multiple-chatgpt-accounts-on-web-and-mobile) | Pro와 Plus의 별칭은 선택지다. CLI 다중 세션 증거로 쓰지 않는다. |
| Dot | 클라우드 컴퓨터, 백그라운드 작업, 연결 도구, 기억을 사용한다. OpenAI 자사 제품 사이에 플러그인 권한이 공유되는 경우가 있다. [R15](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) [R48](https://help.openai.com/en/articles/20001529-dots-privacy-security-and-safety-faqs) | 앱에는 프로젝트 기록, 도구 명세, 승인, 검토 내역을 따로 구현한다. 기존 Dot 세션을 표시하지 않는다. |
| Codex CLI·IDE | 기본 인증 캐시를 공유할 수 있다. 로그인 갱신이나 로그아웃은 다른 실행 환경에 영향을 준다. [R09](https://learn.chatgpt.com/docs/auth) | 개발 중 사용한 로그인으로 앱 계정을 추정하지 않는다. 앱이 임의로 변경하지 않는다. |
| ChatGPT 앱·플러그인 | 도구나 UI를 ChatGPT 쪽에 연결하는 흐름이다. 웹이 로컬 Codex 설정을 그대로 읽지는 않는다. [R18](https://learn.chatgpt.com/docs/extend/mcp) [R46](https://developers.openai.com/plugins/build/app-quickstart) | 데스크톱 앱이 ChatGPT 대화와 기억 전체를 가져오는 기능으로 설계하지 않는다. |

### 구독 전환과 작업 분할

Sign in with ChatGPT의 플랜 이용 약관 §3.1은 사용량 분할, 순환, 공동 사용과 타인 요청 처리 등을 제한한다. 공식 문서의 저장 계정 전환 기능과 함께 읽어야 한다. [R02](https://openai.com/policies/sign-in-with-chatgpt-terms/) [R07](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)

**설계 결론**　앱은 제공사별로 이번 업무의 사용자·워크스페이스·선택 프로필을 하나씩 고정한다. 계정이 바뀌면 기존 전송 승인과 이어받기 권한을 만료한다. 한도 소진 후 다른 계정을 순차 투입하지 않는다.

**구분**　이 약관은 해당 플랜 권한을 쓸 때의 조건이다. 다른 제품의 모든 복수 계정 보유가 금지된다는 의미로 넓히지 않았다.

## 04　구독 로그인과 API 키가 갈리는 지점

> Sign in with ChatGPT는 계정 확인과 플랜 사용 승인을 구별한다. 개인 로컬 프로젝트에도 적용 가능한 공식 경로지만, v1.0의 ‘모델 API 직접 호출 없음’과 충돌한다. [R03](https://learn.chatgpt.com/cookbook/articles/sign-in-with-chatgpt) [R16](https://learn.chatgpt.com/docs/sign-in-with-chatgpt)

### 조건을 완화할 때 확인할 순서

| 단계 | 필수 근거와 실패 처리 |
|---|---|
| 1　사용자 승인 | 로그인만 된 상태와 플랜 사용 범위가 실제로 발급된 상태를 구분한다. chatgpt.tokens.use.direct 누락 시 모델 요청을 보내지 않는다. [R08](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery) |
| 2　등록 분리 | 계정과 워크스페이스별 발급 등록을 구분하고 호스트 식별자를 안정적으로 유지한다. 같은 이메일만으로 계정을 합치지 않는다. [R07](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions) |
| 3　크레딧 | 지원되는 개인용 앱에서는 앱의 크레딧 사용 허용을 끄고 앱별 주간 비율을 100% 미만으로 설정하면 해당 앱의 크레딧 사용도 제한된다. 일반 CLI에는 이 규칙을 적용하지 않는다. [R04](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) |
| 4　지원 기능 | 해당 미리보기 경로는 이미지 생성, 호스팅 파일 검색, Code Interpreter, 네이티브 컴퓨터 제어, 호스팅 MCP 등을 지원하지 않는다. 모델에 따라 파일 입력은 가능하다. [R06](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) |
| 5　실패 분류 | 401은 인증, 403은 권한·자격, 429는 앱 또는 플랜 한도일 수 있다. 오류 코드까지 확인한다. 429만 보고 재개 시각을 만들지 않는다. [R08](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery) |

### 승인되지 않은 우회 경로

App Server를 앞에 두더라도 이 로그인 방식은 결과적으로 Responses API 요청과 OAuth 수명주기 관리를 요구한다. 공식 설정의 모델 목록은 권한 증명이 아니다. 앱이 OAuth 자격증명을 보관하지 않는 기존 방침도 재설계해야 한다. [R05](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) [R06](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)

**비용 설정**　특정 앱의 사용 비율은 예약된 사용량이 아니다. 일반 앱의 로그아웃과 연결 철회도 구분해야 한다. 비율·스위치가 보이지 않으면 계정별 상태를 미확인으로 둔다. [R04](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) [R16](https://learn.chatgpt.com/docs/sign-in-with-chatgpt)

## 05　Codex 실행기와 SDK 선정

> 초기 연결 검토에는 단일 작업의 결과를 해석하기 쉬운 CLI가 적합하다. 대화 이력과 세부 승인이 필요할 때 App Server를 별도 실험한다. 두 경우 모두 제품 사용 허가와 비용 검증을 먼저 거친다.

| 대상 | 기술적 차이 | 실패 시 처리 |
|---|---|---|
| codex exec | 저장된 인증을 재사용할 수 있다. --json은 줄 단위 사건을 내보낸다. 기본 읽기 전용과 --ephemeral은 서로 다른 통제다. [R10](https://learn.chatgpt.com/docs/non-interactive-mode) | 최종 메시지·성공 턴·프로세스 종료를 함께 검증한다. 한 가지라도 빠지면 완료 처리하지 않는다. |
| Codex SDK | 자동화 작업에 맞춘 추상화다. 앱이 별도 도구 실행과 환경 설정을 어떻게 공급하는지 확인한다. [R11](https://learn.chatgpt.com/docs/codex-sdk) | SDK명만으로 구독 이용을 판정하지 않는다. 설치 버전 및 실제 하위 실행기를 기록한다. |
| App Server | 초기화 → 스레드 생성 → 턴 시작 → 상태 수집 → 종료 판정. 승인 요청과 중단을 각각 처리한다. [R05](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) [R12](https://learn.chatgpt.com/docs/app-server) | 완료 알림 속 status까지 본다. willRetry가 참이면 새 시도를 보내지 않는다. |
| 과거 MCP 서버 | codex mcp-server가 제거됐다. 대체 프로토콜은 MCP와 다르다. 제거 안내에는 App Server의 실험 상태도 남아 있다. [R11](https://learn.chatgpt.com/docs/codex-sdk) [R13](https://learn.chatgpt.com/docs/mcp-server) | 구형 예제 복제 금지. 릴리스와 스키마를 고정하고 재검증한다. |

### 인증 검사에서 놓치기 쉬운 부분

codex login status의 정상 종료는 로그인 근거다. 대체 제공자 설정의 env_key, experimental_bearer_token이 ChatGPT 로그인보다 우선할 수 있다. 설정 출처를 모르면 인증값을 열어보지 말고 차단한다. [R09](https://learn.chatgpt.com/docs/auth) [R47](https://learn.chatgpt.com/docs/developer-commands)

**배포 경계**　App Server 자체 인증 문서는 기존 로컬·오픈소스 앱의 지속 사용과 이전 권고를 적고 상업·호스팅 서비스의 사용을 허용하지 않는다. 새 앱의 출시 허가로 일반화하지 않는다. [R12](https://learn.chatgpt.com/docs/app-server)

## 06　구독 차감과 연동 허용의 차이

> ‘어디서 사용량을 빼는가’와 ‘어떤 방식으로 제3자 앱이 서비스를 제공해도 되는가’에 답하는 문서가 다르다. 한쪽의 설명으로 다른 쪽까지 결론 내리면 안 된다.

| 문서 범위 | 확인한 사실 | 개발 판단 |
|---|---|---|
| 구독 차감 안내 | 2026년 6월 15일 변경 보류, 10월 7일 업데이트 기준 플랜 로그인 시 Agent SDK와 claude -p는 구독 한도를 쓴다. [R21](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) | 개인 도구 검증 후보로 남긴다. API 키로 연결되는 월간 API 크레딧은 별개다. |
| 코드 이용 조건 | 본인이 원본 Claude Code에 로그인하는 경우와 개발자가 사용자를 대신해 구독으로 요청하거나 타사 앱에 Claude.ai 로그인을 제공하는 경우를 구분한다. [R22](https://code.claude.com/docs/en/legal-and-compliance) | 앱 내 자체 구독 로그인·토큰 중계 금지. 제품에 포함하거나 실행하는 조건도 개별 검토한다. |
| 타사 도구 안내 | 일부 타사 이용을 허용하더라도 구독 한도 대신 Usage credits를 적용할 권리를 유보한다. [R23](https://support.claude.com/en/articles/13189465-log-in-to-your-claude-account) | 개인용 앱도 일괄 무과금 판정을 하지 않는다. 허용 범위가 불명확하면 자동 호출하지 않는다. |
| SDK와 소비자 약관 | SDK 사용 조건과 소비자 서비스 자동화 제한에는 각각 적용 범위가 있다. 명시적 허용 범위를 확인해야 한다. [R29](https://code.claude.com/docs/en/agent-sdk/overview) [R32](https://www.anthropic.com/legal/consumer-terms) | 공식 도구를 직접 쓰는 흐름, 개발자 자동화, 배포 서비스에 각각 다른 검토 기록을 둔다. |

### 키가 보이지 않아도 제외해야 하는 방식

Linked billing은 앱의 사용자가 자신의 Console 조직을 연결해 청구받는 구조다. 플랫폼이 고객 API 키를 받지 않는다는 이유로 월정액 전용 경로가 되지는 않는다. [R31](https://support.claude.com/en/articles/18467110-offer-linked-billing-in-your-platform)

**개발 방향**　개인 PC에서 본인이 공식 도구를 실행하고 결과를 직접 가져오는 방식을 먼저 지원한다. 향후 자동 호출은 실제 앱의 구조를 공급사에 구체적으로 제시하여 확인한다.

## 07　Claude Code의 주요 실패 조건

> 구독 계정으로 대화형 실행에 성공했어도 같은 PC에서 자동화 실행의 인증·도구·격리 상태가 달라질 수 있다.

| 점검 | 재현 조건 | 앱이 해야 할 일 |
|---|---|---|
| 인증 우선순위 | 비대화형 -p에서는 환경의 ANTHROPIC_API_KEY가 있으면 적용된다. 클라우드 경로, 토큰, 도우미 설정도 별도 확인한다. [R24](https://code.claude.com/docs/en/authentication) | 이름과 설정 출처만으로 위험을 분류한다. 값은 수집하지 않는다. 판별이 불완전하면 시작하지 않는다. |
| 만료·대체 청구 | 구독 로그인이 만료되고 갱신할 수 없을 때 저장된 다른 Console 인증으로 청구될 수 있다. [R24](https://code.claude.com/docs/en/authentication) | 호출 직전과 재개 전에 다시 검사한다. 대체 가능성이 있으면 후속 처리를 중지한다. |
| 비용 상한 | Fast mode는 구독의 포함량이 남아도 Usage credits를 쓴다. --max-budget-usd는 추정치 기반으로 초과 가능하다. [R26](https://code.claude.com/docs/en/fast-mode) [R28](https://code.claude.com/docs/en/cli-reference) | Fast mode와 초과 사용, 자동 재충전을 분리한다. 비용 추정 옵션으로 0원을 보장하지 않는다. |
| 폴더 신뢰 | 일반 -p는 신뢰 대화 없이 프로젝트 훅이나 MCP 구성을 읽을 수 있다. --bare는 구독 인증을 사용하지 않는다. [R27](https://code.claude.com/docs/en/headless) | 본체를 변경하지 않는다. 내장 도구 차단만으로 안전하다고 보지 않는다. 격리 실패 시 연구를 중단한다. |
| 종료 처리 | 백그라운드 호출로 추가 턴이 생길 수 있다. 한도 경고의 overageEnabled는 조건부 필드다. [R27](https://code.claude.com/docs/en/headless) [R30](https://code.claude.com/docs/en/agent-sdk/typescript) | 첫 결과나 경고 부재로 성공·과금 안전을 확정하지 않는다. 예상 밖 추가 턴은 보류한다. |

### 계정 분리에 남는 예외

CLAUDE_CONFIG_DIR로 로그인·세션 분리가 가능하다. 그러나 계정별 디렉터리가 모든 자격증명과 조직 청구를 격리한다는 증거는 아니다. 앱에서는 서비스별 활성 계정을 하나로 제한하고 자동 교체를 금지한다. [R24](https://code.claude.com/docs/en/authentication)

## 08　사용자 인계부터 제한적 도구 연결까지

> 앱이 모델을 직접 호출하기 어렵더라도 자료 선택, 양쪽 역할, 답변 수집, 검산과 파일 버전 관리는 로컬에서 자동화할 수 있다.

### 첫 실용 단계　공식 화면에서 사용자가 직접 전달

1. 사용자가 업무 요청과 원자료를 선택한다. 앱은 로컬에서 두 참여자에게 서로 다른 최소 입력을 만든다. 민감정보와 허용되지 않은 행은 미리보기 전에 제외한다.

2. 각 서비스의 계정·비용 범위와 공유할 자료를 사람이 확인한다. 업무별 인계 번호가 붙은 문장을 복사한다. 전송은 해당 공식 앱에서 사용자가 직접 결정한다.

3. 사용자가 답을 가져오면 작업·버전·역할·단계를 확인한다. 출처는 ‘사용자 입력’으로 표시한다. 자동으로 상대에게 다시 보내지 않는다. 내용을 바꾸면 새 확인을 받는다.

4. 검산, 문서 근거 확인과 이견 요약을 로컬에서 수행한다. 결과가 확정되기 전에 승인이나 발송을 암시하는 문구를 표시하지 않는다.

### 후속 실험　공식 클라이언트가 로컬 도구를 사용

Codex와 Claude Code는 로컬 표준 입출력 기반 MCP 도구를 지원한다. 이때 AI-Collab은 작업 자료를 제공하는 도구가 되고, 각 공식 클라이언트가 사용자의 작업 안에서 해당 도구를 요청한다. [R18](https://learn.chatgpt.com/docs/extend/mcp) [R33](https://code.claude.com/docs/en/mcp)

| 허용 후보 | 구현 조건 |
|---|---|
| read_brief | 현재 사용자·참여자·작업·버전에 묶인 승인 발췌문 하나만 반환한다. 다른 세션의 과제나 경로 목록은 반환하지 않는다. |
| submit_proposal | 검증 대기 임시함에 구조화된 제안을 한 번만 제출한다. 동일 요청 재전달은 같은 접수 결과를 돌려준다. 승인·파일 변경·다음 AI 호출은 금지한다. |

**한계**　MCP 도구 등록만으로 두 클라이언트가 자동으로 깨어나 대화를 시작하지 않는다. 같은 파일을 자유롭게 공유하지 않고 호스트의 호출 권한과 비용은 각각 재검토한다. [R38](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)

## 09　3열 4창에서 실제 상태를 보여주는 법

> 이전 시안의 패널 위치는 유지한다. ‘사용자 입력’, ‘모의 응답’, ‘공식 실행기에서 확인된 사건’을 분리하여 실제 진행 상황을 과장하지 않는다.

![3열 4창 시안](assets/3col.png)

| 시안 위치 | v1.1에서 반영할 사항 |
|---|---|
| 01~09 · 작업 | 업무 요청과 공동 조율은 전체 높이, 오른쪽 위 GPT·아래 Claude는 같은 높이. 폭은 30·34·36%로 시작하고 조절 가능하게 한다. 08번은 작성자 직접 지정 사례다. |
| 15~21 · 계정 | 별칭과 확인된 인증을 분리한다. 크레딧·대체 인증·지원 범위를 따로 표시한다. 미확인 시 자동 실행은 열리지 않는다. |
| 22~27 · 역할 | 역할을 바꿔도 창 위치는 바뀌지 않는다. 조율 횟수와 남은 단계 수를 분리한다. 미합의는 ①·②에 동시에 표시한다. |
| 28~42 · 권한·복구 | 자료 공유, 사용자 결정, 결과 저장은 각각 승인한다. 중단 요청 중과 중단 확인, 결과 불명을 구별한다. |
| 43~60 · 설정·설치 | 44번 배치, 47번 권한, 48번 복구와 기본값을 연결한다. 백업에서 자동 실행을 켜거나 이전 승인을 재사용하지 않는다. |

## 10　독립 검토와 수정의 정확한 순서

> 역할 선택은 자동 또는 직접 지정이다. 업무 방식은 병렬·교차 검토·의견 조율이다. 실제 전송 방식은 별도로 관리한다. 세 설정을 한 개의 ‘자동’ 스위치로 합치지 않는다.

| 앱의 단계 | 작성자 | 검토자 | 로컬 판정 |
|---|---|---|---|
| 1·2 최초 | 원자료로 초안 작성 | 초안을 보지 않고 같은 원자료에서 독립 결론 도출 | 공통 단위와 근거를 대조한다. |
| 3·4 조율 1회 | 검토 요약을 받아 수정 | 수정본과 원자료를 다시 비교 | 일치·누락·미해결을 판정한다. |
| 5·6 조율 2회 | 남은 쟁점만 보완 | 최종 근거와 수정본 확인 | 이견이 지속되면 사용자가 결정한다. |

### 예시 A　초안 오류를 바로잡는 예산 검산

10명 신청, 취소 1명, 1인당 200만 원이다. 초안은 2,000만 원이며 독립 검산은 1,800만 원이다. 원자료의 취소 상태를 확인하고 9명으로 수정한다. 두 답변이 2,000만 원으로 같아도 로컬 검산을 통과하지 못한다. 검산표 생성은 지급 실행과 구분한다.

### 예시 B　최신 문서와 확정 문서가 다른 경우

모집안 3월 12일과 변경 공지 3월 19일이 충돌한다. 적용 대상과 승인 근거가 확인되면 19일을 채택한다. 같은 범위인지 불분명하거나 승인 흔적이 없으면 ‘결정 필요’로 표시한다. 날짜를 선택하더라도 기관 발송 승인은 생기지 않는다.

**상한 규칙**　앱이 발행하는 단계 시도는 최초 2건과 조율당 2건으로 한정한다. 실패와 재시도도 포함한다. 1회 설정은 최대 4건, 2회 설정은 최대 6건이다. 남은 예산이 부족하면 짝을 완성했다고 표시하지 않는다.

**한계**　단계 6건은 공급사 내부 모델 호출 횟수나 과금 상한이 아니다. 수동 인계 뒤 사용자가 다른 창에서 보낸 횟수도 앱의 관측 범위를 벗어난다. [R12](https://learn.chatgpt.com/docs/app-server) [R27](https://code.claude.com/docs/en/headless)

## 11　중단·재시도·승인·저장 분리

> 같은 작업의 두 참여자가 비동기로 응답하면 마지막으로 도착한 답이 최신 정답이라는 보장이 없다. 이벤트가 어느 시도에 속하는지 먼저 확인한다.

| 데이터 | 저장·검증할 최소 정보 | 차단할 사례 |
|---|---|---|
| 작업 | projectId, taskId, revision, mode, workflow, maxRounds, used | 복구로 횟수가 0이 되거나 다른 프로젝트에 노출되는 경우 |
| 참여자 시도 | provider, role, stepId, attemptId, 상태, 입력 버전 | 이전 시도의 답변이 현재 결과를 대체하는 경우 |
| 공개 사건 | sourceEventId, 작업별 seq, 시각, 종류, 근거, 요약 | 중복 수신, 원문 로그와 내부 추론 노출 |
| 승인 | 종류, 프로젝트·작업·버전·대상·내용, 만료, 사용 여부 | 기한 결정을 파일 저장 승인으로 재사용하는 경우 |
| 결과물 | 새 사본의 대상, 의도 기록, 완료 증거, 결과 상태 | 작업 실패 후 저장을 무조건 반복하는 경우 |

### 지켜야 할 네 가지 순서

1. 다음 단계의 자격과 잔여량을 확인한 후 같은 트랜잭션에서 시도 ID와 사용량을 예약한다. 동시에 요청해도 상한을 넘지 않게 한다.

2. 공급사 어댑터가 원시 신호를 파싱한다. 중앙 조정기가 유효성·중복을 확인하고 영속 사건에 순번을 부여한다. 불완전한 텍스트는 임시 표시만 허용한다.

3. 취소·일시정지는 다음 단계 예약부터 막는다. 프로세스 종료와 외부 결과를 확인하기 전까지 ‘중단 요청 중’ 또는 ‘결과 미확정’을 유지한다.

4. 저장은 승인 소비와 의도를 먼저 기록하고 새 파일을 만든 뒤 실제 결과를 기록한다. 중간에 종료되면 기존 사본과 일치하는지 확인한다. 판단 불가 시 덮어쓰지 않는다.

**재개**　중단된 작업은 일시정지로 복구하고 이전 승인을 만료한다. 모델 전송, 파일 쓰기, 사용자 클립보드 접근을 자동으로 재개하지 않는다.

## 12　Windows 11에서 별도로 막을 경로

> 읽기 전용은 쓰기 제한이다. 읽을 수 있는 범위와 자동 실행 구성, 네트워크, 연결 도구도 각각 따로 제한해야 한다. [R10](https://learn.chatgpt.com/docs/non-interactive-mode) [R12](https://learn.chatgpt.com/docs/app-server)

| 경계 | 요구 조건 | 판정 시 증거 |
|---|---|---|
| React·Electron | 격리된 렌더러, Node 직접 접근 금지, 로컬 자산만 사용. 기능별 IPC와 발신 프레임을 검증한다. [R39](https://www.electronjs.org/docs/latest/tutorial/security) [R40](https://www.electronjs.org/docs/latest/tutorial/context-isolation) | 응답 속 스크립트·이미지·링크가 자동 실행되거나 외부 요청을 만들지 않는다. |
| 실행기 | 검증한 절대경로의 실행 파일만 연구 대상이다. 셸 스크립트 우회는 배제한다. 자식 트리 추적과 중단 범위를 검증한다. [R41](https://nodejs.org/api/child_process.html) [R42](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects) | Windows에서 한글·공백 경로를 시험한다. 다른 작업의 프로세스는 종료하지 않는다. |
| OS 격리 | Codex 네이티브 Windows 샌드박스와 Claude Bash 격리 지원이 다르다. Claude의 Bash 샌드박스는 Windows에서는 WSL2가 필요하다. [R19](https://learn.chatgpt.com/docs/windows/windows-sandbox) [R34](https://code.claude.com/docs/en/sandboxing) [R35](https://code.claude.com/docs/en/setup) | 설치, 구독 인증, 명령 격리, 네트워크 제한을 다른 시험으로 수행한다. |
| 로컬 사본 | 허용 루트 안에서만 새 파일을 배타 생성한다. 정션·링크·재분석 지점과 경로 변경을 차단한다. [R43](https://learn.microsoft.com/en-us/windows/win32/fileio/reparse-points) | 중복 파일명은 다른 이름으로 재승인한다. 검증과 쓰기 사이에 부모 경로가 바뀌면 실패시킨다. |
| 백업 | SQLite의 일관된 스냅숏을 사용한다. 외부 첨부 사본과 DB 버전을 함께 명세한다. [R44](https://www.sqlite.org/backup.html) | 별도 폴더에 복원해 작업·근거·파일 참조를 대조한다. 계정과 승인 기록은 실행 자격으로 복원하지 않는다. |

### 실무 자료에 대한 권고

개인 계정과 기관 계약의 데이터 조건을 섞지 않는다. ChatGPT의 학습 설정 변경은 대화 삭제와 다르며, Claude Code의 보관 조건도 사용자 선택과 피드백 여부에 따라 달라진다. 실습생 이름·학번·연락처·비공개 기업자료는 검증용 입력에서 제외한다. [R20](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt) [R36](https://code.claude.com/docs/en/data-usage)

## 13　개발을 멈추지 않고 실연동을 검증하는 법

> 단계별 개발에는 실제 계정이 필요하지 않다. 실험 경로는 빌드와 시험 결과를 분리하고, 증거가 없으면 일반 패키지로 넘어갈 수 없게 한다.

| 단계 | 구현할 변경 | 통과 기준 |
|---|---|---|
| 01　환경 | 타입 계약, 작업 원장, 합성 입력·검산 | 9명·1,800만 원. 두 AI의 동일 오답도 검출 |
| 02　인계 | 제공사별 미리보기, 응답 귀속, 합성 스트림 | 미확인 경로의 자동 전송 0건. 실패·취소 뒤 성공 처리 0건 |
| 03　화면 | 3열 4창, 폭 조절, 좁은 탭, 한글 입력 | 125·150% 배율, 키보드, 승인 표시와 시안 대조 |
| 04　조율 | 역할 2종 × 진행 3종, 두 차례 상한, 복구 | 6개 조합과 실패 후 재개, 동일 요청 중복 실행 차단 |
| 05　도구 | 최소 발췌, 사본 생성, 승인과 오류 원장 | 외부 도구는 모의. 실발송·원본 수정 0건 |
| 06　설치 | 패키지 구성, 복원·회귀·잠금 우회 차단 시험 | 모의·인계·실연동 등급 별도. 설치 파일 생성만으로 합격 불가 |

### 자동 연계 검증을 다시 열려면

1. 공급사별로 앱 구조와 사용 대상, 원본 CLI 호출 방식, 타사 전달 범위, 구독 차감과 자동 전환 금지 가능 여부를 확인하고 날짜가 있는 근거를 남긴다.

2. 문서와 설치 버전, 계정과 워크스페이스, 실제 허용 경로를 대조한다. 제어할 수 없는 비용·권한이 하나라도 있으면 실험을 열지 않는다.

3. 별도 승인한 연구 빌드에서만 합성 데이터로 확인한다. 실제 업무와 재무 자료는 넣지 않는다. 과금 반영 지연이 있으면 통과 보류다.

**이번 결과**　검토 문서, 원본 20개 파일의 보완 명세, 대체 프롬프트 6종, 로컬 판정 예제를 제공한다. 기술부록과 참고 시험은 앱의 구현·배포·무과금 성공 증빙이 아니다.

## 공식 근거 색인

검토일은 2026년 12월 29일이다. 아래 문서 이름은 확인한 주제에 맞춘 한국어 설명이다. 출시 시점과 적용 계정·환경을 다시 대조한다.

- R01 · OpenAI [Codex 사용량과 보유 크레딧 자동 차감](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business)
- R02 · OpenAI [Sign in with ChatGPT 약관 §1~3.1](https://openai.com/policies/sign-in-with-chatgpt-terms/)
- R03 · OpenAI [개인 로컬 앱과 구독 사용 승인](https://learn.chatgpt.com/cookbook/articles/sign-in-with-chatgpt)
- R04 · OpenAI [다른 앱의 크레딧 차단과 한도](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites)
- R05 · OpenAI [App Server와 구독 인증 연동](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server)
- R06 · OpenAI [지원 도구·입력·옵션의 한계](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
- R07 · OpenAI [프로필 전환과 재인증](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)
- R08 · OpenAI [인증 거절·한도·기능 오류](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)
- R09 · OpenAI [Codex 로그인 공유와 인증 우선순위](https://learn.chatgpt.com/docs/auth)
- R10 · OpenAI [비대화형 실행·JSONL·신뢰 설정](https://learn.chatgpt.com/docs/non-interactive-mode)
- R11 · OpenAI [Codex SDK와 App Server 역할](https://learn.chatgpt.com/docs/codex-sdk)
- R12 · OpenAI [App Server의 계정·승인·이벤트](https://learn.chatgpt.com/docs/app-server)
- R13 · OpenAI [Codex MCP 서버 제거와 실험 상태](https://learn.chatgpt.com/docs/mcp-server)
- R14 · OpenAI [ChatGPT 웹·모바일 계정 전환](https://help.openai.com/en/articles/20001068-using-multiple-chatgpt-accounts-on-web-and-mobile)
- R15 · OpenAI [Dot의 컴퓨터·연결·작업](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)
- R16 · OpenAI [권한 부여와 대화·기억 분리](https://learn.chatgpt.com/docs/sign-in-with-chatgpt)
- R17 · OpenAI [개인용 약관과 자동 추출 제한](https://openai.com/policies/terms-of-use/)
- R18 · OpenAI [Codex의 MCP 연결과 도구 허용 목록](https://learn.chatgpt.com/docs/extend/mcp)
- R19 · OpenAI [Windows 네이티브 샌드박스](https://learn.chatgpt.com/docs/windows/windows-sandbox)
- R20 · OpenAI [ChatGPT 개인 데이터 설정](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt)
- R21 · Anthropic [Agent SDK와 구독·API 크레딧](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)
- R22 · Anthropic [Claude Code 인증·제품 제공 조건](https://code.claude.com/docs/en/legal-and-compliance)
- R23 · Anthropic [제3자 도구의 과금 유보 조건](https://support.claude.com/en/articles/13189465-log-in-to-your-claude-account)
- R24 · Anthropic [로그인 만료와 인증 우선순위](https://code.claude.com/docs/en/authentication)
- R25 · Anthropic [구독 초과 사용과 자동 충전](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans)
- R26 · Anthropic [Fast mode 과금](https://code.claude.com/docs/en/fast-mode)
- R27 · Anthropic [비대화형 실행·훅·백그라운드](https://code.claude.com/docs/en/headless)
- R28 · Anthropic [CLI 인증 상태·비용 추정 상한](https://code.claude.com/docs/en/cli-reference)
- R29 · Anthropic [Agent SDK 적용 조건](https://code.claude.com/docs/en/agent-sdk/overview)
- R30 · Anthropic [TypeScript SDK 한도 이벤트](https://code.claude.com/docs/en/agent-sdk/typescript)
- R31 · Anthropic [계정 연결 과금과 청구 주체](https://support.claude.com/en/articles/18467110-offer-linked-billing-in-your-platform)
- R32 · Anthropic [소비자 약관 자동화 제한](https://www.anthropic.com/legal/consumer-terms)
- R33 · Anthropic [로컬 MCP·도구·신뢰](https://code.claude.com/docs/en/mcp)
- R34 · Anthropic [Bash 샌드박스 적용 환경](https://code.claude.com/docs/en/sandboxing)
- R35 · Anthropic [Windows 설치 및 WSL 지원](https://code.claude.com/docs/en/setup)
- R36 · Anthropic [Claude Code 데이터 이용·보관](https://code.claude.com/docs/en/data-usage)
- R37 · Anthropic [Cowork의 클라우드와 로컬 접근](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile)
- R38 · MCP [호출 재시도와 도구 주석의 신뢰 경계](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- R39 · Electron [데스크톱 앱 보안 권고](https://www.electronjs.org/docs/latest/tutorial/security)
- R40 · Electron [렌더러 격리와 통신 표면](https://www.electronjs.org/docs/latest/tutorial/context-isolation)
- R41 · Node.js [Windows 자식 프로세스 실행](https://nodejs.org/api/child_process.html)
- R42 · Microsoft [자식 프로세스 그룹과 Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects)
- R43 · Microsoft [NTFS 재분석 지점과 연결 경로](https://learn.microsoft.com/en-us/windows/win32/fileio/reparse-points)
- R44 · SQLite [온라인 백업과 스냅숏](https://www.sqlite.org/backup.html)
- R45 · OpenAI [Codex 사용량·실패 시 소진](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan)
- R46 · OpenAI [앱 도구와 ChatGPT 연결 방향](https://developers.openai.com/plugins/build/app-quickstart)
- R47 · OpenAI [Codex 개발 명령과 로그인 상태](https://learn.chatgpt.com/docs/developer-commands)
- R48 · OpenAI [Dot과 자사 제품의 권한·메모리](https://help.openai.com/en/articles/20001529-dots-privacy-security-and-safety-faqs)
