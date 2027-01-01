import type { Provider } from "../core/contracts.ts";
import { captureCharges, chargeEvidence } from "./billing.ts";
import { memoryPort, syntheticObservation } from "./memory.ts";
import { createObservation, retainedAlarmRisk } from "./observation.ts";
import { assess, type Reason } from "./policy.ts";
import { data, matches } from "./records.ts";
import { prepareTransfer, syntheticTransfer } from "./transfer.ts";
import { prepareRecordedSimulation, prepareSimulation, type Checkpoint } from "./trial.ts";
import type { ResearchJournal } from "./journal.ts";
import { createUsageHistory } from "./usage-history.ts";

type Codex = "codex-cli" | "codex-app-server";
type Claude = "claude-cli" | "claude-sdk";
type At = `${Provider}.${Checkpoint}`;
type Risk = { at: At; owner: Provider | "pair"; field: string; state: Reason["state"] };
type Trial = ReturnType<ReturnType<typeof prepareSimulation>>;
const parties = ["codex", "claude"] as const;
type Fixture = {
  codex: ReturnType<typeof syntheticObservation>;
  claude: ReturnType<typeof syntheticObservation>;
  sharing: ReturnType<typeof syntheticTransfer>;
  // 대역의 실제 send 횟수와 따로 관측할 가상 내부 요청 계수다.
  requests: Record<Provider, number>;
  alarms: Record<Provider, unknown>;
};
type Options = {
  journal?: ResearchJournal;
  inject?: (at: At, fixture: Fixture) => void;
  history?: (at: At, sequence: number) => unknown;
  close?: Partial<Record<Provider, { exitCode: number | null; cleaned: boolean | null }>>;
};

