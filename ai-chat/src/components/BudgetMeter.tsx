type Level = "ok" | "warn" | "over";

// 상태 색은 아이콘 + 글자와 함께 사용 (색만으로 구분하지 않음)
const STYLE: Record<Level, { bar: string; text: string; label: string; icon: string }> = {
  ok: { bar: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-300", label: "정상", icon: "●" },
  warn: { bar: "bg-amber-500", text: "text-amber-700 dark:text-amber-300", label: "경고", icon: "▲" },
  over: { bar: "bg-red-500", text: "text-red-600 dark:text-red-300", label: "초과", icon: "■" },
};

export default function BudgetMeter({ spentUsd, limitUsd, level, compact = false }: { spentUsd: number; limitUsd: number; level: Level; compact?: boolean }) {
  const pct = limitUsd > 0 ? Math.min(100, (spentUsd / limitUsd) * 100) : 100;
  const st = STYLE[level];
  return (
    <div className={compact ? "" : "rounded-xl border border-zinc-200 px-3 py-2.5 dark:border-zinc-800"}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-zinc-500">이번 달 예산</span>
        <span className="tabular-nums">
          <span className="font-semibold text-zinc-800 dark:text-zinc-100">${spentUsd.toFixed(2)}</span>
          <span className="text-zinc-400"> / ${limitUsd.toFixed(2)}</span>
          <span className={`ml-1.5 ${st.text}`}>
            <span aria-hidden="true">{st.icon}</span> {st.label}
          </span>
        </span>
      </div>
      <div
        role="meter"
        aria-label="월 예산 사용률"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        aria-valuetext={`${Math.round(pct)}% 사용, ${st.label}`}
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700"
      >
        <div className={`h-full rounded-full ${st.bar}`} style={{ width: `${Math.max(pct, spentUsd > 0 ? 2 : 0)}%` }} />
      </div>
    </div>
  );
}
