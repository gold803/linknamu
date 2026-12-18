import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { isObjectIdHex } from "@/lib/validate";

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  if (!isObjectIdHex(params.id)) return NextResponse.json({ error: "잘못된 ID" }, { status: 400 });
  const store = getStore();
  const run = await store.getRun(params.id);
  if (!run) return NextResponse.json({ error: "없음" }, { status: 404 });
  if (run.status === "running") await store.saveRun(params.id, { status: "aborted", endReason: "user_stop", stepping: run.stepping });
  return NextResponse.json({ ok: true });
}
