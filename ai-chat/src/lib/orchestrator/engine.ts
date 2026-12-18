import type { AgentId, Intent, Message, Run, Settings } from "../types";
import type { AgentRuntime, RouterRuntime } from "../ai/registry";
import { AdapterError, estimateTokens, toAdapterError, type GenerateRequest, type StreamEvent, type Usage } from "../ai/types";
import type { Store } from "../store/types";
import type { BudgetTracker } from "../billing/budget";
import { buildNote, buildSystemPrompt, buildTurns } from "./context";
import { cleanBody, DecisionStreamParser } from "./decision";
import { canSpeak, stopReason } from "./guards";
import { buildRouterPrompt, callRouter } from "./router";
import { isDuplicate } from "./similarity";
import { needsSummary, summarize } from "./summarize";

/** 클라이언트로 보내는 스트림 이벤트 */
export type StepEvent =
  | { event: "thinking" }
  | { event: "typing"; agent: AgentId }
  | { event: "delta"; agent: AgentId; text: string }
  | { event: "message"; message: Message }
  | { event: "pass"; agent: AgentId }
  | { event: "discard"; agent: AgentId; reason: string }
  | { event: "error"; agent?: AgentId; message: string }
  | { event: "warning"; message: string }
  | { event: "next" }
  | { event: "end"; reason: string };

export type EngineDeps = {
  store: Store;
  agents: AgentRuntime[];
  router: RouterRuntime | null;
  settings: Settings;
  /** 월 예산·가격 검사. 없으면 검사하지 않음 (테스트용) */
  budget?: BudgetTracker;
  /** 재시도 대기 (테스트에서 0으로) */
  retryDelayMs?: number;
};

const now = () => new Date().toISOString();
const MAX_RETRIES = 2;

/**
 * 런의 한 스텝 = (필요 시) 발언자 선정 1회 + 발언자 1명 호출.
 * 모든 제한은 DB의 런 상태 기준으로 서버에서 판단한다.
 */
