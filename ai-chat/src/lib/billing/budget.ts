import type { PriceEntry, Provider, Settings } from "../types";
import type { Store } from "../store/types";
import { costOf, currentMonth, estimateCallCost, findPrice, monthRange, summarizeUsage } from "./cost";

/** 한 스텝 동안 유지하는 예산 상태 (호출할 때마다 사용액을 누적) */
export class BudgetTracker {
  private warned = new Set<string>();

  constructor(
    public prices: PriceEntry[],
    public monthSpentUsd: number,
    private settings: Settings,
  ) {}

  static async load(store: Store, settings: Settings) {
    const prices = await store.listPrices();
    const { from, to } = monthRange(currentMonth());
    const spent = summarizeUsage(await store.listUsage(from, to), prices).totalCostUsd;
    return new BudgetTracker(prices, spent, settings);
  }

  /**
   * 호출 전 검사. 예산 초과가 예상되면 차단, 가격 미확인·경고 구간이면 warnings 반환.
   * (경고는 스텝당 한 번만)
   */
  check(provider: Provider, model: string, inputTokens: number, maxOutputTokens: number): { allowed: boolean; warnings: string[]; reason?: string } {
    const warnings: string[] = [];
    if (provider === "mock") return { allowed: true, warnings };
    const s = this.settings;
    const price = findPrice(this.prices, provider, model);
    const est = estimateCallCost(price, inputTokens, maxOutputTokens);

    if (est === null) {
      if (s.unknownPricePolicy === "block") {
        return { allowed: false, warnings, reason: `${model}의 가격이 설정되지 않아 호출을 막았습니다. 설정 > 가격에서 입력하세요.` };
      }
      this.warnOnce(`unpriced:${model}`, `${model} 가격이 확인되지 않아 비용이 집계되지 않습니다 (설정 > 가격).`, warnings);
    }
    if (s.monthlyBudgetUsd != null) {
      const projected = this.monthSpentUsd + (est ?? 0);
      if (projected > s.monthlyBudgetUsd) {
        return {
          allowed: false,
          warnings,
          reason: `이번 달 예산 $${s.monthlyBudgetUsd.toFixed(2)}을 넘을 수 있어 호출을 막았습니다 (사용 $${this.monthSpentUsd.toFixed(2)} + 예상 $${(est ?? 0).toFixed(4)}).`,
        };
      }
      if (projected >= (s.monthlyBudgetUsd * s.warnAtPercent) / 100) {
        this.warnOnce("budget", `이번 달 예산의 ${Math.floor((projected / s.monthlyBudgetUsd) * 100)}%를 사용했습니다 ($${projected.toFixed(2)} / $${s.monthlyBudgetUsd.toFixed(2)}).`, warnings);
      }
    }
    return { allowed: true, warnings };
  }

  /** 실제 사용량을 반영 */
  add(provider: Provider, model: string, usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number }) {
    this.monthSpentUsd += costOf(usage, findPrice(this.prices, provider, model)) ?? 0;
  }

  private warnOnce(key: string, text: string, out: string[]) {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    out.push(text);
  }
}
