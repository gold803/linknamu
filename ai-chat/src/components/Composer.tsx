"use client";

import { useRef, useState } from "react";
import type { AgentPublic } from "@/lib/types";
import Avatar from "./Avatar";

const MAX = 4000;

export default function Composer({
  agents,
  busy,
  disabled,
  onSend,
  onStop,
}: {
  agents: AgentPublic[];
  busy: boolean;
  disabled?: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}) {
  const [text, setText] = useState("");
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);

  const suggestions =
    mentionQuery === null ? [] : agents.filter((a) => a.name.toLowerCase().startsWith(mentionQuery.toLowerCase()));

  const updateMention = (value: string, caret: number) => {
    const m = /(^|\s)@([A-Za-z]*)$/.exec(value.slice(0, caret));
    setMentionQuery(m ? m[2] : null);
    setActiveIdx(0);
  };

  const insertMention = (a: AgentPublic) => {
    const el = ref.current;
    if (!el) return;
    const caret = el.selectionStart;
    const before = text.slice(0, caret).replace(/@([A-Za-z]*)$/, `@${a.name} `);
    const next = before + text.slice(caret);
    setText(next);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(before.length, before.length);
    });
  };

  const submit = () => {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t);
    setText("");
    setMentionQuery(null);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestions.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        insertMention(suggestions[activeIdx]);
        return;
      }
      if (e.key === "Escape") {
        setMentionQuery(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="relative border-t border-zinc-200 bg-white/90 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur dark:border-zinc-800 dark:bg-[#0b0b0f]/90 sm:px-4">
      {suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute bottom-full left-3 mb-2 w-56 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
        >
          {suggestions.map((a, i) => (
            <li key={a.id} role="option" aria-selected={i === activeIdx}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertMention(a);
                }}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${i === activeIdx ? "bg-zinc-100 dark:bg-zinc-800" : ""}`}
              >
                <Avatar agent={a} size={22} />
                <span className="font-medium">{a.name}</span>
                {a.status !== "ready" && a.status !== "mock" && <span className="ml-auto text-[11px] text-zinc-400">사용 불가</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mx-auto flex max-w-3xl items-end gap-2">
        <textarea
          ref={ref}
          value={text}
          maxLength={MAX}
          rows={1}
          disabled={disabled}
          onChange={(e) => {
            setText(e.target.value);
            updateMention(e.target.value, e.target.selectionStart);
            e.target.style.height = "auto";
            e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
          }}
          onKeyDown={onKeyDown}
          placeholder="메시지 입력 · @로 AI 멘션"
          aria-label="메시지 입력"
          className="max-h-40 min-h-[44px] flex-1 resize-none rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-2.5 text-[15px] outline-none placeholder:text-zinc-400 focus:border-indigo-400 focus:bg-white disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:focus:bg-zinc-900"
        />
        {busy && (
          <button
            type="button"
            onClick={onStop}
            aria-label="응답 중단"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-zinc-700 hover:bg-zinc-300 dark:bg-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-600"
          >
            <span className="h-3.5 w-3.5 rounded-sm bg-current" />
          </button>
        )}
        <button
          type="button"
          onClick={submit}
          disabled={!text.trim() || disabled}
          aria-label="전송"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white transition hover:bg-indigo-500 disabled:opacity-40"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
        </button>
      </div>
    </div>
  );
}
