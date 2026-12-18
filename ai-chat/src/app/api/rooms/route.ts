import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { cleanText, MAX_TITLE_CHARS, readJson } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rooms = await getStore().listRooms();
    return NextResponse.json({ rooms: rooms.map(({ id, title, createdAt, updatedAt }) => ({ id, title, createdAt, updatedAt })) });
  } catch (err) {
    console.error("방 목록 조회 실패:", (err as Error).message);
    return NextResponse.json({ error: "서버 오류" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const body = (await readJson(req)) ?? {};
  const title = body.title === undefined ? "새 대화" : cleanText(body.title, MAX_TITLE_CHARS);
  if (!title) return NextResponse.json({ error: "제목이 올바르지 않습니다" }, { status: 400 });
  try {
    const room = await getStore().createRoom(title);
    return NextResponse.json({ room }, { status: 201 });
  } catch (err) {
    console.error("방 생성 실패:", (err as Error).message);
    return NextResponse.json({ error: "서버 오류" }, { status: 500 });
  }
}
