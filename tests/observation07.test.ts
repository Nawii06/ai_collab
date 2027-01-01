import assert from "node:assert/strict";
import { test } from "node:test";
import { createObservation } from "../src/qualification/observation.ts";
import type { Channel } from "../src/qualification/observed-events.ts";
import { memoryCounts, memoryPort, syntheticObservation } from "../src/qualification/memory.ts";
import { actualQualification } from "../src/qualification/policy.ts";
import { routes } from "../src/qualification/routes.ts";
import { prepareSimulation } from "../src/qualification/trial.ts";

const at = Date.UTC(2027, 0, 1);
const channels = ["codex-cli", "codex-app-server", "claude-cli", "claude-sdk"] as const;
type Probe = ReturnType<typeof createObservation>;
function stream(channel: Channel, attempt = 1, generation = 1) {
  return createObservation(channel, attempt, generation, "stream", at);
}
function feed(probe: Probe, body: unknown, time = at) {
  probe.receive(probe.issue(body, time));
}
function rpc(method: string, params: unknown) { return { method, params }; }
const serverTurn = (status: string) => ({ threadId: "sample-thread", turn: { id: "sample-turn", status } });
const sdk = (message: unknown) => ({ kind: "message", message });
function conversation(channel: Channel): unknown[] {
  if (channel === "codex-cli") return [
    { type: "turn.started" }, { type: "item.completed", item: { type: "agent_message", text: "sample" } },
    { type: "turn.completed", usage: { input_tokens: 11, output_tokens: 22 } },
  ];
  if (channel === "codex-app-server") return [
    rpc("turn/started", serverTurn("inProgress")),
    rpc("item/completed", { threadId: "sample-thread", turnId: "sample-turn", item: { type: "agentMessage", text: "sample" } }),
    rpc("turn/completed", serverTurn("completed")),
  ];
  const events = [
    { type: "system", subtype: "init", tools: [], mcp_servers: [], apiKeySource: "none" },
    { type: "assistant", message: { content: [{ type: "text", text: "sample" }] } },
    { type: "result", subtype: "success", is_error: false, result: "sample" },
  ];
  return channel === "claude-cli" ? events : events.map(sdk);
}
function observed(channel: Channel) {
  const probe = stream(channel);
  for (const row of conversation(channel)) feed(probe, row);
  return probe.finish(0, true, at + 1);
}

