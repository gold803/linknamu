import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { cleanText, isObjectIdHex, MAX_TITLE_CHARS, readJson } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  if (!isObjectIdHex(params.id)) return NextResponse.json({ error: "잘못된 ID" }, { status: 400 });
  const store = getStore();
  const room = await store.getRoom(params.id);
  if (!room) return NextResponse.json({ error: "대화방이 없습니다" }, { status: 404 });
  const messages = await store.listMessages(params.id);
  // 판단 정보(decision)는 화면에 표시하지 않으므로 응답에서 제외
  return NextResponse.json({
    room: { id: room.id, title: room.title, createdAt: room.createdAt, updatedAt: room.updatedAt },
    messages: messages.map(({ decision, ...m }) => (void decision, m)),
  });
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  if (!isObjectIdHex(params.id)) return NextResponse.json({ error: "잘못된 ID" }, { status: 400 });
  const title = cleanText((await readJson(req))?.title, MAX_TITLE_CHARS);
  if (!title) return NextResponse.json({ error: "제목이 올바르지 않습니다" }, { status: 400 });
  await getStore().updateRoom(params.id, { title });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  if (!isObjectIdHex(params.id)) return NextResponse.json({ error: "잘못된 ID" }, { status: 400 });
  const ok = await getStore().deleteRoom(params.id);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "대화방이 없습니다" }, { status: 404 });
}
