import { estimateTokens, type GenerateRequest, type LLMAdapter, type StreamEvent } from "../types";

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      const e = new Error("aborted");
      e.name = "AbortError";
      reject(e);
    });
  });

/**
 * 가짜 어댑터 — 비용 없이 UI·흐름을 확인 (AI_MOCK=1) 및 테스트용.
 * script를 주면 그 응답을 순서대로 반환, 없으면 판단 헤더가 포함된 예시 응답 생성.
 */
export class MockAdapter implements LLMAdapter {
  provider = "mock" as const;
  calls: GenerateRequest[] = [];

  constructor(
    private name: string,
    private script?: (req: GenerateRequest, callIndex: number) => string,
    private delayMs = 15,
  ) {}

  status() {
    return "ready" as const;
  }

  async *stream(req: GenerateRequest): AsyncIterable<StreamEvent> {
    const i = this.calls.length;
    this.calls.push(req);
    const text = this.script ? this.script(req, i) : this.defaultReply(req, i);
    for (const piece of text.match(/[\s\S]{1,8}/g) ?? []) {
      await sleep(this.delayMs, req.signal);
      yield { type: "delta", text: piece };
    }
    yield {
      type: "done",
      usage: {
        inputTokens: estimateTokens(req.system + req.messages.map((m) => m.content).join("\n")),
        cachedInputTokens: 0,
        outputTokens: estimateTokens(text),
      },
    };
  }

  private defaultReply(req: GenerateRequest, _i: number) {
    void _i;
    // 라우터 요청이면 JSON으로 응답
    if (req.system.includes("ROUTER")) return JSON.stringify({ candidates: [], stop: false });
    if (req.system.includes("SUMMARIZER")) return JSON.stringify({ summary: "(mock 요약)", memory: [] });
    if (Math.random() < 0.25) return `<decision>{"speak":false,"target":"all","reason":"추가할 내용 없음"}</decision>`;
    const samples = [
      "좋은 질문이에요. 우선 목표와 조건부터 정리해 보면 좋겠어요.",
      "다른 관점에서 보면, 예산과 시간 제약을 먼저 확인하는 게 중요해 보여요.",
      "앞의 의견에 하나 덧붙이면, 실제로 해보기 전에 작은 단위로 검증해 보는 걸 추천해요.",
      "저는 조금 다르게 생각해요. 대안을 하나 더 검토해 보면 어떨까요?",
    ];
    return `<decision>{"speak":true,"target":"user","reason":"mock"}</decision>${samples[Math.floor(Math.random() * samples.length)]} (${this.name} · Mock 응답 — API 키를 넣으면 실제 응답)`;
  }
}
