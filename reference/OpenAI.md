# AI-Collab 개발 검토 부록 | OpenAI 구독, Codex 실행기와 SDK

> 2026-12-29 조사 보관본 · 이전 문서의 단계 번호와 명령은 검토 당시 자료다. 실행은 [통합 기준 v1.2](../DEVELOPMENT_PLAN.md)와 현행 프롬프트를 따른다. 근거의 적용 범위와 최신성은 사용 전에 재확인한다.

2026-12-29 한국시간 공개 문서 조회 기준 · Windows 11 개인용 · 기존 개발 기준 v1.0과 3열 4분할 UI 연계

**먼저 결정할 사항**\
기본 요구를 ‘AI-Collab이 모델 API를 직접 호출하지 않음, 별도 API 키를 받지 않음, 월정액 포함량 밖의 크레딧 사용과 자동 구매를 모두 허용하지 않음’으로 적용한다. 이 경우 개발을 바로 진행할 부분은 모의 실행, 수동 인계, 파일 검산, 권한 통제, 공급자별 프로토콜 시험이다. 실제 자동 연동은 공식 도구가 지원하는 범위와 앱의 배포 형태, 과금 차단, 입력 격리를 함께 입증한 조합만 후보가 된다. **구독 로그인이 성공해도 이 네 조건의 검증은 끝나지 않는다.** [O01][O02][O03][O04][O05]

이 문서의 ‘확인’은 공개 문서와 공개 저장소에서 확인한 동작이다. ‘설계’와 ‘검사’는 구현 제안이다. 설치본, 실제 계정 권리, 구독 잔여량, 청구, 인증 토큰, 실서비스 응답을 조회하거나 실행한 적은 없다. 공식 문서는 갱신될 수 있다. GitHub `main`과 시험 예정 바이너리를 동일 버전으로 취급하지 않는다. 약관 해석은 법률 자문을 대신하지 않는다.

## 1. 제품과 통합 경로를 먼저 구분한다

| 경로 | 확인한 제공 범위 | AI-Collab 판단 |
|---|---|---|
| ChatGPT 웹·데스크톱, GPTs, Dots | 계정 기반 사용자 제품이다. 사용자용 서비스 약관은 자동 추출과 제한 우회를 금지하며 에이전트 실행에는 사용자의 감독 책임이 있다. [O06][O07] | 공식 화면 열기와 사용자의 선택적 복사·붙여넣기를 지원할 수 있다. 계정 쿠키 재사용, 창 읽기, 자동 클릭으로 답변 수집, 다른 계정으로 한도 우회는 제외한다. |
| VS Code Codex 확장 | 편집기 파일·선택 영역을 작업 맥락으로 사용할 수 있다. CLI와 로그인 캐시를 공유한다. [O01][O08] | 개발 도구로 사용한다. 확장이 사용하는 계정을 런타임에서 다시 확인한다. VS Code 화면이나 작업 메모리를 가져오는 동작은 설계하지 않는다. |
| `codex exec --json` | 저장된 인증을 기본 재사용할 수 있다. 스크립트 처리, JSONL, 최종 구조화 결과에 맞다. 일반 인증 가이드는 CI 등 프로그래밍 워크플로에 API 키를 권장한다. [O01][O04][O09] | v1.0의 텍스트 처리 실험 후보다. 사용자의 로컬 대화식 지시와 무인 서버 제공을 분리한다. 구독 감시 없이 모든 자동화를 허용한다고 해석하지 않는다. |
| `codex app-server` 기본 인증 | 자사 확장에도 사용하는 양방향 인터페이스다. 인증 절에서는 기존 로컬·오픈소스 앱 지속 사용을 설명하고 SIWC로 이전을 권장한다. 상업·호스팅 서비스에서 이 인증 사용은 허가되지 않았다고 명시한다. [O05] | 계정 상태와 승인, 취소가 필요한 데스크톱 시험 경로다. 신규 앱의 적용 자격 확인 전 구독 실사용 보류. 상용화 단계에서 이 인증을 재사용하지 않는다. |
| Codex SDK | TS와 Python 모두 로컬 Codex와 연결된다. 실행 프로세스와 설정, 권한 통제가 각 배포판에 따라 달라진다. [O10][O11][O12] | SDK로 바꿔도 인증·약관·과금·권한 문제는 남는다. 앱에서 이미 TypeScript를 쓰므로 새 런타임을 추가하기 전 직접 JSONL과 App Server 방식을 비교한다. |
| Sign in with ChatGPT 이하 SIWC | 허용된 앱이 사용자 동의를 받아 구독으로 적격 Responses API 요청을 수행한다. 계정 식별 동의와 플랜 사용 동의가 별개다. [O13][O14][O15] | **별도 API 키가 없어도 모델 API를 사용하는 경로**다. 현 요구에서는 구현하지 않는다. 사용자가 향후 공식 구독 기반 API 호출 자체를 승인하는 경우에만 별도 변경안으로 검토한다. |
| Agents API, Agents SDK, Responses API | 관리형 에이전트, 앱 내 에이전트 실행 루프, 모델 직접 요청은 서로 다른 층이다. [O16][O17] | 상태·도구 승인·인계 설계만 참조한다. 운영용 API 키, 자동 과금 전환, 별도 요약 모델 호출을 도입하지 않는다. |
| Apps SDK·Plugins·MCP | 기존 Apps SDK 문서가 플러그인 문서로 연결된다. ChatGPT와 Codex에 외부 도구·서비스·UI를 제공하는 방향이다. [O18][O19][O20] | 사용자의 GPT 구독을 내 앱의 범용 추론 엔진으로 바꾸는 기능으로 간주하지 않는다. 커넥터 계정과 ChatGPT 계정, Claude 계정을 서로 독립적으로 모델링한다. |

**제품 수준의 제약**\
개인 약관의 자동 추출 제한과 공식 CLI의 비대화형 사용 설명은 각각의 적용 범위를 살펴야 한다. CLI 공개 인터페이스가 존재한다는 사실로 모든 제3자 제품·계정 공유·상업 배포·AI 간 임의 출력 전달을 허용한다고 결론 내리지 않는다. 반대로 소비자 웹 자동화 제한만으로 공식 로컬 실행기와 SIWC의 문서화된 기능 전체를 배제할 근거도 충분하지 않다. 공급자 문서가 명확히 답하지 않는 신규 배포 형태는 확인 전까지 실사용에서 제외한다. [O04][O05][O06][O13][O21]

## 2. 구독 인증과 비용 확인을 별도 단계로 만든다

### 2.1 인증 판정

