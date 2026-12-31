# Windows 전용 프로필 격리

**개발용 Codex는 평소 설정과 지침을 유지한다.** 협업실은 두 공식 CLI에 각자 전용 홈을 지정한다. 개인 프로필을 공유하거나 인증 파일을 복사하지 않는다. 개발 도구의 로그인과 협업실의 구독 인증은 별도로 확인한다.

## 저장 위치와 수명

전용 폴더의 기준 위치는 Windows 로컬 앱 데이터 아래 `AI-Collab-CLI`다. 아래 경로는 이 폴더를 기준으로 한다.

| 구분 | 위치 | 사용 범위와 수명 |
|---|---|---|
| Codex | `codex\.codex` | `CODEX_HOME`으로 지정한다. 공식 CLI가 전용 로그인을 유지한다. |
| Claude Code | `claude\.claude` | `CLAUDE_CONFIG_DIR`로 지정한다. 공식 CLI가 전용 로그인을 유지한다. |
| Claude 플러그인 | 실행별 임시 작업 폴더의 `claude-plugin-root` | 해당 실행에서만 사용한다. 파일이나 하위 폴더가 생기면 결과 채택을 중단한다. |
| 첫 T02-L 기록 | `archive-T02-L-20261228\plugins` | 사용자 동의로 옮긴 원본 한 건이다. CLI의 홈이나 플러그인 경로로 사용하지 않는다. |
| 로그인 브라우저 | 각 제공자 폴더의 `login-browser`와 그 아래 `temp` | 로그인할 때만 앱 데이터와 임시 경로로 지정한다. 브라우저 종료 후에도 세션 자료가 남을 수 있다. |
| 진단 작업 공간 | 전용 폴더 밖의 시스템 드라이브에 매번 생성 | 사용자 자료와 분리한다. 실행을 마치면 해당 실행에서 만든 임시 자료만 회수한다. |

[Windows 도우미](../scripts/isolation.ps1)는 기존 전용 폴더의 소유자가 현재 사용자인지 검사한다. 현재 사용자·SYSTEM·로컬 관리자 그룹 외에 접근을 허용한 항목이나 경로 연결이 있으면 중단한다. 임시 작업 공간은 생성 시점부터 현재 사용자와 SYSTEM만 허용하며 상위 폴더의 접근 권한을 상속하지 않는다.

## BUG-012 격리와 복구

