import { describe, expect, it } from "vitest";
import { AdapterError } from "@/lib/ai/types";
import { drive, mockAgent, mockRouter, setup, silent, speak } from "./helpers";

const uniq = (name: string) => (_: unknown, i: number) => speak(`${name}의 ${i + 1}번째 의견: ${"가나다라마바사아자차카타파하".slice(i)} ${Math.random()}`);

describe("대화 엔진", () => {
  it("멘션된 AI가 라우터보다 먼저 응답", async () => {
    const chatgpt = mockAgent("chatgpt", () => speak("GPT 답변"));
    const claude = mockAgent("claude", () => speak("Claude 답변입니다"));
    const router = mockRouter(() => ({ candidates: [{ agent: "chatgpt", intent: "add" }], stop: false }));
    const { deps, run, store } = await setup({ agents: [chatgpt, claude], router, userText: "@Claude 어떻게 생각해?", settings: { maxAiTurns: 1 } });
    await drive(deps, run.id);
    const ai = store.messages.filter((m) => m.author !== "user");
    expect(ai.map((m) => m.author)).toEqual(["claude"]);
    expect(claude.adapter.calls[0].messages.at(-1)!.content).toContain("직접 멘션");
    // 멘션 처리에는 라우터를 부르지 않음 (비용 절감)
    expect(router.adapter.calls).toHaveLength(0);
  });

  it("여러 AI 멘션 시 멘션 순서대로 응답", async () => {
    const chatgpt = mockAgent("chatgpt", () => speak("GPT 답변입니다 확인"));
    const claude = mockAgent("claude", () => speak("Claude 답변입니다 다른 내용"));
    const { deps, run, store } = await setup({ agents: [chatgpt, claude], userText: "@Claude @ChatGPT 둘 다 의견 줘" });
    await drive(deps, run.id);
    expect(store.messages.filter((m) => m.author !== "user").map((m) => m.author).slice(0, 2)).toEqual(["claude", "chatgpt"]);
  });

  it("speak:false 는 메시지를 만들지 않고, 연속 2회 패스면 종료", async () => {
    const a = mockAgent("chatgpt", silent);
    const b = mockAgent("claude", silent);
    const { deps, run, store } = await setup({ agents: [a, b] });
    const { events, endReason } = await drive(deps, run.id);
    expect(store.messages.filter((m) => m.author !== "user")).toHaveLength(0);
    expect(events.filter((e) => e.event === "delta")).toHaveLength(0);
    expect(events.filter((e) => e.event === "pass")).toHaveLength(2);
    expect(endReason).toBe("no_progress");
  });

  it("판단 정보는 메시지에 저장되지만 본문에는 포함되지 않음", async () => {
    const a = mockAgent("chatgpt", () => speak("실제 본문", "claude"));
    const { deps, run, store } = await setup({ agents: [a] });
    await drive(deps, run.id);
    const m = store.messages.find((x) => x.author === "chatgpt")!;
    expect(m.content).toBe("실제 본문");
    expect(m.decision).toMatchObject({ speak: true, target: "claude" });
  });

  it("무한 대화 방지: 최대 6회, 같은 AI 연속 발언 없음", async () => {
    const agents = [mockAgent("chatgpt", uniq("G")), mockAgent("claude", uniq("C")), mockAgent("muse", uniq("M"))];
    // 라우터가 항상 첫 번째 가능한 AI를 고름 → 끝없이 대화하려는 상황
    const router = mockRouter((eligible) => ({ candidates: [{ agent: eligible.split(", ")[0], intent: "add" }], stop: false }));
    const { deps, run, store } = await setup({ agents, router });
    const { endReason } = await drive(deps, run.id);
    const ai = store.messages.filter((m) => m.author !== "user");
    expect(ai).toHaveLength(6);
    expect(endReason).toBe("max_turns");
    for (let i = 1; i < ai.length; i++) expect(ai[i].author).not.toBe(ai[i - 1].author);
    // AI별 최대 3회
    for (const id of ["chatgpt", "claude", "muse"]) expect(ai.filter((m) => m.author === id).length).toBeLessThanOrEqual(3);
  });

  it("설정에서 최대 발언 수 변경 가능", async () => {
    const agents = [mockAgent("chatgpt", uniq("G")), mockAgent("claude", uniq("C"))];
    const router = mockRouter((eligible) => ({ candidates: [{ agent: eligible.split(", ")[0], intent: "add" }], stop: false }));
    const { deps, run, store } = await setup({ agents, router, settings: { maxAiTurns: 2 } });
    await drive(deps, run.id);
    expect(store.messages.filter((m) => m.author !== "user")).toHaveLength(2);
  });

  it("라우터가 stop 하면 종료 (추가 의견 없음)", async () => {
    const a = mockAgent("chatgpt", uniq("G"));
    const b = mockAgent("claude", uniq("C"));
    const router = mockRouter((_e, i) => (i === 0 ? { candidates: [{ agent: "claude", intent: "answer" }], stop: false } : { candidates: [], stop: true }));
    const { deps, run, store } = await setup({ agents: [a, b], router });
    const { endReason } = await drive(deps, run.id);
    expect(store.messages.filter((m) => m.author !== "user").map((m) => m.author)).toEqual(["claude"]);
    expect(endReason).toBe("no_contribution");
    expect(a.adapter.calls).toHaveLength(0); // 필요한 AI만 호출
  });

  it("중복 발언은 폐기하고 종료", async () => {
    const same = "부산 해운대는 여름에 가기 좋은 바다 여행지입니다";
    const a = mockAgent("chatgpt", () => speak(same));
    const b = mockAgent("claude", () => speak(same + "!"));
    const router = mockRouter((eligible) => ({ candidates: [{ agent: eligible.split(", ")[0], intent: "add" }], stop: false }));
    const { deps, run, store } = await setup({ agents: [a, b], router });
    const { events, endReason } = await drive(deps, run.id);
    expect(store.messages.filter((m) => m.author !== "user")).toHaveLength(1);
    expect(events.some((e) => e.event === "discard")).toBe(true);
    expect(endReason).toBe("duplicate");
  });

  it("라우터 없을 때: 각 AI가 한 번씩 스스로 판단 후 종료", async () => {
    const a = mockAgent("chatgpt", uniq("G"));
    const b = mockAgent("claude", silent);
    const c = mockAgent("muse", uniq("M"));
    const { deps, run, store } = await setup({ agents: [a, b, c] });
    const { endReason } = await drive(deps, run.id);
    expect(a.adapter.calls.length + b.adapter.calls.length + c.adapter.calls.length).toBe(3);
    expect(store.messages.filter((m) => m.author !== "user")).toHaveLength(2);
    expect(endReason).toBe("no_contribution");
  });

  it("사용자 중단: 진행 중 스트림 취소, 부분 메시지는 '중단됨'으로 저장, 런 종료", async () => {
    const ctrl = new AbortController();
    const long = speak("아주 긴 답변 ".repeat(40));
    const a = mockAgent("chatgpt", () => long);
    // 몇 청크 받은 뒤 중단
    let n = 0;
    const orig = a.adapter.stream.bind(a.adapter);
    a.adapter.stream = async function* (req) {
      for await (const ev of orig(req)) {
        if (ev.type === "delta" && ++n === 12) ctrl.abort();
        yield ev;
      }
    };
    (a.adapter as unknown as { delayMs: number }).delayMs = 1;
    const { deps, run, store } = await setup({ agents: [a] });
    const { endReason } = await drive(deps, run.id, ctrl.signal);
    expect(endReason).toBe("aborted");
    const saved = store.messages.find((m) => m.author === "chatgpt");
    expect(saved?.status).toBe("aborted");
    expect(saved!.content.length).toBeLessThan(long.length);
    expect((await store.getRun(run.id))!.status).toBe("aborted");
  });

  it("외부 중단(정지 버튼 API) 후에는 다음 스텝이 진행되지 않음", async () => {
    const a = mockAgent("chatgpt", uniq("G"));
    const { deps, run, store } = await setup({ agents: [a] });
    await store.saveRun(run.id, { status: "aborted", endReason: "user_stop" });
    const { endReason, events } = await drive(deps, run.id);
    expect(endReason).toBe("user_stop");
    expect(events.some((e) => e.event === "typing")).toBe(false);
  });

  it("일시적 오류는 재시도, 호출 수에 포함", async () => {
    let fails = 1;
    const a = mockAgent("chatgpt", () => speak("성공"));
    const orig = a.adapter.stream.bind(a.adapter);
    a.adapter.stream = async function* (req) {
      if (fails-- > 0) throw new AdapterError("HTTP 529", true, 529);
      yield* orig(req);
    };
    const { deps, run, store } = await setup({ agents: [a] });
    await drive(deps, run.id);
    expect(store.messages.find((m) => m.author === "chatgpt")?.content).toBe("성공");
    expect((await store.getRun(run.id))!.apiCalls).toBe(2);
  });

  it("재시도 불가 오류는 해당 AI만 오류 표시하고 다른 AI는 계속", async () => {
    const a = mockAgent("chatgpt", () => "");
    a.adapter.stream = async function* () {
      throw new AdapterError("OpenAI API 오류 (HTTP 401)", false, 401);
    };
    const b = mockAgent("claude", () => speak("저는 정상입니다"));
    const { deps, run, store } = await setup({ agents: [a, b] });
    const { events } = await drive(deps, run.id);
    expect(events.find((e) => e.event === "error")).toMatchObject({ agent: "chatgpt" });
    expect(store.messages.some((m) => m.author === "claude")).toBe(true);
  });

  it("형식 위반 응답은 화면에 노출되지 않고 생성 즉시 중단", async () => {
    const a = mockAgent("chatgpt", () => "헤더 없이 바로 답변 ".repeat(20));
    const { deps, run, store } = await setup({ agents: [a] });
    const { events } = await drive(deps, run.id);
    expect(events.filter((e) => e.event === "delta")).toHaveLength(0);
    expect(store.messages.filter((m) => m.author !== "user")).toHaveLength(0);
  });

  it("토큰 사용량이 호출마다 기록됨 (라우터 포함)", async () => {
    const a = mockAgent("chatgpt", uniq("G"));
    const b = mockAgent("claude", uniq("C"));
    const router = mockRouter((_e, i) => (i === 0 ? { candidates: [{ agent: "chatgpt", intent: "answer" }], stop: false } : { candidates: [], stop: true }));
    const { deps, run, store } = await setup({ agents: [a, b], router });
    await drive(deps, run.id);
    expect(store.usage.map((u) => u.purpose)).toEqual(["router", "speak", "router"]);
    expect(store.usage.every((u) => u.inputTokens > 0 && u.runId === run.id)).toBe(true);
    expect((await store.getRun(run.id))!.apiCalls).toBe(3);
  });

  it("동시에 같은 런 스텝 요청 시 하나만 진행", async () => {
    const a = mockAgent("chatgpt", uniq("G"));
    const { deps, run } = await setup({ agents: [a] });
    const { runStep } = await import("@/lib/orchestrator/engine");
    const e1: string[] = [];
    const e2: string[] = [];
    await Promise.all([
      runStep(deps, run.id, (e) => e1.push(e.event === "end" ? `end:${e.reason}` : e.event), new AbortController().signal),
      runStep(deps, run.id, (e) => e2.push(e.event === "end" ? `end:${e.reason}` : e.event), new AbortController().signal),
    ]);
    expect([...e1, ...e2]).toContain("end:busy");
  });
});
