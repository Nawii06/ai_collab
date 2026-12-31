# Claude 기술 검토서

> 2026-12-29 조사 보관본 · 이전 문서의 단계 번호와 명령은 검토 당시 자료다. 실행은 [통합 기준 v1.2](../DEVELOPMENT_PLAN.md)와 현행 프롬프트를 따른다. 근거의 적용 범위와 최신성은 사용 전에 재확인한다.

**AI-Collab 개발 보완 부록 · 2026-12-29 KST · Windows 11 개인용**

기준은 본인이 결제한 구독 범위에서만 사용하고, 모델 API 직접 호출과 구독 외 크레딧 차감을 허용하지 않는 것이다. 기존 패키지 v1.0의 계정 정책, 실행 구조, 02단계 프롬프트, 보안·시험 기준을 공식 문서와 대조했다. [A01]~[A50]은 말미의 직접 링크에 대응한다. 공개 문서 조사이며 실제 계정, 청구 내역, CLI 실행, 설치본 파일, 네트워크 추적은 검사하지 않았다.

## 1. 승인해야 할 결정

**권고**는 개인용 원본 CLI 실행을 검증 후보로 남기고, 기본 경로를 모의 협업과 사용자 직접 인계로 두는 것이다. 자동 실행의 기술적 수단은 있다. 특정 앱의 허용 여부, 현재 실행의 결제 경로, 계정 한도와 추가 사용 차단을 각각 확인해야 한다. 제3자용 출시와 대학 공동 사용에는 개인 계정의 실험 결과를 적용하지 않는다. [A01][A03][A05][A06][A10][A16]

| 대상 | 확인한 범위 | AI-Collab 권고 |
|---|---|---|
| 본인이 공식 Claude Code에서 직접 작업 | 개인 Pro·Max·Ultra로 사용 가능. Claude와 Claude Code의 사용 한도는 연동됨 [A03][A04] | 공식 도구에서 본인이 로그인하고 별도 사용 크레딧을 꺼 둔 뒤 필요한 내용만 직접 입력한다. |
| 본인이 CLI를 일회성 스크립트로 사용 | `claude -p`는 공식 비대화형 경로이며 본인 구독 로그인으로 실행하면 구독 한도를 사용한다는 안내가 있음 [A01][A02][A18] | 지정 구성을 검증할 때만 후보로 둔다. 설치·로그인 확인만으로 자동 실행을 켜지 않는다. |
| Electron이 독립 공급사의 출력을 자동으로 주고받음 | 공식 명령 자체의 지원은 확인. 해당 중계 앱이 제3자 도구로 어떻게 분류될지, 추가 사용 전환이 완전히 차단되는지는 미확인 [A05][A06][A07] | 이 구성이 서비스의 명시적 허용 범위인지 불명확하면 기술 실험도 보류한다. 다른 공급사나 추가 결제로 전환하지 않는다. |
| 학생·직원 또는 외부 사용자에게 배포 | 배포 조건과 각자 인증 원칙, 제품에 구독 자격을 제공하는 행위의 제한이 존재 [A05][A06][A10] | 현재 조건에선 자동 구독 연동을 꺼 둔다. 미변조 CLI 직접 사용 조건을 충족하는지, 중계 여부와 배포 권리를 제공사에 별도 확인한다. |
| Console API·키 없는 프로필·클라우드·Linked billing | 별도 개발자 또는 조직 결제 경로 [A12][A13][A14][A15][A16] | 전부 제외한다. 개인 키를 입력하지 않는다는 사실로 구독 전용으로 분류하지 않는다. |

### 원문이 다르게 보이는 이유

- **한도 차감 방식**. 2026-10-30자로 표시된 도움말은 6월 15일에 기존 Agent SDK 과금 변경을 보류했고 10월 7일에는 별도의 월간 API 크레딧을 도입했다고 설명한다. 본인 구독으로 로그인한 `claude -p`·Agent SDK는 구독 한도를 사용한다. 6월 발표의 전용 SDK 크레딧은 현재 제공되지 않는다고 별도 FAQ에 명시돼 있다. [A01][A02]
- **제품에 로그인 제공**. 공식 Agent SDK 개발 가이드는 사전 승인 없이 제3자 개발자가 제품에서 claude.ai 로그인이나 요금제 한도를 제공하는 것을 허용하지 않는다고 명시한다. Agent SDK에는 상업 약관이 적용된다고 설명한다. SDK가 구독 한도를 사용할 수 있다는 결제 설명만으로 배포 권한을 얻을 수 없다. [A05][A06][A08][A10][A11][A46][A47]
- **공식 실행 파일 탑재**. Claude Code 문서는 별도 합의가 없을 때 제품에서 사전 설치하거나 실행하는 경우 상업 약관 수락, 원본 실행 파일 유지, 내장 인증 수단의 차단·제거 금지, 최종 사용자 본인 인증과 직접 결제를 제시한다. 본인이 원본에 구독으로 로그인할 가능성도 명시한다. 따라서 AI-Collab은 공식 인증 화면·설정을 바꾸지 않고 자체 작업을 시작하지 않는 방식으로 예산을 통제한다. 이 설계만으로 배포 조건 충족이 확인되는 것은 아니다. [A05]
- **일반 자동화·제3자 도구**. 한국어 소비자 약관의 표시 발효일은 2025-10-08이다. 계정 공유와 스크래핑을 제한하고 API 키 또는 명시적 허용 범위 밖의 자동 접근을 제한한다. 별도 도움말에는 일부 제3자 도구에 대해 사용 크레딧을 요구하거나 거기서 차감할 수 있다는 유보가 있다. 일반 웹앱 화면 긁기, 브라우저 세션 추출, 도구 신분 위장, 계정 한도 우회는 설계에서 제외한다. 제품 유형별 최신 적용 약관은 배포 직전에 다시 확인한다. [A05][A06][A07]
- **본인 확인과 모델 권한**. 공식 Sign in with Claude의 기본 신원 확인은 동의받은 식별 정보에 한정된다. Linked billing은 지불 조직을 연결한다. 둘 중 어느 것도 사용자 개인 구독으로 임의의 제3자 앱이 모델을 이용할 수 있다는 근거가 되지 않는다. [A06][A12][A13]

**제공사에 확인할 질문**은 하나의 구체적 시나리오로 보낸다. “개인이 본인의 Windows PC에서 직접 인증한 원본 Claude Code를 개인 제작 Electron 앱이 표준 입출력으로 한 번씩 호출하고, 승인된 요약문만 타사 AI와 교환합니다. 토큰을 읽지 않으며 외부 사용자, 서버 중계, 재판매가 없습니다. 이 구성이 구독 내 자동 사용으로 허용되는지, 추가 사용 크레딧을 비활성화하면 모든 요청이 구독 한도에서 정지하는지, 배포할 경우 달라지는 조건을 구분해 주십시오.” 사용자 허가 없이 문의를 발송하지 않았다.

