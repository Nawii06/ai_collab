import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { verifyBudget, won } from "../core/budget.ts";
import type { Invocation, Provider, Runner, RunnerMode } from "../core/contracts.ts";
import { Blocked, inspectProfile, prepareRunner, type CliEvent, type Inspect } from "./cli.ts";
import type { StderrDetail } from "./codex-stderr.ts";
import type { ClaudeDetail, WriteOrderDetail } from "./claude-subtype.ts";
import type { PluginDetail } from "./claude-plugins.ts";
import { cleanupLabels, CliFailure, type CleanupIssue, type FailureCode, type FailureOrigin } from "./failure.ts";
import type { MockProcess } from "./mock-process.ts";
import type { Command, ProcessDriver } from "./process.ts";
import type { BlockCode } from "./readiness.ts";
import { windowsSubscriptionDriver, windowsDriver, type ModelMonitor, type WindowsTrust } from "./windows.ts";
import { AccountCleanupFailure, bindAccounts } from "./account.ts";
import { windowsUtc } from "./windows-utc.ts";
import { checkedVersions, fixedModels } from "./isolation.ts";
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
  "모델 요청은 최대 4건입니다. 제공자별 2건을 넘지 않습니다. 구독량이 소모되며 추가 결제·크레딧 차감 가능성이 있으면 중단하세요.",
  "실행 전후 두 공식 사용량 화면에서 구독 잔여량·보유 크레딧·자동 충전·추가 결제 내역을 확인하세요.",
].join("\n");

type Totals = { eligible: number; amount: number };
type Dispatch = { job: Invocation; runner: Runner; draft: boolean };
type CleanupRecord = { provider: Provider; purpose: Command["purpose"]; issues: readonly CleanupIssue[] };
type FirstSignal = {
  code: FailureCode | BlockCode;
  provider?: Provider;
  origin?: FailureOrigin;
  signalKind?: NonNullable<CliFailure["signalKind"]>;
  stderrDetail?: StderrDetail;
  claudeDetail?: ClaudeDetail;
  writeOrder?: WriteOrderDetail;
  pluginDetail?: PluginDetail;
};
type Report = {
  mode: RunnerMode;
  modelCalls: number;
  events: CliEvent[];
} & (
  | { status: "completed"; result: Totals; overlapMs?: number }
  | { status: "blocked" | "failed" | "cancelled"; code: BlockCode | FailureCode; message: string;
      origin?: FailureOrigin; stderrDetail?: StderrDetail; claudeDetail?: ClaudeDetail; writeOrder?: WriteOrderDetail;
      signalKind?: NonNullable<CliFailure["signalKind"]>; pluginDetail?: PluginDetail;
      firstSignal?: FirstSignal; cleanup?: CleanupRecord[] }
);

const providerLabels = { codex: "Codex", claude: "Claude Code" };

// 정리 오류가 있어도 최초 중단 근거를 함께 보고한다. 원본 예외나 공급자의 오류 문구는 복제하지 않는다.
function cleanupReport(records: CleanupRecord[], first?: CliFailure | Blocked, source?: Provider) {
  let firstSignal: FirstSignal | undefined;
  let summary = "정리 전 중단 신호 기록 없음";
  if (first && first.code !== "cleanup") {
    const safe = first instanceof CliFailure ? CliFailure.copy(first) : new Blocked(first.provider, first.code);
    const provider = safe instanceof Blocked ? safe.provider : source;
    firstSignal = { code: safe.code, ...(provider ? { provider } : {}) };
    if (safe instanceof CliFailure) {
      if (safe.origin) firstSignal.origin = safe.origin;
      if (safe.signalKind) firstSignal.signalKind = safe.signalKind;
      if (safe.stderrDetail) firstSignal.stderrDetail = safe.stderrDetail;
      if (safe.claudeDetail) firstSignal.claudeDetail = safe.claudeDetail;
      if (safe.writeOrder) firstSignal.writeOrder = safe.writeOrder;
      if (safe.pluginDetail) firstSignal.pluginDetail = safe.pluginDetail;
    }
    summary = "[최초 중단] " + (provider ? providerLabels[provider] + " " : "") + safe.message;
  }
  const details = records.map(({ provider, purpose, issues }) =>
    "[정리 실패] " + providerLabels[provider] + (purpose === "auth" ? " 인증 " : " 모델 ") +
    issues.map(issue => cleanupLabels[issue]).join(" · "));
  return { ...(firstSignal ? { firstSignal } : {}), cleanup: records, message: [summary, ...details].join("\n") };
}

