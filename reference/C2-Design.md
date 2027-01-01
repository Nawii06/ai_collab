# C-2 · 공식 기술 근거와 무전송 개발 설계

2027-01-01 KST · v1.2 07-1 · 최초 대조 기준 `5d294bb` · 정책 문서 `f74f5a9` · 무전송 1~3단위 기준선 `48810e5`
[정책 검토](C2-Policy.md) · [문의 초안](C2-Inquiries.md) · [회신 판정표](C2-Decision.md) · [진행 대장](../PROGRESS.md)

**현재 결정**　실제 T07-A는 양사 모두 BLOCKED다. 07-2의 합성 사건 해석과 거절 시험은 18항의 1~3단위까지 진행했다. 실제 자격은 두 원본 CLI의 단독 사용 조건을 우선 확인한다. 별도로 기존 App Server의 통지와 Agent SDK의 구조화 보고서를 대조한다. 선호 경로에 문제가 생겨도 다른 경로로 전환하지 않는다. SIWC는 비교 전용이다.

아래 1~18은 이번 검토 순서다. 기존 단계·요구사항·시험 번호를 유지한다. **공식 기능**, **허용된 이용 범위**, **이 앱이 강제할 수 있는 조건**, **해당 버전에서 검증한 증거**를 따로 본다. 저장소 `main`과 최신 문서는 변할 수 있다. 실제 대상 버전·배포물과의 일치, 시행일·만료일을 추정하지 않는다.

## 대조한 기준

| 층 | 현재 근거 | 이번 판정의 한계 |
|---|---|---|
| 지침 | [개발 계획](../DEVELOPMENT_PLAN.md), [요구사항](../REQUIREMENTS.md), [계정](../ACCOUNT_POLICY.md), [보안](../SECURITY.md), [07](../prompts/07-qualification.md)·[08](../prompts/08-autonomy.md) | 00~06의 잠금과 07-3·08-2의 별도 승인 유지. 07-1은 자료 검토만 수행 |
| 과거 T02-L | [실행 인수](../src/providers/isolation.ts), [Windows 격리](../src/providers/windows.ts), [예전 스트림 검사](../src/providers/stream.ts) | BUG-013~016의 거절·정리 경험을 참고한다. 12월 29일 20:13 초기 플러그인 목록에서 중단, 교환 0건. 20:29 비로그인 재현 기록도 정상 실연동을 입증하지 않는다 |
| B의 07-2 | [경로 정의](../src/qualification/routes.ts), [사건 계약](../src/qualification/protocol.ts), [연구 자격](../src/qualification/research.ts), [정산 귀속](../src/qualification/billing.ts) | Codex 두 경로 검토판 `0.180.0-alpha.5.1`, Claude Code `2.1.356`, Agent SDK `unverified`. 설치 버전과 공식 승인 증거는 비어 있다. 네 `memory/*` 계약은 합성 대역 전용 |
| 빌드와 검증 | [일반 빌드](../scripts/local-build.mjs), [연구 빌드](../scripts/research-build.mjs), [시험 계획](../TEST_PLAN.md) | 양쪽 모두 과거 실연동 실행부를 제외한다. B 기록 1,538/1,538, SQLite 강제 종료 81곳(일반 36·연구 45)은 당시 무전송 검증이다. 이번에 앱을 재시험하지 않았다 |

## OpenAI

### 1. Codex Plugin for Claude Code의 Review Gate