export async function runStep(deps: EngineDeps, runId: string, emit: (e: StepEvent) => void, signal: AbortSignal) {
  const { store, settings } = deps;
  const run = await store.lockRun(runId);
  if (!run) {
    const cur = await store.getRun(runId);
    emit({ event: "end", reason: !cur ? "not_found" : cur.status === "running" ? "busy" : cur.endReason || cur.status });
    return;
  }
  const patch: Partial<Run> = {};
  let released = false;
  const finish = async (reason: string) => {
    // 외부에서 이미 중단된 런은 상태를 덮어쓰지 않음
    const cur = await store.getRun(runId);
    const status = cur?.status === "running" ? (reason === "aborted" ? "aborted" : "done") : cur?.status;
    await store.saveRun(runId, { ...patch, status, endReason: cur?.status === "running" ? reason : cur?.endReason });
    released = true;
    if (reason !== "aborted") await maybeSummarize(deps, run.roomId).catch((e) => console.error("요약 실패:", (e as Error).message));
    emit({ event: "end", reason });
  };

  /** 호출 전 예산 검사. 차단되면 false */
  const gate = (provider: Parameters<BudgetTracker["check"]>[0], model: string, inputText: string, maxOut: number) => {
    if (!deps.budget) return true;
    const res = deps.budget.check(provider, model, estimateTokens(inputText), maxOut);
    for (const w of res.warnings) emit({ event: "warning", message: w });
    if (!res.allowed) emit({ event: "error", message: res.reason ?? "예산 한도로 호출을 막았습니다." });
    return res.allowed;
  };

  try {
    const room = await store.getRoom(run.roomId);
    if (!room) return await finish("room_deleted");

    const guard = stopReason(run, settings);
    if (guard) return await finish(guard);
    if (deps.agents.length === 0) {
      emit({ event: "error", message: "사용 가능한 AI가 없습니다. API 키 설정을 확인하세요." });
      return await finish("no_agents");
    }

    const messages = await store.listMessages(run.roomId);
    const participants = deps.agents.map((a) => a.id);
    const eligible = participants.filter((a) => canSpeak(a, run, messages, settings));
    const turnsLeft = settings.maxAiTurns - run.aiTurns;

    // ── 1. 발언자 결정: 멘션 대기열 → 라우터 → 규칙 기반 대체
    let speaker: AgentId | null = null;
    let intent: Intent | undefined;
    let reason: string | undefined;
    let mentioned = false;

    const pending = [...run.pendingMentions];
    while (pending.length && !speaker) {
      const id = pending.shift()!;
      if (participants.includes(id) && eligible.includes(id)) {
        speaker = id;
        mentioned = true;
        intent = "answer";
      }
    }
    patch.pendingMentions = pending;

    if (!speaker) {
      if (eligible.length === 0) return await finish("no_eligible_agent");
      if (deps.router) {
        const prompt = buildRouterPrompt({ room, messages, run, eligible, turnsLeft });
        if (!gate(deps.router.adapter.provider, deps.router.model, prompt.system + prompt.user, 200)) return await finish("budget_exceeded");
        emit({ event: "thinking" });
        run.apiCalls++;
        patch.apiCalls = run.apiCalls;
        try {
          const { result, usage } = await callRouter(deps.router, prompt, eligible, signal);
          await recordUsage(deps, deps.router.adapter.provider, deps.router.model, "router", run, usage, prompt.system + prompt.user, "");
          if (result) {
            if (result.stop || result.candidates.length === 0) return await finish("no_contribution");
            ({ agent: speaker, intent, reason } = result.candidates[0]);
          }
        } catch (err) {
          if (signal.aborted) return await finish("aborted");
          console.error("라우터 실패, 규칙 기반으로 대체:", toAdapterError("router", err).message);
        }
      }
      if (!speaker) {
        // 라우터 없음/실패: 이번 런에서 아직 호출되지 않은 AI를 순서대로 (각 AI가 스스로 발언 여부 판단)
        const notTried = eligible.filter((a) => !run.attempted.includes(a));
        if (notTried.length === 0) return await finish("no_contribution");
        const offset = messages.length % notTried.length;
        speaker = notTried[offset];
      }
    }

    // ── 2. 발언자 호출 (스트리밍)
    const agent = deps.agents.find((a) => a.id === speaker)!;
    const system = buildSystemPrompt(agent.id, participants, room);
    const note = buildNote({ mentioned, intent, reason, turnsLeft });
    const req: GenerateRequest = {
      model: agent.model,
      system,
      messages: buildTurns(agent.id, messages, settings.recentMessageCount, note),
      maxOutputTokens: settings.maxOutputTokens,
    };

    if (!gate(agent.adapter.provider, agent.model, system + JSON.stringify(req.messages), req.maxOutputTokens)) return await finish("budget_exceeded");

    emit({ event: "typing", agent: agent.id });
    run.attempted = [...run.attempted, agent.id];
    patch.attempted = run.attempted;

    const local = new AbortController();
    const onAbort = () => local.abort();
    signal.addEventListener("abort", onAbort);
    const parser = new DecisionStreamParser();
    let usage: Usage | null = null;
    let failure: AdapterError | null = null;

    for (let attempt = 0; ; attempt++) {
      run.apiCalls++;
      patch.apiCalls = run.apiCalls;
      let gotDelta = false;
      try {
        for await (const ev of agent.adapter.stream({ ...req, signal: local.signal }) as AsyncIterable<StreamEvent>) {
          if (ev.type === "delta") {
            gotDelta = true;
            const visible = parser.feed(ev.text);
            if (visible) emit({ event: "delta", agent: agent.id, text: visible });
            // 발언하지 않기로 했거나 형식 위반이면 즉시 생성 중단 → 출력 토큰 절약
            if (parser.state === "silent" || parser.state === "invalid") {
              local.abort();
              break;
            }
          } else usage = ev.usage;
        }
        break;
      } catch (err) {
        const e = toAdapterError(agent.id, err);
        if (signal.aborted) break;
        if (local.signal.aborted && (parser.state === "silent" || parser.state === "invalid")) break;
        if (!gotDelta && e.retryable && attempt < MAX_RETRIES && run.apiCalls < settings.maxApiCalls) {
          await new Promise((r) => setTimeout(r, (deps.retryDelayMs ?? 500) * 2 ** attempt));
          continue;
        }
        failure = e;
        break;
      }
    }
    signal.removeEventListener("abort", onAbort);
    parser.finish();

    await recordUsage(deps, agent.adapter.provider, agent.model, "speak", run, usage, system + JSON.stringify(req.messages), parser.body);

    // ── 3. 결과 처리
    if (signal.aborted) {
      const partial = cleanBody(parser.body);
      if (parser.state === "speaking" && partial) {
        const msg = await store.addMessage(baseMessage(run, agent.id, partial, parser, intent, "aborted"));
        emit({ event: "message", message: msg });
      }
      return await finish("aborted");
    }

    if (failure) {
      emit({ event: "error", agent: agent.id, message: failure.message });
      run.consecutivePasses++;
      patch.consecutivePasses = run.consecutivePasses;
      return await next();
    }

    const body = cleanBody(parser.body);
    if (parser.state !== "speaking" || !body) {
      if (parser.state === "invalid") console.warn(`[orchestrator] ${agent.id} 응답 형식 위반 — 폐기`);
      if (parser.state === "speaking") emit({ event: "discard", agent: agent.id, reason: "empty" });
      else emit({ event: "pass", agent: agent.id });
      run.consecutivePasses++;
      patch.consecutivePasses = run.consecutivePasses;
      return await next();
    }

    const previous = messages.slice(-8).map((m) => m.content);
    if (isDuplicate(body, previous)) {
      emit({ event: "discard", agent: agent.id, reason: "duplicate" });
      return await finish("duplicate");
    }

    const msg = await store.addMessage(baseMessage(run, agent.id, body, parser, intent, "complete"));
    patch.aiTurns = run.aiTurns + 1;
    patch.turnsByAgent = { ...run.turnsByAgent, [agent.id]: (run.turnsByAgent[agent.id] ?? 0) + 1 };
    patch.speakers = [...run.speakers, agent.id];
    patch.consecutivePasses = 0;
    await store.updateRoom(run.roomId, { updatedAt: now() });
    emit({ event: "message", message: msg });
    Object.assign(run, patch);
    return await next();
  } catch (err) {
    console.error("[orchestrator] 스텝 오류:", (err as Error).message);
    emit({ event: "error", message: "서버 오류로 대화를 중단했습니다." });
    if (!released) await finish("server_error");
  } finally {
    if (!released) await store.saveRun(runId, patch);
  }

  /** 다음 스텝이 가능한지 미리 판단해 불필요한 요청을 줄임 */
  async function next() {
    const merged = { ...run!, ...patch } as Run;
    const reason = stopReason(merged, settings);
    if (reason) return finish(reason);
    await store.saveRun(runId, patch);
    released = true;
    emit({ event: "next" });
  }
}

