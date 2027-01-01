# C-2 · 07-1 개인 구독 자동 협업 기술 검토

**2027-01-01 공개 자료 검토 완료 · 실제 T07-A BLOCKED · 문의 미발송**

**추가 조사 결론 · `a198856`**　[공식 문서·담당자 공개 답변·공개 구현·사용자 제보](C2-Cases.md)를 나눠 대조했다. 단독 CLI 자동 실행과 두 프로그램 사이의 검토·수정·재검토 구조는 기술적으로 확인했다. 공개 사례로는 사무 자료 자동 전송 허가나 건별 무차감을 확정할 수 없다. [남은 판정 네 가지](C2-Decision.md#남은-판정-네-가지) 외에 같은 질문을 반복하지 않는다. 아래는 최초 검토 기록이다.

기준선 `5d294bb` · [계정 정책](../ACCOUNT_POLICY.md) · [한·영 문의문](C2-Inquiries.md) · [회신 판정표](C2-Decision.md)

**추가 기술 대조 · 2027-01-01**　[공개 규격과 현행 구현 비교](C2-Design.md)에서 Review Gate, 두 SDK, 원본 도구의 인증·한도·재시도와 08-1의 차이를 확인한다. 공개 기능과 담당자 답변의 적용 범위를 구분했다. 아래 다섯 경로의 자격 판정과 문의 상태는 유지한다.

## 1. 적용 범위와 결론

한 사람이 자신의 Windows 11 PC에서 개인 ChatGPT Pro와 Claude Pro로 예산 검산·문서 검토를 조율하는 경우를 검토했다. 다른 사용자에게 제공하거나 호스팅하지 않는다. 사용자가 한 번 승인한 작업에서 두 원본 도구가 독립적으로 답한 뒤 정해진 필드만 교환하고 수정·재검토한다. 월정액 포함량만 쓰며 보유 크레딧 소비, 추가 결제, 다른 계정·조직 부담은 각각 0이어야 한다.

**현재 이 조건을 모두 입증한 조합은 없다.** 우선 Codex CLI와 Claude Code CLI를 각각 확인한다. 두 원본 도구 모두 비대화형 실행을 지원하고 기존 대역 계약과 연결할 수 있다. 기존 Codex App Server와 Claude Agent SDK는 별도 검토 대상으로 유지한다. 어느 한 경로가 실패해도 다른 경로로 자동 전환하지 않는다.

아래는 2027-01-01에 검토한 공식 문서의 적용 범위다. 시행일·공지일이 명시된 자료에만 해당 날짜를 표시했다. 사용 허가의 만료일이나 설치 버전은 추정하지 않는다. [기준선 경로 정의](../src/qualification/routes.ts)의 2026-12-31 검토 버전은 비교용이다. 다음 후보를 정할 때와 약관·제품·버전·인증·비용 설정·목적·수신자가 바뀔 때 관련 자료를 다시 확인한다.

| 경로 | 공식 문서가 뒷받침하는 범위 | 기술적 집행과 미확인 사항 | 실제 검증 증거 |
|---|---|---|---|
| Codex CLI | 구독 인증과 비대화형 처리 지원. 일반 사무 앱의 자동 왕복은 미확인 | 기존 잔액 사용 금지, 동시 소진 시 거절, IDE와 분리된 단일 신원 고정 미입증 | BLOCKED · 단독 NOT_RUN |
| 기존 Codex App Server | 기존 로컬·오픈소스 앱의 인증 계속 사용은 조건부 허용. 상업·호스팅 용도는 금지 | 조회에서 추론까지 확대 가능한지, 한도 알림과 별도로 공급사가 초과 차감을 막는지 미확인 | BLOCKED · 단독 NOT_RUN |
| Claude Code CLI | 원본 도구 본인 로그인과 구독 기반 비대화형 사용 안내 | 사용 크레딧 비활성화 근거 있음. 개인 앱의 제3자 분류와 만료 후 조직 청구 차단 미입증 | BLOCKED · 단독 NOT_RUN |
| Claude Agent SDK | 구독 인증 시 구독량 적용 안내. 제3자 제품의 구독 로그인·한도 제공에는 제한 | SDK 버전과 실행 도구 조합, 본인용 앱의 적용 약관·사전 허가, 청구 경로 고정 미확인 | BLOCKED · 단독 NOT_RUN |
| Sign in with ChatGPT(SIWC) | 참여 앱에서 본인이 명시적으로 승인한 자동화는 조건부 허용 | 개인 앱별 차단 규칙 존재. 문서화된 토큰 관리·Responses API 방식이 현 기준과 충돌 | 정책 비교 전용 · 실행 제외 |

실제 계정·인증 저장소·설치 도구·정산 내역을 조사하지 않았다. 과거 합성 예산 시험에서 사용량 표시 변화가 없었다는 진술과 B의 대역 통과는 이번 자격 증거에 산입하지 않는다.

## 2. OpenAI 근거와 확인할 사항

문항 O1~O8은 [이번 문의문](C2-Inquiries.md)의 번호다. 과거 인용 번호와 시험 ID는 그대로 유지한다.

| 문항 | 공개 근거 | 이 프로젝트에서 확인할 사항 |
|---|---|---|
| O1·O2 | [비대화형 실행](https://learn.chatgpt.com/docs/non-interactive-mode)은 스크립트·구조화 출력·다른 도구로의 전달을 설명한다. [개인 약관](https://openai.com/policies/terms-of-use/)은 2026-01-01 시행본에서 프로그램에 의한 출력 추출과 경쟁 모델 개발을 제한하며 공유 전 평가와 필요한 인적 검토를 요구한다. | 공식 출력에서 일부 필드를 골라 일반 업무에 쓰고 다른 AI와 자동 교환하는 경우의 적용 범위. 업무마다 중간 검토가 필수인지 확인한다. |
| O3 | [App Server 인증](https://learn.chatgpt.com/docs/app-server#auth-endpoints)은 기존 인증 이용 범위와 상태 통지를 설명한다. | 기존 조회 전용 앱에 추론을 추가할 수 있는지 확인한다. 계정·한도 변경 통지는 도착 전 접수된 요청의 차감까지 막는다는 증거가 없다. |
| O4·O5 | [개인 크레딧 요율표](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business)에 따르면 Pro의 ChatGPT와 Codex가 포함량을 공유한다. 자동 충전을 꺼도 Codex는 기존 잔액을 쓸 수 있고 저장 지시문으로 사전 승인을 강제할 수 없다. [한도 도달 안내](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan)는 진행 중인 턴의 계속 처리 가능성을 설명한다. | CLI와 기존 App Server 각각에 기존분·추가 구매·자동 충전·후불을 금지하는 공식 집행 수단이 있는지 확인한다. 양수 잔액에서 시작해 다른 작업이 잔액을 먼저 소진하면 음수 잔액도 가능하다. 이 사례를 잔액 0에서 시작한 작업에 일반화하지 않는다. |
| O6 | [인증 경로](https://learn.chatgpt.com/docs/auth)는 CLI·IDE의 로그인 공유와 자동 갱신, 관리 환경의 로그인 방식·워크스페이스 제한 및 사용자 지정 공급자를 설명한다. | 개인 환경에서도 유효한 전송처와 본인 신원을 고정하고 갱신 실패 시 키·조직·게이트웨이로 넘어가지 않고 종료하는지 확인한다. |
| O7 | [개인 사용량 지원 범위](https://help.openai.com/en/articles/20001730-support-for-chatgpt-and-codex-usage-on-personal-plans)에 따르면 실패해도 사용량이 생길 수 있고 지원팀의 작업별 확인은 제한된다. [App Server](https://learn.chatgpt.com/docs/app-server)는 한도와 기간별 사용량 집계를 제공한다. | 영수증은 구매, 크레딧 이력은 사용, 일별 집계는 기간 활동을 보여 준다. 한 실행의 최종 사용·차감과 동시 활동을 구분하는 수단 및 반영 시점을 확인한다. |
| O8 | [SIWC 약관 §3.1](https://openai.com/policies/sign-in-with-chatgpt-terms/)은 2026-11-04 시행본에서 본인 통제 환경·연결 앱·명시적 동의 범위의 자동화를 다룬다. [참여 앱 관리](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites)는 개인 요금제의 앱별 한도를 100% 미만으로 두면 그 앱의 크레딧 사용을 막는다고 안내한다. | 100%에서도 별도 크레딧 허용이 필요하다. 앱 한도는 전용량을 예약하지 않는다. 이 통제를 기존 CLI·App Server에 적용할 근거는 미확인이다. |

[SIWC 개발 지침](https://developers.openai.com/siwc/quickstart)과 [SIWC용 App Server](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server)는 신원 로그인과 구독 사용 권한을 구분하고 OAuth 토큰 관리 및 Responses API를 설명한다. 기존 App Server 인증과 별도 경로다. 구독 공유·한도 분할·타인 요청 처리·범용 API 대행은 허용 범위에서 제외한다. O8에 긍정 회신이 와도 현행 직접 모델 API·인증 토큰 취급 금지를 유지한다.

## 3. Anthropic 근거와 확인할 사항

| 문항 | 공개 근거 | 이 프로젝트에서 확인할 사항 |
|---|---|---|
| A1·A2 | [비대화형 실행](https://code.claude.com/docs/en/headless)과 [2026-10-30 구독 안내](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)는 본인 구독 로그인으로 이용하는 `claude -p`와 Agent SDK의 구독 한도 적용을 설명한다. | 일반 사무 작업을 자동 조율하는 개인 앱에 CLI와 SDK 각각 어떤 이용 조건이 적용되는지 확인한다. 연결된 Console의 API 크레딧은 제외한다. |
| A2·A3·A8 | [인증·제품 제공 기준](https://code.claude.com/docs/en/legal-and-compliance)은 원본에서 본인이 로그인하는 경우와 앱이 타인의 구독 인증을 중계하는 경우를 구분한다. [Agent SDK 지침](https://code.claude.com/docs/en/agent-sdk/overview)과 [상업용 약관](https://www.anthropic.com/legal/commercial-terms)은 SDK 적용 계약과 제3자 제품의 사전 허가 범위를 확인할 근거다. | 본인 전용 비배포 프로그램의 분류와 별도 승인 필요 여부를 확인한다. 원본 인증 방식을 임의로 제거·변경하거나 로그인·토큰 처리를 대행하지 않는다. |
| A4 | [소비자 약관 §§3–4](https://www.anthropic.com/legal/consumer-terms)는 2025-10-08 시행본에서 API 키 외 자동 접근에 명시적 허용을 요구한다. 경쟁 서비스 개발 제한, 입력 처리 권한과 출력의 독립 확인도 규정한다. | 비학습 목적의 Codex 결과 수신과 Claude 의견 재전달에 최초 승인만으로 충분한지 확인한다. |
| A5·A6 | [사용 크레딧 관리](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans)는 사용 크레딧을 끄면 구독 포함량으로 제한한다고 안내한다. [제3자 도구 정책](https://support.claude.com/en/articles/13189465-log-in-to-your-claude-account)은 사용 크레딧을 켠 일부 외부 도구에 크레딧 차감 가능성을 둔다. | 사용 크레딧과 자동 재충전을 각각 꺼도 이 앱이 허용되는지 확인한다. 제3자 분류 시 크레딧 활성화나 별도 청구가 필수라면 해당 경로를 제외한다. |
| A6·A7 | [Pro 한도](https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan)는 여러 세션의 5시간·주간 한도 공유 및 진행 중 단계의 제한적 마무리를 설명한다. [인증 우선순위와 만료](https://code.claude.com/docs/en/authentication#after-the-login-expires)에 따르면 비대화형 실행은 존재하는 API 키를 우선할 수 있고 로그인 만료 후 저장된 다른 프로필로 조직에 청구될 수 있다. | 다른 세션의 소진, 진행 중 처리, 저장 프로필·클라우드·도우미·조직 전환까지 포함해 차단을 입증해야 한다. 전용 폴더만으로는 별도 Console 프로필까지 분리되지 않는다. |
| A8·A9 | [비대화형 격리](https://code.claude.com/docs/en/headless)의 `--bare`는 구독 로그인을 사용하지 않는다. [CLI 비용 한도](https://code.claude.com/docs/en/cli-reference)와 [SDK 비용 기록](https://code.claude.com/docs/en/agent-sdk/cost-tracking)은 추정값에 의존한다. [사용량 표시](https://code.claude.com/docs/en/costs)에는 조회 실패 시 과거 값이 보일 수 있다. | 구독을 유지하면서 원본을 변형하지 않는 격리, 실행별 공식 정산과 최신성 확인이 필요하다. 예상액 상한이나 `total_cost_usd`만으로 청구 차단·확정을 인정하지 않는다. |

## 4. 공유와 비용을 분리해 판정하는 이유

**공유**　사용자가 출력 권리를 갖더라도 자동 접근, 결과 추출, 상대사의 수신·처리·보관 범위는 각각 확인한다. 양방향 모두 미확인이다. 합성 예산의 인원·금액과 필요한 검토 근거 등 사전 허용된 필드만 제안한다. 원문 전체·개인정보·내부 지침·인증 자료·실행 권한은 제외한다. 추론용 교차 검토가 학습이나 경쟁 모델 개발에 해당한다고 단정하지 않는다.

**동시 소진**　잔량 조회 뒤 IDE가 마지막 포함량을 사용하고 그 직후 앱의 요청이 접수되는 순서를 가정한다. 이때와 진행 중인 턴·내부 추가 요청에서도 잔액이나 다른 결제원으로 전환되지 않아야 한다. 앱의 사후 중단과 실제 공급사의 사전 거절을 따로 판정한다. 실제 한도 소진이나 결제를 유발해 확인하지 않는다.

**다음 판단**　[회신 판정표](C2-Decision.md)에서 문서상 허용과 현장 집행·검증을 구분한다. 공식 문서의 명확한 개정 또는 범위가 일치하는 회신이 있으면 관련 항목만 갱신한다. 문의 발송, 계정 조회, 실행기 개발 및 실제 시험은 각각 별도 요청 범위다. 기존 [연구 절차](ResearchGate.md)와 [자료 색인](Sources.md)은 당시 기록으로 보존한다.

## 5. 경로별 적용 한계

- **Codex CLI와 기존 App Server**　[기존 로컬 앱의 인증 계속 사용](https://learn.chatgpt.com/docs/app-server#auth-endpoints)과 비대화형 처리 지원을 확인했다. 기존 조회에서 사무 추론으로 목적을 바꾸거나 한 경로의 한도 관측을 다른 경로의 차감 방지 증거로 쓰지 않는다. [고객지원의 별도 앱 등록 답변](https://community.openai.com/t/independent-native-oauth-public-client-registration-request-for-agent/1389585)은 SIWC 관련이다. 기존 CLI 자격을 앱이 직접 재사용하지 않는다.
- **Claude Code CLI와 Agent SDK**　[원본 프로그램에 본인이 로그인](https://code.claude.com/docs/en/legal-and-compliance)하는 경우와 [타인에게 구독 인증을 제공하는 SDK 제품](https://code.claude.com/docs/en/agent-sdk/overview)을 나눈다. [비대화형 인증 순서](https://code.claude.com/docs/en/authentication#authentication-precedence)에서 환경 API 키가 있으면 해당 키가 구독 로그인에 우선한다. 로그인 만료 전에도 발생할 수 있다. [제3자 도구 정책](https://support.claude.com/en/articles/13189465-log-in-to-your-claude-account)상 사용 크레딧이 필요하거나 차감될 수 있는 방식은 제외한다.
- **전달과 비용**　[공개 사례 1~6](C2-Cases.md)은 위험 조건과 검토 흐름을 설계하는 근거다. 공식 답변을 재인용한 글이나 당사자의 정산 이의 제기를 사업자의 개별 실행 허가·이중 청구 인정으로 해석하지 않는다.
