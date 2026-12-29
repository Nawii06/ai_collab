import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Provider } from "../core/contracts.ts";
import { inspectProfile, type Inspect } from "./cli.ts";
import { CleanupFailure, CliFailure, type CleanupIssue } from "./failure.ts";
import { checkedVersions, claudeIsolation, codexIsolation } from "./isolation.ts";
import { cliArgs, type ProcessDriver } from "./process.ts";
import { parseAuth } from "./readiness.ts";

// 로컬 표준 입출력에서 계정만 조회한다. 턴 생성, 토큰 갱신 요청, 로그인 변경은 없다.
export function accountQuery(provider: Provider) {
  if (provider === "claude") {
    return { args: [...claudeIsolation(), "auth", "status", "--json"], input: "" };
  }
  if (provider !== "codex") throw new Error("지원하지 않는 제공자입니다.");
  const input = [
    { method: "initialize", id: 1, params: {
      clientInfo: { name: "ai_collab", version: "0.1.0" }, capabilities: { experimentalApi: true },
    } },
    { method: "initialized", params: {} },
    { method: "account/read", id: 2, params: { refreshToken: false } },
  ].map(row => JSON.stringify(row)).join("\n") + "\n";
  return { args: ["app-server", "--stdio", ...codexIsolation()], input };
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new CliFailure("account_unknown");
  return value as Record<string, unknown>;
}

function field(value: unknown) {
  if (typeof value !== "string" || !value || value.length > 512 || value.trim() !== value ||
      /[\u0000-\u001f\u007f]/.test(value)) throw new CliFailure("account_unknown");
  return value;
}

export function codexFields(stdout: string) {
  let next = 1;
  let response: Record<string, unknown> | undefined;
  for (const line of stdout.trim().split(/\r?\n/)) {
    const row = object(JSON.parse(line));
    if ("error" in row) throw new CliFailure("account_unknown");
    if ("method" in row) {
      const params = object(row.params);
      if ("id" in row) throw new CliFailure("account_unknown");
      if (row.method === "remoteControl/status/changed" && params.status === "disabled") continue;
      if (row.method === "account/updated" && params.reason === "workspaceRoutingReady" &&
          params.authMode === "chatgpt") continue;
      throw new CliFailure(row.method === "account/updated" ? "account_changed" : "account_unknown");
    }
    if (row.id !== next || next > 2) throw new CliFailure("account_unknown");
    const result = object(row.result);
    if (next === 2) response = result;
    next++;
  }
  if (response?.requiresOpenaiAuth !== true) throw new CliFailure("account_unknown");
  const account = object(response.account);
  const routing = object(response.workspaceRouting);
  const plan = field(account.planType);
  if (account.type !== "chatgpt" || !["plus", "pro", "prolite", "pro_lite"].includes(plan) ||
      !["https://chatgpt.com", "https://chatgpt.com/"].includes(field(routing.backendOrigin))) {
    throw new CliFailure("account_unknown");
  }
  return [field(response.userId), field(routing.chatgptAccountId), plan, field(routing.backendOrigin),
    routing.accountRoutingOverride == null ? null : field(routing.accountRoutingOverride)];
}

function claudeFields(stdout: string) {
  if (parseAuth("claude", 0, stdout, "") !== "subscription") throw new CliFailure("account_unknown");
  const status = object(JSON.parse(stdout));
  const plan = field(status.subscriptionType);
  const email = field(status.email);
  if (status.apiProvider !== "firstParty" || !["pro", "max"].includes(plan) ||
      !/^[^@\s]+@[^@\s]+$/.test(email)) throw new CliFailure("account_unknown");
  return [email, field(status.orgId), plan, status.accountUuid == null ? null : field(status.accountUuid)];
}

// 매 작업에 새 키를 만들며 계정 원문이나 비교값은 UI·DB·오류 메시지로 내보내지 않는다.
type AccountSource = Pick<ReturnType<typeof inspectProfile>, "provider" | "version" | "executable">;

export class AccountCleanupFailure extends CleanupFailure {
  readonly provider: Provider;
  constructor(provider: Provider, issues: readonly CleanupIssue[], primary?: CliFailure) {
    super(issues, primary);
    this.provider = provider;
  }
}

