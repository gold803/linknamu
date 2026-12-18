import { NextResponse } from "next/server";
import { authEnabled, SESSION_COOKIE, safeEqual, sessionToken } from "@/lib/auth";
import { readJson } from "@/lib/validate";

export async function POST(req: Request) {
  if (!authEnabled()) return NextResponse.json({ ok: true });
  const body = await readJson(req);
  const password = typeof body?.password === "string" ? body.password : "";
  // 무차별 대입 속도 저하
  await new Promise((r) => setTimeout(r, 400));
  if (!safeEqual(password, process.env.APP_ACCESS_PASSWORD ?? "")) {
    return NextResponse.json({ error: "비밀번호가 올바르지 않습니다" }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await sessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
