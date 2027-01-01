# C-2 · 개인 구독 자동 협업에 관한 공급사별 문의 초안

**기준일 2027-01-01 · 미발송 · 회신 없음 · 개인정보 제외**

[기술 검토](C2-Policy.md) · [회신 판정표](C2-Decision.md)

**사용 범위 · `a198856`**　O1~O8과 A1~A9의 양쪽 원문은 추적용으로 유지한다. [네 가지 잔여 판정](C2-Decision.md#남은-판정-네-가지)에서 적용 경로와 미해결 부분만 골라 원래 번호를 붙인다. CLI 자동 실행 지원 여부, 충전과 차감의 차이 등 확인 완료된 세부 질문은 생략한다. 이미 받은 공개 답변을 이 프로젝트에 대한 직접 회신으로 세지 않는다. 문의 발송은 별도 승인 사항이다.

한국어와 영어는 같은 질문이다. 공급사별로 한 언어만 선택한다. 회신은 문항 번호와 실행 경로를 기준으로 구분한다. 계정 식별자, 인증 자료, 결제 내역, 원시 로그, 실제 업무 자료는 포함하지 않는다.

## OpenAI · 한국어

**제목 — 개인 ChatGPT Pro 구독의 Codex 자동 실행, 결과 공유 및 크레딧 차단 조건 문의**

안녕하세요, OpenAI 지원팀.

제가 직접 개발해 혼자 사용하는 Windows 로컬 앱의 허용 범위를 확인하고 싶습니다. 제 개인 ChatGPT Pro 구독과 공식 Codex 도구를 사용합니다. 타인 요청 처리, 서비스 판매, 계정 공유, 모델 학습은 하지 않습니다. 앱이 인증 토큰을 읽거나 모델 API를 직접 호출하지 않는 구성을 검토하고 있습니다.

사용자가 작업마다 최초 지시와 함께 수신자, 공개 필드, 목적, 기한과 시도 횟수를 승인합니다. 앱은 합성 예산 검산이나 공지문 검토 같은 일반 사무 작업을 진행합니다. 정상적인 검토와 수정 과정에서는 사람이 결과를 옮기거나 매번 다시 승인하지 않습니다. 월정액 포함량 밖의 지출과 보유 크레딧 차감은 모두 허용하지 않습니다.

아래 각 번호에 대해 Codex CLI와 기존 Codex App Server를 구분해 답변 부탁드립니다. 적용 약관이나 공식 문서, 대상 버전, 필요한 설정과 예외를 알려 주세요. 지원되지 않거나 보장할 수 없는 사항도 명시해 주시면 감사하겠습니다.

**O1. 개인 자동 실행** — 본인이 공식 도구에서 ChatGPT로 로그인한 뒤 로컬 앱이 `codex exec`를 비대화형으로 실행하고 구조화된 출력을 후속 작업에 사용하는 것이 허용되나요? 일반 사무 업무도 포함되나요? 개인 이용약관의 자동·프로그램 방식 출력 추출 제한이 이 경우에 어떻게 적용되나요?

**O2. 양방향 결과 전달** — 검증한 수치와 짧은 검토 의견만 Codex에서 Anthropic Claude로 자동 전달하고, Claude의 의견을 Codex에 입력해 수정과 재검토를 받아도 되나요? 추론에만 사용하는 두 방향에 대해 최초의 작업별 승인과 로컬 검증으로 충분한지, 전달마다 사람의 확인이 필요한지 알려 주세요. 수신 서비스의 데이터 보관 및 학습 설정에도 조건이 있나요?

**O3. 기존 App Server** — 기존 로컬 앱이 Codex App Server의 공식 관리형 로그인으로 계정 상태만 확인해 왔다면, 같은 경로로 추론과 결과 처리를 추가해도 되나요? 기존 연동으로 인정되는 조건과 신규 등록 또는 별도 Sign in with ChatGPT 연동이 필요한 경계를 알려 주세요.

**O4. 월정액 외 차감 차단** — 잔액이 있어도 포함량 소진 시 요청을 서버에서 거절하고 기존 크레딧 차감, 추가 구매, 자동 충전, 유료 기능과 다른 청구 경로를 모두 막는 설정이 있나요? 각 경로에서 이 설정의 적용 여부를 요청 전에 확인할 공식 수단이 있나요?

**O5. 동시 소진** — 앱이 잔여량을 확인한 직후 다른 ChatGPT 또는 IDE 세션에서 포함량을 소진하거나, 처리 도중 한도에 도달하면 어떻게 되나요? 진행 중인 처리와 내부 재시도도 별도 차감 없이 중단되거나 포함량 안에서만 완료된다는 보장이 있나요?

**O6. 인증 만료** — 로그인 만료, 갱신 실패, 계정 또는 워크스페이스 변경 시 해당 작업을 종료하도록 고정할 수 있나요? 공유된 IDE 로그인, 저장된 다른 계정, API 키, 조직 청구 또는 사용자 지정 공급자로 전환하지 않음을 토큰 열람 없이 확인할 수 있나요?

**O7. 사후 정산** — 다른 세션과 구분해 한 실행의 포함량 사용, 기존 크레딧 차감, 구매·자동 충전 및 별도 청구 여부를 확인할 공식 이력이나 비식별 요청 참조가 있나요? 반영 지연과 확정 시점, 개별 실행으로 구분할 수 없는 항목도 알려 주세요.

**O8. Sign in with ChatGPT 비교** — 참여 앱의 크레딧 사용 동의를 끄거나 앱 한도를 100% 미만으로 설정할 때의 보호가 일반 Codex CLI 또는 기존 App Server에도 적용되나요? 앱이 OAuth 토큰을 직접 관리하거나 Responses API를 호출하지 않고도 이 보호를 적용받는 공식 방식이 있나요? 정책 비교를 위한 질문입니다.

감사합니다.

## OpenAI · English

**Subject — Personal ChatGPT Pro use with Codex automation, output sharing and credit controls**

Hello OpenAI Support,

I am assessing a Windows desktop app I develop and run locally for my own use with my personal ChatGPT Pro subscription and official Codex tools. I do not serve other users, sell access, share accounts or train models. I am evaluating a design in which the app neither reads authentication tokens nor calls a model API directly.

At the start of each task, I authorize the recipients, fields, purpose, expiry and maximum number of attempts. Tasks include checking a synthetic budget and reviewing draft notices. Routine review and revision proceed without manual relay or repeated approval. I require zero charges beyond my subscription and zero deductions from existing credits.

Please answer by question ID, distinguishing the Codex CLI from the existing Codex App Server integration. Please identify the applicable terms or official documentation, versions, required settings and exceptions, including any guarantees you cannot provide.

**O1. Personal automation** — After I sign in with ChatGPT through the official tool, may my local app run `codex exec` non-interactively and process structured output for subsequent steps? Does this cover general office tasks? How does the restriction on automated or programmatic extraction of output in the individual Terms of Use apply here?

**O2. Two-way output sharing** — May the app automatically send only validated figures and brief review comments from Codex to Anthropic Claude, then submit Claude’s comments to Codex for revision and re-review? For each direction of this inference-only workflow, is initial task-specific consent plus local validation sufficient, or is human review required before each transfer? Do the recipient’s data retention or training settings matter?

**O3. Existing App Server** — If an existing local app has used Codex App Server with officially managed sign-in solely to check account status, may it add inference and output processing through that same connection? What qualifies as an existing integration, and when is new registration or a separate Sign in with ChatGPT integration required?

**O4. Enforcing included usage only** — Is there a server-side control that rejects requests when the included allowance runs out, even with a positive credit balance, and blocks existing credit use, purchases, auto-recharge, paid features and alternative billing? Can the app verify that this control applies to each route before submitting a request?

**O5. Concurrent exhaustion** — What happens if another ChatGPT or IDE session exhausts the allowance immediately after my app checks it, or a limit is reached mid-run? Are in-flight work and internal retries guaranteed to stop or complete within the included allowance without any separate deductions?

**O6. Authentication expiry** — Can a task be required to stop on login expiry, refresh failure, or an account or workspace change? Without inspecting tokens, can I confirm that it cannot switch to a shared IDE login, another saved account, an API key, organization billing or a custom provider?

**O7. Reconciliation** — Is there an official usage record or non-identifying request reference that distinguishes one run from concurrent sessions and shows included usage, existing credit deductions, purchases, auto-recharge and other charges? Please specify posting delays, when records become final and any items that cannot be attributed to an individual run.

**O8. Sign in with ChatGPT comparison** — Do the protections provided by disabling app credit use or setting a participating app’s usage limit below 100% also apply to the regular Codex CLI or existing App Server? Is there an official way to obtain those protections without the app handling OAuth tokens or calling the Responses API directly? This question is for policy comparison only.

Thank you.

## Anthropic · 한국어

**제목 — Claude Pro 개인용 자동화의 허용 범위, 제3자 도구 분류 및 차감 차단 문의**

안녕하세요, Anthropic 지원팀.

제가 직접 개발해 혼자 사용하는 Windows 로컬 앱에서 제 개인 Claude Pro 구독을 사용할 수 있는지 확인하고 싶습니다. 공식 원본 Claude Code 도구에서 본인이 직접 로그인합니다. 앱은 로그인 화면을 자체 제공하거나 인증 자료를 수집·저장·중계하지 않습니다. 타인 요청 처리, 서비스 판매, 계정 공유, 모델 학습, 직접 모델 API 호출과 API 키 사용은 하지 않습니다.

사용자가 작업마다 최초 지시와 함께 수신자, 공개 필드, 목적, 기한과 시도 횟수를 승인합니다. 앱은 합성 예산 검산이나 공지문 검토 같은 일반 사무 작업을 진행합니다. 정상적인 검토와 수정 과정에서는 사람이 결과를 옮기거나 매번 다시 승인하지 않습니다. 월정액 포함량 밖의 지출과 보유 크레딧 차감은 모두 허용하지 않습니다.

아래 각 번호에 대해 Claude Code CLI와 Claude Agent SDK를 구분해 답변 부탁드립니다. 적용 약관이나 공식 문서, 대상 버전, 필요한 설정과 예외를 알려 주세요. 지원되지 않거나 보장할 수 없는 사항도 명시해 주시면 감사하겠습니다.

**A1. Claude Code CLI** — 본인 구독으로 로그인한 원본 Claude Code를 로컬 앱이 `claude -p`로 실행하고 구조화된 결과를 자동 처리해도 되나요? 일반 사무 업무에서의 이러한 실행이 소비자 약관상 명시적으로 허용된 자동 접근에 해당하나요?

**A2. Claude Agent SDK** — 같은 사용자와 기기에서 공식 Agent SDK가 원본 Claude Code의 본인 구독 로그인을 이용해 이 작업을 수행하는 것이 허용되나요? 허용되는 SDK와 CLI 버전 조합, 구독 한도 적용 요건, 사전 승인·상업용 약관 동의·별도 API 인증이 필요한 경우를 알려 주세요.

**A3. 제3자 도구 분류** — 개발자와 유일한 사용자가 동일하고 본인이 원본 도구에서 직접 로그인하는 경우, 각 방식은 개인의 일반 사용과 제3자 앱을 통한 요청 중 어느 쪽으로 분류되나요? 제3자 도구에 대한 사용 크레딧 조건 및 사용자 대리 요청 제한이 적용되는 기준을 알려 주세요.

**A4. 양방향 결과 전달** — 검증한 수치와 짧은 검토 의견만 Claude에서 OpenAI Codex로 자동 전달하고, Codex의 의견을 Claude에 입력해 수정과 재검토를 받아도 되나요? 추론에만 사용하는 두 방향에 대해 최초의 작업별 승인과 로컬 검증으로 충분한지, 전달마다 사람의 확인이 필요한지 알려 주세요. 수신 서비스의 데이터 보관 및 학습 설정에도 조건이 있나요?

**A5. 크레딧 및 추가 청구** — 사용 크레딧과 자동 재충전을 모두 끄고 별도 결제 경로를 허용하지 않아도 두 방식으로 앱을 사용할 수 있나요? 잔액이 남아 있어도 서버가 포함량 밖의 요청을 거절하나요? 제3자 도구 분류, 유료 모드, 구매·자동 재충전, Console 또는 조직 청구에 대한 예외와 이 차단 상태를 요청 전에 확인할 공식 수단을 알려 주세요.

**A6. 동시 소진** — 다른 Claude 웹·데스크톱·CLI 세션이 잔여량 확인 직후 5시간 또는 주간 한도를 소진하거나, 처리 도중 한도에 도달하면 어떻게 되나요? 마무리 처리, 백그라운드 작업과 내부 재시도까지 크레딧 차감이나 별도 청구 없이 종료된다는 보장이 있나요?

**A7. 인증 만료** — Claude Pro 로그인 만료, 갱신 실패, 계정 또는 조직 변경 시 해당 작업을 중단시킬 수 있나요? 키, 인증 도우미, 저장된 Console·다른 조직의 로그인, 클라우드 또는 게이트웨이 인증으로 자동 전환하지 않음을 토큰 열람 없이 확인할 수 있나요?

**A8. 원본 도구 격리** — 원본 바이너리와 본인 구독 로그인을 유지하면서 시작 전부터 훅, MCP 서버, 플러그인, 하위 에이전트, 도구 및 추가 지침의 자동 활성화를 차단하는 공식 조합이 있나요? 구독 로그인을 사용하지 않는 `--bare` 모드 외에 지원되는 설정과 중단 시 자식 작업의 종료 확인 방법을 알려 주세요.

**A9. 사후 정산** — 다른 세션과 구분해 한 실행의 포함량 사용, 기존 사용 크레딧 차감, 구매·자동 재충전 및 Console·조직 청구 여부를 확인할 공식 이력이나 비식별 요청 참조가 있나요? 반영 지연과 확정 시점, 개별 실행으로 구분할 수 없는 항목도 알려 주세요.

감사합니다.

## Anthropic · English

**Subject — Personal Claude Pro automation, third-party tool classification and credit controls**

Hello Anthropic Support,

I am assessing whether I may use my personal Claude Pro subscription with a Windows desktop app I develop and run locally for my own use. I sign in personally through the unmodified official Claude Code binary. My app does not offer its own login or collect, store or relay credentials. I do not serve other users, sell access, share accounts, train models, call model APIs directly or use API keys.

At the start of each task, I authorize the recipients, fields, purpose, expiry and maximum number of attempts. Tasks include checking a synthetic budget and reviewing draft notices. Routine review and revision proceed without manual relay or repeated approval. I require zero charges beyond my subscription and zero deductions from existing credits.

Please answer by question ID, distinguishing Claude Code CLI from the Claude Agent SDK. Please identify the applicable terms or official documentation, versions, required settings and exceptions, including any guarantees you cannot provide.

**A1. Claude Code CLI** — May my local app invoke the unmodified Claude Code binary with `claude -p` under my own subscription login and process structured results automatically? Does this use for general office tasks qualify as expressly permitted automated access under the Consumer Terms?

**A2. Claude Agent SDK** — On the same device and for the same user, may the official Agent SDK perform these tasks using my own subscription login through the unmodified Claude Code binary? Please specify supported SDK and CLI version combinations, conditions for using subscription limits and when prior approval, acceptance of the Commercial Terms or separate API authentication is required.

**A3. Third-party classification** — If the developer is the sole user and signs in directly through the unmodified tool, is each route considered ordinary individual use or a request through a third-party app? How do you determine whether third-party usage credit rules or restrictions on routing requests on behalf of users apply?

**A4. Two-way output sharing** — May the app automatically send only validated figures and brief review comments from Claude to OpenAI Codex, then submit Codex’s comments to Claude for revision and re-review? For each direction of this inference-only workflow, is initial task-specific consent plus local validation sufficient, or is human review required before each transfer? Do the recipient’s data retention or training settings matter?

**A5. Credits and additional billing** — May I use each route with both usage credits and auto-reload disabled and no other payment route authorized? Does the server reject requests beyond included usage even when a credit balance remains? Please specify any exceptions for third-party tools, paid modes, purchases, auto-reload, Console or organization billing, and how to verify this protection officially before a request.

**A6. Concurrent exhaustion** — What happens if another Claude web, desktop or CLI session exhausts a five-hour or weekly limit immediately after my app checks it, or a limit is reached mid-run? Are wrap-up work, background tasks and internal retries guaranteed to end without credit deductions or additional charges?

**A7. Authentication expiry** — Can a task be required to stop on Claude Pro login expiry, refresh failure, or an account or organization change? Without inspecting tokens, can I confirm that it cannot switch automatically to a key, credential helper, saved Console or other organization login, cloud provider or gateway credentials?

**A8. Isolation of the unmodified tool** — Is there a supported configuration that retains the original binary and personal subscription login while preventing automatic activation of hooks, MCP servers, plugins, subagents, tools and additional instructions from startup? Please identify supported alternatives to `--bare`, which does not use subscription login, and how to confirm that child tasks terminate on cancellation.

**A9. Reconciliation** — Is there an official usage record or non-identifying request reference that distinguishes one run from concurrent sessions and shows included usage, existing usage credit deductions, purchases, auto-reload and any Console or organization charges? Please specify posting delays, when records become final and any items that cannot be attributed to an individual run.

Thank you.