function accountCleanupReport(error: AccountCleanupFailure) {
  return cleanupReport([{ provider: error.provider, purpose: "auth", issues: error.issues }],
    error.primary, error.primary?.code === "cancelled" ? undefined : error.provider);
}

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

export class TrialLimit {
  #attempts = { codex: 0, claude: 0 };
  get total() { return this.#attempts.codex + this.#attempts.claude; }
  reserve(provider: Provider) {
    if (this.total >= 4 || this.#attempts[provider] >= 2 ||
        (["codex", "claude", "claude", "codex"] as const)[this.total] !== provider) throw new CliFailure("denied");
    this.#attempts[provider]++;
  }
}

export function firstPairMonitor(inspect: Inspect, now = () => process.hrtime.bigint()) {
  const start: Partial<Record<Provider, bigint>> = {};
  const end: Partial<Record<Provider, bigint>> = {};
  const monitor: ModelMonitor = {
    beforeLaunch(provider) {
      // 경로·작업 공간 검사 중 한쪽 조건이 바뀌었거나 이미 종료됐다면 전송하지 않는다.
      for (const p of ["codex", "claude"] as const) {
        if (inspectProfile(p, inspect).version !== checkedVersions[p]) throw new CliFailure("denied");
      }
      if (start[provider] === undefined && (end.codex !== undefined || end.claude !== undefined)) {
        throw new CliFailure("no_overlap");
      }
    },
    started(provider) { start[provider] ??= now(); },
    exited(provider) { end[provider] ??= now(); },
  };
  function overlapMs() {
    if (start.codex === undefined || start.claude === undefined || end.codex === undefined || end.claude === undefined) {
      throw new CliFailure("no_overlap");
    }
    const later = start.codex > start.claude ? start.codex : start.claude;
    const earlier = end.codex < end.claude ? end.codex : end.claude;
    if (earlier <= later) throw new CliFailure("no_overlap");
    return Number(earlier - later) / 1_000_000;
  }
  return { monitor, overlapMs };
}

async function exchange(driver: ProcessDriver, inspect: Inspect, parent: AbortSignal, accounts?: Accounts,
  pair?: ReturnType<typeof firstPairMonitor>): Promise<Report> {
  const mode = driver.mode;
  const strictModelOutput = mode === "live" || driver.strictModelOutput === true;
  const taskId = randomUUID();
  const events: CliEvent[] = [];
  const cleanup: CleanupRecord[] = [];
  const limit = new TrialLimit();
  const stop = new AbortController();
  const signal = AbortSignal.any([parent, stop.signal]);
  let risk: CliFailure | Blocked | undefined;
  let riskSource: Provider | undefined;
  function interrupt(error: CliFailure | Blocked, provider?: Provider) {
    if (!risk) {
      risk = error;
      riskSource = provider;
    }
    stop.abort();
  }
  const counted: ProcessDriver = {
    mode, strictModelOutput,
    onClaudeTrace(trace) { driver.onClaudeTrace?.(trace); },
    onRisk(error, provider) {
      interrupt(error, provider);
    },
    onCleanupFailure(error, provider, purpose) {
      cleanup.push({ provider, purpose, issues: error.issues });
      // 상대 취소는 최초 원인을 대체하지 않는다. 사용자 취소 시에는 제공자를 추정하지 않는다.
      if (!risk && parent.aborted) interrupt(new CliFailure("cancelled"));
      else interrupt(error.primary ?? error, provider);
    },
    run(command, cancel, output, events) {
      if (signal.aborted || cancel.aborted) throw new CliFailure("cancelled");
      if (command.purpose === "model") limit.reserve(command.provider);
      return driver.run(command, cancel, output, events);
    },
  };
  try {
    if (signal.aborted) throw new CliFailure("cancelled");
    if (mode === "live" && (!accounts || !pair)) throw new CliFailure("denied");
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
      if (limit.total === 1) inspectPair(job.provider);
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
    if (mode === "live") windowsUtc.now();
    const writer = draft();
    const reviewer = verify();
    const parallel = async (dispatch: Dispatch) => {
      try { return await send(dispatch); }
      catch (error) {
        if (strictModelOutput) {
          interrupt(error instanceof Blocked || error instanceof CliFailure ? error : CliFailure.unexpected("internal"),
            parent.aborted ? undefined : dispatch.job.provider);
        } else if (error instanceof Blocked ||
            (error instanceof CliFailure && !["cancelled", "mismatch", "malformed"].includes(error.code))) {
          interrupt(error);
        }
        throw error;
      }
    };
    const [first, second] = await Promise.allSettled([parallel(writer), parallel(reviewer)]);
    // 두 트리의 종료와 작업 폴더 회수까지 기다려 한쪽의 늦은 정리 실패도 포함한다.
    if (risk) throw risk;
    if (first.status === "rejected") throw first.reason;
    if (second.status === "rejected") throw second.reason;
    const overlapMs = pair?.overlapMs();
    const review = await prepare("claude", "초안을 대조하고 정정하세요. " + JSON.stringify(first.value));
    if (accounts) await accounts.verify();
    const checked = await send(review());
    const revise = await prepare("codex", "검토 결과를 반영해 확정하세요. " + JSON.stringify(checked));
    if (accounts) await accounts.verify();
    const result = await send(revise());
    if (accounts) await accounts.verify();
    return { mode, modelCalls: limit.total, events, status: "completed", result,
      ...(overlapMs === undefined ? {} : { overlapMs }) };
  } catch (error) {
    if (error instanceof AccountCleanupFailure) {
      return { mode, modelCalls: limit.total, events, status: "failed", code: "cleanup", ...accountCleanupReport(error) };
    }
    if (cleanup.length) {
      return { mode, modelCalls: limit.total, events, status: "failed", code: "cleanup",
        ...cleanupReport(cleanup, risk, riskSource) };
    }
    const cause = error instanceof Blocked || error instanceof CliFailure ? error : new CliFailure("denied");
    const status = cause.code === "cancelled" ? "cancelled"
      : cause instanceof Blocked || ["denied", "account_changed", "account_unknown", "billing", "limit",
        "model_unavailable", "subscription_unknown"].includes(cause.code) ? "blocked" : "failed";
    const source = cause instanceof Blocked ? cause.provider : cause.code === risk?.code ? riskSource : undefined;
    const prefix = source === "codex" ? "Codex " : source === "claude" ? "Claude Code " : "";
    return { mode, modelCalls: limit.total, events, status, code: cause.code, message: prefix + cause.message,
      ...(cause instanceof CliFailure && cause.origin ? { origin: cause.origin } : {}),
      ...(cause instanceof CliFailure && cause.signalKind ? { signalKind: cause.signalKind } : {}),
      ...(cause instanceof CliFailure && cause.pluginDetail ? { pluginDetail: cause.pluginDetail } : {}),
      ...(cause instanceof CliFailure && cause.stderrDetail ? { stderrDetail: cause.stderrDetail } : {}),
      ...(cause instanceof CliFailure && cause.claudeDetail ? { claudeDetail: cause.claudeDetail } : {}),
      ...(cause instanceof CliFailure && cause.writeOrder ? { writeOrder: cause.writeOrder } : {}) };
  } finally {
    accounts?.close();
  }
}

export function runMockTrial(driver: MockProcess, inspect: Inspect, signal = new AbortController().signal, accounts?: Accounts) {
  if (driver.mode !== "mock") throw new CliFailure("denied");
  return exchange(driver, inspect, signal, accounts);
}

// 신뢰 경로와 점검 근거는 승인된 호스트에서만 주입한다. 명령행이나 환경 변수로 받지 않는다.
export type VerifiedSetup = Readonly<{
  trust: WindowsTrust;
  inspect: Inspect;
  usage: UsageCheck;
  confirm: (ask: (question: string) => Promise<string>) => Promise<void>;
}>;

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
    // 의존성 또는 시계 장애는 상대 요청이나 계정 조회를 시작하기 전에 차단한다.
    windowsUtc.now();
    const inspect: Inspect = subscriptionInspector(provider => {
      const profile = setup.inspect(provider);
      if (profile.executable !== trust.executables[provider]) throw new CliFailure("denied");
      return profile;
    }, setup.usage);
    const identity = windowsSubscriptionDriver(trust);
    const pair = firstPairMonitor(inspect);
    const launches = { codex: 0, claude: 0 };
    const driver = windowsDriver(trust, {
      ...pair.monitor,
      started(provider) {
        pair.monitor.started(provider);
        console.log("[모델 프로세스 시작]", provider, ++launches[provider] + "/2");
      },
      exited(provider) {
        pair.monitor.exited(provider);
        console.log("[모델 프로세스 종료]", provider);
      },
      claudeStopped(home, cache) {
        const states = { absent: "없음", empty: "비어 있음", populated: "항목 있음", unverified: "확인 불가" };
        console.log("[Claude 중단 후 격리]", home === "clear" ? "전용 홈 통과" : "전용 홈 확인 불가",
          "· 임시 플러그인 폴더", states[cache]);
      },
    });
    driver.onClaudeTrace = ({ refresh, timedRefresh, stage, result }) => {
      const stages = { none: "없음", init: "초기화", rate_limit: "한도", assistant: "답변" };
      console.log("[Claude 검사 통과 지점]", "첫 갱신", timedRefresh ? "기록 시각 포함 통과" : refresh ? "기본형 통과" : "통과 기록 없음",
        "· 마지막 단계", result ? "결과 사건" : stages[stage],
        "· 갱신 후 세션 대조", refresh && stage !== "none" ? "표시 단계까지 일치" : "통과 기록 없음");
    };
    const permission = await terminal.question(
      "두 구독의 계정·작업 공간과 Codex 모델 목록·한도·크레딧을 조회합니다. 공식 서비스와 통신할 수 있습니다. " +
      "모델 호출 없이 조회하려면 '계정 확인'을 입력하세요. ", { signal: controller.signal });
    if (permission !== "계정 확인") return denied("계정 상태 조회 동의가 없어 중단했습니다.");
    await setup.confirm(question => terminal.question(question, { signal: controller.signal }));
    accounts = await bindAccounts(identity, inspect, controller.signal);
    const reply = await terminal.question(disclosure +
      "\n양쪽 자동 충전 꺼짐, Claude 모델 선택 가능·세션 및 주간 한도 남음·사용 크레딧 꺼짐이 모두 확인돼야 합니다." +
      "\n본인 구독·추가 과금 차단을 확인하고 이 시험 한 번에 동의하면 '예산 A 승인'을 입력하세요. ",
      { signal: controller.signal });
    if (reply !== "예산 A 승인") return denied("시험 승인이 없어 중단했습니다.");
    const report = await exchange(driver, inspect, controller.signal, accounts, pair);
    for (const event of report.events) {
      // 검증된 인원·금액만 출력한다. CLI 원문과 계정 정보는 포함하지 않는다.
      console.log("[검산 완료]", event.source, event.summary);
    }
    return report;
  } catch (error) {
    if (error instanceof AccountCleanupFailure) {
      return { mode: "live", modelCalls: 0, events: [], status: "failed", code: "cleanup", ...accountCleanupReport(error) };
    }
    if (error instanceof CliFailure || error instanceof Blocked) return denied(error.message);
    return denied("대화형 승인을 확인할 수 없습니다.");
  } finally {
    accounts?.close();
    terminal.close();
  }
}
