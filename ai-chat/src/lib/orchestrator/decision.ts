import type { Author, Decision } from "../types";
import { AGENTS } from "../ai/agents";
import { isAgentId } from "../ai/agents";

const OPEN = "<decision>";
const CLOSE = "</decision>";
/** 헤더를 이 길이 안에 찾지 못하면 프로토콜 위반으로 간주 */
const MAX_HEADER_CHARS = 600;

export type ParseState = "pending" | "speaking" | "silent" | "invalid";

/**
 * 스트리밍 응답 앞부분의 <decision>{...}</decision> 헤더를 분리.
 * 헤더가 확정되기 전에는 아무것도 화면으로 내보내지 않는다 (판단과 메시지 분리).
 */
export class DecisionStreamParser {
  private buffer = "";
  state: ParseState = "pending";
  decision: Decision | null = null;
  body = "";

  /** 청크를 넣고, 사용자에게 보여줄 새 텍스트를 반환 */
  feed(chunk: string): string {
    if (this.state === "speaking") {
      this.body += chunk;
      return chunk;
    }
    if (this.state !== "pending") return "";
    this.buffer += chunk;
    const trimmed = this.buffer.trimStart();
    // 헤더 없이 바로 본문을 시작한 경우 → 위반
    if (trimmed.length >= OPEN.length && !trimmed.startsWith(OPEN)) {
      this.state = "invalid";
      return "";
    }
    const end = trimmed.indexOf(CLOSE);
    if (end === -1) {
      if (trimmed.length > MAX_HEADER_CHARS) this.state = "invalid";
      return "";
    }
    const parsed = parseDecisionJson(trimmed.slice(OPEN.length, end));
    if (!parsed) {
      this.state = "invalid";
      return "";
    }
    this.decision = parsed;
    if (!parsed.speak) {
      this.state = "silent";
      return "";
    }
    this.state = "speaking";
    const rest = trimmed.slice(end + CLOSE.length).replace(/^\s+/, "");
    this.body = rest;
    return rest;
  }

  /** 스트림 종료 시 호출. pending 상태로 끝나면 invalid */
  finish() {
    if (this.state === "pending") this.state = "invalid";
  }
}

export function parseDecisionJson(raw: string): Decision | null {
  try {
    const o = JSON.parse(raw.trim()) as Record<string, unknown>;
    if (typeof o.speak !== "boolean") return null;
    const t = typeof o.target === "string" ? o.target.toLowerCase() : "all";
    const target: Author | "all" = t === "user" || t === "all" || isAgentId(t) ? (t as Author | "all") : "all";
    const reason = typeof o.reason === "string" ? o.reason.slice(0, 300) : "";
    return { speak: o.speak, target, reason };
  } catch {
    return null;
  }
}

/** 모델이 "[Claude]: ..." 처럼 자기 이름 접두사를 붙이거나 남의 발언을 흉내낸 부분 정리 */
export function cleanBody(text: string): string {
  const names = Object.values(AGENTS).map((a) => a.name).join("|");
  let out = text.replace(new RegExp(`^\\s*\\[?(${names})\\]?\\s*:\\s*`, "i"), "");
  // 본문 중간에 다른 참가자 발언을 지어내기 시작하면 그 앞에서 자름
  const fake = new RegExp(`\\n\\s*\\[(${names}|사용자|User)\\]\\s*:`, "i").exec(out);
  if (fake) out = out.slice(0, fake.index);
  return out.trim();
}