function baseMessage(
  run: Run,
  agent: AgentId,
  content: string,
  parser: DecisionStreamParser,
  intent: Intent | undefined,
  status: Message["status"],
): Omit<Message, "id"> {
  return {
    roomId: run.roomId,
    runId: run.id,
    author: agent,
    content,
    mentions: [],
    createdAt: now(),
    decision: parser.decision ? { ...parser.decision, intent } : undefined,
    status,
  };
}

async function recordUsage(
  deps: EngineDeps,
  provider: Parameters<Store["addUsage"]>[0]["provider"],
  model: string,
  purpose: "speak" | "router" | "summary",
  run: Run | null,
  usage: Usage | null,
  inputText: string,
  outputText: string,
  roomId?: string,
) {
  const counts = {
    inputTokens: usage?.inputTokens ?? estimateTokens(inputText),
    cachedInputTokens: usage?.cachedInputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? estimateTokens(outputText),
  };
  deps.budget?.add(provider, model, counts);
  await deps.store.addUsage({
    ...counts,
    runId: run?.id,
    roomId: run?.roomId ?? roomId,
    provider,
    model,
    purpose,
    estimated: !usage,
    createdAt: now(),
  });
}

async function maybeSummarize(deps: EngineDeps, roomId: string) {
  if (!deps.router) return;
  const room = await deps.store.getRoom(roomId);
  if (!room) return;
  const messages = await deps.store.listMessages(roomId);
  if (!needsSummary(room, messages, deps.settings.recentMessageCount)) return;
  // 요약 입력 ≈ 오래된 메시지 원문. 예산을 넘길 수 있으면 요약 생략 (경고 없이)
  const approx = messages.map((m) => m.content).join("\n").slice(0, 40_000);
  if (deps.budget && !deps.budget.check(deps.router.adapter.provider, deps.router.model, estimateTokens(approx), 700).allowed) return;
  const res = await summarize(deps.router, room, messages, deps.settings.recentMessageCount);
  if (!res) return;
  await recordUsage(deps, deps.router.adapter.provider, deps.router.model, "summary", null, res.usage, approx, "", roomId);
  if (Object.keys(res.patch).length) await deps.store.updateRoom(roomId, res.patch);
}