for (const channel of channels) {
  const { provider } = routes[channel];
  test("T07-A · C-2 정상 대조 · 관측과 실제 자격 분리 " + channel, () => {
    const before = memoryCounts();
    const result = observed(channel);
    assert.deepEqual(result, { channel, mode: "stream", state: "observed", firstRisk: null, exit: "ok",
      cleanup: "ok", lateSuccess: false, accountObserved: false, limitsObserved: false,
      answerObserved: true, terminalObserved: true });
    assert.ok(Object.isFrozen(result));
    assert.equal(actualQualification(provider).status, "BLOCKED");
    assert.deepEqual(memoryCounts(), before);
  });

  for (const source of channels) {
    if (source === channel) continue;
    test("T07-A · 경로 혼입 거절 " + source + " → " + channel, () => {
      const probe = stream(channel);
      for (const row of conversation(source)) feed(probe, row);
      assert.equal(probe.finish(0, true, at).state, "blocked");
      assert.equal(probe.snapshot().answerObserved, false);
    });
  }

  test("D08 · 실행·세대·시도 교체와 동일 순번 재사용 " + channel, () => {
    for (const sender of [stream(channel), stream(channel, 2), stream(channel, 1, 2)]) {
      const target = stream(channel);
      const frame = sender.issue(conversation(channel)[0], at);
      target.receive(frame);
      assert.equal(target.snapshot().firstRisk, "origin");
      sender.receive(frame);
      assert.equal(sender.snapshot().firstRisk, "origin");
    }
    for (const field of ["format", "version", "seq", "generation", "attempt", "channel", "instance", "mode"]) {
      const probe = stream(channel);
      const frame = probe.issue(conversation(channel)[0], at);
      assert.ok(Object.isFrozen(frame));
      assert.equal(frame.version, routes[channel].simulationVersion);
      probe.receive({ ...frame, [field]: "changed" });
      assert.equal(probe.snapshot().firstRisk, "origin");
    }
  });

  test("D08 · 원본 순서 역전·복사·중복·미수신 " + channel, () => {
    for (const kind of ["reversed", "clone", "replay", "pending"]) {
      const probe = stream(channel);
      const frames = conversation(channel).map(body => probe.issue(body, at));
      const [start, answer] = frames;
      if (kind === "reversed") probe.receive(answer!);
      if (kind === "clone") probe.receive({ ...start! });
      if (kind === "replay") { probe.receive(start!); probe.receive(start!); }
      if (kind === "pending") {
        for (const frame of frames) probe.receive(frame);
        probe.issue({}, at);
      }
      assert.equal(probe.finish(0, true, at).firstRisk,
        kind === "pending" ? "incomplete" : kind === "reversed" ? "order" : "origin");
    }
  });

  test("D09 · 정상 본문과 독립적인 종료·정리 판정 " + channel, () => {
    for (const [exit, cleanup, first, code, state] of [
      [1, false, "exit", "failed", "failed"], [null, true, "exit", "unknown", "ok"],
      [0, null, "cleanup", "ok", "unknown"], [0, false, "cleanup", "ok", "failed"],
    ] as const) {
      const probe = stream(channel);
      for (const event of conversation(channel)) feed(probe, event);
      const result = probe.finish(exit, cleanup, at);
      assert.deepEqual([result.firstRisk, result.exit, result.cleanup, result.state], [first, code, state, "blocked"]);
      assert.deepEqual(probe.finish(0, true, at), result);
    }
  });

  test("T07-A · 관측 결과로 대역 자격·응답·정산 대체 금지 " + channel, () => {
    const summary = observed(channel);
    const run = () => prepareSimulation(provider, 1, channel);
    const denied = run()({ ...memoryPort(provider, 1, channel), observe: () => summary });
    assert.deepEqual([denied.status, denied.created, denied.sent], ["BLOCKED", 0, 0]);
    const invalid = run()(memoryPort(provider, 1, channel, { events: () => [summary] }));
    assert.equal(invalid.firstStop, "invalid_event");
    assert.equal(invalid.result, null);
    const unbilled = run()(memoryPort(provider, 1, channel, {
      measure: (stage, meter) => stage === "final" ? summary : meter,
    }));
    assert.deepEqual([unbilled.billing, unbilled.result], ["BLOCKED", null]);
  });
}

test("OA-18 · SIWC와 잘못된 판본·세대·조회 경로 차단", () => {
  assert.throws(() => createObservation("siwc", 1, 1, "stream", at));
  for (const value of [0, -1, 1.2, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => stream("codex-cli", value));
    assert.throws(() => stream("claude-sdk", 1, value));
  }
  for (const route of ["claude-cli", "codex-cli"] as const) {
    assert.throws(() => createObservation(route, 1, 1, "query", at));
  }
});