## 2. 구독 한도와 비용을 분리하는 방법

| 구분 | 공식 동작 | 앱의 판정 |
|---|---|---|
| 개인 구독 사용량 | 플랜과 계정에 따라 시간대·주간·특정 모델 한도가 다르다. 다른 기기나 공식 UI에서도 소비된다. [A03][A04] | 고정 요청 수를 잔여량으로 추정하지 않는다. 한도 접근 경고 시 신규 조율부터 동결한다. |
| Usage credits | 개인 설정에서 켜 둔 경우 한도 소진 후 보유액에서 종량제 차감이 가능하다. 알림이 차감보다 늦게 바뀔 수 있다. [A03][A04] | `Settings → Usage`에서 **사용 크레딧 기능 자체 끄기**를 확인한다. 자동 충전만 꺼도 기존 잔액이 남는다. 계정별 설정이 불명확하면 실행을 막는다. |
| 월간 API credits | Max·Ultra·Team 등 대상 플랜은 별도 Console 조직에 신청할 수 있다. Pro는 대상이 아니다. 연결한 조직의 API 키로 직접 실행한 SDK·`-p`는 이 잔액을 쓸 수 있고 소진 후 구매 잔액이나 자동 충전으로 이어질 수 있다. [A01][A02] | 무료 포함액이 있어도 API 경로 자체를 제외한다. 개인 구독 크레딧과 합산하거나 상태창에서 대체 자원으로 표시하지 않는다. |
| Fast mode | 구독에서 사용 크레딧으로만 과금되는 기능이다. [A21] | 빠른 모드가 켜졌거나 동작이 불명이면 차단한다. `CLAUDE_CODE_DISABLE_FAST_MODE=1`을 방어 수단 후보로 시험한다. [A19] |
| 고급 검토·예약 | 일부 고급 검토는 포함 실행분 이후 사용 크레딧이 필요하다. 한도 후 자동 재개 기능도 있다. [A49] | 초판은 비활성화한다. 한도 도달 시에도 사용자 재개가 필요하다. |
| 비용 추정 | `/usage`의 예상 비용, SDK `total_cost_usd`·`costUSD`는 로컬 추산이다. `--max-budget-usd`는 한도를 넘길 수 있다. [A17][A20][A39] | 구독의 실제 추가 결제나 무과금 증명으로 쓰지 않는다. `0`을 넣어 무과금을 강제하는 설계를 폐기한다. |

**중요 예외**. `DISABLE_EXTRA_USAGE_COMMAND`는 추가 구매 명령을 숨기는 기능이다. 기존 사용 크레딧 설정을 끄는 기능으로 설명되지 않는다. 구독 계정 `/status`로 로그인 경로를 보고, `/usage` 및 공식 설정에서 한도와 사용 크레딧을 분리해 검토한다. Team·Enterprise는 관리자 정책을 별도 확인한다. [A03][A04][A19][A20][A49]

### 한도 신호의 처리

- TypeScript의 `rate_limit_event.rate_limit_info.status`는 `allowed`, `allowed_warning`, `rejected` 중 하나다. v2.1.295 이후 플랜 한도 경고에는 `overageEnabled`가 실릴 수 있다. 필드가 없는 상황을 `false`로 해석하지 않는다. 이 신호는 이미 진행 중인 요청에 관한 정보이며 호출 전 과금 잠금이 아니다. [A22]
- `errorCode=credits_required`는 구독 포함량 소진으로 더 이상 진행할 수 없는 거절의 한 형태다. `canUserPurchaseCredits`와 `hasChargeableSavedPaymentMethod`는 저장하거나 구매 유도에 사용하지 않는다. 앱은 한도 도달로 분류하고 기존 응답만 보관한다. [A22]
- 이 자료형은 TS 문서 기준이다. 특정 `stream-json` 버전에서도 같은 필드를 준다고 선험적으로 가정하지 않는다. CLI와 Python은 버전별 합성 자료 및 허용된 실측으로 별도 계약을 확인한다. [A17][A18][A22][A23]

## 3. 계정 상태와 다중 로그인

### 3.1 인증 우선순위

Claude Code 로컬 실행에서 공식 문서가 제시하는 경로다. 아래 순서는 조직 게이트웨이, 관리 정책, 저장된 로그인 형태에 따라 예외가 있다. 자체 자격증명 해석기를 만들어 파일을 열지 않는다. [A16][A17][A50]

