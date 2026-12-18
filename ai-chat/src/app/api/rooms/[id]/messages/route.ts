import { NextResponse } from "next/server";
import { parseMentions } from "@/lib/orchestrator/mentions";
import { getStore } from "@/lib/store";
import { cleanText, isObjectIdHex, MAX_MESSAGE_CHARS, readJson } from "@/lib/validate";

export const dynamic = "force-dynamic";

/** 사용자 메시지 저장 + 새 런 생성. AI 응답은 /api/runs/:id/step 으로 진행 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!isObjectIdHex(params.id)) return NextResponse.json({ error: "잘못된 ID" }, { status: 400 });
  const content = cleanText((await readJson(req))?.content, MAX_MESSAGE_CHARS);
  if (!content) return NextResponse.json({ error: `메시지는 1~${MAX_MESSAGE_CHARS}자여야 합니다` }, { status: 400 });

  const store = getStore();
  const room = await store.getRoom(params.id);
  if (!room) return NextResponse.json({ error: "대화방이 없습니다" }, { status: 404 });

  // 사용자 개입: 진행 중인 AI 대화는 중단
  await store.abortRunsInRoom(room.id);

  const mentions = parseMentions(content); // 클라이언트 값을 신뢰하지 않고 서버에서 파싱
  const createdAt = new Date().toISOString();
  const message = await store.addMessage({ roomId: room.id, author: "user", content, mentions, createdAt, status: "complete" });
  const run = await store.createRun({
    roomId: room.id,
    userMessageId: message.id,
    status: "running",
    pendingMentions: mentions,
    aiTurns: 0,
    apiCalls: 0,
    turnsByAgent: {},
    speakers: [],
    attempted: [],
    consecutivePasses: 0,
    stepping: false,
    createdAt,
  });
  // 첫 메시지면 방 제목을 메시지 앞부분으로
  const patch: { updatedAt: string; title?: string } = { updatedAt: createdAt };
  if (room.title === "새 대화") patch.title = content.slice(0, 30);
  await store.updateRoom(room.id, patch);

  return NextResponse.json({ message, runId: run.id }, { status: 201 });
}
