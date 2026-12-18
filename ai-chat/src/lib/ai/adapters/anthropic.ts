import Anthropic from "@anthropic-ai/sdk";
import { toAdapterError, type GenerateRequest, type LLMAdapter, type StreamEvent } from "../types";

/** Claude — Anthropic Messages API (스트리밍 + 시스템 프롬프트 캐싱) */
export class AnthropicAdapter implements LLMAdapter {
  provider = "anthropic" as const;
  private client: Anthropic | null = null;

  status() {
    return process.env.ANTHROPIC_API_KEY ? ("ready" as const) : ("missing_key" as const);
  }

  private getClient() {
    this.client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
    return this.client;
  }

  async *stream(req: GenerateRequest): AsyncIterable<StreamEvent> {
    let stream;
    try {
      stream = await this.getClient().messages.create(
        {
          model: req.model,
          max_tokens: req.maxOutputTokens,
          // 시스템 프롬프트(규칙·페르소나·메모·요약)는 반복되므로 캐시 지정.
          // 최소 길이 미만이면 캐시가 적용되지 않을 뿐 오류는 아님.
          system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
          messages: req.messages,
          stream: true,
        },
        { signal: req.signal },
      );
    } catch (err) {
      throw toAdapterError("Anthropic", err);
    }
    let input = 0;
    let cached = 0;
    let output = 0;
    try {
      for await (const ev of stream) {
        if (ev.type === "message_start") {
          const u = ev.message.usage;
          cached = (u.cache_read_input_tokens ?? 0);
          input = (u.input_tokens ?? 0) + cached + (u.cache_creation_input_tokens ?? 0);
          output = u.output_tokens ?? 0;
        } else if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
          yield { type: "delta", text: ev.delta.text };
        } else if (ev.type === "message_delta") {
          output = ev.usage.output_tokens;
        }
      }
      yield { type: "done", usage: { inputTokens: input, cachedInputTokens: cached, outputTokens: output } };
    } catch (err) {
      throw toAdapterError("Anthropic", err);
    }
  }
}
