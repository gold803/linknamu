import { describe, expect, it } from "vitest";
import { BudgetTracker } from "@/lib/billing/budget";
import { budgetLevel, costOf, localDate, monthRange, summarizeUsage } from "@/lib/billing/cost";
import { DEFAULT_SETTINGS, type PriceEntry, type UsageRecord } from "@/lib/types";
import { drive, mockAgent, setup, speak } from "./helpers";

// 테스트용 가상 단가 (실제 가격 아님)
const P: PriceEntry = { provider: "anthropic", model: "m1", inputPerMTok: 3, cachedInputPerMTok: 0.3, outputPerMTok: 15, verified: true };
const Q: PriceEntry = { provider: "openai", model: "m2", inputPerMTok: 2, cachedInputPerMTok: null, outputPerMTok: 10, verified: false };

const rec = (p: Partial<UsageRecord>): UsageRecord => ({
  id: "x",
  provider: "anthropic",
  model: "m1",
  purpose: "speak",
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  estimated: false,
  createdAt: "2026-12-10T03:00:00.000Z",
  ...p,
});

describe("비용 계산", () => {
  it("입력·캐시·출력 단가를 각각 적용", () => {
    // 비캐시 800×3 + 캐시 200×0.3 + 출력 500×15 = 2400+60+7500 = 9960 / 1e6
    expect(costOf({ inputTokens: 1000, cachedInputTokens: 200, outputTokens: 500 }, P)).toBeCloseTo(0.00996, 10);
  });
  it("캐시 단가가 없으면 입력 단가 사용", () => {
    expect(costOf({ inputTokens: 1000, cachedInputTokens: 1000, outputTokens: 0 }, Q)).toBeCloseTo(0.002, 10);
  });
  it("가격 미확인이면 null (임의 가격 사용 안 함)", () => {
    expect(costOf({ inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 }, undefined)).toBeNull();
    expect(costOf({ inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 }, { ...P, outputPerMTok: null })).toBeNull();
  });
});

