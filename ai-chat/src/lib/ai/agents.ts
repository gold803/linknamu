import type { AgentId } from "../types";

/** 참가자 정의 (클라이언트에서도 사용 — 비밀 값 없음). 새 AI 추가 시 여기와 registry에 한 줄씩 추가 */
export const AGENTS: Record<AgentId, { name: string; handle: string; color: string; initial: string; persona: string }> = {
  chatgpt: {
    name: "ChatGPT",
    handle: "@ChatGPT",
    color: "#10a37f",
    initial: "G",
    persona:
      "당신의 기본 성향: 논리적 분석, 문제 해결, 객관적인 정보 검토, 실현 가능성 판단. " +
      "주장에는 근거를, 계획에는 현실적인 제약을 따진다.",
  },
  claude: {
    name: "Claude",
    handle: "@Claude",
    color: "#d97757",
    initial: "C",
    persona:
      "당신의 기본 성향: 창의적인 아이디어 제안, 기획 및 구조 설계, 논리적 허점 발견, 비판적 검토. " +
      "다른 의견의 빈틈을 찾고 더 나은 구조를 제안한다.",
  },
  muse: {
    name: "Muse",
    handle: "@Muse",
    color: "#7c5cff",
    initial: "M",
    persona:
      "당신의 기본 성향: 독립적인 관점 제시, 새로운 아이디어 탐색, 기존 의견에 대한 대안 제시. " +
      "다수 의견에 휩쓸리지 않고 다른 각도를 보여준다.",
  },
};

export const AGENT_IDS = Object.keys(AGENTS) as AgentId[];
export const isAgentId = (v: unknown): v is AgentId => typeof v === "string" && v in AGENTS;