function view() {
  return {
    limitId: "codex", rateLimitReachedType: null,
    credits: { hasCredits: false, unlimited: false, balance: "0.00" },
    primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: at / 1000 + 60 },
    secondary: { usedPercent: 24, windowDurationMins: 10080, resetsAt: at / 1000 + 120 },
  };
}
const change = (rateLimits = view()) => rpc("account/rateLimits/updated", { rateLimits });
const account = () => ({ id: 2, result: { account: { type: "chatgpt", planType: "pro" } } });
const rates = () => ({ id: 4, result: { rateLimits: view(), rateLimitsByLimitId: { codex: view() } } });
function lookup() {
  const probe = createObservation("codex-app-server", 1, 1, "query", at);
  feed(probe, account());
  return probe;
}
test("OA-01·04 · 조회와 실행 통지 분리, 양쪽 보기 일치", () => {
  const probe = lookup();
  feed(probe, rates());
  const result = probe.finish(0, true, at);
  assert.ok(result.accountObserved && result.limitsObserved && !result.answerObserved);
  assert.equal(result.state, "observed");
  const mixed = lookup();
  feed(mixed, change());
  assert.equal(mixed.snapshot().firstRisk, "unexpected_notice");
  const watch = stream("codex-app-server");
  feed(watch, change());
  for (const row of conversation("codex-app-server")) feed(watch, row);
  assert.equal(watch.finish(0, true, at).state, "observed");
  assert.equal(watch.snapshot().limitsObserved, true);
});
for (const [label, field, value, risk] of [
  ["한도", "primary", null, "missing_limits"],
  ["다른 구간", "primary", { ...view().primary, usedPercent: 13 }, "inconsistent"],
  ["소진", "primary", { ...view().primary, usedPercent: 100 }, "exhausted"],
  ["비정상 비율", "primary", { ...view().primary, usedPercent: NaN }, "invalid_limits"],
  ["만료", "primary", { ...view().primary, resetsAt: at / 1000 }, "expired"],
  ["크레딧", "credits", null, "missing_credits"],
  ["잔액", "credits", { ...view().credits, balance: "0.01" }, "credit_risk"],
  ["다른 통화 형식", "credits", { ...view().credits, balance: "" }, "invalid_credits"],
  ["미등록 필드", "approval", true, "invalid_limits"],
] as const) {
  test("OA-04·05 · Codex 이중 한도 보기 거절 " + label, () => {
    const probe = lookup();
    const packet = rates();
    Object.assign(packet.result.rateLimitsByLimitId.codex, { [field]: structuredClone(value) });
    feed(probe, packet);
    assert.equal(probe.finish(0, true, at).firstRisk, risk);
  });
}
for (const [label, event, risk] of [
  ["계정 변경", () => rpc("account/updated", { authMode: "chatgpt" }), "identity_changed"],
  ["재시도", () => rpc("error", { willRetry: true }), "retry"],
  ["실패", () => rpc("turn/completed", serverTurn("failed")), "failed"],
  ["취소", () => rpc("turn/completed", serverTurn("interrupted")), "interrupted"],
  ["한도 소진", () => { const v = view(); v.primary.usedPercent = 100; return change(v); }, "exhausted"],
  ["역행", () => { const v = view(); v.secondary.usedPercent--; return change(v); }, "inconsistent"],
  ["다른 턴", () => rpc("turn/completed", { ...serverTurn("completed"), threadId: "other" }), "schema"],
] as const) {
  test("OA-03·06·08~10 · App Server 위험 뒤 성공 무시 " + label, () => {
    const probe = stream("codex-app-server");
    const [start, answer, terminal] = conversation("codex-app-server");
    for (const body of [start, change(), answer, event(), terminal]) feed(probe, body);
    const result = probe.finish(3, false, at);
    assert.deepEqual([result.firstRisk, result.lateSuccess, result.exit, result.cleanup], [risk, true, "failed", "failed"]);
    assert.equal(result.terminalObserved, false);
  });
}

for (const name of ["primary", "secondary"] as const) {
  test("OA-04 · 이른 만료가 그대로일 때 다른 시간창 교체 " + name, () => {
    const probe = stream("codex-app-server");
    const before = view();
    before[name].resetsAt = at / 1000 + 300;
    const next = structuredClone(before);
    next[name].resetsAt++;
    feed(probe, change(before));
    feed(probe, change(next));
    assert.equal(probe.snapshot().firstRisk, "inconsistent");
  });
}
test("D08 · 정상 종료 후 미수신 사건 발행도 즉시 거부", () => {
  const probe = stream("codex-cli");
  for (const event of conversation("codex-cli")) feed(probe, event);
  assert.equal(probe.finish(0, true, at).state, "observed");
  const frame = probe.issue(conversation("codex-cli")[2], at);
  assert.equal(probe.snapshot().firstRisk, "order");
  probe.receive(frame);
  assert.equal(probe.snapshot().lateSuccess, true);
});

