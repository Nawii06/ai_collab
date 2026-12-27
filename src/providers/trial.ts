import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { verifyBudget, won } from "../core/budget.ts";
import type { Invocation, Mode, Provider, Runner } from "../core/contracts.ts";
import { Blocked, inspectProfile, prepareRunner, type CliEvent, type Inspect } from "./cli.ts";
import { CliFailure, type FailureCode } from "./failure.ts";
import type { MockProcess } from "./mock-process.ts";
import type { ProcessDriver } from "./process.ts";
import type { BlockCode } from "./readiness.ts";
import { windowsSubscriptionDriver, windowsDriver, type WindowsTrust } from "./windows.ts";
import { bindAccounts } from "./account.ts";
import { fixedModels } from "./isolation.ts";
import { subscriptionInspector, type UsageCheck } from "./readiness.ts";

const sample = { applicants: 10, cancelled: 1, unitPrice: 2_000_000 };
const expected = verifyBudget(sample);
const input = `합성 예산 A(신청 ${sample.applicants}명, 취소 ${sample.cancelled}명, 1인당 ${won(sample.unitPrice)})`;
const format = '지급 대상 인원과 금액을 {"eligible":정수,"amount":정수} 형식의 JSON으로만 답하세요.';

export const disclosure = [
  "두 CLI의 구독 로그인 상태를 확인합니다. 양쪽에 전달할 자료는 " + input + "입니다.",
  "고정 모델은 " + fixedModels.codex.model + " / " + fixedModels.codex.effort + " 및 " +
    fixedModels.claude.model + " / " + fixedModels.claude.effort + "입니다. 하위 에이전트·도구·Fast 모드는 허용하지 않습니다.",
  "Codex 초안과 Claude 검산을 동시에 요청합니다. 초안의 인원·금액만 Claude에 보내고 검토한 인원·금액만 Codex에 보냅니다.",
  "모델 요청은 최대 4건입니다. 구독량이 소모되며 추가 결제·크레딧 차감 가능성이 있으면 중단하세요.",
  "실행 전후 두 공식 사용량 화면에서 구독 잔여량·보유 크레딧·자동 충전·추가 결제 내역을 확인하세요.",
].join("\n");

type Totals = { eligible: number; amount: number };
type Dispatch = { job: Invocation; runner: Runner; draft: boolean };
type Report = {
  mode: Mode;
  modelCalls: number;
  events: CliEvent[];
} & (
  | { status: "completed"; result: Totals }
  | { status: "blocked" | "failed" | "cancelled"; code: BlockCode | FailureCode; message: string }
);

// 원문이나 임의 숫자를 상대에게 넘기지 않는다. 초안만 취소 전 금액을 허용한다.
function extract(text: string, draft: boolean): Totals {
  let row: unknown;
  try { row = JSON.parse(text); } catch { throw new CliFailure("malformed"); }
  if (!row || typeof row !== "object" || !("eligible" in row) || !("amount" in row)) {
    throw new CliFailure("malformed");
  }
  const { eligible, amount } = row;
  if (eligible === expected.eligible && amount === expected.amount) return { eligible, amount };
  if (draft && eligible === sample.applicants && amount === sample.applicants * sample.unitPrice) {
    return { eligible, amount };
  }
  throw new CliFailure("mismatch");
}

type Accounts = Awaited<ReturnType<typeof bindAccounts>>;

