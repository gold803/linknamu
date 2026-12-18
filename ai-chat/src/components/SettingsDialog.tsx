"use client";

import { useEffect, useState } from "react";
import type { AgentPublic, PriceEntry, Settings } from "@/lib/types";
import type { UsageReport } from "@/lib/billing/cost";
import Avatar from "./Avatar";
import BudgetMeter from "./BudgetMeter";

type Tab = "usage" | "chat" | "pricing";
type PriceRow = PriceEntry & { roles: string[] };
type UsageResponse = UsageReport & {
  month: string;
  runs: { count: number; avgApiCalls: number; maxApiCalls: number; avgAiTurns: number };
  budget: { limitUsd: number | null; warnAtPercent: number; level: "none" | "ok" | "warn" | "over" };
};

const PROVIDER_LABEL: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic", meta: "Meta", mock: "Mock" };
const usd = (v: number | null) => (v === null ? "확인 필요" : v < 0.01 && v > 0 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`);
const num = (v: number) => v.toLocaleString("ko-KR");

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `요청 실패 (${res.status})`);
  return data as T;
}

export default function SettingsDialog({ agents, onClose, onChanged }: { agents: AgentPublic[]; onClose: () => void; onChanged: () => void }) {
  const [tab, setTab] = useState<Tab>("usage");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="설정"
        onClick={(e) => e.stopPropagation()}
        className="msg-in flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl dark:bg-zinc-900 sm:rounded-2xl"
      >
        <div className="flex items-center gap-1 border-b border-zinc-200 px-3 pt-3 dark:border-zinc-800">
          {(
            [
              ["usage", "사용량·비용"],
              ["chat", "대화 설정"],
              ["pricing", "API 가격"],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-t-lg px-3 py-2 text-sm font-medium ${tab === t ? "border-b-2 border-indigo-600 text-indigo-600 dark:text-indigo-300" : "text-zinc-500"}`}
            >
              {label}
            </button>
          ))}
          <button onClick={onClose} aria-label="닫기" className="ml-auto mb-1 rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
            ✕
          </button>
        </div>
        <div className="overflow-y-auto p-4 sm:p-5">
          {tab === "usage" && <UsageTab />}
          {tab === "chat" && <ChatSettingsTab agents={agents} onChanged={onChanged} />}
          {tab === "pricing" && <PricingTab onChanged={onChanged} />}
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── 사용량
function UsageTab() {
  const [month, setMonth] = useState(() => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7));
  const [data, setData] = useState<UsageResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
    call<UsageResponse>(`/api/usage?month=${month}`)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [month]);

  if (error) return <p className="text-sm text-red-500">{error}</p>;
  if (!data) return <p className="text-sm text-zinc-400">불러오는 중…</p>;

  return (
    <div className="space-y-5 text-sm">
      <div className="flex items-center gap-2">
        <label htmlFor="month" className="text-zinc-500">
          기간
        </label>
        <input
          id="month"
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          className="rounded-lg border border-zinc-200 bg-transparent px-2 py-1 dark:border-zinc-700"
        />
      </div>

      <section className="grid gap-3 sm:grid-cols-3">
        <Stat label="예상 비용" value={usd(data.totalCostUsd)} sub={data.unpricedModels.length ? "가격 미확인 모델 제외" : undefined} />
        <Stat label="사용자 메시지" value={`${num(data.runs.count)}개`} sub={`AI 발언 평균 ${data.runs.avgAiTurns.toFixed(1)}회`} />
        <Stat label="메시지당 API 호출" value={`평균 ${data.runs.avgApiCalls.toFixed(1)}회`} sub={`최대 ${data.runs.maxApiCalls}회`} />
      </section>

      {data.budget.limitUsd !== null && data.budget.level !== "none" && (
        <BudgetMeter spentUsd={data.totalCostUsd} limitUsd={data.budget.limitUsd} level={data.budget.level} />
      )}

      {data.unpricedModels.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          ⚠ 가격 확인 필요: {data.unpricedModels.map((m) => m.model).join(", ")} — 「API 가격」 탭에서 공식 가격을 입력하면 비용에 반영됩니다.
        </p>
      )}

      <section>
        <h3 className="mb-2 font-semibold">AI·모델별</h3>
        <Table
          head={["모델", "호출", "입력 토큰", "캐시", "출력 토큰", "비용"]}
          rows={data.byModel.map((g) => [
            <span key="m" className="flex flex-col">
              <span className="font-medium">{g.model}</span>
              <span className="text-[11px] text-zinc-400">
                {PROVIDER_LABEL[g.provider]}
                {g.estimatedCalls > 0 && ` · 추정 ${g.estimatedCalls}건`}
              </span>
            </span>,
            num(g.calls),
            num(g.inputTokens),
            num(g.cachedInputTokens),
            num(g.outputTokens),
            <span key="c" className={g.costUsd === null ? "text-amber-600" : ""}>
              {usd(g.costUsd)}
              {g.costUsd !== null && !g.priceVerified && <span className="ml-1 text-[11px] text-amber-600">(미검증 가격)</span>}
            </span>,
          ])}
          empty="이 기간의 사용 기록이 없습니다"
        />
      </section>

      <section>
        <h3 className="mb-2 font-semibold">용도별</h3>
        <Table
          head={["용도", "호출", "비용"]}
          rows={(
            [
              ["speak", "AI 발언"],
              ["router", "발언자 선정"],
              ["summary", "대화 요약"],
            ] as const
          ).map(([k, label]) => [label, num(data.byPurpose[k].calls), usd(data.byPurpose[k].costUsd)])}
        />
      </section>

      <section>
        <h3 className="mb-2 font-semibold">일별</h3>
        <Table
          head={["날짜", "호출", "입력 토큰", "출력 토큰", "비용"]}
          rows={[...data.daily].reverse().map((d) => [d.date, num(d.calls), num(d.inputTokens), num(d.outputTokens), usd(d.costUsd)])}
          empty="기록 없음"
        />
      </section>
      <p className="text-[11px] text-zinc-400">비용은 입력한 단가로 계산한 추정치이며 실제 청구액과 다를 수 있습니다. 날짜는 한국 시간 기준.</p>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums">{value}</p>
      {sub && <p className="text-[11px] text-zinc-400">{sub}</p>}
    </div>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty?: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-left text-[13px]">
        <thead className="bg-zinc-50 text-zinc-500 dark:bg-zinc-800/50">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`whitespace-nowrap px-3 py-2 font-medium ${i > 0 ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={head.length} className="px-3 py-4 text-center text-zinc-400">
                {empty}
              </td>
            </tr>
          )}
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-zinc-100 dark:border-zinc-800">
              {r.map((c, j) => (
                <td key={j} className={`whitespace-nowrap px-3 py-2 tabular-nums ${j > 0 ? "text-right" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ───────────────────────── 대화 설정
function ChatSettingsTab({ agents, onChanged }: { agents: AgentPublic[]; onChanged: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    call<{ settings: Settings }>("/api/settings").then((d) => setS(d.settings));
  }, []);
  if (!s) return <p className="text-sm text-zinc-400">불러오는 중…</p>;

  const save = async () => {
    try {
      const d = await call<{ settings: Settings }>("/api/settings", { method: "PUT", body: JSON.stringify(s) });
      setS(d.settings);
      setMsg({ text: "저장했습니다", ok: true });
      onChanged();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    }
  };

  const numField = (key: keyof Settings, label: string, hint: string, min: number, max: number) => (
    <label className="flex items-center justify-between gap-3 py-2">
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-xs text-zinc-500">{hint}</span>
      </span>
      <input
        type="number"
        min={min}
        max={max}
        value={s[key] as number}
        onChange={(e) => setS({ ...s, [key]: e.target.value === "" ? 0 : Math.round(Number(e.target.value)) })}
        className="w-24 rounded-lg border border-zinc-200 bg-transparent px-2 py-1.5 text-right dark:border-zinc-700"
      />
    </label>
  );

  return (
    <div className="space-y-5 text-sm">
      <section>
        <h3 className="mb-1 font-semibold">대화 제한</h3>
        <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {numField("maxAiTurns", "메시지당 최대 AI 발언", "사용자 메시지 하나에 AI들이 말할 수 있는 총 횟수 (0~20)", 0, 20)}
          {numField("maxApiCalls", "메시지당 최대 API 호출", "발언자 선정·재시도 포함 (1~50)", 1, 50)}
          {numField("maxTurnsPerAgent", "AI별 최대 발언", "한 AI가 메시지당 말할 수 있는 횟수 (1~20)", 1, 20)}
          {numField("maxConsecutiveSameAgent", "같은 AI 연속 발언 허용", "1이면 연속 발언 금지 (1~5)", 1, 5)}
          {numField("maxOutputTokens", "응답 최대 토큰", "길수록 비용 증가 (100~4000)", 100, 4000)}
          {numField("recentMessageCount", "전달할 최근 메시지 수", "나머지는 요약으로 전달 (4~40)", 4, 40)}
        </div>
      </section>

      <section>
        <h3 className="mb-1 font-semibold">예산</h3>
        <label className="flex items-center justify-between gap-3 py-2">
          <span>
            <span className="block font-medium">월 예산 (USD)</span>
            <span className="block text-xs text-zinc-500">넘을 것으로 예상되면 호출을 막습니다. 비우면 제한 없음</span>
          </span>
          <input
            type="number"
            min={0}
            step={1}
            value={s.monthlyBudgetUsd ?? ""}
            onChange={(e) => setS({ ...s, monthlyBudgetUsd: e.target.value === "" ? null : Number(e.target.value) })}
            className="w-24 rounded-lg border border-zinc-200 bg-transparent px-2 py-1.5 text-right dark:border-zinc-700"
          />
        </label>
        {numField("warnAtPercent", "경고 시점 (%)", "예산의 이 비율을 넘으면 대화 중 경고 (1~100)", 1, 100)}
        <label className="flex items-center justify-between gap-3 py-2">
          <span>
            <span className="block font-medium">가격 미확인 모델</span>
            <span className="block text-xs text-zinc-500">가격이 입력되지 않은 모델 호출 시 처리</span>
          </span>
          <select
            value={s.unknownPricePolicy}
            onChange={(e) => setS({ ...s, unknownPricePolicy: e.target.value as Settings["unknownPricePolicy"] })}
            className="rounded-lg border border-zinc-200 bg-transparent px-2 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"
          >
            <option value="warn">경고만</option>
            <option value="block">호출 차단</option>
          </select>
        </label>
      </section>

      <section>
        <h3 className="mb-2 font-semibold">참가 AI</h3>
        <div className="space-y-2">
          {agents.map((a) => {
            const on = !s.disabledAgents.includes(a.id);
            return (
              <label key={a.id} className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() =>
                    setS({ ...s, disabledAgents: on ? [...s.disabledAgents, a.id] : s.disabledAgents.filter((x) => x !== a.id) })
                  }
                  className="h-4 w-4 accent-indigo-600"
                />
                <Avatar agent={a} size={22} />
                <span className="font-medium">{a.name}</span>
                <span className="text-xs text-zinc-400">{a.model || "모델 미설정"}</span>
              </label>
            );
          })}
        </div>
      </section>

      <div className="flex items-center gap-3">
        <button onClick={save} className="rounded-xl bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-500">
          저장
        </button>
        {msg && <span className={msg.ok ? "text-emerald-600" : "text-red-500"}>{msg.text}</span>}
      </div>
    </div>
  );
}

