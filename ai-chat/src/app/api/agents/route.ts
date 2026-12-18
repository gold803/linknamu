import { NextResponse } from "next/server";
import { getAgentsPublic, getRouter } from "@/lib/ai/registry";
import { budgetLevel } from "@/lib/billing/cost";
import { monthSpend } from "@/lib/billing/report";
import { getStore, storageMode } from "@/lib/store";

export const dynamic = "force-dynamic";

// 참가자 상태 (키 값은 절대 포함하지 않음 — 설정 여부만)
export async function GET() {
  const store = getStore();
  const settings = await store.getSettings();
  const spent = await monthSpend(store);
  return NextResponse.json({
    agents: getAgentsPublic(settings),
    router: getRouter() ? "ready" : "fallback",
    storage: storageMode(),
    authEnabled: Boolean(process.env.APP_ACCESS_PASSWORD),
    budget: { spentUsd: spent, limitUsd: settings.monthlyBudgetUsd, level: budgetLevel(spent, settings) },
  });
}
