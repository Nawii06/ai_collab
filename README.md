# AI 협업실 | VS Code 개발 시작 안내

**이 폴더를 VS Code에서 열고 아래 첫 입력문을 Codex에 붙여 넣으면 1단계부터 개발을 시작할 수 있습니다.** 이 자료는 Windows 11 개인용 프로그램을 만들기 위한 기준서와 작업 지시문입니다. 프로그램 소스, 설치 파일, 실제 계정 정보는 포함하지 않습니다.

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
