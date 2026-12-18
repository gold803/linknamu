import OpenAI from "openai";
import { toAdapterError, type GenerateRequest, type LLMAdapter, type StreamEvent } from "../types";

/** ChatGPT — OpenAI Responses API (스트리밍) */
export class OpenAIAdapter implements LLMAdapter {
  provider = "openai" as const;
  private client: OpenAI | null = null;

  status() {
    return process.env.OPENAI_API_KEY ? ("ready" as const) : ("missing_key" as const);
  }

  private getClient() {
    // maxRetries 0: 재시도는 오케스트레이터가 스트림 시작 전에만 수행 (중복 과금 방지)
    this.client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0 });
    return this.client;
  }

  async *stream(req: GenerateRequest): AsyncIterable<StreamEvent> {
    let stream;
    try {
      stream = await this.getClient().responses.create(
        {
          model: req.model,
          instructions: req.system,
          input: req.messages.map((m) => ({ role: m.role, content: m.content })),
          max_output_tokens: req.maxOutputTokens,
          store: false,
          stream: true,
        },
        { signal: req.signal },
      );
    } catch (err) {
      throw toAdapterError("OpenAI", err);
    }
    try {
      for await (const ev of stream) {
        if (ev.type === "response.output_text.delta") {
          yield { type: "delta", text: ev.delta };
        } else if (ev.type === "response.completed" || ev.type === "response.incomplete") {
          const u = ev.response.usage;
          yield {
            type: "done",
            usage: u
              ? {
                  inputTokens: u.input_tokens,
                  cachedInputTokens: u.input_tokens_details?.cached_tokens ?? 0,
                  outputTokens: u.output_tokens,
                }
              : null,
          };
          return;
        } else if (ev.type === "response.failed" || ev.type === "error") {
          throw toAdapterError("OpenAI", { status: 500 });
        }
      }
      yield { type: "done", usage: null };
    } catch (err) {
      throw toAdapterError("OpenAI", err);
    }
  }
}