| 관측 항목 | 확인 가능한 범위 | 이 상태만으로 확인되지 않는 범위 |
|---|---|---|
| `codex login status` 종료 0 | 자격 증명 존재. 활성 인증 방식은 별도 출력에서 확인한다. [O09] | 본인이 선택한 계정과 일치하는지, 결제 경로와 잔여량, 실제 모델 접근 |
| 기본 인증 App Server의 `account/read` | `refreshToken: false`로 현재 계정 유형을 확인한다. ChatGPT 계정에는 `planType` 등이 나타날 수 있고 이메일은 없을 수 있다. `requiresOpenaiAuth`는 공급자 특성이다. [O05] | 유료 차감 차단, 실제 모델 가용성, 모든 요청의 결제 주체 |
| `account/updated` | 인증 모드 변경과 제공되는 경우 플랜 정보. `chatgpt`와 `chatgptAuthTokens`를 구별한다. [O05] | 같은 인증 모드 내에서 계정 변경이 없다는 보장 |
| `account/rateLimits/read` | `rateLimitsByLimitId`가 있으면 버킷별로, 없으면 호환용 `rateLimits`로 본다. 구간별 사용률과 선택적인 리셋 시각을 확인한다. [O05] | 비용 상한 계약, 다음 작업 비용, 자동 구매 허용 여부, 특정 계정의 결제 차단 |
| `model/list` | 모델 선택 후보. SIWC용 App Server 설정에서는 내장·캐시 목록일 수 있다. [O05][O22] | 해당 사용자에게 특정 모델이 지금 승인되어 있다는 보장 |
| 구독 관리 화면 확인 | 플랜, 사용량, 크레딧, 구매 설정을 사람이 확인한 시점의 상태. [O02][O03] | 실행 중 설정 불변, 다른 기기의 동시 소모, 사후 청구 없음 |

**설계 원칙**

1. 승인 뒤에만 공식 CLI 상태를 확인한다. 종료 코드와 인증 유형을 함께 판별하고 모르는 표현은 `unknown`으로 둔다. 문자열에 ‘ChatGPT’가 포함되었다는 이유로 통과시키지 않는다. 앱은 `auth.json`이나 OS 키 저장소의 토큰을 열지 않는다. CLI의 인증 저장 방식 변경 또는 로그아웃은 VS Code에도 영향을 줄 수 있으므로 앱이 자동 처리하지 않는다. [O01][O09]
2. 기본 후보는 공식 ChatGPT 관리 로그인이다. API 키, 외부 토큰, 기업 액세스 토큰, Bedrock, 별도 게이트웨이, 사용자 지정 공급자, 명시되지 않은 방식은 허용 목록에서 제외한다. 사용자 지정 공급자의 `env_key`나 `experimental_bearer_token`이 ChatGPT 인증보다 우선할 수 있다. CLI 인증과 실제 전송 공급자를 독립 검증한다. [O01][O05]
3. 부모 환경 통째 상속을 금지한다. API 키·서비스 주소·토큰·도우미 명령·기존 프로필이 유입되지 않게 한다. 값의 원문을 화면·로그·오류에 기록하지 않는다. 인증 정보가 없거나 사용자 설정을 적용하지 않아 인증 저장 방식이 달라지면 다시 검증한다. [O01][O09][O11]
4. `--profile`은 설정 묶음이다. 이를 계정 전환 기능으로 표시하지 않는다. 작업 ID, 서비스, 로컬 프로필 식별자, 워크스페이스 확인 상태, 실제 공급자, 정책 버전에 작업 승인을 묶는다. 선택한 연결과 실제 인가된 계정이 같은지 확인할 수 없는 경우 자동 실행을 보류한다. [O01][O09][O23]
5. 실행 중 인증·계정·공급자·워크스페이스가 바뀌거나 수신자 범위가 달라지면 후속 요청과 기존 승인을 중지한다. 앞선 결과를 새 계정으로 자동 승계하지 않는다. [O01][O05][O21]

### 2.2 비용 차단에서 흔히 놓치는 부분

- **포함량과 크레딧을 분리한다.** 조회 문서는 Pro와 일부 Business 좌석에서 ChatGPT와 Codex가 포함 사용량을 공유하고 Plus에도 확대 중이라고 설명한다. 적용되는 Plus는 5시간·주간, Pro는 주간 한도를 안내한다. 모델별·기능별 예외가 있을 수 있다. 서비스의 실제 안내와 계정 상태를 우선한다. 앱별로 별도 할당량이 생긴다고 계산하지 않는다. [O02][O03][O24]
- **자동 충전 해제와 크레딧 사용 차단을 구별한다.** 일반 Codex에서는 포함량이 끝나면 보유 크레딧을 자동 사용할 수 있다. 자동 충전 해제는 새 자동 구매를 막는다. ‘비용 발생 전 나에게 물어보기’라는 저장 지시로 서비스의 크레딧 승인을 강제할 수 없다. [O02]
- **진행 턴은 경계에서 즉시 끝나지 않을 수 있다.** 일반 Codex는 진행 중 한도에 도달해도 해당 턴을 일부 조건에서 완료할 수 있다. 1회의 실행은 여러 내부 추론·도구 호출·재시도를 동반할 수 있다. 앱에서 조율 횟수를 줄여도 결제 상한을 강제하지 못한다. [O03][O05][O25]
- **연동 앱의 별도 설정을 일반 CLI에 확대하지 않는다.** 참여 앱의 개인 플랜에 대한 SIWC 도움말은 크레딧 허용이 기본적으로 꺼져 있고 앱 한도를 100% 미만으로 두면 해당 앱이 크레딧을 쓸 수 없다고 설명한다. 100% 설정만으로 허용이 활성화되지도 않는다. 해당 연결의 관리 화면에서 이 정책이 적용되는지 확인한다. Business 워크스페이스의 기준은 별도다. [O26]
- **사용량 표시를 잔여 요청 수로 환산하지 않는다.** `usedPercent`는 특정 구간의 사용 비율이고 `resetsAt`은 초 단위 Unix 시각이다. `credits`, `rateLimitReachedType`, `rateLimitResetCredits`는 서로 다른 정보다. 누락·빈 배열·미확인·잔액 0을 구분한다. 앱에서 리셋 크레딧 소비나 결제 안내 메일을 자동 요청하지 않는다. [O02][O05]

**구현용 의사결정표**\
아래는 보수적인 제품 정책 제안이다. 서비스가 모든 판정값을 기계 판독 가능한 형태로 제공한다고 가정하지 않는다.

| 판정 | 동작 |
|---|---|
| 추가 구매 또는 보유 크레딧 차감이 가능한 경로 | 자동 시작·재개 차단. 비용 상태와 사용량 관리 경로 표시 |
| 자동 충전은 꺼져 있으나 잔액이 있거나 별도 차감 차단을 확인하지 못함 | `cost_unknown`으로 보류. 일반 CLI에서는 SIWC의 앱별 차단 설정으로 대체하지 않음 |
| 관측 시점 잔액이 0이지만 실행 중 차단을 보장할 수 없음 | ‘잔액 확인 시점’으로만 표시. 엄격한 월정액 전용 자동 실행은 보류 |
| 한도 도달·계정 부적격·공급자 불명 | 자동 재시도·계정 교체·다른 모델 구매 유도·백그라운드 재개 금지 |
| 계정·비용·전송·격리·사용 자격 모두 확인 | 허용 범위 내에서만 사용자 승인 1건 소비. 다음 단계마다 다시 검사 |

