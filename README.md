# AI 협업실 | VS Code 개발 시작 안내

Windows 11에서 실행하는 AI 협업실의 개발용 소스와 단계별 작업 지시문입니다. 현재 진행 상태와 다음 입력문은 [진행 대장](PROGRESS.md)에 있습니다. 아래 01단계 입력문은 처음 개발을 시작할 때만 사용하세요.

## 04단계 모의 협업 실행하기

VS Code에서 프로젝트 폴더를 열고 터미널에서 `npm run dev`를 실행합니다. 이 작업 공간에는 의존성이 설치되어 있습니다. 새 Windows x64 작업 사본에서는 Node.js 24 LTS와 npm을 준비한 뒤 처음 한 번만 다음 명령으로 설치합니다. npm 패키지와 Electron 실행 파일을 받으려면 네트워크가 필요합니다.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
node node_modules/electron/install.js
npm run dev
```

1. 왼쪽 **업무요청**에서 합성 자료, 역할과 진행 방식을 선택하고 **모의 실행**을 누릅니다. 요청 문구는 로컬 기록용입니다. 두 모의 실행기는 선택한 합성 자료와 허용된 상대 요약만 사용합니다. 개인 정보나 비밀값을 입력하지 마세요.
2. **예산 A → 교차 검토**에서 가운데 **공동조율**을 보면 검토자가 취소자 1명을 지적하고 작성자가 9명, 18,000,000원으로 고칩니다. 오른쪽 위 **GPT**, 아래 **Claude**의 위치는 역할을 바꿔도 유지됩니다. 좁은 창에서는 네 탭으로 전환됩니다.
3. **새 작업 → 공지 A**로 변경 공지의 3월 19일이 제목과 본문에 반영되는지 확인하세요. **공지 B**에서는 어느 날짜를 적용할지 직접 선택합니다. **예산 A → 의견 조율 → 이견 지속**은 두 차례 조율과 모의 호출 6건 후 판단을 기다립니다. 결과 표시 변경은 추가 호출 없이 적용됩니다.
4. **프로젝트 A/B**를 바꿔 보세요. **기록**에서 선택한 프로젝트의 최근 20건을 검색할 수 있습니다. 실행 중 창을 닫고 다시 열면 자동 요청 없이 일시정지됩니다. 전달 대상과 내용을 확인하고 **재개**를 누르세요. 만료된 공유 승인은 다시 확인합니다.

개발 앱은 Windows 사용자별 `%APPDATA%\AI-Collab\room.sqlite`에 요청과 결과, 승인 및 조율 기록을 저장합니다. 검색 범위 밖의 기록도 DB에 남습니다. 실제 로그인, 모델 호출, 지급과 발송은 하지 않습니다. [자료 복구 절차](ISSUES.md)를 참고하세요.

코드 검사와 회귀 시험은 `npm run typecheck`, `npm test`, `npm run build`로 실행합니다. `npm run test:ui`는 메모리 DB로 [화면 시험](TEST_PLAN.md)을 진행합니다. `npm run test:recovery`는 고유 임시 폴더에서 시험용 Electron 프로세스만 두 번 강제 종료하고 SQLite 복구를 검증합니다.

## 1. 처음 한 번만 설정하기

1. ZIP을 일반 작업 폴더에 풉니다. VS Code에서 **파일 → 폴더 열기**로 `AGENTS.md`와 `prompts`가 함께 보이는 **AI-Collab** 폴더를 선택합니다. 상위 폴더나 기존 사업단 자료 폴더 전체를 열지 않습니다.
2. VS Code의 계정 메뉴에서 **Sign in to ChatGPT**로 본인 계정에 로그인합니다. 채팅에서 **Codex** 에이전트를 선택하고 모델 제공자가 **ChatGPT**인지 확인합니다. 메뉴가 없다면 [OpenAI 공식 Codex 확장](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt)을 설치하고 Codex 사이드바에서 로그인합니다. 조직 정책으로 차단된 경우에는 관리자 설정을 확인합니다.
3. 새 로컬 대화를 열고 아래 블록 전체를 붙여 넣습니다. 별도 API 키, Claude 로그인, GitHub 저장소는 첫 단계의 선행조건이 아닙니다.

### 처음 붙여 넣을 입력문

```text
현재 열린 AI-Collab 폴더에서 Windows용 AI 협업실 개발을 시작해 줘.
먼저 AGENTS.md와 PROGRESS.md를 읽고 prompts/01-environment.md의 지시를 실행해 줘.
계획 설명에 그치지 말고 기존 파일을 보존하면서 1단계 코드를 만들고 검증해 줘.
앱의 실제 AI 호출, 유료 API 설정, 외부 전송은 하지 마.
완료한 것과 확인하지 못한 것, 변경 파일, 테스트 결과, 다음 입력문을 한국어로 알려줘.
```

첫 단계의 기대 결과는 합성 자료로 실행되는 작은 콘솔 프로그램과 자동 시험입니다. 실행 시험에는 지원 중인 Node.js LTS와 npm이 필요하며, 01단계에서 설치 여부부터 점검합니다. 그래픽 창은 3단계부터 만듭니다.

개발 대화에 쓰는 Codex 자체는 구독 한도를 사용합니다. 아래의 ‘모의 실행’은 **개발 중인 앱**이 실제 모델에 요청을 보내지 않는다는 뜻입니다.

## 2. 단계별로 진행하기

각 파일 첫머리의 인용문 한 줄을 새 대화에 붙여 넣어도 됩니다. 아래 순서대로 진행하며, 실행 결과는 [진행 대장](PROGRESS.md)에 남깁니다.

| 단계 | 붙여 넣을 프롬프트 | 단계가 끝나면 확인할 것 |
|---|---|---|
| 01 | [환경 점검과 최소 실행](prompts/01-environment.md) | 코드 생성, 모의 작업 1건, 자동 시험 |
| 02 | [월정액 연결 검증](prompts/02-cli.md) | 양쪽 실행기, 오류 처리, 승인한 경우에만 실제 구독 시험 |
| 03 | [3열 4영역 화면 구현](prompts/03-ui.md) | 왼쪽 업무요청, 가운데 공동조율, 오른쪽 위 GPT·아래 Claude 확인 |
| 04 | [협업과 작업 기억](prompts/04-collaboration.md) | 역할 지정, 교차 검증, 합의 실패 처리, 재개 |
| 05 | [파일 및 도구 연결](prompts/05-tools.md) | 로컬 결과물, 허용 범위, 외부 연결 모의 시험 |
| 06 | [Windows 패키징](prompts/06-release.md) | 설치·재시작·복구 시험, 검증 수준에 맞는 배포 판정 |

[화면 배치 미리보기](docs/layout.html)를 내려받은 폴더에서 브라우저로 열면 03단계 구현 전에도 배치를 확인할 수 있습니다. 창을 좁히면 네 영역을 탭으로 전환할 수 있습니다. 앱 동작과 검수 기준은 [화면 설계](UI_DESIGN.md)에 있습니다.

**개발 대화와 앱의 실행 계정은 별개로 점검합니다.** VS Code에서 GPT가 응답해도 완성할 앱의 Codex CLI나 Claude Code가 설치·인증됐다는 증거는 되지 않습니다. 본인 구독과 추가 과금 차단을 확인할 수 없으면 실연동은 보류하고 모의 개발을 이어갑니다. [계정 기준](ACCOUNT_POLICY.md)을 먼저 확인하세요.

### Windows 전용 프로필과 실연동 전 진단

[전용 프로필 격리와 기존 Codex 설정 활용](docs/profile-isolation.md)에 Windows 저장 위치, 접근 권한, 지침 적용 범위와 복구 방법을 정리했습니다.

- `npm run check:live`는 준비 상태 안내만 표시합니다. 기본 앱과 `npm run demo`는 모의 전용입니다.
- `npm run check:profile`은 선택한 경우에만 개인 Codex의 모델·추론 강도와 허용된 지침을 읽어 GPT 모의 요청 2건에 적용합니다. Windows에서 Python 3.11 이상이 필요합니다. 기존 설정과 전용 프로필은 변경하지 않습니다. 실제 계정 조회와 모델 요청은 없습니다.
- `npm run test:isolation`은 Windows에서 서명과 버전을 확인한 두 CLI를 빈 임시 프로필로 실행합니다. 로그인이나 모델 요청 없이 비로그인 상태, 반복 조회, 상위 폴더 지침 차단과 임시 폴더 정리를 확인합니다. 시스템 드라이브에 임시 폴더를 만들 수 있어야 합니다.
- `npm run test:refresh`는 같은 격리 시험에 Claude의 첫 화면 갱신 검사를 추가합니다. 빈 프로필에서 입력을 0바이트로 닫고 기록 시각과 초기화 누락 차단을 확인합니다. 실제 계정과 모델은 사용하지 않습니다.
- 전용 로그인에 동의한 경우 프로젝트에서 `npm run build` 후 아래 두 명령을 한 번에 하나씩 실행합니다. 각각 공식 브라우저에서 구독 계정으로 로그인합니다. 인증 링크나 코드를 공유하지 마세요. 공식 CLI가 Windows 로컬 앱 데이터의 `AI-Collab-CLI` 아래 각 전용 폴더에서 로그인을 관리합니다. 개인 개발 프로필이나 그 인증 파일을 복사하지 마세요.

```powershell
powershell.exe -NoProfile -File scripts/isolation.ps1 login-codex
powershell.exe -NoProfile -File scripts/isolation.ps1 login-claude
```

로그인용 브라우저가 별도 데이터를 만들면 각 전용 폴더의 `login-browser`에 남을 수 있습니다. 로그인 전용 환경은 모델과 진단 명령에 전달하지 않습니다. 해당 브라우저에서는 로그인만 진행한 뒤 창을 닫아 주세요.

계정 조회에 동의한 경우에만 `npm run check:accounts`를 실행합니다. 상태 조회 중 두 서비스와 통신할 수 있습니다. 구독 로그인 방식을 확인하고 각 계정·작업 공간·플랜을 두 번 비교합니다. 화면에는 판정만 표시합니다. 앞선 실행과 비교할 식별자나 승인을 저장하지 않습니다. 이 명령으로 모델 호출이 허용되지는 않습니다. 한도·추가 결제 차단은 [사용량 화면](ISSUES.md)에서 따로 확인합니다.

구독 조건까지 조회하는 데 동의했다면 `npm run check:subscription`을 실행합니다. 두 전용 계정을 대조하고 Codex의 GPT-6.3 Astra와 Ultra 지원, 한도와 보유 크레딧을 확인합니다. Claude Code는 Pro 기본 모델인 Opus 5.6과 `medium`을 후보로 고정했습니다. 양쪽 자동 충전과 Claude 계정별 모델 선택·세션 한도·주간 한도·사용 크레딧은 직접 확인해야 합니다. [점검 절차](docs/profile-isolation.md)에 따라 확인이 빠지면 모의 실행을 유지합니다. 조회가 성공해도 실제 모델 요청은 시작되지 않습니다.

## 3. 대화를 바꿀 때

```text
AGENTS.md, PROGRESS.md, ISSUES.md, CHANGELOG.md를 읽고 실제 파일과 대조해 줘.
현재 단계의 프롬프트를 찾아 미완료 작업부터 이어서 진행해 줘.
이미 통과한 작업을 초기화하거나 계정 인증을 바꾸지 마.
실계정 검증이 보류돼 있다면 모의 시험과 실제 시험 결과를 계속 분리해 줘.
```

검토가 필요하면 Claude Code 공식 확장의 **Claude.ai subscription** 로그인 방식을 선택하고, 동일한 프로젝트에서 다음을 요청합니다. 개발용 Claude 검토는 선택 사항입니다.

```text
CLAUDE.md와 AGENTS.md를 읽고 현재 단계의 변경분을 독립 검토해 줘.
파일을 수정하지 말고 오류 위치, 재현 조건, 영향, 수정 권고, 누락 시험을 보고해 줘.
```

## 4. 개발 기준 문서 13종

| 용도 | 문서 |
|---|---|
| 개발자와 검토자 지침 | [AGENTS.md](AGENTS.md) · [CLAUDE.md](CLAUDE.md) |
| 목표와 요구사항 | [PROJECT.md](PROJECT.md) · [REQUIREMENTS.md](REQUIREMENTS.md) |
| 구조와 화면 | [ARCHITECTURE.md](ARCHITECTURE.md) · [UI_DESIGN.md](UI_DESIGN.md) |
| 인증과 권한 | [ACCOUNT_POLICY.md](ACCOUNT_POLICY.md) · [SECURITY.md](SECURITY.md) |
| 단계 및 시험 | [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) · [TEST_PLAN.md](TEST_PLAN.md) |
| 진행 기록 | [PROGRESS.md](PROGRESS.md) · [CHANGELOG.md](CHANGELOG.md) · [ISSUES.md](ISSUES.md) |

### 설정 확인용 공식 자료

[VS Code의 에이전트 및 요금 경로](https://code.visualstudio.com/docs/agents/run/agent-harnesses) · [OpenAI IDE 안내](https://developers.openai.com/codex/ide/) · [Claude Code 확장 안내](https://code.claude.com/docs/en/vs-code)

기준일은 2026년 12월 27일입니다. 앱 버전에 따라 메뉴명과 인증 방식이 달라질 수 있습니다.
