import { MockAdapter } from "@/lib/ai/adapters/mock";
import type { AgentRuntime, RouterRuntime } from "@/lib/ai/registry";
import type { GenerateRequest } from "@/lib/ai/types";
import { runStep, type EngineDeps, type StepEvent } from "@/lib/orchestrator/engine";
import { parseMentions } from "@/lib/orchestrator/mentions";
import { MemoryStore } from "@/lib/store/memory";
import { DEFAULT_SETTINGS, type AgentId, type Settings } from "@/lib/types";

export const speak = (text: string, target = "user") => `<decision>{"speak":true,"target":"${target}","reason":"t"}</decision>${text}`;
export const silent = () => `<decision>{"speak":false,"target":"all","reason":"없음"}</decision>`;

export type Script = (req: GenerateRequest, i: number) => string;

export function mockAgent(id: AgentId, script: Script): AgentRuntime & { adapter: MockAdapter } {
  return { id, adapter: new MockAdapter(id, script, 0), model: `mock-${id}` };
}

export function mockRouter(pick: (eligible: string, i: number) => object): RouterRuntime & { adapter: MockAdapter } {
  return {
    adapter: new MockAdapter(
      "router",
      (req, i) => {
        const eligible = /지금 발언 가능한 AI: (.*)/.exec(req.messages[0].content)?.[1] ?? "";
        return JSON.stringify(pick(eligible, i));
      },
      0,
    ),
    model: "mock-router",
  };
}

export async function setup(opts: {
  agents: AgentRuntime[];
  router?: RouterRuntime | null;
  settings?: Partial<Settings>;
  userText?: string;
}) {
  const store = new MemoryStore();
  const settings = { ...DEFAULT_SETTINGS, ...opts.settings };
  store.settings = settings;
  const room = await store.createRoom("테스트");
  const text = opts.userText ?? "주말 여행 계획 같이 세워줘";
  const mentions = parseMentions(text);
  const msg = await store.addMessage({ roomId: room.id, author: "user", content: text, mentions, createdAt: new Date().toISOString(), status: "complete" });
  const run = await store.createRun({
    roomId: room.id,
    userMessageId: msg.id,
    status: "running",
    pendingMentions: mentions,
    aiTurns: 0,
    apiCalls: 0,
    turnsByAgent: {},
    speakers: [],
    attempted: [],
    consecutivePasses: 0,
    stepping: false,
    createdAt: new Date().toISOString(),
  });
  const deps: EngineDeps = { store, agents: opts.agents, router: opts.router ?? null, settings, retryDelayMs: 0 };
  return { store, deps, room, run };
}

/** end 까지 스텝 반복 (클라이언트 루프와 동일) */
export async function drive(deps: EngineDeps, runId: string, signal = new AbortController().signal, maxSteps = 50) {
  const events: StepEvent[] = [];
  for (let i = 0; i < maxSteps; i++) {
    const stepEvents: StepEvent[] = [];
    await runStep(deps, runId, (e) => stepEvents.push(e), signal);
    events.push(...stepEvents);
    if (stepEvents.some((e) => e.event === "end")) break;
    if (!stepEvents.some((e) => e.event === "next")) throw new Error("스텝이 next/end 없이 끝남");
  }
  const end = events.find((e) => e.event === "end") as { reason: string } | undefined;
  return { events, endReason: end?.reason };
}