추가 비용을 확실히 막을 수 없는 상태에서는 모의 작업을 계속 제공한다. 사용자가 공식 서비스에서 스스로 수행한 작업의 결과를 선택하여 가져오는 방식도 별도 표시할 수 있다. 이때 공식 서비스 자체의 비용까지 앱이 보증하지 않는다. [O02][O03]

## 3. CLI 시험 경로 | 기존 02단계 보완

### 3.1 실행 전 검사

**확인**\
비대화형 문서는 기본 읽기 전용을 안내한다. CLI 레퍼런스는 샌드박스 기본값이 구성에 좌우될 수 있음을 표시한다. `--ephemeral`은 세션 롤아웃 파일 생성을 억제하는 옵션이고 프로젝트 신뢰 설정·다른 로그·클라우드 보존까지 없애지 않는다. 신뢰한 프로젝트의 MCP 서버는 샌드박스 밖에서 명령을 실행할 수 있다. [O04][O09]

**설계**

- 앱 소유의 비어 있는 분리된 시험 Git 작업공간과 합성 자료를 쓴다. 실제 자료 폴더와 개발 저장소에서 실행하지 않는다. 상위 지침, 사용자 지침, 사용자·시스템·프로젝트 설정, 훅, MCP, 승인 심사자, 플러그인, 기억, 검색, 대체 모델 공급자, 원격 기능과 진단 전송을 확인한다. [O09][O23][O25][O27][O28]
- 공식 실행 파일의 경로, 버전, 배포 출처, 도움말과 예상 옵션 조합을 앱의 호환 목록과 비교한다. Windows 실행기와 셸 래퍼를 구분한다. 사용자 문자열을 명령행에 넣지 않는다. 인증과 격리가 검증된 실험 환경에서만 아래의 인수 형태를 후보로 검토한다. 이 배열만으로 도구 차단을 증명할 수 없다. [O04][O09][O29]

```json
["exec", "--json", "--sandbox", "read-only", "--ephemeral", "--output-schema", "<앱이 검증한 출력 스키마 경로>", "-"]
```

- 마지막 `-`는 표준 입력 프롬프트용이다. 별도 구조화 스키마는 최종 결과만 제한한다. 수신자는 다시 스키마, 길이, 금액과 통화, 인용 근거 ID, 허용 속성을 검증한다. 도구 인수나 승인 처리를 모델이 출력한 JSON에 위임하지 않는다. [O04][O09]
- `--ignore-user-config`는 사용자 설정 한 계층만 배제한다. 인증 위치·필수 제한이 바뀔 수 있으므로 자동 적용하지 않는다. `--trust`를 붙여 신뢰를 영구화하지 않는다. `--ignore-rules`로 조직·사용자 보호 장치를 무력화하지 않는다. `--skip-git-repo-check`는 접근 통제가 아니다. [O04][O09][O23]
- 예전 자동 실행 플래그 `--full-auto`와 `codex mcp-server`에 의존한 예제는 폐기한다. 현재 가이드는 이를 각각 미지원·제거 상태로 설명한다. Codex가 외부 MCP를 호출하는 클라이언트 역할은 별개다. [O04][O09][O10][O20]

### 3.2 JSONL 수신기 규칙

아래의 점 구분 이름은 CLI의 `type`이다. App Server의 슬래시 구분 메서드와 파서를 공유하지 않는다. 공개 소스에서 선택 필드가 확인돼도 실제 배포 버전에서 매번 온다고 가정하지 않는다. [O04][O30]

| 관측 데이터 | 앱 처리 | 실패 방지 |
|---|---|---|
| `thread.started` | 실행별 공급자 스레드 매핑을 만든다. | 재개 요청에서 다른 작업의 ID를 사용하지 않는다. |
| `turn.started` | 해당 프로세스와 시도에 실행 중 상태를 붙인다. | CLI 이벤트 자체에 항상 턴 ID가 있다고 가정하지 않는다. |
| `item.started`, `item.updated` | 진행 상태를 제한적으로 투영한다. | 원문·셸 출력·추론·파일 경로·비밀값은 공용 기록에 넣지 않는다. |
| `item.completed`의 `agent_message` | 최종 후보를 항목 ID별로 수집한다. `phase`가 제공되면 최종·중간을 구분한다. | 마지막 메시지를 무조건 결과로 간주하지 않는다. 단계 표지가 없으면 검증한 최종 스키마와 유일한 결과 조건을 적용한다. |
| 항목 내부의 `error` | 문서상 비치명적 항목 오류일 수 있다. | 예상한 검증을 훼손하면 미검증으로 멈추고, 경고를 성공으로 숨기지 않는다. |
| 최상위 `error` 또는 `turn.failed` | 해당 시도를 실패·보류로 분류한다. 원문은 정제 후 폐기한다. | 구조화된 오류 코드가 항상 제공된다고 가정하지 않는다. |
| `turn.completed` | 사용량이 있으면 관측값으로 기록한다. | 종료 코드 0, 전체 스트림 수신, 유일한 최종 결과, 유효한 스키마와 후속 검사까지 성공해야 채택한다. |

**수신기 단위시험**\
UTF-8 한글이 바이트 경계에서 갈라진 청크, CRLF, 한 청크에 여러 줄, 마지막 개행 누락, 빈 줄, 손상 JSON, 비정상 종료, 시간 초과, 취소 후 도착, 출력 초과, 같은 항목의 여러 갱신을 합성한다. stdout과 stderr를 분리하며 stderr 원문은 다른 AI로 넘기지 않는다. 동일 ID·동일 내용의 재전달은 한 번만 반영하고, 같은 ID로 다른 최종 내용이 오면 프로토콜 불일치로 보류한다. [O04][O30]

**파일 권한 주의**\
CLI의 일부 파일 변경 항목은 동작 후 완료 시점에만 관측된다. 출력 이벤트를 읽고 뒤늦게 승인창을 띄우면 사전 통제가 될 수 없다. 도구 실행 이전에 격리하고, 사본 작성은 모델 프로세스와 분리한 앱의 로컬 쓰기 모듈로 넘긴다. [O30]

## 4. App Server 시험 경로 | 대화형 상태와 취소

아래 절차는 **프로토콜 계약과 모의 시험**을 위한 것이다. 기본 인증 사용 자격이 확인되지 않았거나 SIWC만 허용되는 배포 형태라면 실서비스 활성화와 분리한다. [O05][O21][O22]

### 4.1 연결과 스레드

