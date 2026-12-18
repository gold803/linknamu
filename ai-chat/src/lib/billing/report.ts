import type { Store } from "../store/types";
import type { PriceEntry, Provider } from "../types";
import { currentMonth, monthRange, summarizeUsage } from "./cost";

export async function monthSpend(store: Store, month = currentMonth()) {
  const { from, to } = monthRange(month);
  return summarizeUsage(await store.listUsage(from, to), await store.listPrices()).totalCostUsd;
}

/** 현재 설정된 모델 목록 (가격 입력 대상) */
export function configuredModels(): { provider: Provider; model: string; role: string }[] {
  const out: { provider: Provider; model: string; role: string }[] = [];
  out.push({ provider: "openai", model: process.env.OPENAI_MODEL || "gpt-6.1-sol", role: "ChatGPT" });
  out.push({ provider: "anthropic", model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5", role: "Claude" });
  if (process.env.MUSE_MODEL) out.push({ provider: "meta", model: process.env.MUSE_MODEL, role: "Muse" });
  const p = process.env.ROUTER_PROVIDER as Provider | undefined;
  if (p && process.env.ROUTER_MODEL && p !== "mock") out.push({ provider: p, model: process.env.ROUTER_MODEL, role: "라우터·요약" });
  return out;
}

/** 공식 가격 페이지 (사용자가 직접 확인) */
export const PRICE_SOURCES: Partial<Record<Provider, string>> = {
  openai: "https://developers.openai.com/api/docs/pricing",
  anthropic: "https://platform.claude.com/docs/en/about-claude/pricing",
  meta: "https://dev.meta.ai/products/meta-model-api",
};

/** DB 가격 + 설정된 모델(가격 없음)을 합친 목록 */
export async function pricingTable(store: Store): Promise<(PriceEntry & { roles: string[] })[]> {
  const prices = await store.listPrices();
  const rows = new Map<string, PriceEntry & { roles: string[] }>();
  for (const p of prices) rows.set(`${p.provider}:${p.model}`, { ...p, roles: [] });
  for (const c of configuredModels()) {
    const key = `${c.provider}:${c.model}`;
    const row =
      rows.get(key) ??
      ({ provider: c.provider, model: c.model, inputPerMTok: null, cachedInputPerMTok: null, outputPerMTok: null, verified: false, sourceUrl: PRICE_SOURCES[c.provider], roles: [] } as PriceEntry & { roles: string[] });
    row.roles.push(c.role);
    rows.set(key, row);
  }
  return [...rows.values()];
}