[OpenAI 플러그인](https://github.com/openai/codex-plugin-cc#enabling-review-gate)의 선택 기능이다. [훅 정의](https://github.com/openai/codex-plugin-cc/blob/main/plugins/codex/hooks/hooks.json)가 Claude의 `Stop`에서 검토를 요청한다. [검토 지침](https://github.com/openai/codex-plugin-cc/blob/main/plugins/codex/prompts/stop-review-gate.md)은 직전 턴의 직접 코드 변경을 대상으로 하며 상태 보고 등은 통과시킨다. 문제가 있으면 완료를 막아 Claude가 수정할 수 있고 다음 종료 시 다시 검토할 수 있다. 수정 완료와 재검토 성공을 자동 보증하지 않는다.

공식 안내는 장시간 반복과 사용량 소진을 경고하고 능동적 관찰을 권한다. 이 사례는 코드 검토 흐름의 참고 근거다. 임의 문서 전송 허가, 무제한 반복, 독립 검산, 양방향 수신 동의까지 입증하지 않는다. 앱에 플러그인이나 외부 훅을 설치하지 않고 13~14의 상태 전이만 참고한다.

### 2. TypeScript SDK와 Electron

[공식 SDK 설명](https://learn.chatgpt.com/docs/codex-sdk), [TypeScript README](https://github.com/openai/codex/blob/main/sdk/typescript/README.md), [클라이언트 구현](https://github.com/openai/codex/blob/main/sdk/typescript/src/codex.ts)을 대조했다. 검토한 `main`은 CLI의 App Server와 표준 입출력 JSON-RPC를 사용한다. `launcher`는 실행할 자식을 관찰할 수 있지만 세션 재사용, 인증·설정 확인을 위한 추가 시작과 조회도 가능하다. 기본 부모 환경 상속을 `env`로 제한할 수 있다. 저장 로그인과 명시적 `apiKey` 세션은 다르다.

[현재 의존성](../package.json)에 이 SDK가 없다. Electron 렌더러에는 원본 인수·환경·인증·세션 핸들을 주지 않는다. 일반 앱의 [IPC](../src/main/ipc.ts)는 그대로 잠근다. 향후 별도 후보에서만 SDK·원본 실행 파일·전송 규약·자식 전체·유효 설정을 함께 특정한다. SDK 이름으로 경로를 추가하거나 `exec`의 승인을 승계하지 않는다. 실행 방식이 달라지면 OA-17에 따라 재심사한다. 부모 환경 상속, 키 주입, 이전 스레드 재사용, 미승인 보조 실행이 있으면 거절한다.

### 3. 기존 App Server의 인증과 실행 경계

[공식 인증 범위와 프로토콜](https://learn.chatgpt.com/docs/app-server#auth-endpoints)은 기존 로컬 또는 오픈소스 앱의 인증 계속 사용을 안내한다. 상업·호스팅 서비스에는 허용하지 않는다. 기존 계정 조회 기능만 있던 개인 앱이 새로 추론을 붙여도 같은 범위인지 O3로 확인한다.

- **현행 과거 코드**　[계정 요청](../src/providers/account.ts)은 초기화, `account/read`의 갱신 비요청, `model/list`와 `account/rateLimits/read`를 사용한다. [단발 추론](../src/providers/process.ts)은 `exec --json`이었다. 두 경로의 신원·버전·결과를 서로 대신 쓰지 않는다.
- **설계상 구분**　App Server 후보는 초기화와 승인된 신원 확인 뒤 `thread/start`, `turn/start`, 해당 스레드·턴에 귀속된 사건, `turn/completed`의 실제 상태, 자식 종료를 구분해야 한다. `turn/interrupt` 응답만으로 중단 완료를 인정하지 않는다. 지연 결과·다른 턴·오류 후 성공·알 수 없는 사건은 거절한다. 이번에는 합성 순서만 설계한다.

### 4. 로그인 방식 제한

[0.180.0 변경 이력](https://learn.chatgpt.com/docs/changelog?date=2026-12-23)과 [병합 PR #68696](https://github.com/openai/codex/pull/68696)은 직접 기동한 `codex app-server`의 `--forced-login-method chatgpt`가 다른 방식의 저장 자격을 무시하도록 제한함을 설명한다. [인증 설정](https://learn.chatgpt.com/docs/auth#enforce-a-login-method-or-workspace)의 `forced_login_method`와 `forced_chatgpt_workspace_id`도 구분한다. 관리 제한과 충돌할 때 우회하지 않는다.

B 검토판의 지원 여부와 현재 설치 여부는 미확인이다. 과거 실행 인수에 이 옵션은 없고 [설정 경고 분류](../src/providers/codex-stderr.ts)만으로 효과를 인정할 수 없다. `exec`나 SDK에 그대로 전달할 수 있다고 추정하지 않는다. 같은 로그인 방식 안의 계정 교체, 대상 공급자·워크스페이스 변경, 만료 후 대체, 비용 정책은 별도 검사한다.

### 5. 한도와 사용량의 관측 범위

[App Server 명세](https://learn.chatgpt.com/docs/app-server)의 각 사건을 다음처럼 구별한다.

| 자료 | 확인 가능한 범위 | 설계상 처리 |
|---|---|---|
| `account/read` · `account/updated` | 계정 상태, 인증 방식·플랜 변경 통지 | 동일 방식의 다른 계정까지 식별된다고 보지 않는다. 변경·불일치·미확인 시 중단 |
| `account/rateLimits/read` · `account/rateLimits/updated` | 한도 스냅샷·변경 통지 | 최초 관측이 충분해도 동시 소진 가능. 누락·역행·만료·소진 시 후속 실행 금지 |
| `thread/tokenUsage/updated` · `account/usage/read` | 스레드 토큰과 계정 활동 요약·일별 집계 | 같은 작업의 최종 청구를 입증하지 못한다. 미확인을 0으로 기록하지 않는다 |

[기존 한도 검사](../src/providers/subscription.ts)와 [거절 시험](../tests/subscription.test.ts)은 조회 중 예상 밖 갱신을 거절한다. 이 규칙을 유지하고 스트림 관측은 별도 대역 계약으로 검사한다. 통지 지연·유실이나 사용량 조회 이전에 이미 접수된 요청의 과금은 공급사 사전 집행 근거가 필요하다.

### 6. 기존 크레딧과 SIWC

[개인 요금제 안내](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business)와 [한도 도달 설명](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan)에 따르면 Pro의 공유 포함량이 소진되면 자동 충전이 꺼져 있어도 보유분을 쓸 수 있다. 진행 중 턴과 동시 사용을 고려한다. 양수 잔액에서 시작한 작업의 잔액이 다른 작업 때문에 부족해지는 사례를 잔액 0에서 시작한 경우에 일반화하지 않는다. 현재 잔액 0, 자동 충전 끔, 프롬프트 지시만으로 미래 차감을 보장할 수 없다.

[SIWC 참여 앱](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites)의 개인 앱 한도를 100% 미만으로 설정하면 그 앱의 크레딧 사용이 막힌다. 100%일 때도 별도 허용이 필요하고 전용량이 예약되지는 않는다. 기존 두 경로에 이 통제가 적용되는지 O8은 미확인이다. [SIWC용 App Server](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server)의 토큰 처리·Responses API 방식은 현 기준에서 제외한다. 앱별 한도 기능만 가져오거나 CLI 인증을 전용하지 않는다.

## Anthropic

### 7. 개인 구독을 쓰는 원본 CLI와 Agent SDK

[구독별 과금 안내](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)는 2026-06-15 변경 보류와 10월 7일 보충에서 구독으로 로그인한 `claude -p`와 SDK에 구독 한도가 적용된다고 설명한다. 일부 플랜의 API 크레딧과 Console 키 사용은 별도 조건이며 이 프로젝트에서는 금지한다. [사용 크레딧 설정](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans)의 사용 허용과 자동 재충전은 각각 차단해야 한다. [한도 도달 시 동작](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan)도 적용 버전·마무리 작업·주간 한도까지 대조한다.

원본 CLI 단독과 SDK가 시작하는 원본 도구를 분리한다. [기존 인증 상태 분류](../src/providers/readiness.ts)가 개인 구독을 인식해도 SDK 조합의 허용이나 실제 청구 주체는 입증되지 않는다. 개인 로컬 조율 앱의 분류는 12의 별도 조건이다.

### 8. AccountInfo와 SDKUsageReport의 자료 한계

[TypeScript 명세](https://code.claude.com/docs/en/agent-sdk/typescript)와 [비용 추적](https://code.claude.com/docs/en/agent-sdk/cost-tracking)을 다음과 같이 대조한다. 앱 실행이나 계정 조회 없이 공개 자료로 확인한 형식이다.

| 신호 | 확인한 의미 | 무전송 설계 |
|---|---|---|
| `accountInfo()` → `AccountInfo` | `subscriptionType`, `apiKeySource` 등은 선택 필드다. 초기화 메시지와 자료형이 다르다 | 허용된 구독 분류·인증 출처만 비식별 대조한다. 필드 누락을 키 없음으로 인정하지 않는다. 이름·이메일·조직 원문을 남기지 않는다 |
| `SDKUsageReport` | v0.3.273부터 내보내는 실험 형식. `/usage` 결과를 담은 assistant의 `usage_report`에서 관측한다 | 일반 답변마다 온다고 가정하지 않는다. 무비용 사전 조회도 가정하지 않는다. 보고서와 업무 답변을 분리한다 |
| `rate_limits.limits` | `rate_limits=null`은 사용량을 가져오지 못한 경우다. `limits=null`은 보고할 행이 없음, 빈 배열은 서버가 측정 항목을 반환하지 않음이다 | `kind`와 `scope`로 세션·주간·모델별 구간을 구분한다. 필수 구간 누락, 비정상 백분율, 오래된 관측은 충분 판정 불가 |
| `rate_limits.extra_usage` | 선택 필드이고 `null`이 가능하다. `is_enabled=false`는 그 시점에 결제에 쓸 수 없는 상태다. `used_credits`는 청구 기간 사용액이며 금액 단위는 통화의 최소 단위다. `monthly_limit=null`은 개인 설정 상한이 없을 수 있다 | 토글 영구 차단, 잔액 0 또는 이번 시도의 확정액으로 해석하지 않는다. 월 한도·사용액·통화·결측 여부를 구별한다 |
| `rate_limit_event` | v2.1.295 이상 `allowed_warning`에서 `overageEnabled`가 보고될 수 있다. v2.1.181 이상 `credits_required`는 포함량 소진 후 진행 불가 신호다 | 경고·거절·미등록 사건을 각각 기록하고 중단한다. 경고가 없다는 이유로 허용하지 않는다. 이후 정상 문구가 와도 번복하지 않는다 |

[과거 스트림 검사](../src/providers/stream.ts)는 일부 크레딧 위험을 거절한다. SDK 보고서 전체의 신뢰성·버전·실행 귀속 검증은 별도 과제다. `session.total_cost_usd` 등 비용 추정과 기간 집계를 [B의 사전·직후·최종 정산 검사](../src/qualification/billing.ts)에 확정액으로 넣지 않는다.

### 9. 안전 모드와 도구 차단

[설정 진단](https://code.claude.com/docs/en/debug-your-config)과 [CLI 명세](https://code.claude.com/docs/en/cli-reference)에 따르면 `--safe-mode`에서도 인증·모델·권한·내장 도구가 유지된다. 관리 설정과 v2.1.326 이후 강제 활성화 플러그인의 훅도 남을 수 있다. `--tools ""`는 내장 도구를 비우며 `--allowedTools`는 확인 없이 실행할 도구에 관한 설정이다. `--strict-mcp-config`에서도 내장 `claude-artifacts` 예외를 확인해야 한다.

기존 T02-L에는 안전 모드·빈 도구 목록·권한 거절·엄격한 MCP 설정이 이미 있다. 새로 필요한 증거는 Windows에서의 빈 인수 보존, 강제 훅·서버·플러그인·백그라운드 자식까지 포함한 실제 비활성 상태다. 단순 목록, 비활성 확인, 호출 시도, 실행 결과를 따로 진단한다. 등록만 보이고 실행 가능성을 모르면 시작·계속을 거절한다. 목록을 도구 실행 성공으로 기록하지 않는다. 관리 정책을 변경하거나 BUG-014·016 검사를 완화하지 않는다.

### 10. 두 설정 위치와 신원 격리

[환경 변수 명세](https://code.claude.com/docs/en/env-vars)에서 `CLAUDE_CONFIG_DIR`는 Claude Code 설정·세션·로그인을 분리하고 `ANTHROPIC_CONFIG_DIR`는 Anthropic 프로필 위치를 지정한다. [로그인 만료](https://code.claude.com/docs/en/authentication#after-the-login-expires) 뒤 저장된 다른 프로필로 조직 청구가 발생할 수 있다.

[과거 Windows 환경](../src/providers/windows.ts)은 부모 값을 일괄 복사하지 않고 앞의 경로를 지정했다. 뒤의 경로는 명시하지 않았다. 실제 혼입 여부는 미확인이다. 다음 대역은 전용 경로 쌍·기본 위치 회귀·동일 위치 별칭·부모 상속·저장된 Console과 조직 프로필·키 도우미·외부 클라우드·게이트웨이를 각각 분류한다. 두 경로를 다 설정해도 관리 설정·시스템 자격 저장소까지 분리된다고 추정할 수 없다. 형식이 맞아도 유효 자격 출처를 하나로 증명하지 못하면 시작을 거부한다. 실제 폴더나 인증 자료는 열지 않는다.

### 11. 내부 재시도와 늦은 사건

[재시도 설명](https://code.claude.com/docs/en/headless#handle-api-retries)과 [환경 설정](https://code.claude.com/docs/en/env-vars)에 따르면 일반적인 재시도 한도 기본값은 10이며 감시 기능 `CLAUDE_CODE_RETRY_WATCHDOG`는 429·529에서 한도를 넘어 재시도할 수 있다. v2.1.246 이후 `apiKeyHelper`의 401·403 거절에는 처음 두 번이 통지되지 않는 예외가 있다. 이 경로 자체를 제외하고 해당 예외를 개인 구독 전체로 확대 해석하지 않는다.

기존 환경의 `CLAUDE_CODE_MAX_RETRIES=0`과 [하위 유형 분류](../src/providers/claude-subtype.ts)를 유지한다. 공개 형식의 `type=system`, `subtype=api_retry`와 [대역의 평탄한 사건명](../src/qualification/protocol.ts) `system/api_retry`를 구별해 시험한다. 감시는 사전 재송신 차단과 별도로 판정한다. 최초 위험을 고정하고 양쪽 중단, 후속 전달·재시도 금지, 자식 종료 확인과 정리 오류를 독립 기록한다. 내부 송신 횟수를 알 수 없으면 미확인으로 남긴다.

### 12. 제3자 앱과 대체 청구

[소비자 약관](https://www.anthropic.com/legal/consumer-terms), [인증·자격 사용](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use), [SDK 적용 약관](https://code.claude.com/docs/en/agent-sdk/overview#license-and-terms), [제3자 도구 로그인 안내](https://support.claude.com/en/articles/13189465-log-in-to-your-claude-account)를 함께 적용한다. 자동 접근의 명시적 허용 범위, 원본 인증과 제3자의 로그인 제공을 구별한다. SDK에는 상업 약관 안내와 사전 허가 없는 제3자 제품의 로그인·구독 한도 제공 제한이 있다. 제3자 도구는 사용 크레딧이 필요할 수 있다.

본인 전용 비배포 앱이 원본을 제어하는 경우의 분류와 타사 간 양방향 결과 전달 범위는 미확인이다. 사용자 토큰 수집·중계, 조직 부담, 연결 청구, 유료 모드, Console 키·타 클라우드 대체는 제외한다. 크레딧 사용을 켜야 실행되는 후보는 탈락한다. 로그인 화면 제한이나 구매 명령 숨김만으로 만료 후 전환까지 막았다고 보지 않는다.

## 협업 엔진과 다음 개발 범위

### 13. Review Gate와 08-1의 차이

| 비교점 | 공식 Review Gate | 현재 08-1 및 유지할 조건 |
|---|---|---|
| 시작과 역할 | Claude 한 턴이 끝날 때 Codex가 검토 | [역할·계획](../src/core/collaboration.ts)에서 자동 배정 또는 직접 지정. 작성자와 검토자를 분리하고 최초 두 답을 독립 병렬로 생성 |
| 자료와 흐름 | 직전 코드 변경을 기준으로 통과 또는 완료 보류 | 검토자가 제시한 수치·근거를 작성자가 반영하고 검토자가 수정안을 재검토한다. 역방향도 별도 승인. 병렬 전용 모드에는 교환 없음 |
| 종료 기준 | 검토 대상이 없어도 통과 가능. 반복 비용 주의 | 실제 병렬 구간, 검토 반영, 재검토, 원자료 검산을 분리한다. 같은 오답, 미완료, 시간 초과, 근거 없는 합의를 거부한다 |
| 실행 통제 | 플러그인과 훅에 의존 | [세션 조율](../src/main/session.ts)과 [메모리 응답](../src/providers/room-mock.ts)이 담당한다. 훅 실행, 자동 재호출, 상대 원문 전달을 추가하지 않는다 |

### 14. 권장 구조와 중단 조건

**로컬 조율자가 두 경로를 따로 제어하고, 승인한 결과 필드만 재구성해 전달한다.** 공급사끼리 직접 연결하거나 서로의 도구를 실행시키지 않는다. 아래는 기존 08-1을 토대로 한 향후 구조다. 실제 후보는 아직 없다.

1. 최초 업무 지시에서 자료 판본, 목적, 역할, 둘의 독립 입력, 각 방향의 수신자·허용 필드·기한, 시도 상한을 확인한다. [단독 승인](../src/qualification/routes.ts)의 `personal-local-budget-A/one-attempt/no-reshare`는 한 번의 단독 검산용이다. 후속 실행과 재전달 권한은 별도 계약으로 심사한다. 모의 기본 승인을 복사하지 않는다.
2. 양쪽 자격을 다시 확인하고 독립 작업 두 건을 예약한다. 실행 표식·실제 구간 중첩과 결과 정확성을 따로 측정한다. 어느 쪽도 처음에 상대 답을 받지 않는다.
3. 검토자 → 작성자에게 승인된 지적과 근거만, 작성자 → 검토자에게 승인된 수정안만 전달한다. 발신 실행·판본·응답 참조·변경 전후 값·근거가 맞아야 한다. 각 전달 직전에 양쪽 자격과 해당 방향의 잔여 기한을 확인한다. 원문·경로·역할 지시·도구 요청·인증 정보는 전달하지 않는다.
4. 재검토가 실제 변경점을 확인했을 때 로컬 검증기가 원자료에서 독립적으로 계산한다. 응답, 종료, 검산, 정산을 각기 판정한다. [기존 시험](../tests/autonomy08.test.ts)의 논리 시도 상한은 병렬만 2건, 검토 한 회 4건, 두 회 최대 6건이다. 이를 내부 모델 요청 수나 비용 상한으로 사용하지 않는다.
5. 정상 승인 범위에서는 사용자 중계·추가 클릭 0회가 목표다. 근거 부족·권한 밖·형식 오류면 미확인으로 멈춘다. 공통 위험은 양쪽을 즉시 중단하고 다른 프로젝트에도 적용한다. 최초 위험과 정리 실패를 분리한다. [원장](../src/storage/ledger.ts)과 [SQLite](../src/storage/sqlite.ts)에서 중단·미확정 기록을 대조하고 재시작 때 자동 재전송하지 않는다. 사후 차감 불명은 성공으로 확정하지 않는다.

최우선 검토 조합은 기존 단발 대역을 활용할 수 있는 **Codex CLI와 Claude Code CLI**다. App Server는 이벤트·중단 관측, Agent SDK는 구조화 정보의 장점이 있으나 각각 O3 및 A2·A3의 추가 조건이 있다. 어떤 조합이든 비용 집행 근거가 없다면 실제 후보로 선택하지 않는다. 전달마다 인적 검토가 필수라면 해당 조합은 무중계 목표를 충족하지 못한다.

### 15. 범용 사무 업무 확장

[현재 업무 유형](../src/core/room.ts)은 합성 예산 두 종류와 공지·불명확 사례로 한정된다. [방향별 필드](../src/core/collaboration.ts)는 인원·금액·취소 근거 또는 적용 문서·기한·변경 근거를 정해진 순서로 요구한다. [화면](../src/renderer/Panels.tsx)도 이 범위를 표시한다. [사본 승인](../src/main/tools.ts)은 예산 전용이며 [작업 공간](../src/tools/workspace.ts)은 합성 원본을 구성한다.

[프로젝트 목표](../PROJECT.md)에 따라 첫 확장 업무를 **합성 문서 두 판본 비교**로 정했다. 18항의 4번째 단위로, [08-1 별도 요청](../prompts/08-autonomy.md)에서만 개발한다. 기존 예산·공지의 실제 시험과 독립적으로 진행한다.

- 입력은 두 판본과 기준일, 허용된 조항 ID로 한정한다. 예시로 초안 제4항의 기한이 12일, 확정본 제4항이 19일이면 변경 필드와 양쪽 근거 위치를 묶는다. 상대에게 전체 원문을 보내지 않는다.
- 작성자는 변경표, 검토자는 독립 차이 목록을 만든다. 누락 지적을 받은 작성자가 행을 보완하고 검토자가 해당 행을 다시 확인한다. 로컬 검증기는 승인한 두 판본에서 실제 위치·전후 값·누락·중복을 계산한다. 의미 판단이나 충돌하는 기준일은 미결로 둔다.
- 업무별 입력·전달·출력 형식, 최소 허용 필드, 검증기 버전, 복원 규칙을 함께 추가한다. 낡은 자료의 자동 재승인, 자료 속 지시 실행, 미승인 사본 생성을 차단한다. 기존 예산·공지 회귀와 별개로 판본 바꿔치기, 양쪽 동일 누락, 기한 만료, 재시작을 시험한다.
- 왼쪽 업무요청·중앙 공동조율·오른쪽 위 ChatGPT와 아래 Claude를 유지한다. [기존 표시](../src/renderer/app.tsx)의 로컬 저장 범위와 상대 전달 범위를 구분하고, 사본 저장은 파일별 승인 후에만 허용한다. 새 업무의 모의 통과를 실자료 반입·외부 공유 허가로 확대하지 않는다.

### 16. 재사용·수정·신규 구분

| 구분 | 적용할 부분 | 보호할 경계 |
|---|---|---|
| 재사용 | 역할·병렬·수정·재검토, [양쪽 정책 검사](../src/providers/pair-policy.ts), 독립 검산, 예약·중단·복구, 3열 4영역 GUI, 방향별 승인 | 기본 `mock`, 만료·철회·동결, 실제 실행기 생성 전 거절, 일반·연구 빌드 분리 유지 |
| 수정 후보 | 대역의 사건 이름·수신 순서·비식별 위험 분류, 사용량 결측 표시, 경로별 갱신 정책, 업무별 고정 필드와 복원 검증 | 기존 엄격한 조회·인수·저장 검사는 유지한다. 실제 형식을 기존 메모리 계약에 직접 주입하지 않는다 |
| 새로 설계 | 공개 형식을 닮은 합성 자료 해석기, 출처·버전·실행 귀속 대조, 두 인증 위치·재시도·동시 소진 장애 주입, 범용 문서 검증기 | 기존 대역의 발행 원본·인스턴스 결속과 별도로 관측만 한다. 합성 사건에 승인 발급·성공 확정 권한을 주지 않는다 |
| 후속 별도 승인 | 실제 후보 한 경로씩 별도 연구 어댑터, 공식 집행·정산 증거, 두 방향의 교환·철회 | C-2의 실제 적격 판단, D의 공급사별 단독 시험, E의 실제 양방향 인수를 순차 판정한다. 일반 빌드는 계속 잠근다 |

### 17. 공개 근거와 남은 질의

[OpenAI 개인 약관](https://openai.com/policies/terms-of-use/)의 자동 추출 제한과 공유 전 평가 조건, [공식 비대화형 기능](https://learn.chatgpt.com/docs/non-interactive-mode)의 지원 범위를 함께 검토한다. Anthropic은 7·12의 본인 로그인, 사용량 귀속, 제품 제공 제한을 나눠 적용한다. 두 회사의 문서에서 한쪽 전달 허용만 확인해도 반대 방향과 수신 후 자동 재전달은 미확인으로 남는다.

| 구분 | 자료에서 확인한 내용 | 판정 범위 |
|---|---|---|
| OpenAI 담당자 공개 답변 | [2026-09-08 사용량 답변](https://community.openai.com/t/how-to-get-insight-in-usage-within-a-task-session/1390412)은 메시지별 원장 한계를, [2026-12-03 개인 프로젝트 답변](https://community.openai.com/t/subject-eligibility-for-sign-in-with-chatgpt-plan-usage-in-a-personal-android-app/1422874)은 로컬 개인 프로젝트의 SIWC 가능성을 설명한다 | `OpenAI_Support` 답변의 대상 기능에만 적용한다. 이 프로젝트의 CLI 승인이나 개별 정산 확약은 미확인 |
| 일반 사용자 제안 | [OpenAI 이슈 #28382](https://github.com/openai/codex/issues/28382)는 크레딧 사용 차단 기능 요청이다 | 기능 출시·미출시의 확정 근거로 쓰지 않는다 |
| Anthropic 관련 공개 질의 | [CLI #56250](https://github.com/anthropics/claude-code/issues/56250), [CLI #115817](https://github.com/anthropics/claude-code/issues/115817), [SDK #512](https://github.com/anthropics/claude-agent-sdk-typescript/issues/512)는 본인 전용 실행과 제3자 앱 범위의 질문이다 | 검토한 공개 자료에서는 이 구성까지 판정한 담당자 답변을 확인하지 못했다. 사용자 해석·자동 종료·저장소 소속을 정책 승인으로 쓰지 않는다 |

**남은 질의 묶음**　기존 [한·영 질문](C2-Inquiries.md)을 유지한다. [개발 계획](../DEVELOPMENT_PLAN.md)의 순서대로 개인 자동 제어 가능 여부, 비용 차단, 양방향 전달을 판단한다. 공식 문서가 정확히 답한 항목은 중복 질의하지 않는다. 이번에 발송하거나 회신으로 등록한 건은 없다.

1. **구독 전용 집행과 정산**　O4·O5·O7·O8, A5·A6·A9. 기존 잔액이 있거나 다른 세션이 먼저 소진해도 진행 중 턴·내부 재시도·추가 구매·후불까지 차단하는 수단과 개별 실행의 확정 시각·금액 대조 수단을 묻는다.
2. **허용 범위와 전달**　O1~O3, A1~A4. 본인 전용 비배포 앱의 원본 자동 제어와 SDK 사용, 기존 조회에서 추론으로 확대, 최초 승인 후 양방향 전달·보관·재검토를 각각 묻는다.
3. **신원과 격리**　O6, A7·A8. 방식 제한과 별도로 같은 신원 고정, 만료 시 무조건 종료, 대체 인증·청구·강제 훅·부가 실행 차단을 확인한다. 문헌상 가능해도 현장 증거는 별도 확인한다.

### 18. 실제 승인 없이 가능한 다음 순서

아래 순번은 설계 당시의 개발 순서다. 기존 결함 등급과 시험 ID를 바꾸지 않는다. **1~3은 무전송 구현·검증 완료**다. [진행 대장](../PROGRESS.md)에 따라 인수 보완 후 1,930건과 별도 강제 종료 106곳을 통과하고 독립 검토를 종료했다. 구현·시험 `cf0c650`과 문서 `48810e5`를 GitHub에 확정했다. **4는 별도 요청으로 08-1 로컬 대역에 구현**했다. 4의 결과는 이 기준선의 실적에 포함하지 않는다.

| 순서 | 무전송 개발 단위 | 완료 판단과 기존 시험 연결 |
|---|---|---|
| 1 | 네 경로별 합성 사건을 분리하고 버전·자료 출처·시도·세대·인스턴스에 결속한다. 조회와 스트림을 분리하고 결측·미등록·교차 재사용을 주입한다 | OA-01~04·07~12·17, AC-01~03·06~07·10~14. 정상 자료는 해당 대역에서만 해석, 결측은 미확인, 위험 뒤 늦은 성공 채택 0건. [사건 계약 시험](../tests/protocol07.test.ts)과 [발행 권한 시험](../tests/issuer07.test.ts) 유지 |
| 2 | 두 설정 위치, 강제 훅, 한도 동시 소진, 잔액 신설, 숨은 재시도, 만료 후 유료 전환과 마지막 확인 중 철회를 조합한다 | OA-05~06·10·13~19, AC-02~09·13~14·17~18, D01·D03. 사전 거절 시 대역 생성·송신 0건, 실행 중 양쪽 중단·추가 전달 0건. 공급사 접근은 모든 사례 0건 |
| 3 | 응답·종료·검산·사후 정산, SQLite 확정·재시작 동결과 [연구 대역 회귀](../tests/research07.test.ts)를 대조한다. B에서 이관한 연구 산출물의 소스 최신성 표시도 별도로 검증한다 | T07-A 대역, OA-20, AC-15~16, 공통 D01~D15 중 영향 범위. 사전 수치 재사용·집계만 있는 경우 성공 불가. 재시작 자동 송신 0건. 일반 빌드에서 연구·실행 경로 접근 불가 |
| 4 | 별도 지시가 있으면 08-1에서 합성 문서 비교를 확장한다. 방향별 최소 필드와 검산·복원 검증을 함께 설계한다 | 기존 T04·T05·T08의 해당 모의 조건만 적용한다. 최초 지시 후 중계·추가 클릭 0회, 권한 밖 작업 및 근거 없는 합의 0건 |

#### 첫 구현 단위의 인수 예시

합성 입력은 테스트가 직접 만든 메모리 객체로 한정한다. 필수 입력은 경로·형식 판본·가상 연결 세대·가상 시도와 사건이다. 판정 결과는 경로, 검사 단계, 근거 충족 여부와 위험 분류만 남긴다. 아래 각 행에서 정상 대조군도 함께 구성한다.

| 기존 대역 형식 | 합성 입력 | 반드시 구분할 판정 |
|---|---|---|
| `memory/exec-json/1` | 최초 응답과 정상 종료, 동일 본문 뒤 실패, App Server 통지 혼입 | 최종 후보·종료 실패·타 경로 사건을 구분한다. 계정 조회 자료가 없어도 된다고 추론하지 않는다 |
| `memory/server-notice/1` | 같은 `account/rateLimits/updated`를 조회와 실행 중 각각 주입한다. 그 뒤 신원 변경, 이전 연결의 성공 통지를 주입한다 | 조회 시 예기치 않은 사건, 관측 중 한도 갱신, 신원 상실, 이전 세대 무효를 구분한다. 계정 단위 관측에 개별 시도 정산 권한을 주지 않는다 |
| `memory/print-stream/1` | 정상 초기화·답변·종료와 대조해 `system`의 `api_retry` 뒤 정상 본문, 한도 거절과 비정상 종료를 주입한다 | 최초 위험·종료·후발 본문을 분리하고 추가 실행과 성공 확정을 차단한다 |
| `memory/sdk-message/1` | 완전한 합성 계정·사용량 자료와 대조해 인증 출처 결측, `null`, 빈 목록, 크레딧 사용 불가와 기간 사용액 공존, 다른 실행의 보고서를 주입한다 | 관측 가능·미확인·귀속 불일치를 분리한다. 유효한 관측도 신규 승인이나 실행별 정산 통과로 승격하지 않는다 |

기존 `07-2/2026-12-31.1`의 실제 자격 필드와 유효기간을 자동 갱신하지 않는다. 공급사 접근은 모든 대역에서 0건이어야 한다. 실제 T07-A는 경로별로 별도 판정한다. 신규 공식 근거가 들어오면 [회신 판정표](C2-Decision.md)에서 관련 행만 재검토한다. C-1 설치 검증, 07-3, 08-2, 실제 어댑터 구현은 이 계획으로 개시하지 않는다.