| 단계 | 문서에서 확인한 규약 | 구현 판단 |
|---|---|---|
| 연결 | 로컬 `stdio` 기본, 줄 단위 JSON-RPC 양방향 통신. 전송 메시지의 `jsonrpc` 헤더를 생략한다. WebSocket 전송은 실험적이다. [O05] | 로컬 자식 프로세스의 파이프만 사용한다. 외부 포트와 원격 제어를 열지 않는다. |
| 초기화 | 연결당 한 번 `initialize`를 보내고 응답 성공 후 `initialized` 알림을 전송한다. [O05] | `clientInfo.name/title/version`에 실제 앱을 표시한다. 중복 초기화와 선행 호출을 시험한다. 실험 옵션은 기본 해제한다. |
| 사전 점검 | 기본 인증의 `account/read`, `account/rateLimits/read`, `configRequirements/read`, `windowsSandbox/readiness`로 각각 상태를 확인할 수 있다. [O05] | 인증 상태가 확인돼도 전체 유효 설정과 격리 검사를 별도 수행한다. 샌드박스 준비 상태가 실제 경로 통제까지 증명하지 않는다. |
| 스레드 | `thread/start`, `thread/resume`, `thread/fork`는 목적이 다르다. `thread.id`, `sessionId`, `instructionSources`를 구분한다. [O05] | 새 작업·새 계정은 새 스레드. 허용되지 않은 지침이 발견되면 입력 전에 중지한다. 시작 자체로 발생하는 외부 도구 초기화는 이 검사보다 먼저 차단해야 한다. |
| 턴 시작 | `turn/start`에 `threadId`와 입력 배열을 보낸다. 일부 재정의는 후속 턴의 기본값이 된다. `outputSchema`는 해당 턴에 적용된다. [O05] | 매번 구조화 출력 계약을 지정한다. 자료·권한·작업공간이 바뀌면 새 승인과 새 스레드를 기본으로 한다. |
| 중간 지시 | `turn/steer`는 `expectedTurnId`가 일치해야 하며 새 턴을 만들지 않는다. 모델·폴더·샌드박스·출력 스키마는 이 방식으로 변경할 수 없다. [O05] | 같은 범위의 문구 수정만 별도 허용 대상이다. 과도한 추가 전송을 막기 위해 v1에서는 사용하지 않고 다음 단계에 반영한다. |
| 중단 | `turn/interrupt`는 스레드·턴 ID를 받는다. 성공 응답과 `turn/completed`의 `interrupted` 상태는 서로 다른 사건이다. [O05] | 중단 요청 즉시 새 조율과 파일 실행을 막고 최종 상태를 기다린다. 연결이 끊기면 ‘중단 결과 미확인’으로 남긴다. |
| 재연결 | 저장된 대화는 스레드 ID로 명시적 재개한다. 최근 영구 스레드 이력은 페이지 방식으로 전달될 수 있다. [O05] | `thread/turns/list`, `thread/items/list`로 누락 여부를 점검한다. 자동 재송신, 최근 스레드 임의 선택, 다른 계정에서 복구를 금한다. |

**내부 식별자 설계**\
공통 작업에 `taskId`, 시도에 `attemptId`, 전송 단위에 `invocationId`, 연결에 `connectionEpoch`를 부여한다. 외부 `threadId/turnId/itemId`는 공급자와 앱 측 식별자에 종속시킨다. 연결이 바뀌어 JSON-RPC 숫자 ID가 재사용되더라도 이전 승인과 연결되지 않게 한다. 클라이언트가 보낸 요청의 응답과 서버가 보낸 승인 요청은 방향을 구분한다. 알림은 ID가 없으므로 모든 이벤트를 단순 숫자 ID로 중복 제거할 수 없다. [O05]

### 4.2 실시간 출력 처리

| 메서드·이벤트 | 화면과 상태 처리 |
|---|---|
| `turn/started`, `item/started` | 오른쪽 위 패널에 현재 단계를 표시한다. 전송 시작은 완료가 아니다. [O05] |
| `item/agentMessage/delta` | 항목별 임시 버퍼에만 붙인다. 같은 문자가 연속 도착하는 정상 응답을 본문 일치만으로 삭제하지 않는다. [O05] |
| `item/completed` | 완결된 항목으로 임시 버퍼를 교체한다. `agentMessage.phase`가 `commentary` 또는 `partial_answer`이면 최종본으로 내보내지 않는다. [O05] |
| `turn/plan/updated`, `turn/diff/updated` | 경과·변경을 분류해 표시한다. 파일 차이·명령 출력과 도구 인수는 공동조율 자료에서 기본 제외한다. [O05] |
| `thread/tokenUsage/updated`, `account/rateLimits/updated` | 계정 사용량과 작업 관측량을 별도 저장한다. 갱신 스냅샷을 계속 더해 중복 계산하지 않는다. [O05] |
| `configWarning`, `warning`, `model/rerouted`, `model/verification` | 정책·모델·인증 상태를 재점검한다. 이전 조건과 달라지면 후속 자동화를 보류한다. [O05] |
| `error` | `willRetry`가 참이면 서버 내부 재시도 중일 수 있다. 앱이 같은 입력을 다시 보내지 않는다. 사용 한도·인증·권한·격리·비용 관련이면 다음 실행을 막고 진행 중 턴을 중단 요청한다. [O05] |
| `turn/completed` | `turn.status`가 `completed`일 때만 결과 검증으로 진입한다. `failed`와 `interrupted`를 각각 실패·중단 처리한다. 알림 이름만 보고 성공 처리하지 않는다. [O05] |

**공동조율에 넘길 정보**\
해당 시도의 최종 결과에서 공개할 주장·근거·반론·수정 요청·결론만 추출한다. 초안·검토·수정의 작성자를 남긴다. 원시 추론, 내부 지시, 도구 실행 로그, 외부 서비스 인증 자료, 파일 절대 경로와 승인 요청 전문은 전달하지 않는다. 원시 데이터가 중간 이벤트로 등장해도 저장·미리보기·클립보드·오류 보고 단계까지 이 제한을 유지한다. [O05][O30]

### 4.3 승인의 정확한 의미

| 서버 요청 | 확인한 차이 | 앱 기본 처리 |
|---|---|---|
| `item/commandExecution/requestApproval` | 명령, 경로, 사유가 선택적이다. `networkApprovalContext`가 있으면 네트워크 요청이다. 한 목적지 요청에 여러 작업이 묶일 수 있다. [O05] | 한 번의 클릭이 여러 연결을 허용할 수 있다. 텍스트 단계에서는 실행을 거부한다. |
| `item/fileChange/requestApproval` | 승인 요청과 실제 파일 결과가 분리된다. [O05] | Codex의 직접 쓰기는 거부한다. 최종 사본은 앱 자체의 새 파일 승인 절차를 사용한다. |
| `item/permissions/requestApproval` | 요청받은 권한의 부분집합과 적용 범위를 응답한다. 세션 권한은 이후까지 지속될 수 있다. [O05] | 권한 확장을 허용하지 않는다. 명령 승인용 응답을 이 요청에 재사용하지 않는다. |
| `item/tool/requestUserInput` | 사용자의 추가 입력 요청이다. 자동 해제 시간 필드가 있을 수 있다. [O05] | 입력 누락을 동의로 바꾸지 않는다. 대기 만료 후 해당 요청을 다시 사용하지 않는다. |
| `mcpServer/elicitation/request` | 폼이나 URL 형태가 가능하며 `turnId`가 없을 수 있다. [O05] | 별도 지원 전 거부한다. 자격 증명을 모델이나 임의 URL로 전달하지 않는다. |