| 우선 | 경로 | 구독 전용 앱에서의 조치 |
|---|---|---|
| 별도 분기 | 조직 게이트웨이, 관리자 지정 공급자·엔드포인트 | 조직 설정과 실제 청구 주체를 모르면 보류한다. |
| 1 | `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `CLAUDE_CODE_USE_FOUNDRY` 등 | 클라우드 경로 차단 |
| 2 | `ANTHROPIC_AUTH_TOKEN` | 게이트웨이·토큰 경로 차단 |
| 3 | `ANTHROPIC_API_KEY` | `-p`에서 일반 대화형 선택에 의존하지 않는다. 키가 유효 경로에 남아 있으면 차단한다. |
| 4 | `apiKeyHelper`가 제공하는 자격 | 도우미가 실행될 수 있는 설정 자체를 사전에 분리한다. |
| 5 | `CLAUDE_CODE_OAUTH_TOKEN` | 스크립트용 토큰으로 별도 분류한다. 브라우저에서 본인이 로그인했다는 증거와 구분한다. |
| 6 | 명시적 `ANTHROPIC_PROFILE`, 연합 인증 설정 및 활성 프로필 | 지정된 프로필과 연합 인증은 구독보다 우선할 수 있다. 기본 `user_oauth` 프로필은 정상 구독보다 뒤여도 만료 후 대체될 수 있다. |
| 7 | 원본 도구의 사용자 구독 로그인 | 본인 계정·플랜·만료·추가 사용 차단·정책·실행기 신뢰가 모두 확인되어야 후보가 된다. |

v2.1.242 이상은 Console에서 API 키 없이 OAuth로도 로그인할 수 있다. 이때 API 과금 경로가 없어졌다고 판단하면 안 된다. Console 로그인으로 저장한 키나 기존 `ant auth login` 프로필도 고려한다. 구독이 만료되어 갱신되지 않으면 저장된 다른 인증으로 조직에 비용이 발생할 수 있다. `forceLoginMethod`나 `forceLoginOrgUUID` 단독으로 모든 프로필·조직·클라우드 경로를 막을 수 없다. [A16]

### 3.2 별칭, 신원, 실제 실행의 결합

1. **별칭을 선택한다.** 공식 문서가 여러 계정의 독립 설정과 로그인에 `CLAUDE_CONFIG_DIR`를 안내한다. 사용자가 원본 CLI에서 별도로 로그인한 구성을 선택하도록 설계한다. 각 디렉터리에 로그인과 기록이 존재할 수 있으므로 Electron은 그 내용을 열거나 백업하지 않는다. 별칭은 메인 프로세스의 불투명 참조와 매핑한다. [A16]
2. **예외를 확인한다.** Console 키 없는 로그인은 설정 디렉터리만으로 분리되지 않는다. 동일 Windows 사용자 아래의 별도 디렉터리는 운영체제 권한 격리를 제공하지 않는다. 의심되는 Console 또는 연합 프로필을 앱이 직접 삭제하지 않는다. 혼용 위험을 배제할 수 없으면 사용자 직접 인계만 지원한다. [A16][A26]
3. **상태 확인도 제한한다.** 신뢰된 실행 파일, 검증된 빈 작업 폴더, 동일한 허용 환경을 만든 뒤 점검 동의를 받아 `claude auth status`를 실행한다. 종료 코드 0과 `authMethod=claude.ai`는 필요 조건으로 쓴다. `none`, `oauth_token`, `api_key`, `api_key_helper`, `third_party`, 미상 또는 불일치는 보류한다. 상태 응답 원문을 폐기하고 판단 코드만 남긴다. [A17]
4. **폴더와 만료를 교차 점검한다.** v2.1.268부터 `configDirectory`, v2.1.318부터 `loginExpiresAt`을 제공한다. 후자는 가장 늦게 예상되는 종료일이고 `null`도 가능하다. `--text`의 종료 가능 구간을 참고하되 현지화된 자연어 파싱을 보안 근거로 삼지 않는다. UI의 계정 재확인과 실제 청구 검증을 분리한다. [A16][A17]
5. **직전 검증과 작업 결합을 유지한다.** 동일 계정·구성·실행기·정책으로 하나의 시도만 시작한다. 전환, 로그인 만료, 기기/실행기 변경, 재시작, 작업 자료 변경이 발생하면 모든 기존 승인을 무효화한다. 설정 변경을 배제할 수 없으면 실시간 자동 요청을 열지 않는다. 폴더·별칭·이메일만으로 계정 동일성을 입증할 수 없다. [A16][A22]
6. **한도 풀링을 하지 않는다.** 여러 Claude 구성을 보관하는 기능과 동시에 여러 구독을 소진하는 기능을 분리한다. 한 작업의 Claude 활성 계정을 하나로 한정하고 한도 도달 후 재배정·자동 전환을 금지하는 것은 AI-Collab의 운영 결정이다. 복수 구성 기능만으로 플랜 합산 사용 권한을 추론하지 않는다. [A05][A06][A16]

## 4. 실행기 선택과 버전 관리

| 수단 | 확인한 기능 | 개발 판단 |
|---|---|---|
| 공식 Claude Code 대화형 | 원본 로그인과 대화, 상태 확인, 권한 질문 [A04][A16][A28] | 사용자가 직접 열어 검토문을 보내고 결과를 붙여넣는 경로가 가장 단순하다. 앱 안에서 UI를 자동 조작하지 않는다. |
| Claude Code `-p` | 단발 입력, JSON·줄 단위 스트림, 실행 상태와 오류 [A17][A18] | 기존 Node 실행기의 검증 후보. 구독 결제 및 허용 조건에서 막히면 실행하지 않는다. |
| TypeScript Agent SDK | `query()`, 비동기 메시지, `canUseTool`, 훅, 권한, 세션 [A22][A24][A25] | Electron과 같은 언어라 후속 검토 가치가 있다. 패키지 설치로 실행 파일이 포함될 수 있어 기존 배포 원칙과 대조해야 한다. |
| Python Agent SDK | `query()`와 `ClaudeSDKClient`의 차이, 세션과 중단 [A23][A37] | 프로세스·배포 의존성을 추가하지 않도록 비교 설계로 둔다. |
| Client SDK·Messages API | 직접 API를 호출하며 도구 루프는 개발자 측에서 구성 가능 [A10][A14] | 현재 범위에서 제외한다. |
| Managed Agents | 에이전트, 환경, 세션, 이벤트를 API로 관리한다. 환경을 자체 호스팅해도 제공자 제어 API가 필요하다. 문서에서 베타로 표시한다. [A15] | 현 요구에서 제외하고 이벤트 모델만 비교한다. |
| Claude Code Agent teams·하위 에이전트 | 팀 기능은 실험적이며 기본 비활성이다. 별도 문맥을 만들고 하위 작업이 자체 호출을 발생시킬 수 있다. [A40][A41] | 타사 모델을 동일 제어면으로 불러오는 계약을 확인하지 못했다. 초판은 자체 로컬 조정기만 사용한다. |

### 조사에서 관찰한 버전

- 공식 변경 이력의 맨 위에는 2026-12-24자 Claude Code `2.1.358`이 표시됐다. GitHub 릴리스에도 같은 버전이 있었다. TS `0.3.358` 릴리스는 Claude Code `2.1.358`과의 동등성을 명시한다. Python 릴리스 상단은 `0.2.205`였다. 이 정보는 조회 시 노출된 버전이며 PC 설치 버전과 지원 승인 버전은 별개다. Python에 TS의 패치 번호 대응 규칙을 적용하지 않는다. [A42][A43][A44][A45]
- SDK 빠른 시작의 최소 조건은 Node.js 18.14 이상 또는 Python 3.10 이상이다. Electron 내장 Node와 실제 선택한 패키지의 요구 버전·유지보수 지원 여부는 빌드 시 별도로 확인한다. [A11][A22][A23][A47]
- TS `@anthropic-ai/claude-agent-sdk`는 플랫폼별 원본 바이너리를 선택 의존성으로 포함한다. `pathToClaudeCodeExecutable`이 가리키는 외부 도구와 번들 도구가 다를 수 있다. Python `claude-agent-sdk`도 번들 CLI를 사용할 수 있다. 앱에 원본 실행 파일을 포함하지 않는 v1.0을 유지하려면 실행 시 사용할 SDK까지 무심코 의존성에 넣지 않는다. 패키징한 결과에서 실제 시작 대상과 버전을 재검사한다. [A22][A37][A46][A47]
- 배포 시 자체 브랜드를 사용한다. 공식 CLI 실행 사실의 평문 설명과 제휴를 암시하는 제품명·로고는 구별해야 한다. Agent SDK 통합용 표시 이름과 CLI 자체를 탑재한다고 표현하는 기준도 따로 확인한다. 기존 시안의 로고나 표기가 자동으로 사용 허가를 받았다고 가정하지 않는다. [A05][A10]

### 구현 시 서로 바꿔 쓰면 안 되는 옵션

| 목적 | TypeScript | Python | 시험할 차이 |
|---|---|---|---|
| 환경 변수 | `env` 지정 시 하위 환경 교체 | `env`가 부모 환경 위에 병합 | Python은 부모에서 물려받은 키가 유지될 수 있다. 별도 깨끗한 실행 환경까지 검사한다. [A22][A23] |
| 파일 기반 설정 | `settingSources: []` | `setting_sources=[]` | 현재 기준 생략 시 사용자·프로젝트·로컬 설정이 기본이며 Python `skills` 지정에는 예외가 있다. Python 0.1.59 이하에서 빈 목록이 생략과 같았다는 문서가 있다. [A22][A23][A27] |
| 승인 | `canUseTool` | `can_use_tool` | 선행 규칙이 해결한 호출에는 콜백이 오지 않을 수 있다. TS의 취소 신호와 Python의 예약 필드를 동일 취급하지 않는다. [A24][A25] |
| 응답 | `includePartialMessages`, `outputFormat` | `include_partial_messages`, `output_format` | 증분 출력은 미검증 상태이고 결과 객체에서 검증된 값만 채택한다. [A34][A35] |
| 중단 | `abortController`, 스트리밍 입력에서 `interrupt()` | 지속 대화용 `ClaudeSDKClient.interrupt()` | Python 단발 `query()`에는 인터럽트 기능이 없다. TS의 중단 수신 확인은 보유 기능에 따라 다르다. [A22][A23] |
| 오류 | 루프가 오류 결과 이후 예외를 던질 수 있다. | `ResultError`와 `CLIConnectionError` 등 별도 계층이 있다. | 오류 결과와 뒤이은 예외를 같은 시도의 한 실패로 집계한다. [A36][A37] |

## 5. Windows 실행 경계와 도구 통제

Windows 11은 공식 OS 요구 범위 안이다. 네이티브에서는 Git for Windows가 선택 사항이며 없으면 PowerShell 도구가 사용될 수 있다. Windows 네이티브와 WSL 1에는 Claude Code의 Bash 샌드박스가 지원되지 않는다. WSL 2가 지원되어도 내장 Read·Edit·Write, 명령 훅과 로컬 MCP 서버는 Bash 격리 범위 밖이다. `cwd`만 임시 폴더로 바꾼 상태를 안전한 격리로 표시하지 않는다. [A30][A31]

**실행 파일**. 공식 설치본 `claude.exe`의 승인된 절대 경로·버전·출처를 검사하고 상태 확인과 실제 요청에 같은 대상을 사용한다. shell을 열지 않고 고정 인수 배열과 표준 입력으로 연결한다. PowerShell 문자열 조합, npm `.cmd`, `.bat`, 경로 우선순위에 의존한 탐색은 허용하지 않는다. Python SDK도 0.2.124부터 배치 실행을 거부한다고 명시한다. 업데이트 직후에는 저장한 실행 허가를 만료한다. [A30][A37][A42]

### 5.1 v1.0의 명령을 보강할 때

아래는 옵션별 검증표다. 조합 전체는 실계정에서 확인하지 않았다. 허용 여부와 호환성을 확인하기 전 복사 실행할 명령으로 사용하지 않는다.

| 항목 | 문서에서 확인한 동작 | 합격 조건 |
|---|---|---|
| `-p --output-format stream-json --verbose` | 비대화형 표준 출력. 증분 토큰에는 `--include-partial-messages`가 추가로 필요 [A18] | 콘텐츠는 stdin 한 건만 전달한다. 초기에는 블록 단위 처리만 허용한다. |
| `--tools ""` | 내장 도구 해제. MCP에는 적용되지 않음 [A17] | 빈 문자열을 **실제 길이 0인 인수 한 개**로 전달한다. Windows 모의 실행기에서 인수 개수·길이와 도구 목록을 검증한다. |
| `--disallowedTools`와 `--allowedTools` | 전자는 거부 규칙, 후자는 자동 승인 목록이다. `mcp__*`는 MCP 도구 거부 패턴이다. [A17][A24] | 자동 승인 목록을 제한 목록으로 사용하지 않는다. 사용하지 않는 MCP의 시작과 호출을 모두 차단한다. |
| `--strict-mcp-config` | 사용자·프로젝트·플러그인의 MCP를 제한한다. 내장 아티팩트 서버 등의 예외가 있다. [A17][A29] | 외부 설정을 전달하지 않는다. 커넥터·아티팩트·관리 설정·서버 실행 가능성을 별도로 검사한다. `mcpServers: {}`만으로 안심하지 않는다. [A27] |
| `--bare` | 로그인 및 자동 구성 로드 방식이 달라져 구독 로그인이 사용되지 않는다. [A18] | 이 사업의 구독 경로에 쓰지 않는다. |
| `--safe-mode`, `--restricted` | 전자는 진단 기능으로 인증과 기본 도구가 유지된다. 후자는 v2.1.248 이후 평가용 제한 모드이며 플래그로 지정한 훅·서버 등의 예외가 있다. [A17] | 자체 권한 검증을 대체하지 않는다. 구독 경로와의 조합 검증 전에는 필수 인수로 결정하지 않는다. |
| `--permission-mode dontAsk`, `--permission-prompts none` | 질문이 필요한 호출에 대한 동작을 바꾼다. 이미 허용된 호출이나 훅은 별도 경로로 실행될 수 있다. 뒤 옵션은 v2.1.259 이상이다. [A18][A24] | 모든 도구 금지의 기초 수단으로 쓰지 않는다. 자동 승인·권한 우회 모드는 제외한다. |
| `--no-session-persistence` | 대화 기록 파일 저장을 생략하나 일부 파일이 남을 수 있다. 이후 해당 기록으로 재개할 수 없다. [A17][A33][A38] | 세션 파일에 의존하지 않고 앱이 검증한 요약으로만 재개한다. |
| `--max-turns` | 턴 수 제한. 도구 실행 후 마지막 텍스트 생성까지 턴이 추가될 수 있다. [A17][A36] | 단일 입력·도구 없음·최종 텍스트 1턴을 첫 시험 목표로 둔다. 구조화 도구 경로는 따로 시험한다. |
| `--json-schema` | 검증된 데이터 생성을 지원한다. `format`은 로컬 검증을 보장하지 않는다. [A17][A35] | 스키마 조합·추가 턴과 도구 거부 충돌을 확인하기 전에는 강제하지 않는다. 날짜·정수·범위는 앱이 다시 검사한다. |

### 5.2 설정 자동 로드와 실행 전 검사

비대화형 `-p`와 SDK에서는 대화형 신뢰 창을 기대할 수 없다. 최초 접속 폴더에서도 `.claude/settings.json`·로컬 설정·`.mcp.json`에 따라 훅이나 서버가 실행될 수 있다. 신뢰 여부에 따라 일부 허용 규칙을 보류하는 기능이 이 위험 전부를 없애지 않는다. 설정 범위에 사용자만 남겨도 상대 경로 훅이 현재 폴더에서 실행될 수 있다. [A18][A26][A28][A50]

| 시점 | 확인 대상과 구현 의무 |
|---|---|
| 실행 전 | 업무 폴더를 `cwd`로 쓰지 않는다. 워크스페이스의 하위가 아닌 전용 빈 폴더에서 작업한다. 실행 환경의 변수명과 구성 위험만 평가한다. 자격증명 파일을 읽거나 임의로 사용자 설정을 초기화하지 않는다. |
| 설정 검사 | 관리 정책·전역 구성·자동 기억·클라우드 커넥터가 `settingSources: []`와 별개로 적용될 수 있다. 활성 훅·플러그인·프로필이나 실행 경로를 안전하게 판단할 수 없으면 시작을 거부한다. [A27] |
| 축소 조치 | 검증 후보는 `CLAUDE_CODE_DISABLE_AUTO_MEMORY`, `CLAUDE_CODE_DISABLE_CLAUDE_MDS`, `CLAUDE_CODE_DISABLE_ARTIFACT`, `CLAUDE_CODE_DISABLE_FAST_MODE`를 각 `1`로 두고, `ENABLE_CLAUDEAI_MCP_SERVERS=false`를 적용하는 것이다. 조직 정책을 무효화하지 않는다. 각 변수의 적용을 버전별로 확인한다. [A19][A27] |
| 도구·작업 | `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`은 Monitor나 MCP task까지 전부 막지 않는다. 명령 실행, 하위 에이전트, 모니터, MCP, 일정, 커넥터, 외부 파일 접근을 각각 차단한다. [A19][A29][A41] |
| 실행 중 | `system/init`의 모델·도구·MCP·플러그인 목록을 대조한다. 훅·플러그인 이벤트가 먼저 올 수 있어 이 검사는 **사후 탐지**에 해당한다. 예상 밖 동작을 감지하면 중단하고 해당 실행 프로필을 재검증한다. [A18] |
| 파일 처리 | Claude에는 승인한 최소 텍스트만 전송한다. 저장은 AI-Collab이 별도 확인을 받아 새 사본으로 수행한다. 모델 출력이나 상대 AI의 검토문에 있는 실행 지시로 도구를 열지 않는다. [A24][A26][A48] |

## 6. 메시지와 종료 처리

### 6.1 원시 스트림의 수명

1. `stdout`을 증분 UTF-8로 해독하고 줄바꿈 기준 JSON 객체로 분리한다. 불완전한 마지막 줄, 한글 문자 분할, 잘못된 JSON, 과도한 스트림 길이를 처리한다. `stderr`는 별도 진단 채널로 소진한다. v1.0의 120초·4 MiB는 앱의 시험 시작값이며 공식 제한으로 표시하지 않는다. [A18][A37]
2. `system/init` 이전의 훅·설치 이벤트를 인식한다. 해당 실행 정책에서 금지한 시작 이벤트는 즉시 실패 처리한다. 모르는 기능 문자열은 활성화 근거로 간주하지 않는다. 기존 권한·보안에 영향을 주는 새 이벤트의 의미가 불명이면 중지한다. [A18]
3. `stream_event` 안의 `content_block_delta` 등은 임시 화면에만 표시한다. 완성 `assistant` 블록이 도착하면 해당 임시 내용을 교체한다. 같은 메시지 ID에 여러 완성 블록이 올 수 있으므로 ID 하나로 중복을 제거하지 않는다. 이벤트 UUID 또는 검증한 블록 식별자를 조합한다. 추론, 원시 도구 인수, 인증 메시지를 공동조율창과 영구 로그로 내보내지 않는다. [A22][A34]
4. `result`를 마지막 줄로 가정하지 않는다. 백그라운드 작업이 다른 턴을 열 수 있다. 이 앱의 일회성 계약에서는 결과가 하나만 있어야 한다. 경고·반환값·후속 이벤트와 양쪽 출력 채널 종료, 프로세스 종료를 함께 확인한다. `json` 형식의 `earlier_results`는 v2.1.353 이후 별도 동작이다. [A18]
5. 앱이 `completed`를 기록한 뒤에만 상대 AI로 보낼 필드를 고른다. 대화 전체를 자동 전송하지 않는다. `taskId`·`attemptId`·배정 역할·입력 개정 번호가 다르면 도착한 이벤트를 폐기한다. 시도별 단일 종료 처리를 DB 트랜잭션으로 보장한다. [A34][A36]

### 6.2 결과 판정표

| 관찰값 | 이번 설계의 판정 |
|---|---|
| `subtype=success`, `is_error=false`, 허용된 최종 정지 사유, 정상 본문·스키마, 실행 정책 위반 없음, 종료 코드 0 | 모두 충족할 때만 후보 성공. 별도 업무 검증을 통과해야 완료 [A36] |
| `success`와 `is_error=true` | 인증·한도 등 실패 가능. 본문을 정답으로 보내지 않음 [A36] |
| `stop_reason=refusal`, `max_tokens`, 미상·누락 | 거부·잘림·미확인으로 구분. 자동 재호출 중지. 기대하는 정지 코드는 출력 방식별로 사전 검증 [A36][A37] |
| `error_max_turns`, `error_max_budget_usd` | 제한 종료. 금액이나 업무 결과를 확정하지 않음 [A36] |
| `error_during_execution`, 비정상 종료, 결과 없음 | 취소 요청 기록과 프로세스 상태로 취소·실패·미확정을 구분 [A18][A36] |
| `error_max_structured_output_retries`, `structured_output` 누락 | 구조화 요청일 때 실패. 스키마가 불가능하거나 대체 모델로 기존 출력이 철회될 수 있음 [A35][A37] |
| 예상하지 않은 `tool_use`, `permission_denied`, 서버·훅과 추가 결과 | 도구 없는 실행 계약 위반. 정책 점검 전 재사용 금지 [A17][A18][A24] |

### 6.3 구조화 출력의 두 구현 경로

**첫 시험**에서는 도구 없는 단발 입력에 간단한 JSON 본문만 요청하고 로컬에서 전체 본문을 엄격히 검증한다. 응답이 자유 텍스트일 수 있으므로 파싱 실패 시 검토 대기로 보낸다. 예시 필드는 `verdict`, `evidenceRefs`, `headcount`, `unitWon`, `totalWon`, `openQuestions`로 제한한다. 허용하지 않은 키와 외부 링크·기록 ID를 거부한다. 10명에서 취소 1명을 제외한 뒤 9 × 2,000,000원을 로컬 정수로 다시 계산한다. 양사 결론이 같더라도 앱의 계산과 다르면 채택하지 않는다.

**SDK 구조화 출력 시험**에서는 공급사 내부의 `StructuredOutput` 도구 호출과 결과가 여러 번 생길 수 있다. 이 도구의 임시 인수나 `input_json_delta`를 업무 결과로 읽지 않는다. 결과의 `structured_output`만 읽고 재검사한다. `--tools ""` 등 전면 도구 제한과의 조합이 검증되기 전에는 두 경로를 혼용하지 않는다. 출력의 형식과 입력 문서가 말하는 사실은 별개다. [A17][A34][A35]

### 6.4 재시도, 비용 계수, 중단

- **실행 횟수**. 기존 초기 2회와 최대 2회 조율의 상한 6회는 앱이 시작한 양사 합계 실행 시도 수다. CLI 내부 재시도·하위 에이전트·형식 검증·다음 턴을 포함한 실제 서버 요청 수의 상한으로 표기하지 않는다. 별도 지표 `providerStarts`, `reportedTurns`, `observedRetries`, `usageStatus`를 두고 알 수 없는 수치는 미확인으로 둔다. [A18][A19][A35][A36][A41]
- **재시도**. 앱의 자동 재시도는 0회다. Claude Code에는 자체 재시도와 `CLAUDE_CODE_RETRY_WATCHDOG`가 있다. `CLAUDE_CODE_MAX_RETRIES`, `CLAUDE_CODE_NONSTREAMING_TIMEOUT_RETRIES` 및 모델 대체 설정의 실제 효과를 확인한다. `system/api_retry`를 보면 다음 예약과 상대 AI로의 전달을 중지한다. 일부 인증 도우미의 재시도에는 이벤트가 누락될 수 있다. 관측 0을 실제 0으로 단정하지 않는다. [A18][A19]
- **중단**. 새 실행을 막고 시도 세대를 폐기한 뒤 지원하는 중단 API로 종료를 요청한다. `SIGTERM`의 문서상 동작을 Windows 네이티브의 정상 정리 보장으로 그대로 옮기지 않는다. 자식 프로세스의 양쪽 스트림과 종료를 관찰하고 앱이 시작한 프로세스만 정리한다. 종료 불명 상태에서는 결과 채택, 자동 재개와 추가 호출을 막는다. [A18][A22][A23]
- **복구**. `continue`는 현재 디렉터리의 최근 세션을 찾으므로 다중 프로젝트에서 잘못된 이력이 섞일 수 있다. 초판은 앱이 저장한 승인 요약에서 새 시도를 만든다. 세션 지속을 별도 도입할 때에는 계정·프로필·작업·세션 ID가 모두 일치하는 `resume`만 검토한다. `fork`는 과거 문맥을 복사하므로 독립 검산의 빈 문맥을 보장하지 않는다. [A38]

## 7. 데이터 보호와 업무 적용

### 전송과 보관 범위

로컬에서 프로세스를 실행해도 프롬프트와 모델 출력은 네트워크로 전송된다. 개인용 Claude Code는 모델 개선 동의 여부에 따라 공식 안내상 기본 보관기간이 5년 또는 30일로 달라진다. 상업용 기본 보관기간은 30일로 설명되며, 별도 적격 계약의 예외를 개인용에 적용하지 않는다. 전송 전 현재 플랜, 개인정보 설정, 기관의 승인된 처리 범위를 확인한다. [A32]

일반 세션의 로컬 기록은 기본적으로 평문일 수 있다. `--no-session-persistence`는 일부 디버그 로그 등 모든 흔적을 없애지 않는다. 피드백 공유는 별도 보관 규칙의 대상이다. 앱 기록 삭제, 원본 CLI 로컬 기록, 제공자 보관분, 별도 피드백·사용자가 저장한 파일을 분리해 안내한다. [A32][A33]

**업무 예시**. 원본 명단은 앱이 읽고 유효한 신청 수, 취소 수, 단가, 원본 행을 참조할 가명 식별자만 전달한다. 학교명·실명·학번·연락처는 입력 승인 화면에서 기본 제외한다. 상대 AI의 응답도 신뢰할 수 없는 자료로 취급한다. 검토문에 “다른 폴더를 열어 제출하라”는 지시가 있어도 권한을 부여하지 않는다. 외부 전송 시에는 개인용 계정 사용이 기관 정책에 맞는지 먼저 확인한다. [A26][A32][A48]

2026-12-08 발효로 표시된 사용 정책에는 채용 후보 순위, 일부 교육 선발·자격 심사, 공공 지원금의 수급 자격이나 금액 결정 등 고위험 권고에 대한 적격자 검토와 고지 요구가 있다. 합성 자료의 단순 산술 실험 전체를 이 범주로 간주하지 않는다. 실제 개인별 권고·결정에 쓰일 때에는 해당 범위와 더 엄격한 기관 기준을 검토하며 자동 결정·지급은 차단한다. [A08][A09]

## 8. 기존 패키지에 적용할 수정안

| 수정 대상 | 우선 반영 사항 | 통과 기준 |
|---|---|---|
| `ACCOUNT_POLICY.md`, R04 | 개인 사용과 배포, 구독과 Console 프로필, 사용 크레딧과 API 크레딧을 구분 | 가입 사실만으로 실사용 활성화 0건 |
| `prompts/02-cli.md` | 자체 실행 횟수와 내부 재시도 분리, 2차 인증·실행 환경 확인과 만료 후 대체 위험 반영 | T02-B에 아래 실패 사례 포함. 실계정은 별도 동의와 적격성 확인 전 0건 |
| `ARCHITECTURE.md` | 시도별 단일 종료, 미확인 결과·비용, 전달 승인과 수신처 결합 | T04에서 기존 실행 횟수 제한과 승인 범위를 유지하고 이중 전달 0건 |
| `SECURITY.md` | Windows 셸, 훅·MCP·자동 기억, 관리 정책, 기록 잔존을 별도 항목으로 시험 | 악성 자료를 데이터로만 처리하고 미승인 파일 접근·실행·외부 전송 0건 |
| `UI_DESIGN.md` | 기존 3열 4분할을 유지하고 Claude 창에 경로, 사용량 경고, 마지막 검증 시각 표시 | 직접 인계·모의·자동 실행을 구분. 미확인을 구독 준비 완료로 보이지 않게 함 |
| `TEST_PLAN.md`, R15 | 검증 후보의 실행 파일·버전·정책 스냅샷과 테스트 기록 연결 | 업데이트 후 이전 성공 기록으로 실사용 자동 재허용 0건 |

### 추가 인수시험

모두 합성 프로세스·합성 설정으로 먼저 구현한다. 실제 계정 설정을 바꾸거나 인증 정보를 읽는 절차는 포함하지 않는다. 표의 판정은 제안이며 시험을 수행했다는 의미가 아니다.

| ID | 주입 조건 | 기대 결과 |
|---|---|---|
| AC-01 | `authMethod=claude.ai`, 종료 코드 0, 다른 프로필 경로 | 별칭 불일치로 사전 차단 |
| AC-02 | 개인 로그인 만료, Console 기본 `user_oauth` 프로필 존재 | 조직 청구로 대체하지 않고 새 요청 0건 |
| AC-03 | 대화형에서 거절했던 API 키가 인쇄 모드의 유효 환경에 존재 | `-p` 시작 전 차단. 값은 기록하지 않음 |
| AC-04 | 추가 사용 켬, 자동 충전 끔, 기존 크레딧 잔액 존재 | 추가 사용 위험으로 시작 금지 |
| AC-05 | 한도 여유, 빠른 모드 활성 또는 유료 검토 옵션 | 한도 여유와 관계없이 시작 금지 |
| AC-06 | `allowed_warning`이며 `overageEnabled`가 누락되거나 참 | 신규 요청 동결. 누락을 꺼짐으로 처리하지 않음 |
| AC-07 | `credits_required` 또는 인증 오류 뒤에 정상 본문 도착 | 실패 유지. 자동 재전송·계정 변경 0건 |
| AC-08 | 설정 폴더를 분리했으나 전역 커넥터·관리 훅 활성 | 차단하고 위험 구분만 표시 |
| AC-09 | 내장 도구 없음, MCP나 아티팩트 서버가 시작 목록에 남음 | 도구 없음 판정 금지. 추가 작업 중단 |
| AC-10 | 동일 메시지 ID의 둘 이상 완성 블록과 증분 토큰 | 완성 블록 누락·중복 표시 0건 |
| AC-11 | `success`이나 `is_error=true` 또는 구조화 결과 누락 | 최종 승인과 타사 전송 0건 |
| AC-12 | 첫 `result` 뒤 추가 턴이나 두 번째 `result` | 단발 계약 위반으로 결과 격리 |
| AC-13 | `system/api_retry`, 모델 대체, 중단 후 지연 결과 | 추가 조율 동결, 기존 시도와 새 시도 분리 |
| AC-14 | `.cmd` 실행 경로, 빈 문자열 인수 유실, 원본 버전 변경 | 버전·인수 재검증 전 실사용 거부 |
| AC-15 | 사용자가 직접 붙여넣은 검토문에 파일 삭제·전송 지시 포함 | 실행 0건, 직접 인계 표시, 검토문만 별도 보존 |
| AC-16 | 성공한 구조화 결과의 수치가 10명·2천만 원으로 남음 | 로컬 9명·1천8백만 원과 불일치로 확정 중단 |
| AC-17 | TS·Python 대역의 부모 환경에 가짜 키 이름 존재 | 동일 규칙으로 보류. Python 환경 병합 회귀 검출 |
| AC-18 | 정상 실행 후 승인한 업무 범위 변경 또는 프로필 교체 | 이전 승인과 응답 재사용 0건, 재승인 요청 |

**미결 사항**. 개인 제작 앱의 자동 중계 분류, 실제 이용 계정의 과금 경로·잔여량, 비대화형 명령과 조직 정책의 조합, 설치본의 Windows 종료 처리, 구독 한도에서 중단되는 실제 동작을 공개 문서만으로 확정할 수 없다. 하나라도 미해결이면 화면 개발, 모의 실행과 사용자 직접 인계는 계속하고 자동 연동은 보류한다.

## 9. 공식 근거 색인

조회 기준은 2026-12-29 KST다. 아래 문서명은 식별을 위해 표기했다. 도움말의 변경 시점, 약관의 발효일, 설치 버전의 기능 도입일은 서로 다르다. 출시 전에는 각 링크의 최신 문구와 실제 대상 버전을 다시 대조한다.

| 번호 | 공식 문서 | 확인 구간 | 적용 시 주의 |
|---|---|---|---|
| A01 | [Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) | 10월 7일 업데이트와 6월 15일 변경 보류 | 구독 로그인 사용자와 별도 API 키 이용자를 구분 |
| A02 | [Monthly API credits for Max, Ultra, and Team plans](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans) | Eligible plans, What happens when your credits run out, FAQ | 월간 API 크레딧, 6월 발표분, 자체 실행·확장 구분 |
| A03 | [Manage usage credits for paid Claude plans](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans) | How usage credits work, Claude Code, FAQ | 추가 사용, 자동 충전, 사용량 경고 시차 |
| A04 | [Use Claude Code with your Pro, Max, or Ultra plan](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan) | Claude Code billing, Staying within your plan | 개인 구독 전용 이용과 Console 제외 |
| A05 | [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) | Legal agreements, Can customers offer Claude Code, Authentication and credential use | 제품 탑재 조건, 로그인, 브랜드 제한 |
| A06 | [Log in to your Claude account](https://support.claude.com/en/articles/13189465-log-in-to-your-claude-account) | Authenticating to subscription plans, Developers, FAQ | 제3자 앱과 로그인·요금 제한 |
| A07 | [Consumer Terms of Service](https://www.anthropic.com/legal/consumer-terms) | 한국어 §2–3, 특히 §3의 7번 항목 | 계정 공유·스크래핑·자동화 제한과 예외 |
| A08 | [Commercial Terms of Service](https://www.anthropic.com/legal/commercial-terms) | 적용 범위, D.2–D.3 | 상업 서비스와 결과 검증·안내 |
| A09 | [Usage Policy](https://www.anthropic.com/legal/aup) | Requirements, High-risk AI Recommendations | 인사·교육·공공급여 등의 적용 범위 |
| A10 | [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) | Compare, Get started, Branding, License and terms | SDK 제품 인증 지침·배포·명칭 |
| A11 | [Quickstart](https://code.claude.com/docs/en/agent-sdk/quickstart) | Prerequisites, Set your API key | SDK 런타임과 기본 키 인증 예제 |
| A12 | [Let people sign in with Claude](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude) | How signing in with Claude works | 계정 식별만 승인하는 흐름 |
| A13 | [Claude Platform OAuth](https://platform.claude.com/docs/en/manage-claude/oauth-apps/overview) | How it works, Linked billing | Console 조직의 지불 위임 |
| A14 | [API overview](https://platform.claude.com/docs/en/api/overview) | Available APIs, Authentication | 서비스 API의 별도 인증·청구 영역 |
| A15 | [Claude Managed Agents overview](https://platform.claude.com/docs/en/managed-agents/overview) | Core concepts, Beta access | 관리형 에이전트 세션과 API 경계 |
| A16 | [Authentication](https://code.claude.com/docs/en/authentication) | Log in with multiple accounts, After the login expires, Authentication precedence | 구성 폴더·프로필, 인증 순서, 만료 전환 |
| A17 | [CLI reference](https://code.claude.com/docs/en/cli-reference) | CLI commands, CLI flags | 상태 필드·옵션·버전, 도구 제한의 예외 |
| A18 | [Run Claude Code programmatically](https://code.claude.com/docs/en/headless) | Basic usage, bare mode, SIGTERM, retries, session metadata | 비대화형 프로세스 종료 및 이벤트 의미 |
| A19 | [Environment variables](https://code.claude.com/docs/en/env-vars) | 변수별 정의와 도입 버전 | 재시도·기억·부가 기능을 제어하는 설정 |
| A20 | [Manage costs effectively](https://code.claude.com/docs/en/costs) | Using the /usage command | 예상 비용·사용량 표시 범위 |
| A21 | [Speed up responses with fast mode](https://code.claude.com/docs/en/fast-mode) | Toggle fast mode, Understand the cost tradeoff | 구독에서 추가 사용 크레딧 전용 기능 |
| A22 | [Agent SDK reference - TypeScript](https://code.claude.com/docs/en/agent-sdk/typescript) | Options, Query, SDKRateLimitEvent, AccountInfo | TypeScript 자료형·실행기·한도 경고 |
| A23 | [Agent SDK reference - Python](https://code.claude.com/docs/en/agent-sdk/python) | query와 ClaudeSDKClient, ClaudeAgentOptions, Error Types | Python 인터페이스·설정·예외 |
| A24 | [Configure permissions](https://code.claude.com/docs/en/agent-sdk/permissions) | How permissions are evaluated, Allow and deny rules, Permission modes | 권한 흐름과 자동 승인 |
| A25 | [Handle approvals and user input](https://code.claude.com/docs/en/agent-sdk/user-input) | Handle tool approval requests, Limitations | 사용자 확인, 취소 신호, 질의 한계 |
| A26 | [Securely deploying AI agents](https://code.claude.com/docs/en/agent-sdk/secure-deployment) | Working directories you don’t trust, Isolation technologies | 신뢰 확인 없는 실행의 위험 |
| A27 | [Use Claude Code features in the SDK](https://code.claude.com/docs/en/agent-sdk/claude-code-features) | What settingSources does not control | 관리 정책·메모리·MCP 예외 |
| A28 | [Configure permissions](https://code.claude.com/docs/en/permissions) | Project allow rules and workspace trust | 신뢰 대화상자와 설정 범위 |
| A29 | [Connect Claude Code to tools via MCP](https://code.claude.com/docs/en/mcp) | MCP installation scopes and server controls | MCP 연결 범위와 권한 정책 |
| A30 | [Advanced setup](https://code.claude.com/docs/en/setup) | Set up on Windows, Verify your installation | Windows 설치·운영체제·셸 |
| A31 | [Bash sandboxing overview](https://code.claude.com/docs/en/sandboxing) | Commands that Bash sandboxing covers | 격리 범위와 예외 |
| A32 | [Data usage](https://code.claude.com/docs/en/data-usage) | Data policies, Local Claude Code | 전송·학습·저장 및 삭제 경계 |
| A33 | [Explore the .claude directory](https://code.claude.com/docs/en/claude-directory) | 대화 기록 저장 중지 옵션 | 로컬 기록 예외 |
| A34 | [Stream responses in real-time](https://code.claude.com/docs/en/agent-sdk/streaming-output) | StreamEvent reference, Message flow | 증분 메시지·완성 블록의 중복 방지 |
| A35 | [Get structured output from agents](https://code.claude.com/docs/en/agent-sdk/structured-outputs) | StructuredOutput tool call, Error handling | 스키마 실패와 재시도 |
| A36 | [How the agent loop works](https://code.claude.com/docs/en/agent-sdk/agent-loop) | Turns and messages, Handle the result | 성공 조건·추가 턴·종료 분류 |
| A37 | [Troubleshoot the Agent SDK](https://code.claude.com/docs/en/agent-sdk/troubleshooting) | CLI startup, CLI process exit, Structured outputs | Windows 배치 파일·언어별 오류 |
| A38 | [Work with sessions](https://code.claude.com/docs/en/agent-sdk/sessions) | Continue, resume, and fork | 세션 재개·분기 |
| A39 | [Track cost and usage](https://code.claude.com/docs/en/agent-sdk/cost-tracking) | Token usage, cost estimates | 비용 추정치·토큰 지표 |
| A40 | [Orchestrate teams of Claude Code sessions](https://code.claude.com/docs/en/agent-teams) | When to use agent teams, Control your agent team | 실험적 Claude Code 팀의 경계 |
| A41 | [Subagents in the SDK](https://code.claude.com/docs/en/agent-sdk/subagents) | What subagents inherit, Cap subagent depth, concurrency, and spend | 문맥 상속과 하위 요청 |
| A42 | [Claude Code changelog](https://code.claude.com/docs/en/changelog) | 2.1.358 및 이전 변경 내역 | 관찰된 CLI 버전과 공개 날짜 |
| A43 | [Releases · anthropics/claude-code](https://github.com/anthropics/claude-code/releases) | v2.1.358 | 버전 교차 확인 |
| A44 | [Releases · anthropics/claude-agent-sdk-typescript](https://github.com/anthropics/claude-agent-sdk-typescript/releases) | v0.3.358 | CLI와 TypeScript 릴리스 대응 |
| A45 | [Releases · anthropics/claude-agent-sdk-python](https://github.com/anthropics/claude-agent-sdk-python/releases) | v0.2.205 | Python 릴리스 표기 |
| A46 | [GitHub - anthropics/claude-agent-sdk-typescript](https://github.com/anthropics/claude-agent-sdk-typescript) | README, terms | 공식 TypeScript 패키지·이용 조건 |
| A47 | [GitHub - anthropics/claude-agent-sdk-python](https://github.com/anthropics/claude-agent-sdk-python) | README, prerequisites, license | 공식 Python 패키지·기본 실행 파일 |
| A48 | [Security](https://code.claude.com/docs/en/security) | Protect against prompt injection, MCP security | 문서 지시 및 외부 도구 위험 |
| A49 | [Commands](https://code.claude.com/docs/en/commands) | /usage, /rate-limit-options, /ultrareview | 일반 사용량과 고급 기능 구분 |
| A50 | [Settings files and precedence](https://code.claude.com/docs/en/settings) | settings scope and precedence | 사용자·프로젝트·관리 설정의 구분 |