function report() {
  const limit = (kind: string, group: string) => ({
    kind, group, severity: "normal", scope: null, is_active: kind === "session",
    percent: 24, resets_at: new Date(at + 60_000).toISOString(),
  });
  return {
    session: { total_cost_usd: 0.01 },
    rate_limits: {
      limits: [limit("session", "session"), limit("weekly_all", "weekly")],
      extra_usage: { is_enabled: false, used_credits: 0, currency: "USD", monthly_limit: 500 },
    },
  };
}
function sdkQuery(account: unknown = { subscriptionType: "pro", apiKeySource: "none" }) {
  const probe = createObservation("claude-sdk", 1, 1, "query", at);
  feed(probe, { kind: "accountInfo", account });
  return probe;
}
const message = (usage_report: unknown) => sdk({ type: "assistant", usage_report });
function inspect(input: unknown) {
  const probe = sdkQuery();
  feed(probe, message(input));
  return probe.finish(0, true, at + 10);
}

test("AC-01 · AccountInfo와 SDKUsageReport는 업무 본문·실행 정산이 아님", () => {
  const result = inspect(report());
  assert.equal(result.state, "observed");
  assert.ok(result.accountObserved && result.limitsObserved);
  assert.equal(result.answerObserved, false);
  assert.doesNotMatch(JSON.stringify(result), /USD|2027|subscription|sample|0\.01|pro\b|receipt|amount|balance/);
  const probe = stream("claude-sdk");
  feed(probe, conversation("claude-sdk")[0]);
  feed(probe, message(report()));
  assert.equal(probe.snapshot().firstRisk, "schema");
});
for (const [label, account] of [
  ["인증 출처 없음", { subscriptionType: "pro" }], ["구독 없음", { apiKeySource: "none" }],
  ["대체 키", { subscriptionType: "pro", apiKeySource: "helper" }],
  ["승인 필드", { subscriptionType: "pro", apiKeySource: "none", approved: true }],
] as const) {
  test("AC-01~03 · " + label, () => {
    const probe = sdkQuery(account);
    feed(probe, message(report()));
    assert.equal(probe.finish(0, true, at).firstRisk, "unknown_auth");
  });
}
type Report = ReturnType<typeof report>;
const defects: [string, (r: Report) => void, string][] = [
  ["단일 표시 구간 중복", r => { r.rate_limits.limits[1]!.is_active = true; }, "inconsistent"],
  ["단일 표시 구간 누락", r => { r.rate_limits.limits[0]!.is_active = false; }, "inconsistent"],
  ["세션 비용 이상", r => { r.session.total_cost_usd = Infinity; }, "invalid_report"],
  ["보고서 null", r => { Object.assign(r, { rate_limits: null }); }, "missing_limits"],
  ["행 없음", r => { Object.assign(r.rate_limits, { limits: null }); }, "no_rows"],
  ["빈 목록", r => { r.rate_limits.limits = []; }, "empty_limits"],
  ["주간 없음", r => { r.rate_limits.limits.pop(); }, "missing_limits"],
  ["세션 중복", r => { r.rate_limits.limits[1] = { ...r.rate_limits.limits[0]! }; }, "invalid_limits"],
  ["모델 한정", r => { r.rate_limits.limits[1]!.kind = "weekly_scoped"; }, "invalid_limits"],
  ["기간 역전", r => { r.rate_limits.limits[0]!.resets_at = new Date(at - 1).toISOString(); }, "expired"],
  ["비정상 날짜", r => { r.rate_limits.limits[0]!.resets_at = "2027-02-30T00:00:00.000Z"; }, "invalid_limits"],
  ["미래 범위", r => { r.rate_limits.limits[0]!.resets_at = new Date(at + 86400000).toISOString(); }, "invalid_limits"],
  ["경고", r => { r.rate_limits.limits[0]!.severity = "warning"; }, "quota_warning"],
  ["한도", r => { r.rate_limits.limits[0]!.percent = 100; }, "exhausted"],
  ["백분율 초과", r => { r.rate_limits.limits[0]!.percent = 101; }, "invalid_limits"],
  ["숫자 아님", r => { r.rate_limits.limits[1]!.percent = NaN; }, "invalid_limits"],
  ["크레딧 누락", r => { Reflect.deleteProperty(r.rate_limits, "extra_usage"); }, "missing_credits"],
  ["크레딧 null", r => { Object.assign(r.rate_limits, { extra_usage: null }); }, "missing_credits"],
  ["비활성·기간 사용", r => { r.rate_limits.extra_usage.used_credits = 5; }, "period_spend"],
  ["사용 허용", r => { r.rate_limits.extra_usage.is_enabled = true; }, "credit_risk"],
  ["활성 여부 누락", r => { Reflect.deleteProperty(r.rate_limits.extra_usage, "is_enabled"); }, "invalid_credits"],
  ["상한 없음", r => { Object.assign(r.rate_limits.extra_usage, { monthly_limit: null }); }, "unknown_cap"],
  ["상한보다 큰 지출", r => { r.rate_limits.extra_usage.used_credits = 501; }, "inconsistent"],
  ["음수", r => { r.rate_limits.extra_usage.used_credits = -1; }, "invalid_credits"],
  ["통화 누락", r => { Reflect.deleteProperty(r.rate_limits.extra_usage, "currency"); }, "invalid_credits"],
  ["사용액 미확인", r => { Object.assign(r.rate_limits.extra_usage, { used_credits: null }); }, "invalid_credits"],
  ["제어 필드", r => { Object.assign(r, { execute: true }); }, "invalid_report"],
  ["숨은 키", r => { Object.defineProperty(r.rate_limits.limits, "secret", { value: true }); }, "schema"],
  ["희소 배열", r => { Reflect.deleteProperty(r.rate_limits.limits, "1"); }, "schema"],
  ["재귀", r => { Object.assign(r, { parent: r }); }, "origin"],
];
for (const [label, change, risk] of defects) {
  test("AC-04~07 · 사용량 보고서 거절 · " + label, () => {
    const input = report();
    change(input);
    const result = inspect(input);
    assert.deepEqual([result.firstRisk, result.state, result.limitsObserved], [risk, "blocked", false]);
  });
}

