import { describe, expect, it } from "vitest";
import { buildTurns } from "@/lib/orchestrator/context";
import { cleanBody, DecisionStreamParser } from "@/lib/orchestrator/decision";
import { canSpeak, stopReason, trailingStreak } from "@/lib/orchestrator/guards";
import { parseMentions } from "@/lib/orchestrator/mentions";
import { parseRouteResult } from "@/lib/orchestrator/router";
import { isDuplicate, similarity } from "@/lib/orchestrator/similarity";
import { DEFAULT_SETTINGS, type Message, type Run } from "@/lib/types";

const msg = (author: Message["author"], content: string): Message => ({
  id: Math.random().toString(),
  roomId: "r",
  author,
  content,
  mentions: [],
  createdAt: new Date().toISOString(),
  status: "complete",
});

describe("멘션 파싱", () => {
  it("대소문자 무시, 등장 순서, 중복 제거", () => {
    expect(parseMentions("@claude 그리고 @ChatGPT, 다시 @CLAUDE")).toEqual(["claude", "chatgpt"]);
  });
  it("이메일·다른 단어와 구분", () => {
    expect(parseMentions("@Musee 는 아님, @Muse!")).toEqual(["muse"]);
    expect(parseMentions("멘션 없음")).toEqual([]);
  });
});

describe("판단 헤더 파서", () => {
  it("청크가 나뉘어도 헤더 확정 전에는 아무것도 노출하지 않음", () => {
    const p = new DecisionStreamParser();
    const chunks = ['<deci', 'sion>{"speak":true,"target":"cl', 'aude","reason":"반박"}</decision>\n안녕', "하세요"];
    const visible = chunks.map((c) => p.feed(c));
    expect(visible.slice(0, 2)).toEqual(["", ""]);
    expect(visible.join("")).toBe("안녕하세요");
    expect(p.decision).toEqual({ speak: true, target: "claude", reason: "반박" });
  });
  it("speak:false 는 silent, 본문 노출 없음", () => {
    const p = new DecisionStreamParser();
    expect(p.feed('<decision>{"speak":false,"target":"all","reason":"x"}</decision>혹시')).toBe("");
    expect(p.state).toBe("silent");
  });
  it("헤더 없는 응답·깨진 JSON은 invalid", () => {
    const a = new DecisionStreamParser();
    a.feed("그냥 답변을 바로 씀");
    expect(a.state).toBe("invalid");
    const b = new DecisionStreamParser();
    b.feed("<decision>{speak:yes}</decision>본문");
    expect(b.state).toBe("invalid");
    const c = new DecisionStreamParser();
    c.feed("<decision>");
    c.finish();
    expect(c.state).toBe("invalid");
  });
  it("이름 접두사·지어낸 타 참가자 발언 제거", () => {
    expect(cleanBody("[Claude]: 좋아요")).toBe("좋아요");
    expect(cleanBody("제 의견은 A입니다.\n[ChatGPT]: 저는 B")).toBe("제 의견은 A입니다.");
  });
});

describe("중복 감지", () => {
  it("거의 같은 문장은 중복", () => {
    expect(isDuplicate("부산은 바다가 좋아서 여름 여행지로 추천합니다.", ["부산은 바다가 좋아서 여름 여행지로 추천해요!"])).toBe(true);
  });
  it("다른 내용은 중복 아님", () => {
    expect(similarity("예산을 먼저 정하는 게 좋겠어요", "강릉은 KTX로 2시간이면 갑니다")).toBeLessThan(0.3);
  });
});

describe("가드레일", () => {
  const run = (p: Partial<Run>): Run => ({
    id: "x", roomId: "r", userMessageId: "u", status: "running", pendingMentions: [], aiTurns: 0, apiCalls: 0,
    turnsByAgent: {}, speakers: [], attempted: [], consecutivePasses: 0, stepping: false, createdAt: "", ...p,
  });
  it("최대 발언·호출·진전 없음", () => {
    expect(stopReason(run({ aiTurns: 6 }), DEFAULT_SETTINGS)).toBe("max_turns");
    expect(stopReason(run({ apiCalls: 14 }), DEFAULT_SETTINGS)).toBe("max_api_calls");
    expect(stopReason(run({ consecutivePasses: 2 }), DEFAULT_SETTINGS)).toBe("no_progress");
    expect(stopReason(run({ aiTurns: 5 }), DEFAULT_SETTINGS)).toBeNull();
  });
  it("같은 AI 연속 발언 금지, AI별 최대 발언", () => {
    const ms = [msg("user", "q"), msg("claude", "a")];
    expect(trailingStreak(ms, "claude")).toBe(1);
    expect(canSpeak("claude", run({}), ms, DEFAULT_SETTINGS)).toBe(false);
    expect(canSpeak("chatgpt", run({}), ms, DEFAULT_SETTINGS)).toBe(true);
    expect(canSpeak("chatgpt", run({ turnsByAgent: { chatgpt: 3 } }), ms, DEFAULT_SETTINGS)).toBe(false);
  });
});

describe("맥락 변환", () => {
  it("자기 발언=assistant, 나머지=user(이름 접두), 연속 병합, user로 시작·종료", () => {
    const ms = [msg("claude", "이전 내 말"), msg("user", "질문"), msg("chatgpt", "답변"), msg("claude", "보완")];
    const turns = buildTurns("claude", [...ms, msg("muse", "대안")], 12, "메모");
    expect(turns.map((t) => t.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    expect(turns[2].content).toBe("[사용자]: 질문\n\n[ChatGPT]: 답변");
    expect(turns[4].content).toBe("[Muse]: 대안\n\n메모");
  });
  it("최근 N개만 전달", () => {
    const ms = Array.from({ length: 30 }, (_, i) => msg(i % 2 ? "chatgpt" : "user", `m${i}`));
    const text = buildTurns("claude", ms, 12, "n").map((t) => t.content).join("\n");
    expect(text).not.toContain("m17");
    expect(text).toContain("m18");
  });
});

describe("라우터 응답 파싱", () => {
  it("발언 불가 AI·잘못된 intent 걸러냄", () => {
    const r = parseRouteResult('설명 {"candidates":[{"agent":"claude","intent":"rebut","reason":"x"},{"agent":"muse","intent":"???"},{"agent":"gpt"}],"stop":false}', ["claude", "muse"]);
    expect(r?.candidates).toEqual([
      { agent: "claude", intent: "rebut", reason: "x" },
      { agent: "muse", intent: "add", reason: "" },
    ]);
  });
  it("JSON 아님 → null", () => {
    expect(parseRouteResult("모르겠어요", ["claude"])).toBeNull();
  });
});