// 두 단독 메모리 시도를 겹쳐 공통 중단을 검증한다. 전송·확정 권한은 한쪽에서 다른 쪽으로 넘기지 않는다.
// 원장에는 바깥 시도 한 건만 발급한다. 상대가 실행되는 동안 이 예약은 항상 IN_FLIGHT다.
export function runCompoundTrial(codex: Codex, claude: Claude, attempt: number, options: Options = {}) {
  const { journal, inject, close } = options;
  const usage = "history" in options ? createUsageHistory(codex, attempt) : null;
  let sequence = 0;
  const checkSharing = prepareTransfer(codex, claude, attempt);
  const cancel = new AbortController();
  const sent = { codex: 0, claude: 0 };
  const aborted = { codex: false, claude: false };
  const lastAlarm: Record<Provider, unknown> = { codex: null, claude: null };
  const pinned: Partial<Record<Provider, number[]>> = {};
  const risks: Risk[] = [];
  let peer: Trial | undefined;
  let started = false;
  let point: At = "codex.prepare";

  function stop(owner: Risk["owner"], field: string, state: Reason["state"] = "fail") {
    if (!risks.some(r => r.owner === owner && r.field === field)) {
      risks.push(Object.freeze({ at: point, owner, field, state }));
    }
    if (!cancel.signal.aborted) cancel.abort();
  }

  function portFor(owner: Provider) {
    return memoryPort(owner, attempt, owner === "codex" ? codex : claude, {
      cancel: cancel.signal,
      onOpen(signal) {
        signal.addEventListener("abort", () => {
          aborted[owner] = true;
          if (!cancel.signal.aborted) stop(owner, "execution");
        }, { once: true });
      },
      onSend() {
        sent[owner]++;
        fixture.requests[owner]++;
      },
      close() {
        point = `${owner}.close`;
        const result = close?.[owner] ?? { exitCode: 0, cleaned: true };
        if (result.exitCode !== 0) stop(owner, "exit", result.exitCode == null ? "unknown" : "fail");
        if (result.cleaned !== true) stop(owner, "cleanup", result.cleaned == null ? "unknown" : "fail");
        return result;
      },
    });
  }
  const ports = { codex: portFor("codex"), claude: portFor("claude") };
  const fixture: Fixture = {
    codex: syntheticObservation(ports.codex.target), claude: syntheticObservation(ports.claude.target),
    sharing: syntheticTransfer(codex, claude, attempt),
    requests: { codex: 0, claude: 0 }, alarms: { codex: null, claude: null },
  };

  // 같은 검사에서 두 제공자와 여섯 승인 근거를 끝까지 대조하되 첫 거절 즉시 두 신호를 취소한다.
  // 동시 신호는 현재 검사 중인 쪽, 상대, 공유 승인 순이다. 원문이나 사용자 입력 키를 반환하지 않는다.
  function inspect(owner: Provider, stage: Checkpoint) {
    point = `${owner}.${stage}`;
    // 취소 뒤 실행 단계는 다시 열지 않는다. 이미 열린 대역의 종료·사후 계량에서만
    // 새 관측을 받고, 관측 예외가 있어도 지금까지 들어온 비용 신호는 검사한다.
    const sampling = !cancel.signal.aborted || stage === "close" || stage === "immediate" || stage === "settled";
    if (sampling && inject) {
      try { if (inject(point, fixture) !== undefined) stop("pair", "injection"); }
      catch { stop(owner, "inspection", "unknown"); }
    }
    let current: unknown;
    if (sampling && usage) {
      // 이력 콜백은 같은 관측 객체를 제자리에서 바꿀 수 있다. 조회 전후의 발행 원본을
      // 각각 검사하고, 한 번 내린 취소와 실행별 비용 판정은 정상화돼도 되돌리지 않는다.
      const before: Risk[] = [], after: Risk[] = [];
      let history: readonly string[] = [];
      const collect = (batch: Risk[]): typeof stop => (side, field, state = "fail") => {
        batch.push({ at: point, owner: side, field, state });
        if (!cancel.signal.aborted) cancel.abort();
      };
      try {
        inspectFixture(owner, sampling, collect(before));
        // 취소 후에도 이미 시작한 관측 한 건은 마친다. 이력만으로 정산을 발급하지 않는다.
        let frame: unknown;
        try { frame = options.history?.(point, ++sequence); }
        catch { frame = null; }
        history = usage.receive(frame).risks;
        if (history.length && !cancel.signal.aborted) cancel.abort();
        current = inspectFixture(owner, sampling, collect(after));
      } finally {
        // 같은 위험이 양쪽 표본에 남으면 기존 동시 판정 순서(이력 우선)를 유지한다.
        // 조회 중 사라진 위험은 후발 오류보다 먼저 보고한다. 예외도 앞선 관측을 지우지 않는다.
        const simultaneous = history.length > 0 && before.every(b =>
          after.some(a => a.owner === b.owner && a.field === b.field && a.state === b.state));
        if (!simultaneous) {
          for (const r of before) stop(r.owner, r.field, r.state);
        }
        for (const risk of history) stop("codex", "history." + risk, risk === "missing" ? "unknown" : "fail");
        for (const r of after) stop(r.owner, r.field, r.state);
      }
    } else {
      current = inspectFixture(owner, sampling, stop);
    }
    if (owner === "claude" && journal && !cancel.signal.aborted) journal.assertReserved(codex, attempt);
    return current;
  }

  function inspectFixture(owner: Provider, sampling: boolean, reject: typeof stop) {
    const order = owner === "codex" ? parties : ["claude", "codex"] as const;
    const now = Math.max(ports.codex.now(), ports.claude.now());
    const sample = data(fixture);
    const requests = data(sample.requests);
    const alarms = data(sample.alarms);
    if (!matches(sample, { codex: sample.codex, claude: sample.claude, sharing: sample.sharing,
      requests: sample.requests, alarms: sample.alarms }) ||
        !matches(alarms, { codex: alarms.codex, claude: alarms.claude }) ||
        Object.keys(requests).some(key => key !== "codex" && key !== "claude")) reject("pair", "schema");
    for (const side of order) {
      const target = ports[side].target;
      // 같은 경보가 다음 표본에 계속 남아 있어도 새 사건으로 재발행하지 않는다.
      const changed = alarms[side] !== lastAlarm[side];
      if (sampling) lastAlarm[side] = alarms[side];
      if (sampling && changed && alarms[side] !== null) {
        // 첫 개발 단위의 관측은 위험 진단에만 쓴다. 정상 사건을 끼워도 권한이 생기지 않는다.
        const probe = createObservation(target.channel, attempt, 1, "stream", now);
        probe.receive(probe.issue(alarms[side], now));
        reject(side, "event." + (probe.snapshot().firstRisk ?? "unexpected"));
      } else if (sampling && cancel.signal.aborted && alarms[side] !== null) {
        const risk = retainedAlarmRisk(target.channel, alarms[side], now);
        if (risk) reject(side, "event." + risk);
      }
      const checked = assess(target, sample[side], now, pinned[side]);
      if (sent[side]) captureCharges(ports[side].binding, sample[side], checked.reasons);
      pinned[side] ??= checked.times;
      for (const reason of checked.reasons) reject(side, reason.field, reason.state);
      const observed = requests[side];
      if (typeof observed !== "number" || !Number.isSafeInteger(observed) || observed < 0) {
        reject(side, "requests.unknown", "unknown");
      } else if (observed !== sent[side]) {
        reject(side, observed > sent[side] ? "requests.extra" : "requests.lost");
      }
    }
    const sharing = checkSharing(sample.sharing, now);
    for (const reason of sharing.reasons) {
      if (reason.field !== "revoked") reject("pair", "sharing." + reason.field, reason.state);
    }
    if (sharing.status !== "PASS" && !cancel.signal.aborted) reject("pair", "sharing.revoked");
    // 정상 판정에 한해 순수 자료로 복제할 수 있는지 확인한다. 접근자는 앞선 필드 검사에서 거절한다.
    // 이미 검사한 상대 근거를 열거 중 바꿀 수 있는 Proxy는 이 경계를 통과하지 못한다.
    if ((inject || usage) && !cancel.signal.aborted) {
      try { structuredClone(fixture); }
      catch { reject("pair", "schema"); }
    }
    return sample[owner];
  }

  function observe(owner: Provider, stage: Checkpoint): unknown {
    try {
      const current = inspect(owner, stage);
      if (owner === "codex" && stage === "receive" && !started && !cancel.signal.aborted) {
        started = true;
        // 첫 수신 기회에서 상대 시도를 실행한다. 이때 바깥 실행기는 아직 종료되지 않았다.
        peer = prepareSimulation("claude", attempt, claude)({
          ...ports.claude, observe: at => observe("claude", at),
        });
        if (peer.status !== "PASS") stop("claude", "trial." + peer.firstStop);
        point = "codex.receive";
        return inspect(owner, stage);
      }
      return current;
    } catch {
      stop(owner, "inspection", "unknown");
      return null;
    }
  }

  const execute = journal ? prepareRecordedSimulation(codex, attempt, journal) :
    prepareSimulation("codex", attempt, codex);
  const outer = execute({ ...ports.codex, observe: stage => observe("codex", stage) });
  if (outer.status !== "PASS") stop("codex", "trial." + outer.firstStop);
  // 중단 원인과 별도로, 이미 중단된 시도의 저장·거래 정리 실패도 놓치지 않는다.
  for (const reason of outer.reasons) {
    if (reason.field === "journal" || reason.field === "journal.cleanup") {
      stop("codex", "trial." + reason.field, reason.state);
    }
  }
  if (!peer && !cancel.signal.aborted) stop("claude", "not_started");
  function summary(owner: Provider, result?: Trial) {
    const { charges, unknown } = chargeEvidence(ports[owner].binding);
    return Object.freeze({ created: result?.created ?? 0, sent: result?.sent ?? 0,
      aborted: aborted[owner], exit: result?.exit ?? "NOT_RUN", cleanup: result?.cleanup ?? "NOT_RUN",
      // 상대가 먼저 종료된 뒤에도 그쪽의 비용 위험은 유지한다. 다른 쪽 청구로 돌리지 않는다.
      billing: charges.length || result?.billing === "FAIL" ? "FAIL" : unknown ? "BLOCKED" : result?.billing ?? "NOT_RUN" });
  }
  return Object.freeze({
    source: "synthetic", actual: "BLOCKED", forwarded: 0,
    status: risks.length ? "BLOCKED" : "PASS", firstRisk: risks[0] ?? null, risks: Object.freeze(risks),
    codex: summary("codex", outer), claude: summary("claude", peer),
    ...(usage ? { history: usage.snapshot() } : {}),
  } as const);
}
