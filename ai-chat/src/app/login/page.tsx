"use client";

import { useState } from "react";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    setLoading(false);
    if (res.ok) window.location.href = "/";
    else setError((await res.json().catch(() => ({}))).error || "로그인 실패");
  };

  return (
    <main className="flex min-h-[100dvh] items-center justify-center px-5">
      <form onSubmit={submit} className="w-full max-w-xs space-y-3">
        <h1 className="text-center text-xl font-bold">AI Chat</h1>
        <input
          type="password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="접근 비밀번호"
          aria-label="접근 비밀번호"
          className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2.5 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900"
        />
        {error && <p className="text-sm text-red-500">{error}</p>}
        <button disabled={loading || !password} className="w-full rounded-xl bg-indigo-600 py-2.5 font-medium text-white disabled:opacity-50">
          {loading ? "확인 중…" : "들어가기"}
        </button>
      </form>
    </main>
  );
}