2026-12-28 02:23:21 KST에 `claude\.claude\plugins\store`에 생긴 파일 한 개의 이름은 [Claude Code 내장 AGENTS.md 플러그인](https://code.claude.com/docs/en/memory#agentsmd)과 일치했다. 파일 본문은 열지 않았다. 이 시각과 이름만으로 플러그인이 지침을 읽었는지, 도구를 실행했는지, 당시 중단 신호를 냈는지는 알 수 없다.

- 설치본 2.1.356의 빈 홈에서 `plugin list --json`으로 안전 모드 기본값, [세션 설정](https://code.claude.com/docs/en/settings-reference#enabledplugins) 적용, 기본값 복귀를 비교했다. 내장 6개 중 `agents-md`, `plugin-authoring`, `verbs`만 해당 세션에서 끈다. `privacy`, `flag-gate`, `flag`는 유지한다. 자동 지침 차단과 도구·위임 금지도 유지한다. 이 조회만으로는 기존 파일 생성이 재현되지 않았다.
- [공식 환경 변수](https://code.claude.com/docs/en/env-vars) 중 `CLAUDE_CODE_PLUGIN_CACHE_DIR`로 플러그인 경로를 임시 작업 공간에 지정하고 `CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL=1`로 자동 등록을 막는다. 로그인용 브라우저 자료와 분리한다. 버전 검사와 로그인 도우미에도 같은 경로 검사를 적용한다.
- `CLAUDE_CODE_PLUGIN_DIR_WATCH=0`으로 파일 변경 시 모드 재로딩을 끈다. 이 옵션으로 최초 로딩을 막을 수는 없다. [내장 모드](https://code.claude.com/docs/en/plugins/mods/overview#mods-built-into-claude-code)는 안전 모드에서도 동작할 수 있다. 보호 기능 세 가지는 유지한다.
- T02-L에서 Claude 모델 프로세스를 강제로 중단하면 종료 확인 후 전용 홈의 차단 항목 검사 결과와 임시 플러그인 폴더 상태만 표시한다. 폴더가 없음·비어 있음·항목 있음·확인 불가 중 하나로 구분한다. 단일 시점의 확인으로 실제 플러그인 실행 여부나 중단 원인을 단정하지 않는다.
- 전용 홈에 `plugins`가 있으면 빈 폴더라도 상태 조회를 차단한다. 정상 응답이 와도 검사 시점에 전용 홈에 차단 경로가 생겼거나 임시 플러그인 경로가 링크이거나 비어 있지 않으면 결과를 폐기한다. 실행 중 생겼다가 검사 전에 사라진 파일까지 검출하는 방식은 아니다.
- 빈 홈의 내장 기능 목록은 진단에만 사용한다. 모델 응답의 초기 도구·MCP·플러그인·에이전트·스킬 목록에 항목이 하나라도 있으면 여전히 중단한다. 보호용 내장 기능도 예외로 허용하지 않는다. 화면에는 제공자와 분류만 표시한다.

### BUG-016 · 초기 플러그인 목록과 도구 사용 보고

20:13 시험에서는 첫 갱신 직후 초기화의 플러그인 배열에 항목이 있었다. 당시의 고정 진단은 여기까지다. 이름·경로·활성 표시·원문을 보관하지 않아 그 항목을 지금 식별할 수 없다. 다음 세 관측을 따로 판단한다.

| 관측 | 알 수 있는 내용 | 판단의 한계 |
|---|---|---|
| `plugin list --json` | 해당 조회에서의 식별자와 활성 표시. 빈 홈 설치본에서는 내장도 `scope=user`로 표시 | 실제 요청에서 어느 항목이 로드됐는지 확인할 수 없다. |
| `system/init.plugins` | [CLI 설명](https://code.claude.com/docs/en/headless#fail-ci-when-a-plugin-or-mcp-server-doesnt-load)과 [SDK 형식](https://code.claude.com/docs/en/agent-sdk/typescript#sdksystemmessage)은 로드된 항목에 이름과 경로를 제공한다. | 이름 일치는 출처 인증이 아니다. 공개 형식에 없는 `enabled: false`는 비활성 표시로만 분류한다. |
| 도구 요청·결과·사용량 | 요청과 권한 거부, [결과 보고](https://code.claude.com/docs/en/agent-sdk/typescript#sdkusermessage), [검색](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool)·[가져오기](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool)의 양수 사용량 보고를 구분한다. | 결과에 오류나 진행 중 상태가 포함될 수 있다. 어느 플러그인이 실행했는지, 작업이 성공했는지 또는 비용이 청구됐는지를 추정하지 않는다. |

**원인 후보와 대응**　[내장 기능](https://code.claude.com/docs/en/plugins/mods/overview#mods-built-into-claude-code)은 안전 모드나 사용자 훅 차단 후에도 남을 수 있다. 반면 [계정 동기화 조건](https://code.claude.com/docs/en/plugins/loading#sign-in-requirements-for-terminal-sync)상 기존 안전 모드와 사용자 설정 출처 제외는 동기화를 이미 제한한다. 빈 홈에서도 활성인 보호용 내장 항목이 우선 조사 대상이다. 이들 항목이 실제 초기화에 포함됐다고 확정할 수 없다. 임시 경로 검사는 디스크 상태만 본다.

[고정 세션 인수](../src/providers/isolation.ts)에 [플러그인](https://code.claude.com/docs/en/settings-reference#syncclaudeaiplugins)과 [스킬](https://code.claude.com/docs/en/settings-reference#syncclaudeaiskills)의 계정 동기화 해제 및 [사용자 훅 차단](https://code.claude.com/docs/en/settings-reference#disableallhooks)을 명시했다. 개인 프로필·관리 정책·보호용 내장 3종은 변경하지 않는다. 비로그인 목록만으로 로그인 후 동기화 차단 효과를 실증할 수 없다.

실연동 호스트는 서명된 설치본과 매번 새 빈 홈에서 기본, 세션 격리, 모델·강도·도구 고정 인수를 함께 적용한 격리, 기본 복귀 순으로 각각 6개 항목의 구성을 대조한다. 활성 항목 수는 6→3→3→6이다. 순서와 무관하게 각 식별자·범위·활성 상태를 대조한다. 목록 불일치나 중복 키가 있으면 요청을 시작하지 않는다. 이 조회에는 모델 명령과 프롬프트가 없다. [응답 검사기](../src/providers/stream.ts)는 이 결과와 무관하게 비어 있지 않은 초기화 목록을 거부한다. 보호 기능을 꺼야만 통과하는 환경에서는 실연동을 보류한다.

### 보관 위치 확인과 원본 복구

프로젝트 루트의 PowerShell에서 아래 명령으로 위치를 확인한다. [보관 도우미](../scripts/claude-plugin-record.ps1)는 경로를 인수로 받지 않는다. 전용 폴더 아래 고정 경로와 대상 한 건의 이름 형식·크기·시각·소유자·접근 권한·링크 여부를 검사한다.

```powershell
powershell.exe -NoProfile -NonInteractive -File scripts/claude-plugin-record.ps1 inspect
```

이번에 실행한 `archive`는 `claude\.claude\plugins`를 같은 볼륨의 `archive-T02-L-20261228\plugins`로 옮겼다. 현재 기대값은 ‘대상 기록 1개 · 보관 경로’다. 기존 로그인과 설정은 이동하지 않았다.

**원래 위치로 되돌리기로 결정한 경우에만** 전용 CLI와 협업실 실행을 마치고 보관 상태를 확인한 뒤 다음 명령을 실행한다. 복구하면 전용 홈의 `plugins` 차단이 다시 적용된다. 현재 실계정 경로에서 복구 명령을 실행하지 않았다.

```powershell
powershell.exe -NoProfile -NonInteractive -File scripts/claude-plugin-record.ps1 restore
powershell.exe -NoProfile -NonInteractive -File scripts/claude-plugin-record.ps1 inspect
```

복구 후 기대값은 ‘대상 기록 1개 · 활성 경로’다. 활성 경로와 보관 경로가 동시에 존재하거나 기록이 달라졌을 때는 덮어쓰거나 병합하지 말고 중단한다. 새 기록이 생기면 자동으로 옮기거나 삭제하지 않는다.

## 개발 설정과 지침을 함께 쓰는 방법

개발용 Codex는 원래 프로필에서 계속 작업한다. 협업실에서는 전용 홈을 유지한다. [Codex 설정 우선순위](https://developers.openai.com/codex/config-basic/)와 [AGENTS.md 탐색 규칙](https://developers.openai.com/codex/guides/agents-md/)에 따라 전역 지침과 프로젝트 지침의 적용 위치가 다르다. 프로젝트의 [개발 지침](../AGENTS.md)은 개발 단계에서 적용하며, 협업실이 주고받는 업무 자료에는 포함하지 않는다.

개인 설정이 모의 요청에 어떻게 반영되는지 보려면 Windows에서 `npm run check:profile`을 실행한다. 이 선택 기능에는 Python 3.11 이상의 표준 TOML 해석기가 필요하다. 별도 패키지를 설치하지 않는다. 명령을 실행할 때마다 다음 범위만 사용한다.

1. [로컬 읽기 도구](../scripts/codex_preferences.py)는 Windows가 반환한 현재 사용자 폴더 아래 `.codex`만 사용한다. 임의 경로, 다른 프로필 선택, 지침 파일 포함 지시를 받지 않는다. 파일당 512 KiB까지 허용하고 링크·잘못된 형식·읽기 중 변경이 발견되면 보류한다.
2. `config.toml`의 최상위 `model`과 `model_reasoning_effort`만 후보로 고른다. 중첩 프로필, 대체 서버, 키, 알림 명령, 신뢰 경로, 셸·샌드박스, MCP, 플러그인과 스킬 설정은 적용하지 않는다. 개인 설정 파일을 전용 홈으로 복사하거나 링크하지 않는다.
3. `AGENTS.override.md`에 내용이 있으면 그 파일을 사용한다. 없거나 공백뿐이면 `AGENTS.md`를 확인한다. 아래 표의 문장과 줄 전체가 일치할 때만 앱에 미리 정의한 문구를 적용한다. 빈 파일에는 추가 지침을 적용하지 않는다. 다른 문장이나 코드를 실행하거나 전달하지 않는다.
4. [모의 실행기](../src/providers/preferences.ts)는 전달받은 값과 지침 식별자를 다시 검증한다. 합성 예산 A의 GPT 초안·수정에만 모델과 추론 강도 인수, 고정 지침을 적용한다. Claude 요청, 인증 명령, 검산 기준과 최종 JSON 형식은 유지한다. 설정 원문과 비교 결과는 앱 DB나 전용 프로필에 저장하지 않는다.

| 개인 지침의 정확한 한 줄 | 모의 요청에 적용하는 의미 |
|---|---|
| `- 한국어로 답변한다.` | 설명이 필요한 경우 한국어를 사용한다. |
| `- 제공된 근거만 사용한다.` | 주어진 근거로 범위를 한정한다. |
| `- 계산 결과를 다시 검산한다.` | 제출 전 재검산을 요청한다. |

평소 프로필을 수정할 필요는 없다. 위 지침은 선택 사항이다. 새 문구를 지원하려면 고정 목록과 합성 시험을 함께 갱신한다. `npm run test:profile`은 개인 파일을 읽지 않고 합성 파일만 검사한다.

**실제 실행의 경계**

개인 설정 미리보기는 모의 응답만 검증한다. 실제 시험에 사용할 조합은 [고정 인수](../src/providers/isolation.ts)에 정의하며 개인 설정·지침을 자동으로 가져오지 않는다. 모델을 바꾸려면 지원 여부와 과금 조건을 다시 점검하고 고정 인수와 시험을 함께 갱신한다.

## 하위 에이전트와 추가 사용 차단

- **Codex**는 GPT-6.3 Astra와 Ultra를 유지한다. 모델 실행에는 `--no-subagents`를, 로그인과 조회에는 `agents.enabled=false`를 지정한다. 두 경로 모두 `multi_agent`, `multi_agent_v2`, 동적 도구, Fast·Ultrafast, 브라우저, 셸 도구, 훅, 앱과 플러그인을 차단한다. [격리 검사](../src/providers/isolation.ts)는 새 빈 프로필에서만 [공식 설정 조회](https://developers.openai.com/codex/app-server/)와 기능 목록을 대조한다.
- **Claude Code**는 [Pro 기본 모델](https://code.claude.com/docs/en/model-config)인 `claude-opus-5-6`과 `medium`을 선택 대상으로 고정한다. [비대화형 실행 환경](https://code.claude.com/docs/en/env-vars)에서 `CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS=1`, `CLAUDE_CODE_FORK_SUBAGENT=0`을 지정한다. 보조 모델, 진행 요약, 예약·백그라운드 작업, 워크플로, 번들 스킬, 자동 지침, Fast, 모델 대체와 자동 재시도도 제한한다. [실행 옵션](https://code.claude.com/docs/en/cli-reference)으로 `--tools ""`, `--disallowedTools "*"`, `--max-turns 1`과 추가 권한 요청 차단을 적용한다. 빈 프로필의 상태 조회는 인수 인식만 확인한다. 모델 실행 중의 효과는 별도 승인 후 검증한다.
- **공통**으로 위임·도구 사용, 고정 모델이나 강도 변경, Fast·추가 사용, 한도 소진 또는 추가 턴을 나타내는 [응답 신호](../src/providers/stream.ts)를 감지하면 결과와 후속 전달을 보류한다. 본문에 나온 용어와 사용액 추정치는 결제 신호로 처리하지 않는다. 신호가 없다고 미청구가 입증되지는 않는다.

### Codex 0.180.0-alpha.5.1 확인 기준

1. Windows 서명 검사 후 `--version`의 제품명과 빌드 전체를 한 줄로 비교한다. 줄 끝의 개행만 생략할 수 있다. 부분 버전, 추가 행, 경고, 다른 제품명 또는 표준 오류가 있으면 중단한다. 전용 프로필 검사와 빈 홈 시험에 같은 기준을 적용한다.
2. [Windows 시험](../tests/isolation.win.mjs)은 모델 명령을 시작하지 않고 `help exec`의 세 전용 옵션 선언과 검색 비활성 값, 앱이 구성한 전체 인수를 대조한다. 빈 홈의 `config/read`와 `features list`는 조회용 인수로 검사한다. 모델·강도, 별도 처리 등급 없음, 읽기 전용, 권한 요청 금지, 로그인 셸 금지, 검색·MCP·지침·스킬 차단과 기능 설정 50개의 `false`를 확인한다.
3. 이 빌드의 [실행 기능 처리](https://github.com/openai/codex/blob/rust-v0.180.0-alpha.5.1/codex-rs/core/src/config/managed_features.rs#L219-L223)는 관리 정책이 없으면 내부 실행 백엔드 `unified_exec`를 활성화한다. 기존 차단 인수와 설정값 `false` 검사는 유지한다. 기능 목록에서는 이 빌드의 백엔드 상태와 나머지 49개 항목의 비활성을 따로 검사한다. [명령 도구 등록 코드](https://github.com/openai/codex/blob/rust-v0.180.0-alpha.5.1/codex-rs/core/src/tools/spec_plan.rs#L1443-L1458)와 [공식 회귀 시험](https://github.com/openai/codex/blob/rust-v0.180.0-alpha.5.1/codex-rs/core/src/tools/spec_plan_tests.rs#L1175-L1215)에 따르면 `shell_tool=false`이면 명령 실행과 표준 입력 도구를 등록하지 않는다. `unified_exec_tty`와 추가 실행 도구도 꺼져야 한다.
4. 누락·중복·형식 오류, 미확인 활성 기능이나 설정 변화가 있으면 검증을 중단한다. 빈 홈에서 관측한 기본 활성 기능은 버전 대조에만 쓴다. 모델 출력의 도구 사건이나 위임 요청은 계속 차단한다. `features list`에서 지원하지 않는 `--strict-config`는 사용하지 않는다. 관리 정책을 바꾸지 않는다.

| 설정 | 새 로컬 `exec` 요청 | 빈 홈의 조회용 설정 |
|---|---|---|
| 검색 | `--web-search disabled` | `web_search="disabled"` |
| 하위 에이전트 | `--no-subagents` | `agents.enabled=false` |
| 모델 | `--model gpt-6.3-astra` | `model="gpt-6.3-astra"` |
| 추론 강도 | `--effort ultra` | `model_reasoning_effort="ultra"` |

해당 빌드의 [대화 설정 처리](https://github.com/openai/codex/blob/rust-v0.180.0-alpha.5.1/codex-rs/utils/cli/src/conversation_flag.rs#L24-L56)는 같은 키의 기존 `-c` 지정이 남으면 경고할 수 있다. `exec`에서는 위 네 값을 전용 옵션으로만 지정한다. 모델·강도는 로그인과 단순 계정 대조 인수에는 넣지 않는다. [모의 미리보기](../src/providers/preferences.ts)도 모델·강도만 치환하며 두 차단 옵션은 유지한다.

이 검사는 모델 실행 도중의 동작, 실제 구독 자격, 과금 여부를 확인하지 않는다. 다른 빌드가 선택되면 버전 숫자만 교체하지 말고 출처와 해당 버전의 기능 적용 방식부터 확인한다.

## 확인 순서

프로젝트 폴더의 PowerShell에서 목적에 맞는 명령만 실행한다. **전용 로그인, 계정 조회, 실제 모델 요청은 각각 별도 동의가 필요하다.**

| 목적 | 실행 방법 | 확인 범위 |
|---|---|---|
| 모의 시험 | `npm test`, `npm run demo` | 합성 자료와 모의 실행기를 사용한다. |
| 준비 안내 | `npm run check:live` | 실행 조건만 표시한다. CLI와 계정을 조회하지 않는다. |
| 시험 환경 검사 | `npm run check:live -- --check-host` | 공식 설치 파일의 서명·해시, 경로, 접근 권한과 빈 홈 시험, 전용 홈의 차단 경로 유무를 확인한다. 전용 로그인과 모델은 사용하지 않는다. |
| 빈 프로필 검사 | `npm run test:isolation` | 서명된 CLI의 버전·옵션, 비로그인 판정, 상위 지침 차단과 임시 폴더 회수를 확인한다. |
| 전용 계정 대조 | `npm run check:accounts` | 각 구독 인증을 확인하고 같은 제공자의 계정·작업 공간·플랜을 연속 두 번 대조한다. 공식 서비스와 통신할 수 있다. |
| 구독 지원 점검 | `npm run check:subscription` | 전용 계정 대조에 Codex 모델 목록과 사용량 조회를 추가한다. 계정 조회에 동의한 경우에만 실행한다. 모델 요청은 없다. |

구독 지원 점검 후 [두 공식 사용량 화면](../ISSUES.md)에서 CLI와 같은 본인 계정의 조건을 확인한다. 두 서비스 모두 자동 충전이 꺼져 있어야 한다. Claude는 사용 크레딧이 꺼져 있고 세션·주간 한도가 남아 있어야 한다. 별도 항목이 보이지 않아도 꺼짐으로 추정하지 않는다. 확인하려고 결제 기능을 켜지 않는다. Claude Code의 [모델 선택기와 사용량 표시](https://code.claude.com/docs/en/commands)는 같은 전용 계정에서 확인한다. 다른 앱에서 보이는 모델만으로 CLI의 개별 계정 자격을 확정하지 않는다.

전용 로그인이 필요하면 동의 후 `npm run build`를 실행한다. 아래에서 필요한 제공자의 명령을 하나씩 실행하고 공식 브라우저에서 직접 구독 계정으로 로그인한다. 기존 구독 로그인이 확인되면 유지한다. 로그인 창을 닫고 인증 코드나 링크를 공유하지 않는다.

```powershell
powershell.exe -NoProfile -File scripts/isolation.ps1 login-codex
powershell.exe -NoProfile -File scripts/isolation.ps1 login-claude
```

## 실행 중 검사와 한계

- [실행기](../src/providers/windows.ts)는 제공자별 `HOME`과 `USERPROFILE`을 지정하고 자식 환경을 재구성한다. 부모의 API 키·토큰·서버 설정을 전달하지 않는다. 두 프로필과 작업 폴더의 중첩, 상위 저장소·자동 지침, 알려진 관리 설정과 프로필의 자동 설정을 검사한다. Codex의 작업 폴더에는 빈 Git 구조만 준비한다.
- Codex의 `account/read` 검증 후 구독 점검에 한해 `model/list`와 `account/rateLimits/read`를 순서대로 요청한다. [목록과 사용량 검증](../src/providers/subscription.ts)에서 조합 누락, 미완료 목록, Codex 한도 정보 간 충돌, 한도 소진, 크레딧 보유 또는 불명을 거부한다. 대화나 턴은 생성하지 않는다. 모델 실행용 `--ignore-user-config`를 계정 조회에 쓸 수 없어 전용 홈에 `config.toml`, `AGENTS.md`, `skills` 등이 있으면 조회도 차단한다. Claude는 안전 모드, 엄격한 MCP 설정과 빈 설정 출처를 지정한다.
- [계정 대조](../src/providers/account.ts)는 Codex의 사용자·작업 공간과 Claude의 사용자·조직, 각 구독 플랜을 포함한 비교값을 실행별 임시 키로 만든다. 앱은 계정 원문과 비교값을 저장하지 않는다. 두 번 일치해도 이전 실행과 같은 계정인지는 확인할 수 없으며, 조회 사이의 일시적인 교체는 감지하지 못할 수 있다.
- [별도 모델 시험](../src/providers/trial.ts)은 기본 차단 상태다. `npm run check:live -- --live`만 대화형 Windows 터미널에서 [일회용 시험 환경](../src/providers/trial-host.ts)을 검증한다. 계정 조회 동의, 양쪽의 작업별 [화면 확인](../src/providers/readiness.ts)과 최종 예산 A 승인이 각각 필요하다. 직접 확인한 항목은 그 실행의 메모리에만 둔다. 화면의 실시간 변경은 자동 감지할 수 없으므로 위험을 발견하면 Ctrl+C로 중단한다.
- 첫 병렬 요청 전, 검토 전, 수정 전과 최종 확정 시 양쪽 계정과 자동 조회 가능한 조건을 다시 검사한다. 제공자별 2건·총 4건은 앱이 시작하는 모델 요청의 상한이다. 서비스 내부 처리 횟수는 측정하지 않는다. 도구·과금 위험 신호가 확인되면 진행 중인 양쪽 작업을 취소한다. 이미 전송한 내용은 회수할 수 없다.
- 2026-12-28 첫 시험은 [BUG-012](../ISSUES.md)에서 중단됐다. 프로필을 임의로 삭제하거나 기존 확인을 재사용하지 않는다.

이 방식은 운영체제의 모든 파일 접근과 네트워크를 차단하지 않는다. 계정 대조만으로 남은 구독량이나 추가 결제 차단을 입증할 수 없다. [사용량과 결제 설정](../ISSUES.md)을 확인하고 불확실하면 모의 실행을 유지한다.

## 차단됐을 때

1. **설정·권한 오류**가 나면 개발 프로필을 그대로 두고 전용 폴더의 경로, 소유자, 접근 권한과 관리 정책을 확인한다. 기존 설정을 초기화하거나 정책을 해제하지 않는다. CLI가 업데이트됐다면 출처와 지원 옵션을 다시 검증한다.
2. **계정 불명·변경**이 나타나면 요청을 보류한다. 대상 구독과 작업 공간을 확인한 뒤 필요한 제공자만 공식 절차로 다시 인증하고 새로 대조한다. 이전 승인은 재사용하지 않는다.
3. **임시 폴더 회수 실패** 시 로그인용 창을 닫고 해당 실행의 폴더와 잠금 여부를 확인한다. 소유자와 경로를 확인할 수 없다면 삭제를 보류한다. 일반 브라우저, 전용 로그인 폴더와 앱 DB를 일괄 삭제하지 않는다. [BUG-010과 남은 검증](../ISSUES.md)을 참고한다.

[계정 정책](../ACCOUNT_POLICY.md) · [보안 기준](../SECURITY.md) · [시험 계획](../TEST_PLAN.md)
