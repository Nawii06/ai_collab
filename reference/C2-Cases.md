# C-2 · 공개 사례 여섯 건과 무전송 개발 범위

2027-01-01 KST · 대조 기준 `a198856` · 07-1 조사 종료 · 후속 설계 미실행

**확정한 기술 범위**　원본 CLI로 비대화형 작업을 시작하고, 한쪽의 결과를 다른 쪽이 검토하며, 작성자가 수정한 뒤 검토자가 다시 확인하는 흐름을 만들 수 있다. 공개 구현에는 계획서와 일반 글의 예도 있다. AI-Collab은 합성 예산·공지·두 판본 비교에서 이 흐름을 대역으로 검증했다. [실제 자격](C2-Decision.md)은 네 경로 모두 BLOCKED다.

[공식 정책](C2-Policy.md) · [기술 대조 1~18](C2-Design.md) · [시험 기준](../TEST_PLAN.md) · [기존 결과](../PROGRESS.md)

## 1. 무엇을 근거로 인정했는가

| 근거 수준 | 직접 확인한 자료와 결론 | 적용 한계 |
|---|---|---|
| 공식 문서·약관 | [Codex 비대화형 실행](https://learn.chatgpt.com/docs/non-interactive-mode), [Claude Code 자동화](https://code.claude.com/docs/en/headless), [플랜 로그인과 SDK](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)에서 실행 방식과 구독 사용 조건을 확인했다. [OpenAI 약관](https://openai.com/policies/terms-of-use/)의 출력 추출·공유 조건과 [Anthropic 약관](https://www.anthropic.com/legal/consumer-terms)의 자동 접근 제한도 적용한다. | 해당 제품·목적·버전까지 일치하는 문구만 채택한다. 기술 지원과 자동 전달 허가를 별도 판정한다. |
| 공식 담당자의 공개 답변 | OpenAI 고객지원은 [9월 8일 사용량 표시](https://community.openai.com/t/how-to-get-insight-in-usage-within-a-task-session/1390412), [11월 2일 자동 충전과 보유분 사용](https://community.openai.com/t/buying-credits-did-not-restore-my-codex-access-or-work-capacity/1397808), [12월 3일 SIWC의 로컬 개인 프로젝트](https://community.openai.com/t/sign-in-with-chatgpt-are-free-closed-source-local-apps-eligible/1423994)를 구분했다. | 2026년 공개 답변의 해당 제품과 질문에만 적용한다. [OpenAI 엔지니어 답변](https://github.com/openai/codex/discussions/8338)은 코드 이용과 서비스 약관을 구분했다. 이 프로젝트에 대한 허가·회신으로 기록하지 않는다. |
| 공개 구현·작업 지침 | [OpenAI Review Gate](https://github.com/openai/codex-plugin-cc#enabling-review-gate)는 코드 검토에서 문제가 남으면 종료를 보류한다. [계획서 검토기](https://github.com/smart-byte/codex-plan-reviewer)는 변경된 Markdown만 재검토하며 기본 상한은 3회다. [일반 글 토론 지침](https://github.com/mryll/skills)은 양방향 역할 교대를, [원고 검토 지침](https://gist.github.com/pjb7687/cc4ce9d56ff97fc23036196dd823da3a)은 주요 의견에서 사용자 선택이 남는 경우를 보여 준다. | 구조를 확인했다. 예시를 설치·실행하지 않았다. 외부 훅·기본 횟수·인증 방식·자료 범위는 가져오지 않는다. 지침만으로 실제 성공이나 정산을 인정하지 않는다. |
| 사용자 제보·재인용 | 아래 여섯 사례는 오류 주입 조건의 출처다. [개인 도구 관련 Reddit 글](https://www.reddit.com/r/ClaudeAI/comments/1sc1620/anthropic_updated_terms_and_conditions_on_using/)에서 재인용한 담당자 발언은 원문을 직접 확인하지 못했다. | 저장소 소유사, 게시 위치, 댓글 수, 이슈 종료 여부로 발언 권한을 추정하지 않는다. 제보의 금액·원인·발생률이나 전언을 공식 결론에 넣지 않는다. |

## 2. 공개 사례와 기준선의 차이

표의 숫자는 이 문서의 사례 순서다. 기존 요구사항·시험 ID·결함 번호를 변경하지 않는다. 코드와 기존 시험은 정적으로 대조했다. 제보에 나온 계정 상태를 실제로 만들거나 실사용자를 재현하지 않았다.

| 사례와 출처 | 기존에 확인한 대역 동작 | 추가로 구별할 조건 |
|---|---|---|
| **1. 구독 잔여량과 구매 잔액 동시 감소** · [Codex #49863](https://github.com/openai/codex/issues/49863) · 2026-10-01 · Pro, exec 0.159.2. 같은 기간에 두 값이 줄었다는 제보다. 동시 실행이 원인인지, 같은 요청에 두 번 청구됐는지는 불명이다. | [정산 대조](../src/qualification/billing.ts)의 `reconcile`은 포함량과 별개로 실행에 귀속된 금지 항목 증가를 검출한다. [상쇄 차감](../tests/trial07.test.ts)과 [다른 세션 소진](../tests/compound07.test.ts)을 시험했다. | 계정의 두 수치가 함께 내려가는 다중 표본과 개별 실행 영수증을 분리한다. 귀속이 불명확해도 추가 진행은 차단한다. |
| **2. 자동 충전을 꺼도 보유분 사용** · 사례 3의 작성자는 자동 충전을 껐다고 밝혔다. [Windows CLI 제보 #41134](https://github.com/openai/codex/issues/41134)는 중단 지시의 한계를, [공식 요금표](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business)는 자동 구매와 보유분 사용의 차이를 보여 준다. | [실행 조건](../src/qualification/runtime.ts)에서 잔액 0, 자동 충전 꺼짐, 차감 차단을 각각 요구한다. [연구 자격](../src/qualification/research.ts)과 [회귀 시험](../tests/research07.test.ts)에서 공급사 차단 증거도 필요하다. | **기존 거절 규칙 유지.** 문구나 잔액 0만으로 허용하지 않는다. 양수에서 시작한 동시 소진의 음수 가능성을 최초 잔액 0에 일반화하지 않는다. |
| **3. 한도 복원 후 잔액 하락** · [Codex #68592](https://github.com/openai/codex/issues/68592) · 2026-12-16 · Pro, CLI 0.178.0. 사용률이 초기화된 뒤에도 잔액이 내려갔다는 제보다. | [App Server 합성 통지](../src/qualification/observation.ts)는 같은 스트림에서 사용률 역행·종료 시각 교체를 거절한다. [관측 시험](../tests/observation07.test.ts)과 [잔액 형식 검사](../src/qualification/observed-usage.ts)가 있다. CLI에는 같은 통지를 가정하지 않는다. | 전 기간 사용분의 지연 반영과 새 기간 차감을 구별한다. 한도 복원이 이전 위험·시도·승인 철회를 지우면 안 된다. |
| **4. 종료 뒤 사용량 지연 표시** · [Codex Plus 사용자 관찰](https://www.reddit.com/r/codex/comments/1w47pbo/i_tracked_10_of_codex_credits_one_task_showed_21/)에서는 여러 호출이 포함된 업무 종료 뒤에도 표시 잔액이 단계적으로 감소했다. 유휴 청구로 단정할 수 없다. | [단독 시도](../src/qualification/trial.ts)는 실행 전·종료 직후·최종 표본을 나눈다. [귀속·후발 차감 시험](../tests/decision07.test.ts)에서 귀속 불명 또는 미확정은 보류하고 귀속된 차감은 실패로 구분한다. | 기존 두 사후 시점을 넘긴 지연, 재시작 사이의 누락·중복, 확정 후 정정을 추가로 검증한다. 일정 시간 경과나 잔액 불변만으로 0원을 확정하지 않는다. |
| **5. 구독 로그인 중 API 인증 우선** · [Claude Code #114168](https://github.com/anthropics/claude-code/issues/114168) · 2026-12-05 · Windows Max. [공식 인증 우선순위](https://code.claude.com/docs/en/authentication#authentication-precedence)는 비대화형 실행에 키가 있으면 키를 쓴다고 명시한다. 제보 금액은 미검증이다. | [인증원·결제원·격리](../src/qualification/runtime.ts)와 [초기화·SDK 계정 사건](../src/qualification/observed-events.ts)을 검사한다. [복수 자격·대체 경로](../tests/compound07.test.ts)와 [출처 누락](../tests/observation07.test.ts)을 거절한다. | 로그인은 계속 정상인데 실행 단계에서 다른 결제원이 선택되는 모순을 같은 시도에 연결한다. 만료 후 다른 프로필로 전환하는 경우와 분리한다. |
| **6. 반복 검토의 효용 감소** · [사용자 토론](https://www.reddit.com/r/ClaudeCode/comments/1rh0kuo/anyone_else_using_claude_code_codex_together_way/)과 [공식 플러그인 주의사항](https://github.com/openai/codex-plugin-cc#enabling-review-gate). 반복에 따른 한도 소진 위험은 있으나 보편적인 최적 횟수는 확인되지 않았다. | [조율 엔진](../src/core/collaboration.ts)은 최초 병렬 2건, 수정·재검토 포함 4건 또는 6건을 상한으로 둔다. [지속 이견](../tests/collaboration.test.ts)·[복구](../tests/recovery.test.ts)를 검증했다. 검산까지 성공하면 조기 종료하고 동일 오답은 보류한다. | 판본과 허용 근거가 그대로인 반복과 실제 수정·새 근거를 구분한다. 앱 시도 수, 공급사 내부 요청 수, 사용량은 각각 기록한다. |

## 3. 대조 원칙

- **실행 허용**은 공식 근거와 실제 후보의 자격으로만 결정한다. 잔액이 있거나 불명인 경우 대역 실행기 생성도 거절한다. 양수·음수로 변하는 사례는 별도의 합성 이력으로만 읽는다.
- **위험 감지**는 비용 귀속보다 먼저 처리한다. 모순이 있으면 양쪽 후속 예약과 전달을 막는다. 계정 변화만 있으면 해당 시도에 대한 정산은 미확인으로 둔다. 실행에 귀속된 금지 차감이 확인되면 실패로 남긴다. 최초 중단과 후발 비용·정리 오류를 서로 덮어쓰지 않는다.
- **정산 확정**에는 실행별 독립 증거가 필요하다. [Claude SDK 추정액](https://code.claude.com/docs/en/agent-sdk/cost-tracking), [사용량 보고서](https://code.claude.com/docs/en/agent-sdk/typescript#sdkusagereport)의 기간 집계, 계정 잔액과 작업 성공 여부를 서로 대신 쓰지 않는다.

[후속 설계](C2-Design.md#19-공개-사례의-후속-설계)에서 한 번에 한 단위만 선택한다. [판정표](C2-Decision.md)의 경로별 미해결 조건에 새 근거가 있을 때만 해당 부분을 재검토한다.