async function measure(driver: ProcessDriver, profile: AccountSource, key: Buffer, signal: AbortSignal) {
  if (signal.aborted) throw new CliFailure("cancelled");
  const { provider } = profile;
  const abort = new AbortController();
  const cancel = () => abort.abort();
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 15_000);
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    const code = await driver.run({
      provider, purpose: "auth", executable: profile.executable, args: cliArgs(provider, "auth"), input: "",
    }, abort.signal, (channel, chunk) => {
      if (abort.signal.aborted) return;
      size += chunk.byteLength;
      if (channel !== "stdout" || size > 65536) return cancel();
      chunks.push(Buffer.from(chunk));
    });
    if (code !== 0 || abort.signal.aborted) throw new CliFailure("account_unknown");
    const buf = Buffer.concat(chunks);
    try {
      const text = new TextDecoder("utf8", { fatal: true }).decode(buf);
      const fields = provider === "codex" ? codexFields(text) : claudeFields(text);
      return createHmac("sha256", key)
        .update(JSON.stringify([provider, profile.executable, profile.version, ...fields])).digest();
    } finally {
      buf.fill(0);
    }
  } catch (error) {
    if (error instanceof CliFailure && error.code === "cleanup") {
      const issues = error instanceof CleanupFailure ? error.issues : ["unknown"] as const;
      let primary = error instanceof CleanupFailure ? error.primary : undefined;
      if (abort.signal.aborted && (!primary || primary.code === "cancelled")) {
        primary = new CliFailure(signal.aborted ? "cancelled" : "account_unknown");
      }
      throw new AccountCleanupFailure(provider, issues, primary);
    }
    if (signal.aborted) throw new CliFailure("cancelled");
    if (error instanceof CliFailure &&
        ["account_changed", "billing", "limit", "model_unavailable", "subscription_unknown"].includes(error.code)) {
      throw error;
    }
    throw new CliFailure("account_unknown");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    for (const chunk of chunks) chunk.fill(0);
  }
}

// 별도 동의한 전용 프로필의 안정성만 진단한다. 실행 권한이나 과금 확인을 발급하지 않는다.
export async function checkAccount(driver: ProcessDriver, profile: AccountSource, signal: AbortSignal) {
  const source = { ...profile };
  if (source.version !== checkedVersions[source.provider]) throw new CliFailure("denied");
  const key = randomBytes(32);
  let first: Buffer | undefined;
  let second: Buffer | undefined;
  try {
    first = await measure(driver, source, key, signal);
    second = await measure(driver, source, key, signal);
    if (signal.aborted) throw new CliFailure("cancelled");
    if (!timingSafeEqual(first, second)) throw new CliFailure("account_changed");
  } finally {
    key.fill(0);
    first?.fill(0);
    second?.fill(0);
  }
}

// 최초 승인 전에 두 계정을 고정한다. 불일치·누락 후에는 원래 로그인으로 돌아와도 재사용할 수 없다.
export async function bindAccounts(driver: ProcessDriver, inspect: Inspect, signal: AbortSignal) {
  const providers = ["codex", "claude"] as const;
  function snapshot() {
    if (signal.aborted) throw new CliFailure("cancelled");
    const pair = { codex: inspectProfile("codex", inspect), claude: inspectProfile("claude", inspect) };
    if (driver.mode === "live" && providers.some(p => pair[p].version !== checkedVersions[p])) {
      throw new CliFailure("denied");
    }
    return pair;
  }
  const approved = snapshot();
  const key = randomBytes(32);
  const initial = new Map<Provider, Buffer>();
  let closed = false;
  let checking = false;
  const close = () => {
    closed = true;
    key.fill(0);
    for (const value of initial.values()) value.fill(0);
    initial.clear();
  };
  function checkPair() {
    const current = snapshot();
    if (closed || providers.some(p => approved[p].executable !== current[p].executable ||
        approved[p].version !== current[p].version)) throw new CliFailure("denied");
  }
  async function verify(first: boolean) {
    if (closed || checking) throw new CliFailure("denied");
    checking = true;
    try {
      for (const provider of providers) {
        checkPair();
        const value = await measure(driver, approved[provider], key, signal);
        if (first && !closed) initial.set(provider, value);
        else {
          const pinned = initial.get(provider);
          const matches = pinned && timingSafeEqual(value, pinned);
          value.fill(0);
          if (!matches) throw new CliFailure("account_changed");
        }
      }
      // 마지막 비동기 조회 중 상대의 구독·과금·실행 조건이 바뀔 수도 있다.
      checkPair();
    } catch (error) {
      close();
      throw error;
    } finally {
      checking = false;
    }
  }
  await verify(true);
  return { verify: () => verify(false), close };
}
