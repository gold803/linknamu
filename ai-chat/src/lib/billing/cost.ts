import type { PriceEntry, Provider, Settings, UsageRecord } from "../types";

/** 집계 기준 시간대 (기본 한국 시간 UTC+9, 일·월 경계에 사용) */
export const tzOffsetHours = () => {
  const v = Number(process.env.BILLING_UTC_OFFSET_HOURS ?? 9);
  return Number.isFinite(v) && Math.abs(v) <= 14 ? v : 9;
};

/** 현지 기준 "YYYY-MM-DD" */
export function localDate(iso: string, offsetH = tzOffsetHours()): string {
  return new Date(Date.parse(iso) + offsetH * 3600_000).toISOString().slice(0, 10);
}

/** 현지 기준 해당 월의 [시작, 다음 달 시작) — ISO(UTC) 문자열 */
export function monthRange(month: string, offsetH = tzOffsetHours()): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1) - offsetH * 3600_000).toISOString();
  const to = new Date(Date.UTC(y, m, 1) - offsetH * 3600_000).toISOString();
  return { from, to };
}

export const currentMonth = (now = new Date().toISOString(), offsetH = tzOffsetHours()) => localDate(now, offsetH).slice(0, 7);

export function findPrice(prices: PriceEntry[], provider: Provider, model: string): PriceEntry | undefined {
  return prices.find((p) => p.provider === provider && p.model === model);
}

/** 입력·출력 단가가 모두 있어야 비용 계산 가능 */
export const hasPrice = (p?: PriceEntry): p is PriceEntry & { inputPerMTok: number; outputPerMTok: number } =>
  !!p && typeof p.inputPerMTok === "number" && typeof p.outputPerMTok === "number";

/** 1회 호출 비용 (USD). 가격 미확인이면 null */
export function costOf(u: Pick<UsageRecord, "inputTokens" | "cachedInputTokens" | "outputTokens">, price?: PriceEntry): number | null {
  if (!hasPrice(price)) return null;
  const cached = Math.min(u.cachedInputTokens, u.inputTokens);
  const cachedRate = price.cachedInputPerMTok ?? price.inputPerMTok;
  return ((u.inputTokens - cached) * price.inputPerMTok + cached * cachedRate + u.outputTokens * price.outputPerMTok) / 1_000_000;
}

/** 호출 전 최악 비용 추정: 입력 전부 비캐시 + 출력 상한까지 생성 가정 */
export function estimateCallCost(price: PriceEntry | undefined, inputTokens: number, maxOutputTokens: number): number | null {
  return costOf({ inputTokens, cachedInputTokens: 0, outputTokens: maxOutputTokens }, price);
}

export type BudgetLevel = "none" | "ok" | "warn" | "over";

export function budgetLevel(spent: number, s: Pick<Settings, "monthlyBudgetUsd" | "warnAtPercent">): BudgetLevel {
  if (s.monthlyBudgetUsd == null) return "none";
  if (spent >= s.monthlyBudgetUsd) return "over";
  if (spent >= (s.monthlyBudgetUsd * s.warnAtPercent) / 100) return "warn";
  return "ok";
}

export type UsageGroup = {
  provider: Provider;
  model: string;
  calls: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  costUsd: number | null;
  priceVerified: boolean;
  estimatedCalls: number;
};

export type UsageReport = {
  totalCostUsd: number;
  /** 가격 미확인으로 비용에서 빠진 모델 */
  unpricedModels: { provider: Provider; model: string }[];
  byModel: UsageGroup[];
  byPurpose: Record<UsageRecord["purpose"], { calls: number; costUsd: number }>;
  daily: { date: string; calls: number; inputTokens: number; outputTokens: number; costUsd: number }[];
};

export function summarizeUsage(records: UsageRecord[], prices: PriceEntry[], offsetH = tzOffsetHours()): UsageReport {
  const byModel = new Map<string, UsageGroup>();
  const daily = new Map<string, UsageReport["daily"][number]>();
  const byPurpose: UsageReport["byPurpose"] = { speak: { calls: 0, costUsd: 0 }, router: { calls: 0, costUsd: 0 }, summary: { calls: 0, costUsd: 0 } };
  let total = 0;
  for (const r of records) {
    // mock 호출은 실제 비용 없음
    const price: PriceEntry | undefined =
      r.provider === "mock"
        ? { provider: "mock", model: r.model, inputPerMTok: 0, cachedInputPerMTok: 0, outputPerMTok: 0, verified: true }
        : findPrice(prices, r.provider, r.model);
    const cost = costOf(r, price);
    const key = `${r.provider}:${r.model}`;
    const g = byModel.get(key) ?? {
      provider: r.provider,
      model: r.model,
      calls: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      costUsd: hasPrice(price) ? 0 : null,
      priceVerified: !!price?.verified,
      estimatedCalls: 0,
    };
    g.calls++;
    g.inputTokens += r.inputTokens;
    g.cachedInputTokens += r.cachedInputTokens;
    g.outputTokens += r.outputTokens;
    if (r.estimated) g.estimatedCalls++;
    if (cost !== null) g.costUsd = (g.costUsd ?? 0) + cost;
    byModel.set(key, g);

    const date = localDate(r.createdAt, offsetH);
    const d = daily.get(date) ?? { date, calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
    d.calls++;
    d.inputTokens += r.inputTokens;
    d.outputTokens += r.outputTokens;
    d.costUsd += cost ?? 0;
    daily.set(date, d);

    byPurpose[r.purpose].calls++;
    byPurpose[r.purpose].costUsd += cost ?? 0;
    total += cost ?? 0;
  }
  return {
    totalCostUsd: total,
    unpricedModels: [...byModel.values()].filter((g) => g.costUsd === null).map(({ provider, model }) => ({ provider, model })),
    byModel: [...byModel.values()].sort((a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0)),
    byPurpose,
    daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}
