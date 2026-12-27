const messages = {
  malformed: "CLI 응답의 문자 인코딩 또는 JSON 형식이 잘못됐습니다.",
  incomplete: "최종 응답 또는 정상 종료 사건이 누락됐습니다.",
  mismatch: "제공자의 인원 또는 금액이 로컬 검산 결과와 다릅니다.",
  provider_error: "제공자가 오류를 보고했습니다.",
  exit: "실행기가 비정상 종료됐습니다.",
  limit: "사용 한도가 소진됐습니다.",
  expired: "인증이 만료됐습니다.",
  billing: "추가 과금 가능성이 있어 중단했습니다.",
  model_unavailable: "승인된 모델과 추론 강도 조합을 확인하지 못했습니다.",
  subscription_unknown: "구독 한도나 크레딧 차단 근거가 불충분합니다.",
  account_unknown: "구독 계정과 작업 공간을 확인할 수 없어 승인을 무효화했습니다.",
  account_changed: "계정, 구독 또는 작업 공간이 바뀌어 승인이 만료됐습니다. 다시 확인하세요.",
  tool: "허용하지 않은 도구 실행 사건을 감지했습니다.",
  timeout: "실행 제한 시간을 초과했습니다.",
  overflow: "표준 출력과 표준 오류의 합계가 제한을 초과했습니다.",
  cancelled: "실행을 취소했습니다.",
  process: "실행기를 시작하거나 통신할 수 없습니다.",
  cleanup: "실행기 또는 작업 공간 정리를 확인하지 못했습니다.",
  denied: "실행 조건을 확인할 수 없어 보류했습니다.",
};

export type FailureCode = keyof typeof messages;

// 공급자 출력, 경로, 예외 원문은 호출자에게 전달하지 않는다.
export class CliFailure extends Error {
  readonly code: FailureCode;

  constructor(code: FailureCode) {
    super(messages[code]);
    this.code = code;
  }
}
