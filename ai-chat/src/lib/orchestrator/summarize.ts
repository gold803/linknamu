import type { Message, Room } from "../types";
import type { RouterRuntime } from "../ai/registry";
import type { Usage } from "../ai/types";
import { authorName } from "./context";

/** 요약되지 않은 메시지가 recentCount + 이 값보다 많으면 오래된 부분을 요약 */
export const SUMMARY_BATCH = 20;

export function needsSummary(room: Room, messages: Message[], recentCount: number) {
  const unsummarized = messages.filter((m) => !room.summarizedUntil || m.createdAt > room.summarizedUntil);
  return unsummarized.length > recentCount + SUMMARY_BATCH;
}

export async function summarize(
  router: RouterRuntime,
  room: Room,
  messages: Message[],
  recentCount: number,
): Promise<{ patch: Partial<Room>; usage: Usage | null } | null> {
  const unsummarized = messages.filter((m) => !room.summarizedUntil || m.createdAt > room.summarizedUntil);
  const toFold = unsummarized.slice(0, unsummarized.length - recentCount);
  if (toFold.length === 0) return null;
  const transcript = toFold.map((m) => `[${authorName(m.author)}]: ${m.content.slice(0, 1200)}`).join("\n");
  const system = `SUMMARIZER — 단체 채팅 기록을 압축합니다. JSON 한 개만 출력:
{"summary":"기존 요약과 새 대화를 합친 핵심 요약 (800자 이내)","memory":[{"kind":"requirement|decision","text":"짧게"}]}
memory에는 사용자가 밝힌 요구사항과 합의된 결정만 최대 10개. 기존 memory 중 여전히 유효한 것은 유지.`;
  const user = `기존 요약: ${room.summary || "(없음)"}
기존 memory: ${JSON.stringify(room.memory)}
새 대화:
${transcript}`;
  let text = "";
  let usage: Usage | null = null;
  for await (const ev of router.adapter.stream({
    model: router.model,
    system,
    messages: [{ role: "user", content: user }],
    maxOutputTokens: 700,
  })) {
    if (ev.type === "delta") text += ev.text;
    else usage = ev.usage;
  }
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return { patch: {}, usage };
  try {
    const o = JSON.parse(match[0]) as { summary?: unknown; memory?: unknown };
    const memory = (Array.isArray(o.memory) ? o.memory : [])
      .map((x) => x as { kind?: unknown; text?: unknown })
      .filter((x) => (x.kind === "requirement" || x.kind === "decision") && typeof x.text === "string")
      .slice(0, 10)
      .map((x) => ({ kind: x.kind as "requirement" | "decision", text: (x.text as string).slice(0, 200) }));
    return {
      patch: {
        summary: typeof o.summary === "string" ? o.summary.slice(0, 1500) : room.summary,
        memory,
        summarizedUntil: toFold[toFold.length - 1].createdAt,
      },
      usage,
    };
  } catch {
    return { patch: {}, usage };
  }
}
