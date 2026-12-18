import OpenAI from "openai";
import { toAdapterError, type GenerateRequest, type LLMAdapter, type StreamEvent } from "../types";

/**
 * Muse — Meta Model API
 *
 * 확인 필요: 제3자 자료에 따르면 Meta Model API는 OpenAI 호환 Chat Completions 형식을 지원합니다.
 * 공식 문서를 직접 확인하지 못했으므로 base URL·모델 ID를 코드에 고정하지 않고,
 * 사용자가 Meta 개발자 콘솔에서 확인한 값(META_BASE_URL, MUSE_MODEL)을 넣어야 활성화됩니다.
 * 첫 실제 호출로 호환성을 검증한 뒤 "unverified" 표시를 해제하세요.
 */
export class MetaAdapter implements LLMAdapter {
  provider = "meta" as const;
  private client: OpenAI | null = null;

  status() {
    if (!process.env.META_API_KEY) return "missing_key" as const;
    if (!process.env.META_BASE_URL || !process.env.MUSE_MODEL) return "unverified" as const;
    return "ready" as const;
  }

  private getClient() {
    this.client ??= new OpenAI({
      apiKey: process.env.META_API_KEY,
      baseURL: process.env.META_BASE_URL,
      maxRetries: 0,
    });
    return this.client;
  }

  async *stream(req: GenerateRequest): AsyncIterable<StreamEvent> {
    let stream;
    try {
      stream = await this.getClient().chat.completions.create(
        {
          model: req.model,
          messages: [{ role: "system", content: req.system }, ...req.messages],
          max_tokens: req.maxOutputTokens,
          stream: true,
          // 확인 필요: Meta가 이 옵션을 지원하지 않으면 usage가 null로 기록되고 추정치로 대체됩니다.
          stream_options: { include_usage: true },
        },
        { signal: req.signal },
      );
    } catch (err) {
      throw toAdapterError("Meta", err);
    }
    let usage: StreamEvent & { type: "done" } = { type: "done", usage: null };
    try {
      for await (const chunk of stream) {
        const text = chunk.choices?.[0]?.delta?.content;
        if (text) yield { type: "delta", text };
        if (chunk.usage) {
          usage = {
            type: "done",
            usage: {
              inputTokens: chunk.usage.prompt_tokens,
              cachedInputTokens: chunk.usage.prompt_tokens_details?.cached_tokens ?? 0,
              outputTokens: chunk.usage.completion_tokens,
            },
          };
        }
      }
      yield usage;
    } catch (err) {
      throw toAdapterError("Meta", err);
    }
  }
}
