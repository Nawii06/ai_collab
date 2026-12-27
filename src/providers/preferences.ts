import { CliFailure } from "./failure.ts";
import { codexModelOptions } from "./isolation.ts";
import { MockProcess, type Script } from "./mock-process.ts";
import type { Command } from "./process.ts";

// 프로필 원문은 이 프로세스에 전달하지 않는다. 지침도 고정된 앱 문구로만 구성한다.
const guidance = {
  ko: "설명이 필요한 경우 한국어를 사용하세요.",
  evidence: "제공된 근거만 사용하세요.",
  verify: "제출 전에 계산 결과를 다시 검산하세요.",
} as const;
const efforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
const modelId = /^gpt-[0-9](?:\.[0-9]{1,2})?(?:-(?:codex|pro|mini|plus|max|astra|sol|high|xhigh|latest|fast|medium|low|spark|thinking|chat|preview)){0,4}$/;
type Rule = keyof typeof guidance;

function decode(text: string) {
  if (typeof text !== "string" || text.length > 512) throw new CliFailure("denied");
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new CliFailure("denied"); }
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== 3 || !("model" in value) || !("effort" in value) || !("rules" in value)) {
    throw new CliFailure("denied");
  }
  const { model, effort, rules } = value;
  if ((model !== null && (typeof model !== "string" || !modelId.test(model))) ||
      (effort !== null && (typeof effort !== "string" || !efforts.includes(effort))) ||
      !Array.isArray(rules) || rules.length > 3 || new Set(rules).size !== rules.length ||
      !rules.every((rule): rule is Rule => typeof rule === "string" && Object.hasOwn(guidance, rule))) {
    throw new CliFailure("denied");
  }
  return { model, effort, instructions: rules.map(rule => guidance[rule]) };
}

// 선택한 모의 실행 안에서만 적용한다. 실제 Windows 실행기의 인수 허용 범위는 넓히지 않는다.
export function preferencePreview(text: string, respond: (command: Command) => Script) {
  const { model, effort, instructions } = decode(text);
  const options: string[] = [];
  if (model) options.push("--model", model);
  if (effort) options.push("-c", 'model_reasoning_effort="' + effort + '"');
  const driver = new MockProcess(command => {
    if (command.provider !== "codex" || command.purpose !== "model") return respond(command);
    const expected = [...codexModelOptions(), "-"];
    const tail = command.args.slice(-expected.length);
    if (expected.some((value, i) => tail[i] !== value)) throw new CliFailure("denied");
    return respond({
      ...command,
      args: [...command.args.slice(0, -expected.length), ...options, "-"],
      input: [...instructions, command.input].join("\n"),
    });
  });
  return { driver, model, effort, instructionCount: instructions.length };
}
