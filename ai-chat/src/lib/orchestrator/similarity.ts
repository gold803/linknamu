/** 문자 3-gram 자카드 유사도 — 한국어에도 동작하는 단순 중복 감지 */
function grams(text: string): Set<string> {
  const s = text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  const out = new Set<string>();
  for (let i = 0; i + 3 <= s.length; i++) out.add(s.slice(i, i + 3));
  return out;
}

export function similarity(a: string, b: string): number {
  const A = grams(a);
  const B = grams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}

export const DUPLICATE_THRESHOLD = 0.75;

export function isDuplicate(text: string, previous: string[]): boolean {
  return previous.some((p) => similarity(text, p) >= DUPLICATE_THRESHOLD);
}