test("D08 · 다른 실행의 하위 보고서 재포장과 사용량 접근자 거부", () => {
  const r = report();
  assert.equal(inspect(r).state, "observed");
  assert.equal(inspect({ ...report(), rate_limits: { ...r.rate_limits } }).firstRisk, "origin");
  const sample = report();
  let called = false;
  Object.defineProperty(sample.rate_limits.limits, "0", { get() { called = true; throw new Error(); } });
  assert.equal(inspect(sample).firstRisk, "schema");
  assert.equal(called, false);
});

test("OA-07 · 같은 본문 뒤 실패한 턴은 성공 아님", () => {
  const probe = stream("codex-cli");
  const [start, answer, terminal] = conversation("codex-cli");
  for (const body of [start, answer, { type: "turn.failed" }, terminal]) feed(probe, body);
  const result = probe.finish(0, true, at);
  assert.deepEqual([result.firstRisk, result.answerObserved, result.terminalObserved, result.lateSuccess],
    ["failed", true, false, true]);
});

test("OA-01·03 · 같은 id의 이전 세대 조회 응답과 다른 인증 출처 차단", () => {
  const query = (generation: number) => createObservation("codex-app-server", 1, generation, "query", at);
  const probe = query(2);
  probe.receive(query(1).issue(account(), at));
  assert.equal(probe.snapshot().firstRisk, "origin");
  const other = query(1);
  feed(other, { id: 2, result: { account: { type: "apikey", planType: "pro" } } });
  assert.equal(other.snapshot().firstRisk, "unknown_auth");
});