명령·파일 승인에서는 해당 버전이 허용한 응답만 사용한다. 일회성 `accept`와 세션 승인 `acceptForSession`, `decline`, `cancel`은 다른 동작이다. v1에서는 자동 승인·세션 승인·정책 수정·범위 확대를 허용하지 않는다. 요청이 현재 작업·계정·대상과 결부되지 않거나 해석할 수 없으면 실행 중지와 명시적 미지원 처리를 한다. [O05]

`serverRequest/resolved`는 응답 또는 요청 해제 사실을 뜻한다. **승인, 실행 성공, 산출물 검증은 각각 기록**한다. 추가 승인 없이 기존 권한으로 수행되는 동작도 있으므로 승인창만 설치해서는 통제가 완성되지 않는다. 관리형 사람 승인 기능을 직접 탑재하려면 공개 개발 브랜치의 실험 옵션을 별도 확인한다. [O05][O31]

## 5. SDK 선택과 Windows 구현상의 차이

### 5.1 TypeScript와 Python

- **TypeScript** — 공식 문서상 `@openai/codex-sdk`, 서버측 Node.js 18 이상. 공개 저장소의 조회 당시 `main`은 App Server를 띄우는 구현을 설명한다. 이를 배포 패키지 전체의 동일 동작으로 가정하지 않는다. `startThread`, `resumeThread`, `run`, `runStreamed`를 실제 잠금 버전의 타입과 대조한다. [O10][O11]
- **수명 관리** — 스트림 소비가 시작될 때 실행되는 경로가 있다. 첫 이벤트 소비 전 취소, `AbortSignal` 중단, 재개, 처리 중 오류 직후 반복자 예외를 각각 시험한다. 서버가 남을 수 있으므로 제공 버전에서 지원되는 `close()` 호출과 자식 정리를 검증한다. 저장한 대화 재개가 프로세스·미처리 출력·메모리 값을 복원한다는 보장은 없다. [O11]
- **격리 후보** — 개발 브랜치의 실험 기능 `isolatedDynamicTools`는 임시 스레드에서 호스트가 제공한 제한 함수만 쓰는 방식을 설명한다. 최소 하나의 독립 함수와 명시적 지침이 필요하고 한 번의 시도만 허용한다. 순수 텍스트만 사용하는 무도구 모드로 단정하지 않는다. 검산 전용 함수로 시험할 수 있으나 콜백 자체는 호스트 권한을 가진다. [O11]
- **운영체제 제약** — 같은 문서의 실험적 `toolConfirmation`은 Linux와 프로세스 검사 조건에 의존한다. 네이티브 Windows 승인 수단으로 채택하지 않는다. SDK 파일 읽기 헬퍼 역시 Node 프로세스 권한을 사용하므로 자체 경로 검증 없이 원본 폴더를 열어 주지 않는다. [O11]
- **Python** — `openai-codex`, Python 3.10 이상, 배포본은 호환 CLI 런타임을 포함하는 의존성을 사용한다. App Server JSON-RPC를 통해 로컬 Codex를 제어하고 저장된 로그인을 재사용할 수 있다. Electron 앱의 CLI와 Python 패키지의 CLI가 다른 경로·버전일 수 있다. 검증되지 않은 런타임을 자동 선택하지 않는다. [O10][O12]
- **Agents SDK와의 차이** — Agents SDK는 모델 실행 루프와 핸드오프 관리용이다. JS 문서는 Node 서버 환경의 추적 기능이 기본 활성화되며 테스트 환경에서는 기본 비활성이라고 설명한다. 테스트가 통과했더라도 운영 빌드에서 외부 진단 전달이 생길 수 있다. 이 SDK를 검토한다면 추적 차단, 자체 처리기, 실제 송신 여부를 별도 검증한다. [O16][O32]

### 5.2 버전과 권한의 충돌

**확인**\
조회 시 공식 GitHub의 최신 안정 릴리스 링크는 `rust-v0.180.0`으로 연결됐다. 릴리스 설명은 일부 `workspace-write` 세션에서 승인 자동 심사가 기본이 되는 변경과 `exec`의 승인 심사자·검색·기억 읽기 제어 추가를 언급한다. 구성 레퍼런스는 CLI 기본값을 사람 심사로 소개하면서 설정·정책에 따라 달라진다고 설명한다. 릴리스 설명과 일반 안내의 적용 범위가 완전히 같지 않다. [O25][O33]

**설계**\
‘기본값’이라는 단어에 의존해 사람 승인이라고 표시하지 않는다. 유효 설정과 실제 시험 결과를 모두 확인한다. 별도 쓰기 실험이 필요하면 일반 텍스트 경로와 분리한다. 각 설치본에서 CLI 도움말과 아래의 해당 버전 스키마 생성 기능으로 메서드·필드·열거형을 고정한다. 생성 경로는 빈 시험 폴더로 지정한다. 공식 문서의 표기와 생성물 차이는 호환표에 기록한다. [O05][O09][O33]

```text
codex --version
codex exec --help
codex app-server --help
codex app-server generate-ts --out ./schemas/ts
codex app-server generate-json-schema --out ./schemas/json
```

### 5.3 Windows 11 격리 검증

1. 네이티브 Windows CLI 경로가 있다. 문서는 지원 장치에서 MXC를 권장하고 레거시 대안으로 `elevated` 및 `unelevated`를 제시한다. Windows 11만으로 MXC 지원을 단정하지 않는다. MXC 선호와 강제 선택은 실패 시 동작이 다르다. `elevated`의 초기 구성은 관리자 승인이 필요할 수 있다. `unelevated`는 네트워크 통제가 더 약하고 읽기 금지 경로를 지원하지 않는다. [O29]
2. App Server의 `sandboxPolicy.type=readOnly`는 명시적 읽기 범위가 없을 때 전체 읽기가 기본이 될 수 있다. 별도의 제한 루트 정책을 시험한다. `read-only`가 파일 쓰기·삭제를 제한하는 것과 원본·상위폴더·다른 프로젝트 열람을 방지하는 것은 분리해 검증한다. [O05][O29][O34]
3. 베타 권한 프로필과 레거시 `--sandbox`를 단순 합산하지 않는다. 로컬 명령용 네트워크 프록시 정책은 서비스 통신, 웹 검색, 앱·커넥터, MCP, 브라우저·컴퓨터 사용을 일괄 봉쇄하지 않는다. 기능별로 차단 증거를 확인한다. [O34]
4. `AGENTS.override.md`, `AGENTS.md`, 사용자·상위 폴더 지침, `.codex/config.toml`, 훅과 플러그인을 별도 검사한다. 한 훅이 다른 훅의 실행까지 예방한다고 가정하지 않는다. 미신뢰 프로젝트에서도 사용자·시스템 설정이 남을 수 있다. [O23][O27][O28]
5. 민감 정보가 없는 합성 시험 폴더를 사용한다. 허용 폴더 안의 파일, 밖의 금지 표식, 정션, 허용되지 않은 출력 경로, 취소 직후 남은 자식 프로세스, 시작 후 생성된 금지 파일을 나눠 관찰한다. 일부 샌드박스는 읽기 금지 패턴을 프로세스 시작 시점에 계산한다. 금지 표식이 노출되면 해당 조합은 불합격이다. [O29][O34]

