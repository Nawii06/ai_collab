import { memoryPort, syntheticObservation } from "./memory.ts";
import { actualQualification } from "./policy.ts";
import { prepareSimulation } from "./trial.ts";
import { actualRoute, routeIds } from "./routes.ts";
import { prepareTransfer, syntheticTransfer } from "./transfer.ts";
import { createObservation } from "./observation.ts";
import { runCompoundTrial } from "./compound.ts";
import { createUsageHistory } from "./usage-history.ts";

export function diagnose(args: readonly string[]) {
  if (args.length) return { exitCode: 1, text: "무전송 진단은 인수·파일·실행 요청을 받지 않습니다." };
  const lines = ["[07-2 무전송 진단] 실제 계정·한도·청구 내역을 조회하지 않습니다."];
  let ok = true;
  for (const provider of ["codex", "claude"] as const) {
    const actual = actualQualification(provider);
    lines.push(`T07-A ${provider} 실제 자격 ${actual.status} · 단독 시험 ${actual.singleTrial} · 미확인 — ${actual.missing.join(", ")}`);
    const trial = prepareSimulation(provider, 1)(memoryPort(provider));
    lines.push(`T07-A ${provider} 합성 대역 ${trial.status} · 응답 ${trial.response} · 말단 ${trial.terminal} · 종료 ${trial.exit} · 정리 ${trial.cleanup} · 검산 ${trial.verification} · 모의 청구 ${trial.billing}`);
    const port = memoryPort(provider, 2);
    const refusal = prepareSimulation(provider, 2)({ ...port, observe() {
      const input = syntheticObservation(port.target);
      const risk = provider === "codex" ? { balance: "present", debit: "possible" } as const :
        { session: "expired", fallback: "possible" } as const;
      input.evidence.facts = { ...input.evidence.facts, ...risk, hardStop: "unknown" };
      return input;
    } });
    lines.push(`${provider} 합성 위험 주입 ${refusal.status} · 대역 생성 ${refusal.created}건 · 거절 사유 ${refusal.reasons.length}건`);
    lines.push(...refusal.reasons.map(r => `  ${r.field} · ${r.state === "unknown" ? "미확인" : "거부"} · ${r.label}`));
    ok &&= trial.status === "PASS" && refusal.status === "BLOCKED" && refusal.created === 0 &&
      refusal.sent === 0 && refusal.reasons.length === 3;
  }
  for (const channel of routeIds) {
    const route = actualRoute(channel);
    lines.push(`${route.name} · ${route.reviewed} 검토 · ${route.scope} · 실제 ${route.status} · ${route.singleTrial}`,
      `  ${route.gap} · 허가 기한 미확인 · 자동 반입·반출 미확인`);
    if (channel === "siwc") continue;
    const simulated = prepareSimulation(route.provider, 1, channel)(memoryPort(route.provider, 1, channel));
    const port = memoryPort(route.provider, 2, channel);
    const blocked = prepareSimulation(route.provider, 2, channel)({ ...port, observe(stage) {
      const obs = syntheticObservation(port.target);
      if (stage === "enter") {
        obs.research.enforcement!.checks.concurrentStop = false;
        obs.research.authentication!.checks.noStoredProfile = false;
        obs.evidence.facts = { ...obs.evidence.facts, quota: "exhausted", session: "expired" };
      }
      return obs;
    } });
    lines.push(`  ${channel} 대역 ${simulated.status} · 동시 소진·만료 ${blocked.status} · 생성 ${blocked.created}건`);
    ok &&= simulated.status === "PASS" && blocked.firstStop === "enter" && blocked.created === 0 &&
      blocked.sent === 0 && blocked.reasons.length === 4;
  }
  // 합성 관측은 단독 대역과 별개다. 판정 결과를 승인 입력으로 돌려주지 않는다.
  const probe = createObservation("claude-cli", 1, 1, "stream", 10);
  probe.receive(probe.issue({ type: "system", subtype: "api_retry", attempt: 1 }, 10));
  probe.receive(probe.issue({ type: "result", subtype: "success", is_error: false, result: "sample" }, 11));
  const observed = probe.finish(1, false, 12);
  const stopped = observed.state === "blocked" && observed.firstRisk === "retry" &&
    observed.lateSuccess && !observed.terminalObserved && observed.exit === "failed" && observed.cleanup === "failed";
  ok &&= stopped;
  lines.push("C-2 합성 사건 · 재시도 뒤 지연 성공 거부와 종료·정리 오류 분리 " + (stopped ? "통과" : "실패"));
  const pair = ["codex-cli", "claude-cli", 1] as const;
  const proofs = syntheticTransfer(...pair);
  const inspect = prepareTransfer(...pair);
  const approved = inspect(proofs, 10);
  const withdrawn = inspect({ ...proofs, toCodex: { ...proofs.toCodex, receiver: null } }, 11);
  lines.push(`양방향 전달 허용 근거 대역 ${approved.status} · 수신 허가 누락 ${withdrawn.status} · 실제 ${approved.actual} · 전송 ${approved.sent}건`);
  ok &&= approved.status === "PASS" && withdrawn.status === "BLOCKED";
  const combined = runCompoundTrial("codex-app-server", "claude-sdk", 1, {
    inject(at, sample) {
      if (at === "claude.receive") {
        sample.claude.runtime.billing.balance = 1;
        sample.codex.runtime.identity.session = "expired";
        sample.sharing.toCodex.user.state = "revoked";
      }
    },
  });
  const halted = combined.status === "BLOCKED" && combined.firstRisk?.field === "runtime.billing.balance" &&
    combined.risks.some(r => r.field === "runtime.identity.session") &&
    combined.risks.some(r => r.field === "sharing.toCodex.user") &&
    combined.codex.aborted && combined.claude.aborted && combined.forwarded === 0;
  lines.push("C-2 복합 위험 · 잔액 발생·인증 만료·공유 철회 동시 감지, 양쪽 중단 및 전달 0건 " +
    (halted ? "통과" : "실패"));
  ok &&= halted;
  const account = createUsageHistory("codex-app-server", 1);
  const initial = { source: "synthetic/account-history/1", channel: "codex-app-server", attempt: 1,
    sequence: 1, at: 1, window: 1, postedWindow: null, basis: "remaining", percent: 80,
    unit: "credit", balance: "1.25", autoReload: false };
  account.receive(initial);
  account.receive({ ...initial, sequence: 2, at: 2, percent: 79, balance: "1" });
  account.receive({ ...initial, sequence: 3, at: 3, window: 2, percent: 100, balance: "1" });
  const report = account.receive({ ...initial, sequence: 4, at: 4, window: 2, postedWindow: 1,
    percent: 100, balance: "0.75" });
  const safe = report.firstRisk === "held" && report.concurrentDrops === 1 && report.afterResetDrops === 1 &&
    report.priorWindowDrops === 1 && report.attribution === "unknown" && report.settlement === "unverified";
  lines.push("C-2 합성 계정 이력 · 보유분·동시 감소·초기화 뒤 이전 창 반영 감지 " +
    (safe ? "통과" : "실패") + " · 개별 차감 귀속 및 정산 미확인");
  ok &&= safe;
  const delayed = prepareSimulation("codex", 1, "codex-cli")(memoryPort("codex", 1, "codex-cli", {
    settlement: { pending: true, deliveries: [] },
  }));
  const deferred = delayed.status === "BLOCKED" && delayed.billing === "BLOCKED" && delayed.exit === "PASS" &&
    delayed.response === "PASS" && delayed.verification === "PASS" && delayed.sent === 1 && !delayed.result;
  lines.push("C-2 합성 정산 · 정상 종료와 검산 뒤에도 미반영 시 " + (deferred ? "최종 보류 · 재송신 0건" : "검사 실패"));
  ok &&= deferred;
  for (const channel of ["claude-cli", "claude-sdk"] as const) {
    // 구독 로그인과 한도 표시는 정상으로 두고 실행 계층의 선택만 어긋나게 한다.
    const conflict = runCompoundTrial("codex-cli", channel, 1, {
      inject(at, sample) {
        if (at !== "codex.prepare") return;
        const selection = sample.claude.runtime.selection!;
        selection.credential = "api-key";
        selection.payer = "organization";
      },
    });
    const denied = conflict.status === "BLOCKED" && conflict.firstRisk?.field === "runtime.selection.credential" &&
      conflict.risks.some(r => r.field === "runtime.selection.payer") &&
      conflict.codex.created + conflict.claude.created + conflict.codex.sent + conflict.claude.sent === 0;
    lines.push("C-2 합성 " + channel + " · 구독 로그인 중 키 우선·조직 청구 충돌 " +
      (denied ? "차단 · 양쪽 생성·송신 0건" : "검사 실패"));
    ok &&= denied;
  }
  lines.push("대역 이력은 이 앱의 메모리에서만 처리합니다. 공식 도구·서비스의 저장·삭제 여부는 미확인입니다.",
    "일반 빌드와 실연동 잠금은 유지됩니다.");
  return { exitCode: ok ? 0 : 1, text: lines.join("\n") };
}

if (import.meta.main) {
  console.error("직접 진단은 차단했습니다. 격리된 check:qualification 또는 check:research를 사용하세요.");
  process.exitCode = 1;
}