// ───────────────────────── 가격
function PricingTab({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<PriceRow[] | null>(null);
  const load = () => call<{ prices: PriceRow[] }>("/api/pricing").then((d) => setRows(d.prices));
  useEffect(() => {
    load();
  }, []);
  if (!rows) return <p className="text-sm text-zinc-400">불러오는 중…</p>;
  return (
    <div className="space-y-4 text-sm">
      <p className="text-zinc-500">
        단가는 코드에 고정하지 않습니다. 각 공식 가격 페이지에서 확인한 값(USD / 100만 토큰)을 입력하세요. 가격이 없는 모델은 비용이 「확인 필요」로 표시됩니다.
      </p>
      {rows.map((r) => (
        <PriceForm key={`${r.provider}:${r.model}`} row={r} onSaved={() => (load(), onChanged())} />
      ))}
    </div>
  );
}

function PriceForm({ row, onSaved }: { row: PriceRow; onSaved: () => void }) {
  const [v, setV] = useState({
    input: row.inputPerMTok?.toString() ?? "",
    cached: row.cachedInputPerMTok?.toString() ?? "",
    output: row.outputPerMTok?.toString() ?? "",
    sourceUrl: row.sourceUrl ?? "",
    verified: row.verified,
  });
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const toNum = (s: string) => (s.trim() === "" ? null : Number(s));

  const save = async () => {
    try {
      await call("/api/pricing", {
        method: "PUT",
        body: JSON.stringify({
          provider: row.provider,
          model: row.model,
          inputPerMTok: toNum(v.input),
          cachedInputPerMTok: toNum(v.cached),
          outputPerMTok: toNum(v.output),
          sourceUrl: v.sourceUrl || undefined,
          verified: v.verified,
        }),
      });
      setMsg({ text: "저장됨", ok: true });
      onSaved();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    }
  };

  const status = row.inputPerMTok === null || row.outputPerMTok === null ? "missing" : row.verified ? "verified" : "unverified";
  const field = (key: "input" | "cached" | "output", label: string) => (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-zinc-500">{label}</span>
      <input
        inputMode="decimal"
        value={v[key]}
        placeholder="확인 필요"
        onChange={(e) => setV({ ...v, [key]: e.target.value })}
        className="w-full rounded-lg border border-zinc-200 bg-transparent px-2 py-1.5 text-right dark:border-zinc-700"
      />
    </label>
  );

  return (
    <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="font-semibold">{row.model}</span>
        <span className="text-xs text-zinc-400">
          {PROVIDER_LABEL[row.provider]}
          {row.roles.length > 0 && ` · ${row.roles.join(", ")}`}
        </span>
        <span
          className={`ml-auto rounded px-1.5 py-0.5 text-[11px] ${
            status === "verified"
              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
              : "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
          }`}
        >
          {status === "verified" ? "✓ 확인됨" : status === "unverified" ? "⚠ 미검증" : "⚠ 확인 필요"}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {field("input", "입력 $/1M")}
        {field("cached", "캐시 입력 $/1M")}
        {field("output", "출력 $/1M")}
      </div>
      <label className="mt-2 flex flex-col gap-1">
        <span className="text-xs text-zinc-500">출처 (공식 가격 페이지)</span>
        <input
          value={v.sourceUrl}
          onChange={(e) => setV({ ...v, sourceUrl: e.target.value })}
          className="w-full rounded-lg border border-zinc-200 bg-transparent px-2 py-1.5 text-xs dark:border-zinc-700"
        />
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={v.verified} onChange={(e) => setV({ ...v, verified: e.target.checked })} className="accent-indigo-600" />
          공식 페이지에서 직접 확인함
        </label>
        {v.sourceUrl.startsWith("https://") && (
          <a href={v.sourceUrl} target="_blank" rel="noreferrer noopener" className="text-xs text-indigo-600 underline dark:text-indigo-300">
            가격 페이지 열기
          </a>
        )}
        <button onClick={save} className="ml-auto rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900">
          저장
        </button>
        {msg && <span className={`text-xs ${msg.ok ? "text-emerald-600" : "text-red-500"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
