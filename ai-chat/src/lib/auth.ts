// Edge(middleware)와 Node 양쪽에서 동작하도록 Web Crypto 사용
export const SESSION_COOKIE = "ai_chat_session";

export const authEnabled = () => Boolean(process.env.APP_ACCESS_PASSWORD);

/** 비밀번호와 서버 시크릿으로 만든 세션 토큰 (비밀번호 자체는 쿠키에 저장하지 않음) */
export async function sessionToken(): Promise<string> {
  const data = new TextEncoder().encode(`ai-chat:${process.env.APP_ACCESS_PASSWORD}:${process.env.APP_SESSION_SECRET ?? ""}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 길이가 같을 때 타이밍 차이를 줄인 비교 */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