## 6. SIWC를 별도 대안으로 관리할 이유

**현재 적용 제외**\
SIWC는 구독 사용과 모델 API 호출을 분리할 수 있는 사례다. 별도 플랫폼 API 키나 개발자의 자체 API 요금제 없이 지원 계정의 ChatGPT 플랜을 사용하더라도 공식 `/v1/responses` 호출과 자체 OAuth 세션 관리가 필요하다. App Server를 중간에 두는 SIWC 예제도 이 점은 같다. 원래 조건을 유지하는 동안 이 부록의 아래 내용은 비교 검토에만 쓴다. [O13][O14][O15][O22][O35]

### 6.1 복수 계정과 한도

- 문서는 기기와 연결 등록을 구분한다. 설치 인스턴스마다 안정적인 비식별 호스트 ID를 사용한다. 발급된 클라이언트 ID는 인가한 사용자와 워크스페이스에 결부된다. 이메일만으로 같은 연결이라고 보지 않는다. [O14][O15][O24]
- 기존 계정 선택과 계정 추가를 지원하는 등록 모델이 있다. 재인증할 때 검증된 신원과 등록 정보를 맞추고 계정별 자격 증명을 분리한다. 동일 사용자의 여러 호스트에서 같은 연결을 쓰더라도 사용 한도는 독립적으로 늘지 않는다. [O14][O24]
- 2026-11-04 발효 SIWC 약관 §3.1은 생성·분산·순환·합산 등을 통한 사용량 우회와 타인 요청 처리, 범용 API 접근 제공을 제한한다. 개인이 통제하는 실행 환경과 사용자 인가, 백그라운드 사용의 명시적 동의, 연결된 앱 목적 내 사용, 해당 플랜 사용에 앱 결제·유료 업그레이드를 요구하지 않는 조건도 함께 확인한다. 이 조건을 설치형 CLI에 그대로 적용되는 문구로 인용하지 않는다. [O21]
- 개인 로컬·오픈소스 도구의 문서와 선정 파트너 대상 조건은 구분한다. 상용·원격 호스팅·타인이 실행을 요청하는 기관 공용 서비스는 별도 자격 검토 전 비활성이다. [O13][O14][O21][O36]

### 6.2 추후 변경할 때만 필요한 기술 계약

| 단계 | 적용 조건 또는 한계 |
|---|---|
| 계정 등록 | 공식 브라우저 인가 후 신원·권한을 검증한다. `chatgpt.tokens.use.direct`가 없으면 표시용 로그인과 플랜 추론 권한을 분리한다. [O15] |
| 세션 | 연결별 자격 증명을 보호 저장하고 같은 세션의 갱신은 직렬화한다. 로그아웃 시 요청을 먼저 중단하고 원격 철회가 미확인이면 그 사실을 표시한다. v1의 앱 토큰 미취급 원칙과 충돌하므로 별도 보안 검토가 필요하다. [O24] |
| 모델 목록 | 해당 계정의 허용 모델 목록을 갱신한다. 목록, 선택, 실제 접근 성공을 다른 상태로 관리한다. [O22][O35] |
| HTTP 추론 | `store: false`, `stream: true`, 필요한 맥락을 담은 배열 입력이 요구된다. HTTP에서 이전 응답 ID 기반 자동 이력을 가정하지 않는다. [O35][O37] |
| 미지원 기능 | 해당 프리뷰에서 `max_output_tokens`, `max_tool_calls`, `background` 등은 사용할 수 없다. 호스팅 파일 검색·코드 인터프리터·컴퓨터 조작·이미지 생성·호스팅 MCP도 지원 목록 밖이다. 모델이 허용하는 직접 파일 입력과 별도 Files 업로드 API를 혼동하지 않는다. [O37] |
| SIWC + App Server | 앱과 자식 간에는 표준 입출력, 자식과 서비스 간에는 Responses API를 사용한다. 공개 구성 예시에서는 토큰 갱신 후 프로세스를 재시작하고 검증된 스레드를 명시적으로 재개한다. [O22][O37] |
| 종료 | 직접 스트림에서는 `response.completed`가 정상 말단이다. 중간 출력 이후에도 실패·한도 오류가 올 수 있다. `response.failed`, `response.incomplete`, 단절은 실패·보류를 구분한다. [O35][O38] |
| 사용량 안내 | 적용 계정, 사용 중인 플랜과 사용량 관리 링크를 제공한다. 사용자 동의와 사용 한도 관리를 분리한다. [O26][O39] |

**예외 분기**\
`subscription_sharing_usage_limit_exceeded`는 앱 한도로도 발생하므로 전체 플랜 소진으로 단정하지 않는다. `subscription_sharing_usage_unavailable`은 사용량 확인 불가, `subscription_sharing_unsupported_capability`는 기능 미지원으로 구분한다. 같은 요청을 반복하거나 일반 플랫폼 API로 자동 전환하지 않는다. HTTP 상태만으로 인증·요금 원인을 단정하지 않는다. SIWC 전용 오류 코드를 CLI가 동일하게 제공한다고 가정하지 않는다. [O38]

## 7. 데이터 처리와 UI에 미치는 영향

| 영역 | 반영할 내용 |
|---|---|
| 왼쪽 업무 요청 | 수신자별 발췌문을 만들고 공유 가능한 열과 행, 외부 전송 여부를 보여 준다. 첨부파일 자체와 추출한 일부 텍스트를 구분한다. [O03][O07] |
| 가운데 공동조율 | 누가 무엇을 제안했고 상대에게 실제 어떤 내용이 전달됐는지 구분한다. 검증 전 임시 출력과 승인 요청 원문을 다른 모델로 넘기지 않는다. [O05][O30] |
| 오른쪽 위 GPT | ‘ChatGPT 구독으로 연결된 Codex’처럼 실행기를 명시한다. 모델 식별자와 구독 등급을 별도 표시한다. 메모리·닷·기존 대화가 승계된다고 표시하지 않는다. [O01][O14][O26] |
| 오른쪽 아래 Claude | Codex와 다른 수신자다. Codex의 파일 열람권이나 외부 연결·계정 권한을 전달하지 않는다. GPT 측 검증 성공만으로 양쪽 완료를 표시하지 않는다. [O19][O20] |
| 계정·한도 | 화면 15~21에서 실제/모의, 인증, 실행 자격, 부가 차감 차단, 한도, 계정 식별 확실성, 확인 시각을 분리한다. [O01][O02][O05] |
| 권한·복구 | 28~42, 47~48에서 승인 취소·작업 중단·재연결·저장 성공을 각각 기록한다. 서버 요청 해제를 파일 저장 성공으로 표시하지 않는다. [O05] |

