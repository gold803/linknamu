import type { AgentId, Message, Run, Settings } from "../types";

/** 다음 스텝을 진행하면 안 되는 이유. 없으면 null */
export function stopReason(run: Run, settings: Settings): string | null {
  if (run.aiTurns >= settings.maxAiTurns) return "max_turns";
  if (run.apiCalls >= settings.maxApiCalls) return "max_api_calls";
  if (run.consecutivePasses >= 2) return "no_progress";
  return null;
}

/** 대화 끝에서 같은 AI가 연속으로 몇 번 말했는지 */
export function trailingStreak(messages: Message[], agent: AgentId): number {
  let n = 0;
  for (let i = messages.length - 1; i >= 0 && messages[i].author === agent; i--) n++;
  return n;
}

export function canSpeak(agent: AgentId, run: Run, messages: Message[], settings: Settings): boolean {
  if ((run.turnsByAgent[agent] ?? 0) >= settings.maxTurnsPerAgent) return false;
  if (trailingStreak(messages, agent) >= settings.maxConsecutiveSameAgent) return false;
  return true;
}
