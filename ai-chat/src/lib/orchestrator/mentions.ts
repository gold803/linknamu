import type { AgentId } from "../types";
import { AGENTS, AGENT_IDS } from "../ai/agents";

/** "@ChatGPT 와 @claude" → ["chatgpt","claude"] (등장 순서, 중복 제거, 대소문자 무시) */
export function parseMentions(text: string): AgentId[] {
  const found: { id: AgentId; index: number }[] = [];
  for (const id of AGENT_IDS) {
    const name = AGENTS[id].name;
    const re = new RegExp(`@${name}(?![A-Za-z0-9_])`, "gi");
    const m = re.exec(text);
    if (m) found.push({ id, index: m.index });
  }
  return found.sort((a, b) => a.index - b.index).map((f) => f.id);
}