test("OA-04 · 같은 기간 내 증가한 사용률은 관측만 한다", () => {
  const probe = stream("codex-app-server");
  const next = view();
  next.primary.usedPercent++;
  const [start, answer, terminal] = conversation("codex-app-server");
  for (const row of [start, change(), answer, change(next), terminal]) feed(probe, row);
  assert.equal(probe.finish(0, true, at).state, "observed");
});

test("D08 · 합성 자료 발행 중 재진입해도 마지막 상태 덮어쓰기 불가", () => {
  const probe = stream("codex-cli");
  const input = new Proxy({ type: "turn.started" }, {
    ownKeys(target) { probe.finish(0, true, at); return Reflect.ownKeys(target); },
  });
  feed(probe, input);
  assert.equal(probe.finish(0, true, at).firstRisk, "reentry");
});

test("AC-01·06 · 계정 조회로 승인 필드를 만들거나 대역 입력으로 승격할 수 없음", () => {
  const observation = inspect(report());
  const before = memoryCounts();
  const port = memoryPort("claude", 1, "claude-sdk");
  const denied = prepareSimulation("claude", 1, "claude-sdk")({
    ...port, observe: () => ({ ...syntheticObservation(port.target), research: observation }),
  });
  assert.equal(denied.status, "BLOCKED");
  assert.deepEqual(memoryCounts(), before);
});

test("AC-10~12 · SDK 업무 메시지와 사용량 혼입·종료 후 추가 턴 차단", () => {
  const mixed = stream("claude-sdk");
  const [start, answer] = conversation("claude-cli");
  feed(mixed, sdk(start));
  feed(mixed, sdk({ ...(answer as object), usage_report: report() }));
  assert.equal(mixed.snapshot().firstRisk, "schema");
  const extra = stream("claude-sdk");
  for (const row of conversation("claude-sdk")) feed(extra, row);
  feed(extra, conversation("claude-sdk")[0]);
  assert.equal(extra.finish(0, true, at).firstRisk, "order");
});
for (const [label, time, risk] of [["종료 시 만료", at + 60_000, "expired"], ["시각 역행", at - 1, "clock"]] as const) {
  test("D03 · " + label, () => {
    const probe = sdkQuery();
    feed(probe, message(report()));
    assert.equal(probe.finish(0, true, time).firstRisk, risk);
  });
}
for (const channel of ["claude-cli", "claude-sdk"] as const) {
  for (const [risk, event] of [
    ["retry", { type: "system", subtype: "api_retry", attempt: 1 }],
    ["quota_warning", { type: "rate_limit_event", rate_limit_info: { status: "allowed_warning" } }],
    ["credit_risk", { type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", overageEnabled: true } }],
    ["credits_required", { type: "rate_limit_event", rate_limit_info: { status: "rejected", errorCode: "credits_required" } }],
    ["tool", { type: "assistant", message: { content: [{ type: "tool_use" }] } }],
    ["schema", { type: "system/api_retry" }],
    ["auth_error", { type: "auth_error", text: "DO_NOT_RECORD_THIS" }],
  ] as const) {
    test("AC-07·13 · " + channel + " 최초 위험 보존 · " + risk, () => {
      const probe = stream(channel);
      const [start, answer, end] = conversation(channel);
      for (const body of [start, channel === "claude-cli" ? event : sdk(event), answer, end]) feed(probe, body);
      const r = probe.finish(1, false, at);
      assert.deepEqual([r.firstRisk, r.exit, r.cleanup, r.lateSuccess, r.answerObserved],
        [risk, "failed", "failed", true, false]);
      assert.doesNotMatch(JSON.stringify(r), /DO_NOT_RECORD_THIS/);
    });
  }
}
