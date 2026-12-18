import { getActiveAgents, getRouter } from "@/lib/ai/registry";
import { BudgetTracker } from "@/lib/billing/budget";
import { runStep, type StepEvent } from "@/lib/orchestrator/engine";
import { getStore } from "@/lib/store";
import { isObjectIdHex } from "@/lib/validate";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// 한 스텝(선정 + 1명 발언)만 처리하므로 짧게 유지 — 플랜별 최대값은 확인 필요
export const maxDuration = 60;

/** 런의 한 스텝을 SSE로 스트리밍. 클라이언트는 end 이벤트까지 반복 호출 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!isObjectIdHex(params.id)) return Response.json({ error: "잘못된 ID" }, { status: 400 });
  const store = getStore();
  const settings = await store.getSettings();
  const deps = { store, settings, agents: getActiveAgents(settings), router: getRouter(), budget: await BudgetTracker.load(store, settings) };

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: StepEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          // 클라이언트 연결이 끊긴 경우 무시
        }
      };
      try {
        await runStep(deps, params.id, emit, req.signal);
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
