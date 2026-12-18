import type { AgentId, AgentPublic, Settings } from "../types";
import { AGENTS, AGENT_IDS } from "./agents";
import { AnthropicAdapter } from "./adapters/anthropic";
import { MetaAdapter } from "./adapters/meta";
import { MockAdapter } from "./adapters/mock";
import { OpenAIAdapter } from "./adapters/openai";
import type { LLMAdapter } from "./types";

export type AgentRuntime = { id: AgentId; adapter: LLMAdapter; model: string };
export type RouterRuntime = { adapter: LLMAdapter; model: string };

const isMock = () => process.env.AI_MOCK === "1";

const g = globalThis as unknown as { _aiChatAdapters?: Record<"openai" | "anthropic" | "meta", LLMAdapter> };
function adapters() {
  g._aiChatAdapters ??= { openai: new OpenAIAdapter(), anthropic: new AnthropicAdapter(), meta: new MetaAdapter() };
  return g._aiChatAdapters;
}

const PROVIDER: Record<AgentId, "openai" | "anthropic" | "meta"> = { chatgpt: "openai", claude: "anthropic", muse: "meta" };

function modelFor(id: AgentId): string {
  switch (id) {
    case "chatgpt":
      return process.env.OPENAI_MODEL || "gpt-6.1-sol";
    case "claude":
      return process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
    case "muse":
      return process.env.MUSE_MODEL || "";
  }
}

/** 대화에 실제로 참여 가능한 AI 목록 */
export function getActiveAgents(settings: Settings): AgentRuntime[] {
  return AGENT_IDS.filter((id) => !settings.disabledAgents.includes(id))
    .map((id): AgentRuntime | null => {
      if (isMock()) return { id, adapter: new MockAdapter(AGENTS[id].name), model: `mock-${id}` };
      const adapter = adapters()[PROVIDER[id]];
      return adapter.status() === "ready" ? { id, adapter, model: modelFor(id) } : null;
    })
    .filter((a): a is AgentRuntime => a !== null);
}

/** 발언자 선정·요약용 저가 모델. 사용 불가하면 null (규칙 기반 대체 동작) */
export function getRouter(): RouterRuntime | null {
  if (isMock()) return null;
  const p = process.env.ROUTER_PROVIDER as "openai" | "anthropic" | "meta" | undefined;
  const model = process.env.ROUTER_MODEL;
  if (!p || !model || !(p in adapters())) return null;
  const adapter = adapters()[p];
  return adapter.status() === "ready" ? { adapter, model } : null;
}

export function getAgentsPublic(settings: Settings): AgentPublic[] {
  return AGENT_IDS.map((id) => {
    const base = { id, name: AGENTS[id].name, handle: AGENTS[id].handle, color: AGENTS[id].color, initial: AGENTS[id].initial };
    if (settings.disabledAgents.includes(id)) return { ...base, status: "disabled" as const, model: modelFor(id) };
    if (isMock()) return { ...base, status: "mock" as const, model: `mock-${id}` };
    return { ...base, status: adapters()[PROVIDER[id]].status(), model: modelFor(id) };
  });
}
