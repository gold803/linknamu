import type { AgentId, Intent, Message, Room, Run } from "../types";
import { AGENTS, isAgentId } from "../ai/agents";
import type { RouterRuntime } from "../ai/registry";
import type { Usage } from "../ai/types";
import { authorName } from "./context";

export type RouteResult = {
  candidates: { agent: AgentId; intent: Intent; reason: string }[];
  stop: boolean;
  stopReason?: string;
};

const INTENTS: Intent[] = ["answer", "add", "rebut", "expertise", "ask_user"];

export function buildRouterPrompt(opts: { room: Room; messages: Message[]; run: Run; eligible: AgentId[]; turnsLeft: number }) {
  const system = `ROUTER — 당신은 단체 채팅방의 진행자입니다. 직접 발언하지 않고, 다음에 누가 말할지만 정합니다.
참가자 성향: ${opts.eligible.map((a) => `${AGENTS[a].name}(${a}): ${AGENTS[a].persona}`).join(" / ")}

판단 기준:
- 사용자 질문에 아직 아무도 답하지 않았다면 가장 적합한 AI 1명을 고른다.
- 직전 발언에 논리적 빈틈이 있으면 반박(rebut), 새 정보를 더할 수 있으면 보완(add), 전문성이 있으면 expertise.
- 사용자 확인이 꼭 필요하면 ask_user.
- 이미 충분히 논의됐거나, 동의만 반복될 상황이면 stop:true.
- 후보는 가능성 높은 순 최대 2명. 진전 없는 대화는 끝내는 것이 좋다.

JSON 한 개만 출력:
{"candidates":[{"agent":"chatgpt|claude|muse","intent":"answer|add|rebut|expertise|ask_user","reason":"짧게"}],"stop":false,"stopReason":""}`;

  const recent = opts.messages
    .slice(-6)
    .map((m) => `[${authorName(m.author)}]: ${m.content.slice(0, 500)}`)
    .join("\n");
  const user = `이전 요약: ${opts.room.summary || "(없음)"}
최근 대화:
${recent}

이번 사용자 메시지 이후 발언한 AI: ${opts.run.speakers.map((s) => AGENTS[s].name).join(", ") || "(없음)"}
지금 발언 가능한 AI: ${opts.eligible.join(", ")}
남은 발언 기회: ${opts.turnsLeft}`;
  return { system, user };
}

export function parseRouteResult(raw: string, eligible: AgentId[]): RouteResult | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const o = JSON.parse(match[0]) as { candidates?: unknown; stop?: unknown; stopReason?: unknown };
    const candidates = (Array.isArray(o.candidates) ? o.candidates : [])
      .map((c) => c as { agent?: unknown; intent?: unknown; reason?: unknown })
      .filter((c) => isAgentId(c.agent) && eligible.includes(c.agent as AgentId))
      .map((c) => ({
        agent: c.agent as AgentId,
        intent: INTENTS.includes(c.intent as Intent) ? (c.intent as Intent) : "add",
        reason: typeof c.reason === "string" ? c.reason.slice(0, 200) : "",
      }));
    return { candidates, stop: o.stop === true, stopReason: typeof o.stopReason === "string" ? o.stopReason : undefined };
  } catch {
    return null;
  }
}

/** 라우터 호출. 실패 시 null (호출 측이 규칙 기반으로 대체) */
export async function callRouter(
  router: RouterRuntime,
  prompt: { system: string; user: string },
  eligible: AgentId[],
  signal?: AbortSignal,
): Promise<{ result: RouteResult | null; usage: Usage | null }> {
  let text = "";
  let usage: Usage | null = null;
  for await (const ev of router.adapter.stream({
    model: router.model,
    system: prompt.system,
    messages: [{ role: "user", content: prompt.user }],
    maxOutputTokens: 200,
    signal,
  })) {
    if (ev.type === "delta") text += ev.text;
    else usage = ev.usage;
  }
  return { result: parseRouteResult(text, eligible), usage };
}
