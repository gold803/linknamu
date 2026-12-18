export const MAX_MESSAGE_CHARS = 4000;
export const MAX_TITLE_CHARS = 80;

export const isObjectIdHex = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{24}$/i.test(v);

export function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  // 제어 문자 제거 (줄바꿈·탭은 허용)
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (!s || s.length > max) return null;
  return s;
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
