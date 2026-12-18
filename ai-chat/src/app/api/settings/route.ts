import { NextResponse } from "next/server";
import { isAgentId } from "@/lib/ai/agents";
import { getStore } from "@/lib/store";
import type { Settings } from "@/lib/types";
import { readJson } from "@/lib/validate";

export const dynamic = "force-dynamic";

const INT_RANGES: Partial<Record<keyof Settings, [number, number]>> = {
  maxAiTurns: [0, 20],
  maxApiCalls: [1, 50],
  maxConsecutiveSameAgent: [1, 5],
  maxTurnsPerAgent: [1, 20],
  recentMessageCount: [4, 40],
  maxOutputTokens: [100, 4000],
  warnAtPercent: [1, 100],
};

export async function GET() {
  return NextResponse.json({ settings: await getStore().getSettings() });
}

/** 부분 수정. 모든 값은 서버에서 범위 검증 */
export async function PUT(req: Request) {
  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
  const patch: Partial<Settings> = {};
  const errors: string[] = [];

  for (const [key, [min, max]] of Object.entries(INT_RANGES) as [keyof Settings, [number, number]][]) {
    if (!(key in body)) continue;
    const v = body[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) errors.push(`${key}: ${min}~${max} 정수`);
    else (patch as Record<string, number>)[key] = v;
  }
  if ("monthlyBudgetUsd" in body) {
    const v = body.monthlyBudgetUsd;
    if (v === null) patch.monthlyBudgetUsd = null;
    else if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100_000) errors.push("monthlyBudgetUsd: 0~100000 또는 null");
    else patch.monthlyBudgetUsd = Math.round(v * 100) / 100;
  }
  if ("unknownPricePolicy" in body) {
    if (body.unknownPricePolicy !== "warn" && body.unknownPricePolicy !== "block") errors.push("unknownPricePolicy: warn | block");
    else patch.unknownPricePolicy = body.unknownPricePolicy;
  }
  if ("disabledAgents" in body) {
    const v = body.disabledAgents;
    if (!Array.isArray(v) || !v.every(isAgentId)) errors.push("disabledAgents: AI ID 배열");
    else patch.disabledAgents = [...new Set(v)];
  }
  if (errors.length) return NextResponse.json({ error: errors.join(", ") }, { status: 400 });
  return NextResponse.json({ settings: await getStore().saveSettings(patch) });
}