describe("집계", () => {
  const records = [
    rec({ inputTokens: 1_000_000, outputTokens: 0 }), // $3
    rec({ inputTokens: 0, outputTokens: 100_000, purpose: "router" }), // $1.5
    rec({ provider: "openai", model: "m2", inputTokens: 500_000, outputTokens: 50_000, createdAt: "2026-12-10T16:00:00.000Z" }), // $1 + $0.5, KST 12/11
    rec({ provider: "meta", model: "unknown", inputTokens: 123, outputTokens: 45 }), // 가격 없음
  ];
  const r = summarizeUsage(records, [P, Q], 9);

  it("총액·모델별·용도별 합계가 정확", () => {
    expect(r.totalCostUsd).toBeCloseTo(6, 10);
    expect(r.byModel.find((g) => g.model === "m1")).toMatchObject({ calls: 2, inputTokens: 1_000_000, outputTokens: 100_000 });
    expect(r.byModel.find((g) => g.model === "m1")!.costUsd).toBeCloseTo(4.5, 10);
    expect(r.byPurpose.router.costUsd).toBeCloseTo(1.5, 10);
    expect(r.byPurpose.speak.calls).toBe(3);
  });
  it("가격 미확인 모델은 별도 표시, 비용 null", () => {
    expect(r.unpricedModels).toEqual([{ provider: "meta", model: "unknown" }]);
    expect(r.byModel.find((g) => g.model === "unknown")!.costUsd).toBeNull();
  });
  it("일별 집계는 한국 시간 기준", () => {
    expect(r.daily.map((d) => d.date)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(r.daily[1].costUsd).toBeCloseTo(1.5, 10);
  });
  it("mock 호출은 $0, 가격 확인 필요 목록에서 제외", () => {
    const m = summarizeUsage([rec({ provider: "mock", model: "mock-claude", inputTokens: 999, outputTokens: 99 })], []);
    expect(m.unpricedModels).toEqual([]);
    expect(m.totalCostUsd).toBe(0);
  });
  it("월 경계 (KST)", () => {
    expect(monthRange("2026-12", 9)).toEqual({ from: "2026-11-30T15:00:00.000Z", to: "2026-12-31T15:00:00.000Z" });
    expect(localDate("2026-11-30T15:30:00.000Z", 9)).toBe("2026-12-01");
  });
  it("예산 단계", () => {
    const s = { monthlyBudgetUsd: 20, warnAtPercent: 80 };
    expect(budgetLevel(10, s)).toBe("ok");
    expect(budgetLevel(16, s)).toBe("warn");
    expect(budgetLevel(20, s)).toBe("over");
    expect(budgetLevel(99, { monthlyBudgetUsd: null, warnAtPercent: 80 })).toBe("none");
  });
});

describe("예산 검사 (호출 전)", () => {
  const s = { ...DEFAULT_SETTINGS, monthlyBudgetUsd: 20, warnAtPercent: 80 };
  it("예상 비용이 예산을 넘으면 차단", () => {
    const t = new BudgetTracker([P], 19.99, s);
    // 입력 1000 × $3 + 출력 600 × $15 = $0.012 → 20.002 > 20
    const res = t.check("anthropic", "m1", 1000, 600);
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("예산");
  });
  it("80% 이상이면 경고 (스텝당 1회)", () => {
    const t = new BudgetTracker([P], 16.5, s);
    expect(t.check("anthropic", "m1", 1000, 600).warnings).toHaveLength(1);
    expect(t.check("anthropic", "m1", 1000, 600).warnings).toHaveLength(0);
  });
  it("가격 미확인: 기본은 경고만, block 설정 시 차단", () => {
    const warn = new BudgetTracker([], 0, s).check("meta", "muse-x", 1000, 600);
    expect(warn.allowed).toBe(true);
    expect(warn.warnings[0]).toContain("가격이 확인되지 않아");
    const block = new BudgetTracker([], 0, { ...s, unknownPricePolicy: "block" }).check("meta", "muse-x", 1000, 600);
    expect(block.allowed).toBe(false);
  });
  it("실제 사용량 누적", () => {
    const t = new BudgetTracker([P], 0, s);
    t.add("anthropic", "m1", { inputTokens: 1_000_000, cachedInputTokens: 0, outputTokens: 0 });
    expect(t.monthSpentUsd).toBeCloseTo(3, 10);
  });
});

describe("엔진 + 예산", () => {
  it("예산 초과 예상 시 AI를 호출하지 않고 종료", async () => {
    const a = mockAgent("chatgpt", () => speak("응답"));
    const { deps, run, store } = await setup({ agents: [a], settings: { monthlyBudgetUsd: 1 } });
    // mock 제공자는 예산 검사 대상이 아니므로 provider를 실제 제공자로 바꿔 검증
    (a.adapter as unknown as { provider: string }).provider = "anthropic";
    a.model = "m1";
    deps.budget = new BudgetTracker([P], 0.9999, deps.settings);
    const { events, endReason } = await drive(deps, run.id);
    expect(endReason).toBe("budget_exceeded");
    expect(a.adapter.calls).toHaveLength(0);
    expect(events.some((e) => e.event === "error")).toBe(true);
    expect(store.usage).toHaveLength(0);
  });

  it("호출 후 기록된 사용량 비용이 예산 추적에 정확히 반영됨", async () => {
    const a = mockAgent("chatgpt", () => speak("응답입니다"));
    const b = mockAgent("claude", () => speak("완전히 다른 관점의 의견"));
    for (const x of [a, b]) {
      (x.adapter as unknown as { provider: string }).provider = "anthropic";
      x.model = "m1";
    }
    const { deps, run, store } = await setup({ agents: [a, b] });
    deps.budget = new BudgetTracker([P], 5, deps.settings);
    await drive(deps, run.id);
    const recorded = store.usage.reduce((sum, u) => sum + (costOf(u, P) ?? 0), 0);
    expect(store.usage.length).toBe(2);
    expect(recorded).toBeGreaterThan(0);
    expect(deps.budget.monthSpentUsd).toBeCloseTo(5 + recorded, 12);
  });
});