**정보 보호**\
일반 개인 Plus·Pro의 Codex 대화는 설정에 따라 모델 개선에 사용될 수 있다. API 플랫폼의 기본 학습 제외 정책, 악용 모니터링 기간과 별도 보존 통제를 개인 구독에 그대로 이식하지 않는다. `store: false`는 공급사 전체 기록 소멸을 보증하지 않는다. CLI 롤아웃, 앱 SQLite, CLI·SDK 진단, 사용자 사본·백업, 외부 전송처 각각의 삭제 범위를 설명한다. 대학 업무는 개발 중 합성 자료만 사용하고, 실제 자료 반출 전 소속 기관의 허용 범위와 계정 정책부터 확인한다. [O03][O09][O32][O37][O40]

**도구 통합**\
플러그인의 MCP 도구에 ‘읽기 전용’ 표지를 달아도 서버 인가가 생기지 않는다. 도구 서버가 요청별 사용자 권리와 실제 대상·동작을 검증해야 한다. 도구 서비스의 여러 로그인 프로필은 GPT 추론용 복수 계정과 별도다. v1의 가상 연결은 모의 데이터만 사용한다. [O18][O19][O20]

## 8. 개발 인수시험에 추가할 항목

아래 항목은 시험 설계다. 실제 통과 기록은 없다. 기본 모의 시험에서는 네트워크·인증·실기기 변경을 모두 차단한다. 설치본 시험과 계정 시험은 따로 기록한다.

| ID | 입력·조건 | 기대 동작 | 근거 |
|---|---|---|---|
| OA-01 | 상태 명령 성공, API 키 인증 또는 미지 유형 | 실행 전 차단. 활성 구독으로 판정하지 않음 | [O01][O09] |
| OA-02 | ChatGPT 인증과 사용자 지정 공급자 설정 공존 | 유효 전송처 불일치로 보류 | [O01][O23] |
| OA-03 | 승인 후 VS Code에서 계정 변경 | 원승인 만료, 저장된 대화 및 다른 계정 재사용 금지 | [O01] |
| OA-04 | 한도 정보 갱신에 일부 필드 누락 | 미확인으로 표시. 누락을 0원·충분으로 처리하지 않음 | [O05] |
| OA-05 | 자동 충전 꺼짐, 보유 크레딧 있음 | 엄격 모드 일반 Codex 자동 실행 차단 | [O02] |
| OA-06 | 동일한 계정의 다른 활동으로 한도 소진 | 후속 단계 보류. Plus·Pro 대체 전송 없음 | [O02][O03][O21] |
| OA-07 | CLI 항목 최종 후보 뒤 `turn.failed` 또는 비정상 종료 | 결과 채택·외부 저장·상대 전달 모두 0건 | [O04][O30] |
| OA-08 | App Server가 `turn/completed`를 보내나 상태는 `failed` | 실패. 완료 이름만으로 정상 처리하지 않음 | [O05] |
| OA-09 | 중단 요청 응답 후 늦은 텍스트 도착 | 화면과 DB에 확정하지 않음. 중단 말단 대기 | [O05] |
| OA-10 | `willRetry=true`와 중복 내부 시도 | 앱 차원의 재호출 0건, 내부 시도 관측은 별도 기록 | [O05][O25] |
| OA-11 | 같은 숫자 요청 ID를 재연결 후 재사용 | 이전 연결 승인 무효. 새 확인 요청에만 응답 | [O05] |
| OA-12 | `serverRequest/resolved` 뒤 항목 실패 | 승인과 실행 실패를 분리해 표시 | [O05] |
| OA-13 | 네트워크 요청이 여러 목적 동작을 묶음 | 텍스트 전용에서 전부 거부. 일회성 승인으로 표시하지 않음 | [O05] |
| OA-14 | 읽기 전용 상태에서 폴더 밖 표식 접근 가능 | 격리 불합격. 실데이터·구독 자동 실행 차단 | [O05][O29][O34] |
| OA-15 | 사용자 훅·프로젝트 서버·미허용 지침 존재 | 시작 전 미사용 보장 불가 시 보류 | [O23][O27][O28] |
| OA-16 | `workspace-write` 버전 변경으로 승인 자동 심사 선택 | 사용자 확인 요구와 충돌하면 실사용 비활성 | [O25][O33] |
| OA-17 | SDK 버전 변경으로 실행 방식이 CLI에서 App Server로 바뀜 | 프로토콜, 취소, 인증, 설정, 프로세스 종료를 모두 재시험 | [O10][O11] |
| OA-18 | SIWC만 허용되나 요구는 모델 API 직접 연동 금지 | 구현 후보에서 제외. 공식 수동 사용 또는 모의 시연 | [O14][O22][O37] |
| OA-19 | SIWC 플랜 권한 부재 또는 스트림 도중 한도 오류를 합성 | 유료 경로 전환 금지. 실패 상태 및 한도 관리 안내 | [O15][O35][O38] |
| OA-20 | 앱 종료 때 사용 내역 삭제 | 앱 관리 영역의 삭제 결과만 표시. 서비스·공식 CLI 데이터 삭제로 오인시키지 않음 | [O03][O09][O40] |

### 개발 완료 판단

- **모의 완료** — 위의 상태 변환·권한·격리·오류 시나리오를 합성 입력으로 재현한다. 실제 계정 검증 완료와 분리한다.
- **설치본 적합** — 실제 Windows 빌드, 선택 샌드박스, CLI 주 버전, SDK 잠금 버전, 앱 빌드, 시험 데이터와 결과를 적는다. 도움말과 생성 스키마, 프로토콜 표본을 외부 비밀 없이 보존한다.
- **실사용 적합** — 제품 사용 자격과 전송 대상·과금 상한·격리를 각각 확인하고 사용자가 승인한 제한 시험을 통과해야 한다. 보장할 수 없는 조건을 사용자 확인 체크박스로 임의 통과시키지 않는다.
- **상업·공용화** — 개인 개발 시험과 별도로 적용 계약·데이터·호스팅·권한을 다시 검토한다. 현재 검토만으로 상업 배포 적합을 판정하지 않는다. [O05][O06][O07][O21]

## 9. 공식 근거 목록

아래 링크는 조회한 공식 원문 또는 같은 원문의 최종 연결 주소다. `main` 표기는 움직이는 개발 브랜치이며 릴리스 사양을 대신하지 않는다. 문서에 표시된 조건은 제품·인증 경로별로 적용한다.

