import type { UsageRecord } from "../types";

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type GenerateRequest = {
  model: string;
  system: string;
  messages: ChatTurn[];
  maxOutputTokens: number;
  signal?: AbortSignal;
};

export type Usage = { inputTokens: number; cachedInputTokens: number; outputTokens: number };

export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; usage: Usage | null };

/** 제공자별 API 통신만 담당. 대화 조율 로직은 알지 못함 */
export interface LLMAdapter {
  provider: UsageRecord["provider"];
  /** 키·설정이 갖춰졌는지 (값은 노출하지 않음) */
  status(): "ready" | "missing_key" | "unverified";
  stream(req: GenerateRequest): AsyncIterable<StreamEvent>;
}

/** 재시도 가능 여부를 담은 어댑터 오류 (메시지에 키가 포함되지 않도록 요약만 보관) */
export class AdapterError extends Error {
  constructor(
    message: string,
    public retryable: boolean,
    public status?: number,
  ) {
    super(message);
  }
}

export function toAdapterError(provider: string, err: unknown): AdapterError {
  if (err instanceof AdapterError) return err;
  const e = err as { status?: number; name?: string; message?: string };
  if (e?.name === "AbortError" || e?.name === "APIUserAbortError") return new AdapterError("aborted", false);
  const status = typeof e?.status === "number" ? e.status : undefined;
  const retryable = status === undefined || status === 408 || status === 409 || status === 429 || status >= 500;
  // SDK 오류 메시지에는 키가 포함되지 않지만, 혹시 모를 노출을 막기 위해 상태코드 위주로 요약
  const summary = status ? `${provider} API 오류 (HTTP ${status})` : `${provider} 네트워크 오류`;
  return new AdapterError(summary, retryable, status);
}

/** 대략적인 토큰 수 추정 (사전 비용 추정·중단 시 usage 보정용). 한글은 글자당 토큰이 많아 보수적으로 계산 */
export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of text) (ch.charCodeAt(0) < 128 ? ascii++ : other++);
  return Math.ceil(ascii / 4 + other * 1.0);
}