async function exchange(driver: ProcessDriver, inspect: Inspect, signal: AbortSignal, accounts?: Accounts): Promise<Report> {
  const mode = driver.mode;
  const taskId = randomUUID();
  const events: CliEvent[] = [];
  let modelCalls = 0;
  const counted: ProcessDriver = {
    mode,
    run(command, cancel, output) {
      if (command.purpose === "model") {
        if (modelCalls >= 4) throw new CliFailure("denied");
        modelCalls++;
      }
      return driver.run(command, cancel, output);
    },
  };
  try {
    if (signal.aborted) throw new CliFailure("cancelled");
    if (mode === "live" && !accounts) throw new CliFailure("denied");
    const original = { codex: inspectProfile("codex", inspect), claude: inspectProfile("claude", inspect) };
    const recheck: Inspect = provider => {
      const current = inspectProfile(provider, inspect);
      const before = original[provider];
      if (current.version !== before.version || current.executable !== before.executable) {
        throw new CliFailure("denied");
      }
      return current;
    };
    // 한쪽이라도 조건이 바뀌면 상대에게 넘기는 단계도 보류한다.
    // 대상의 인증 방식 확인과 별도로, 전송 전 두 계정이 승인 시점과 같은지 검사한다.
    const inspectPair: Inspect = provider => {
      const current = recheck(provider);
      recheck(provider === "codex" ? "claude" : "codex");
      return current;
    };
    async function prepare(provider: Provider, prompt: string, draft = false) {
      const job: Invocation = {
        provider, taskId, attemptId: randomUUID(), input: [input, prompt, format].join(" "),
        role: provider === "codex" ? "writer" : "reviewer",
      };
      const activate = await prepareRunner(counted, inspectPair, job, signal);
      return () => ({ job, runner: activate(), draft });
    }
    async function send({ job, runner, draft }: Dispatch) {
      if (signal.aborted) throw new CliFailure("cancelled");
      // 첫 두 요청은 함께 준비한다. 첫 실행을 시작한 뒤 두 번째 전송 직전에도 재확인한다.
      if (modelCalls === 1) inspectPair(job.provider);
      for await (const event of runner.run(job, signal)) {
        const result = extract(event.summary, draft);
        events.push({ ...event, mode, seq: events.length + 1, summary: JSON.stringify(result) });
        return result;
      }
      throw new CliFailure("incomplete");
    }

    // 두 인증이 모두 확인될 때까지 모델 요청은 시작하지 않는다.
    const draft = await prepare("codex", "산출표 초안을 작성하세요.", true);
    const verify = await prepare("claude", "취소 인원을 제외해 독립 검산하세요.");
    if (accounts) await accounts.verify();
    const writer = draft();
    const reviewer = verify();
    const [first, second] = await Promise.allSettled([send(writer), send(reviewer)]);
    if (first.status === "rejected") throw first.reason;
    if (second.status === "rejected") throw second.reason;
    const review = await prepare("claude", "초안을 대조하고 정정하세요. " + JSON.stringify(first.value));
    if (accounts) await accounts.verify();
    const checked = await send(review());
    const revise = await prepare("codex", "검토 결과를 반영해 확정하세요. " + JSON.stringify(checked));
    if (accounts) await accounts.verify();
    const result = await send(revise());
    if (accounts) await accounts.verify();
    return { mode, modelCalls, events, status: "completed", result };
  } catch (error) {
    const cause = error instanceof Blocked || error instanceof CliFailure ? error : new CliFailure("denied");
    const status = cause.code === "cancelled" ? "cancelled"
      : cause instanceof Blocked || ["denied", "account_changed", "account_unknown", "billing", "limit",
        "model_unavailable", "subscription_unknown"].includes(cause.code) ? "blocked" : "failed";
    const prefix = cause instanceof Blocked ? (cause.provider === "codex" ? "Codex " : "Claude Code ") : "";
    return { mode, modelCalls, events, status, code: cause.code, message: prefix + cause.message };
  } finally {
    accounts?.close();
  }
}

export function runMockTrial(driver: MockProcess, inspect: Inspect, signal = new AbortController().signal, accounts?: Accounts) {
  if (driver.mode !== "mock") throw new CliFailure("denied");
  return exchange(driver, inspect, signal, accounts);
}

// 신뢰 경로와 점검 근거는 승인된 호스트에서만 주입한다. 명령행이나 환경 변수로 받지 않는다.
export type VerifiedSetup = Readonly<{ trust: WindowsTrust; inspect: Inspect; usage: UsageCheck }>;

export async function runLiveTrial(args: readonly string[], setup?: VerifiedSetup): Promise<Report> {
  const denied = (message: string): Report => ({
    mode: "live", status: "blocked", code: "denied", message, modelCalls: 0, events: [],
  });
  if (args.length !== 1 || args[0] !== "--live") return denied("실제 시험은 별도의 실행 선택이 필요합니다.");
  if (!setup) return denied("두 공식 CLI의 설치 경로·버전·도움말 및 격리 설정이 검증되지 않았습니다.");
  if (!process.stdin.isTTY || !process.stdout.isTTY || "CI" in process.env) {
    return denied("대화형 로컬 터미널에서만 확인할 수 있습니다.");
  }

  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const controller = new AbortController();
  terminal.on("SIGINT", () => controller.abort());
  let accounts: Accounts | undefined;
  try {
    const { trust } = setup;
    const inspect: Inspect = subscriptionInspector(provider => {
      const profile = setup.inspect(provider);
      if (profile.executable !== trust.executables[provider]) throw new CliFailure("denied");
      return profile;
    }, setup.usage);
    const identity = windowsSubscriptionDriver(trust);
    const driver = windowsDriver(trust);
    const permission = await terminal.question(
      "두 구독의 계정·작업 공간과 Codex 모델 목록·한도·크레딧을 조회합니다. 공식 서비스와 통신할 수 있습니다. " +
      "모델 호출 없이 조회하려면 '계정 확인'을 입력하세요. ", { signal: controller.signal });
    if (permission !== "계정 확인") return denied("계정 상태 조회 동의가 없어 중단했습니다.");
    accounts = await bindAccounts(identity, inspect, controller.signal);
    const reply = await terminal.question(disclosure +
      "\n양쪽 자동 충전 꺼짐, Claude 모델 선택 가능·세션 및 주간 한도 남음·사용 크레딧 꺼짐이 모두 확인돼야 합니다." +
      "\n본인 구독·추가 과금 차단을 확인하고 이 시험 한 번에 동의하면 '예산 A 승인'을 입력하세요. ",
      { signal: controller.signal });
    if (reply !== "예산 A 승인") return denied("시험 승인이 없어 중단했습니다.");
    return await exchange(driver, inspect, controller.signal, accounts);
  } catch (error) {
    if (error instanceof CliFailure || error instanceof Blocked) return denied(error.message);
    return denied("대화형 승인을 확인할 수 없습니다.");
  } finally {
    accounts?.close();
    terminal.close();
  }
}
