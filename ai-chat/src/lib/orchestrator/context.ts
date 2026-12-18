import type { AgentId, Author, Intent, Message, Room } from "../types";
import { AGENTS } from "../ai/agents";
import type { ChatTurn } from "../ai/types";

export const authorName = (a: Author) => (a === "user" ? "사용자" : AGENTS[a].name);

/**
 * 시스템 프롬프트 — 방마다 거의 변하지 않는 내용만 넣어 프롬프트 캐싱이 잘 되도록 함.
 * (매 턴 달라지는 진행자 메모는 마지막 user 턴에 붙임)
 */
export function buildSystemPrompt(agent: AgentId, participants: AgentId[], room: Room): string {
  const me = AGENTS[agent].name;
  const others = participants.filter((p) => p !== agent).map((p) => AGENTS[p].name);
  const memory = room.memory.length
    ? room.memory.map((m) => `- (${m.kind === "requirement" ? "사용자 요구사항" : "결정사항"}) ${m.text}`).join("\n")
    : "(없음)";
  return `당신은 단체 채팅방의 참가자 "${me}"입니다. 참가자: 사용자, ${others.join(", ") || "(다른 AI 없음)"}.
${AGENTS[agent].persona}
성향은 출발점일 뿐 능력 제한이 아닙니다. 어떤 주제든 자유롭게 의견을 낼 수 있습니다.

## 대화 원칙
- 모든 메시지에 답할 의무는 없습니다. 다음 경우에만 발언하세요.
  · 새로운 정보나 관점을 추가할 수 있을 때 (단순 동의·같은 말 반복 금지)
  · 다른 참가자의 주장에 논리적 빈틈이 있어 근거와 대안을 제시할 때
  · 당신이 특히 잘 기여할 수 있는 주제일 때
  · 사용자에게 확인 질문이 꼭 필요할 때
  · 사용자가 당신을 @멘션했을 때 (이때는 반드시 답변)
- 기여할 것이 없으면 발언하지 않습니다.
- 메신저 대화체로 간결하게 (보통 2~6문장). 필요할 때만 목록 사용.
- 다른 참가자를 부를 때는 @이름. 다른 참가자의 발언을 대신 지어내거나 이름 접두사("[${me}]:")를 붙이지 마세요.
- 사용자의 언어로 답하세요.

## 응답 형식 (반드시 지킬 것)
첫 줄에 판단 헤더를 쓰고, 발언할 때만 그 뒤에 메시지를 씁니다. 헤더는 사용자에게 보이지 않습니다.
<decision>{"speak":true,"target":"user","reason":"한 문장 이유"}</decision>
메시지 본문
- target: "user" | "chatgpt" | "claude" | "muse" | "all"
- 발언하지 않을 때: <decision>{"speak":false,"target":"all","reason":"이유"}</decision> 만 쓰고 끝냅니다.

## 고정 메모 (사용자 요구사항·결정사항)
${memory}

## 이전 대화 요약
${room.summary || "(없음)"}`;
}

const INTENT_KO: Record<Intent, string> = {
  answer: "질문에 답변",
  add: "새로운 정보·관점 추가",
  rebut: "반박 또는 보완",
  expertise: "전문적 기여",
  ask_user: "사용자에게 확인 질문",
};

export function buildNote(opts: { mentioned: boolean; intent?: Intent; reason?: string; turnsLeft: number }): string {
  const parts = [`(진행자 메모 — 사용자에게 보이지 않음) 이번 사용자 메시지에 대해 남은 AI 발언 기회: ${opts.turnsLeft}회.`];
  if (opts.mentioned) parts.push("사용자가 당신을 직접 멘션했습니다. 반드시 speak:true로 답변하세요.");
  else if (opts.intent)
    parts.push(`당신이 발언 후보로 지목된 이유: ${INTENT_KO[opts.intent]}${opts.reason ? ` — ${opts.reason}` : ""}. 실제로 기여할 것이 없다면 speak:false.`);
  else parts.push("기여할 내용이 있을 때만 발언하세요.");
  return parts.join(" ");
}

/**
 * 최근 메시지를 해당 AI 시점의 user/assistant 턴으로 변환.
 * 자기 발언 = assistant, 사용자·다른 AI 발언 = user(이름 접두). 같은 역할 연속은 병합.
 */
export function buildTurns(agent: AgentId, messages: Message[], recentCount: number, note: string): ChatTurn[] {
  const recent = messages.slice(-recentCount);
  const turns: ChatTurn[] = [];
  for (const m of recent) {
    const role = m.author === agent ? "assistant" : "user";
    const suffix = m.status === "aborted" ? " (사용자가 중단함)" : "";
    const content = role === "assistant" ? m.content + suffix : `[${authorName(m.author)}]: ${m.content}${suffix}`;
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.content += `\n\n${content}`;
    else turns.push({ role, content });
  }
  if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "(이전 대화에서 이어짐)" });
  const last = turns[turns.length - 1];
  if (last?.role === "user") last.content += `\n\n${note}`;
  else turns.push({ role: "user", content: note });
  return turns;
}
