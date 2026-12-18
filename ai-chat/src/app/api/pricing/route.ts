import { NextResponse } from "next/server";
import { pricingTable } from "@/lib/billing/report";
import { getStore } from "@/lib/store";
import type { PriceEntry, Provider } from "@/lib/types";
import { cleanText, readJson } from "@/lib/validate";

export const dynamic = "force-dynamic";

const PROVIDERS: Provider[] = ["openai", "anthropic", "meta"];

export async function GET() {
  return NextResponse.json({ prices: await pricingTable(getStore()) });
}

const priceField = (v: unknown): number | null | undefined => {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 10_000) return v;
  return undefined; // 잘못된 값
};

/** 한 모델의 가격 저장 */
export async function PUT(req: Request) {
  const b = await readJson(req);
  const provider = b?.provider as Provider;
  const model = cleanText(b?.model, 100);
  if (!b || !PROVIDERS.includes(provider) || !model) return NextResponse.json({ error: "provider·model 확인" }, { status: 400 });
  const input = priceField(b.inputPerMTok);
  const cached = priceField(b.cachedInputPerMTok);
  const output = priceField(b.outputPerMTok);
  if (input === undefined || cached === undefined || output === undefined) {
    return NextResponse.json({ error: "가격은 0~10000 숫자 또는 빈 값" }, { status: 400 });
  }
  let sourceUrl: string | undefined;
  if (b.sourceUrl) {
    const u = cleanText(b.sourceUrl, 300);
    if (!u || !/^https:\/\//.test(u)) return NextResponse.json({ error: "출처는 https URL" }, { status: 400 });
    sourceUrl = u;
  }
  const verified = b.verified === true && input !== null && output !== null;
  const entry: PriceEntry = {
    provider,
    model,
    inputPerMTok: input,
    cachedInputPerMTok: cached,
    outputPerMTok: output,
    verified,
    sourceUrl,
    checkedAt: verified ? new Date().toISOString() : undefined,
  };
  await getStore().upsertPrice(entry);
  return NextResponse.json({ price: entry });
}