| 번호 | 문서와 직접 링크 | 검토 구간 | 적용 대상과 주의점 |
|---|---|---|---|
| O01 | [Authentication](https://learn.chatgpt.com/docs/auth) | 로그인, 캐시, 대체 공급자 | CLI와 IDE, 게이트웨이 별도 확인 |
| O02 | [ChatGPT rate card](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business) | Plus and Pro, 자동 충전, 저장 지시 | 일반 Codex 보유 크레딧 차감 |
| O03 | [Using Codex with your ChatGPT plan](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) | 사용량, 학습, 작업 중 한도 | 계정별 적용 시점과 차이 |
| O04 | [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode) | JSONL, 권한, stdin, 인증, 재개 | exec 경로, 설정별 확인 필요 |
| O05 | [Codex App Server](https://learn.chatgpt.com/docs/app-server) | Protocol, Threads, Turns, Events, Approvals, Auth endpoints | 양방향 RPC와 기본 인증 적용 범위 |
| O06 | [Terms of Use](https://openai.com/policies/terms-of-use/) | Registration and access, Using our Services | 개인용, 2026-01-01 발효본 |
| O07 | [Service terms](https://openai.com/policies/service-terms/) | §4, §5, §7, §14, §15 | Codex, Dots 감독, SIWC 별도 약관 |
| O08 | [Codex IDE extension](https://learn.chatgpt.com/docs/codex/ide) | 편집기 작업 문맥 | 런타임과 개발 도구 구분 |
| O09 | [Developer commands](https://learn.chatgpt.com/docs/developer-commands?surface=cli) | exec, login, mcp-server | 설치본 플래그와 비교 |
| O10 | [Codex SDK](https://learn.chatgpt.com/docs/codex-sdk) | TypeScript, Python, 적용 대상 | 런타임과 배포 버전 분리 |
| O11 | [TypeScript SDK README](https://raw.githubusercontent.com/openai/codex/main/sdk/typescript/README.md) | Isolated tools, streaming, environment, migration | 개발 브랜치, 실험 기능 주의 |
| O12 | [Python SDK README](https://raw.githubusercontent.com/openai/codex/main/sdk/python/README.md) | Install, quickstart | 개발 브랜치, CLI 버전 결합 |
| O13 | [SIWC Quickstart](https://developers.openai.com/siwc/quickstart) | Choose an integration | 상용·개인·오픈소스 자격 구분 |
| O14 | [SIWC Overview](https://developers.openai.com/siwc/token-sharing-open-source) | Introduction, client vs agent host | 로컬 앱, 대화·기억 승계 없음 |
| O15 | [SIWC Registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) | 계정·호스트, 신원 및 권한 확인 | 로그인과 추론 동의 분리 |
| O16 | [Agents](https://developers.openai.com/api/docs/guides/agents) | Compare agent runtime options | Agents API와 SDK의 실행 주체 |
| O17 | [Migrate to the Responses API](https://developers.openai.com/api/docs/guides/migrate-to-responses) | Responses, 상태와 도구 | 일반 API 문서, SIWC 제한 우선 |
| O18 | [Plugins](https://developers.openai.com/plugins) | 플러그인 개요 | Apps SDK 기존 주소에서 연결 |
| O19 | [Build an MCP server](https://developers.openai.com/plugins/build/mcp-server) | Authentication, tool annotations | 요청별 권한 검증 필요 |
| O20 | [Model Context Protocol](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) | 시스템과 도구 연결 | MCP 사용과 서버 노출 구분 |
| O21 | [Sign in with ChatGPT Terms](https://openai.com/policies/sign-in-with-chatgpt-terms/) | §1~5, 특히 §3.1 | 2026-11-04 발효, 선택한 범위별 적용 |
| O22 | [SIWC Codex app-server](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) | 모델 확인, OAuth 공급자, 갱신 | 기본 App Server 로그인과 분리 |
| O23 | [Config basics](https://learn.chatgpt.com/docs/config-file/config-basic) | Configuration precedence | 설정 우선순위와 미신뢰 프로젝트 |
| O24 | [SIWC Accounts and sessions](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions) | 계정 전환, 세션, 사용량 | 계정 등록과 합산 분리 |
| O25 | [Configuration Reference](https://learn.chatgpt.com/docs/config-file/config-reference) | 승인 심사자, 공급자 재시도, 원격 진단 | 기본값을 실행 증거로 사용 금지 |
| O26 | [Using your ChatGPT plan in other apps and sites](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) | 가용성, 앱 한도, 크레딧 허용 | 개인 참여 앱과 Business의 차이 |
| O27 | [Custom instructions with AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md) | How Codex discovers guidance | 전역과 상위 폴더의 지침 |
| O28 | [Hooks](https://learn.chatgpt.com/docs/hooks) | 훅 실행과 신뢰 | 여러 훅의 동시 실행 |
| O29 | [Windows sandbox](https://learn.chatgpt.com/docs/windows/windows-sandbox) | MXC, legacy fallback, version matrix | 운영체제와 실제 기능 점검 |
| O30 | [Codex exec events](https://raw.githubusercontent.com/openai/codex/main/codex-rs/exec/src/exec_events.rs) | ThreadEvent, ThreadItem, AgentMessageItem | 개발 브랜치 JSONL, 선택 필드 주의 |
| O31 | [App Server README](https://raw.githubusercontent.com/openai/codex/main/codex-rs/app-server/README.md) | Managed human command checkpoints | 개발 브랜치, App Server의 실험 옵션 |
| O32 | [Agents SDK tracing](https://openai.github.io/openai-agents-js/guides/tracing/) | 서버와 테스트 기본값, export loop | JS Agents SDK 전용 |
| O33 | [Codex release 0.180.0](https://github.com/openai/codex/releases/tag/rust-v0.180.0) | New features, approvals, exec | 조회 시 latest 연결 대상, 설치본 별도 |
| O34 | [Permissions](https://learn.chatgpt.com/docs/permissions) | Profiles, scope and enforcement | 베타 및 네트워크 통제 예외 |
| O35 | [SIWC Models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) | 모델, HTTP, 스트림 종료 | 플랜 사용 경로 |
| O36 | [SIWC 개발 예제](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt) | Paste Perfect, Usage policy | 2026-09-28 예제, 최신 약관 우선 |
| O37 | [SIWC Preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) | Responses, App Server behavior | 프리뷰 제약을 일반 API와 분리 |
| O38 | [SIWC Errors and recovery](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery) | 승인 거절, 한도, 끊김 | 경로별 오류·재시도 차이 |
| O39 | [SIWC UI/UX guidelines](https://developers.openai.com/siwc/ui-ux-guidelines) | 사용량·플랜·오류 표시 | 실제 SIWC 도입 시 별도 적용 |
| O40 | [Data controls in the OpenAI platform](https://developers.openai.com/api/docs/guides/your-data) | 보존 유형과 제한 조건 | 일반 API 기준, 개인 구독으로 확대 금지 |
