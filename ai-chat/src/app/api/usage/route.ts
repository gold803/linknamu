import { NextResponse } from "next/server";
import { budgetLevel, currentMonth, monthRange, summarizeUsage } from "@/lib/billing/cost";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/** 월별 사용량·비용 리포트. ?month=YYYY-MM (기본: 이번 달) */
export async function GET(req: Request) {
  const month = new URL(req.url).searchParams.get("month") ?? currentMonth();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "month=YYYY-MM" }, { status: 400 });
  const store = getStore();
  const { from, to } = monthRange(month);
  const [records, prices, runs, settings] = await Promise.all([store.listUsage(from, to), store.listPrices(), store.listRuns(from, to), store.getSettings()]);
  const report = summarizeUsage(records, prices);
  const calls = runs.map((r) => r.apiCalls);
  return NextResponse.json({
    month,
    ...report,
    runs: {
      count: runs.length,
      avgApiCalls: calls.length ? calls.reduce((a, b) => a + b, 0) / calls.length : 0,
      maxApiCalls: calls.length ? Math.max(...calls) : 0,
      avgAiTurns: runs.length ? runs.reduce((a, r) => a + r.aiTurns, 0) / runs.length : 0,
    },
    budget: {
      limitUsd: settings.monthlyBudgetUsd,
      warnAtPercent: settings.warnAtPercent,
      level: month === currentMonth() ? budgetLevel(report.totalCostUsd, settings) : "none",
    },
  });
}
