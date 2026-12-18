// 도메인 공통 타입 — 클라이언트와 서버가 함께 사용 (비밀 값 없음)

export type AgentId = "chatgpt" | "claude" | "muse";
export type Author = "user" | AgentId;

export type Intent = "answer" | "add" | "rebut" | "expertise" | "ask_user";

/** AI의 발언 판단 — DB에만 저장하고 화면에는 표시하지 않음 */
export type Decision = {
  speak: boolean;
  target: Author | "all";
  reason: string;
};

export type Room = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  summary?: string;
  /** 요약에 반영된 마지막 메시지의 createdAt */
  summarizedUntil?: string;
  memory: { kind: "requirement" | "decision"; text: string }[];
};

export type Message = {
  id: string;
  roomId: string;
  runId?: string;
  author: Author;
  content: string;
  mentions: AgentId[];
  createdAt: string;
  decision?: Decision & { intent?: Intent };
  status: "complete" | "aborted";
};

export type RunStatus = "running" | "done" | "aborted";

export type Run = {
  id: string;
  roomId: string;
  userMessageId: string;
  status: RunStatus;
  /** 아직 처리되지 않은 멘션 대기열 */
  pendingMentions: AgentId[];
  aiTurns: number;
  apiCalls: number;
  turnsByAgent: Partial<Record<AgentId, number>>;
  speakers: AgentId[]; // 발언 순서 (패스 제외)
  attempted: AgentId[]; // 이번 런에서 호출된 순서 (패스 포함)
  consecutivePasses: number;
  stepping: boolean;
  endReason?: string;
  createdAt: string;
};

export type UsageRecord = {
  id: string;
  runId?: string;
  roomId?: string;
  provider: "openai" | "anthropic" | "meta" | "mock";
  model: string;
  purpose: "speak" | "router" | "summary";
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  /** 스트림이 중단되어 usage를 받지 못한 경우 추정치 */
  estimated: boolean;
  createdAt: string;
};

export type Settings = {
  maxAiTurns: number;
  maxApiCalls: number;
  maxConsecutiveSameAgent: number;
  maxTurnsPerAgent: number;
  recentMessageCount: number;
  maxOutputTokens: number;
  disabledAgents: AgentId[];
  /** 월간 API 예산 (USD). null 이면 제한 없음 */
  monthlyBudgetUsd: number | null;
  /** 이 비율(%) 이상 사용 시 경고 */
  warnAtPercent: number;
  /** 가격 미확인 모델 호출 시 처리 */
  unknownPricePolicy: "warn" | "block";
};

export const DEFAULT_SETTINGS: Settings = {
  maxAiTurns: 6,
  maxApiCalls: 14,
  maxConsecutiveSameAgent: 1,
  maxTurnsPerAgent: 3,
  recentMessageCount: 12,
  maxOutputTokens: 600,
  disabledAgents: [],
  monthlyBudgetUsd: 20,
  warnAtPercent: 80,
  unknownPricePolicy: "warn",
};

export type Provider = UsageRecord["provider"];

/** 모델 단가 (USD / 100만 토큰). 코드에 고정하지 않고 저장소에서 관리 */
export type PriceEntry = {
  provider: Provider;
  model: string;
  inputPerMTok: number | null;
  cachedInputPerMTok: number | null;
  outputPerMTok: number | null;
  /** 사용자가 공식 가격 페이지에서 확인했는지 */
  verified: boolean;
  sourceUrl?: string;
  checkedAt?: string;
};

/** 클라이언트에 노출 가능한 참가자 정보 */
export type AgentPublic = {
  id: AgentId;
  name: string;
  handle: string;
  color: string;
  initial: string;
  status: "ready" | "missing_key" | "unverified" | "disabled" | "mock";
  model: string;
};
