"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readSSE } from "@/lib/client/sse";
import type { StepEvent } from "@/lib/orchestrator/engine";
import type { AgentId, AgentPublic, Message } from "@/lib/types";
import Avatar from "./Avatar";
import BudgetMeter from "./BudgetMeter";
import SettingsDialog from "./SettingsDialog";
import Composer from "./Composer";
import MessageItem from "./MessageItem";
import TypingIndicator from "./TypingIndicator";

type RoomSummary = { id: string; title: string; updatedAt: string };
type Notice = { id: string; text: string; tone: "info" | "error"; afterId?: string };
type Budget = { spentUsd: number; limitUsd: number | null; level: "none" | "ok" | "warn" | "over" };
type Draft = { agent: AgentId; text: string; createdAt: string } | null;

const END_TEXT: Record<string, string> = {
  max_turns: "AI 대화 횟수 한도에 도달해 대화를 멈췄어요.",
  max_api_calls: "API 호출 한도에 도달해 대화를 멈췄어요.",
  budget_exceeded: "월 예산 한도로 대화를 멈췄어요. 설정에서 예산을 확인하세요.",
  duplicate: "비슷한 내용이 반복되어 대화를 정리했어요.",
  no_agents: "사용 가능한 AI가 없어요. API 키 설정을 확인하세요.",
};

const STATUS_LABEL: Record<AgentPublic["status"], string> = {
  ready: "연결됨",
  mock: "Mock",
  missing_key: "키 없음",
  unverified: "확인 필요",
  disabled: "꺼짐",
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  if (res.status === 401) {
    window.location.href = "/login";
    throw new Error("로그인이 필요합니다");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `요청 실패 (${res.status})`);
  return data as T;
}

export default function ChatApp() {
  const [agents, setAgents] = useState<AgentPublic[]>([]);
  const [storage, setStorage] = useState<string>("");
  const [budget, setBudget] = useState<Budget | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [draft, setDraft] = useState<Draft>(null);
  const [status, setStatus] = useState<{ agent?: AgentId; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const runRef = useRef<{ runId: string; ctrl: AbortController } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastIdRef = useRef<string | undefined>(undefined);
  /** 방금 만든 빈 방은 불러오기를 건너뜀 (전송 직후 메시지를 덮어쓰지 않도록) */
  const freshRoomRef = useRef<string | null>(null);
  lastIdRef.current = messages[messages.length - 1]?.id;

  const notify = useCallback((text: string, tone: Notice["tone"] = "info") => {
    // 같은 경고가 연달아 쌓이지 않도록
    setNotices((n) => (n.some((x) => x.text === text && x.afterId === lastIdRef.current) ? n : [...n, { id: crypto.randomUUID(), text, tone, afterId: lastIdRef.current }]));
  }, []);

  const loadAgents = useCallback(() => {
    api<{ agents: AgentPublic[]; storage: string; budget: Budget }>("/api/agents")
      .then((d) => {
        setAgents(d.agents);
        setStorage(d.storage);
        setBudget(d.budget);
      })
      .catch((e) => notify((e as Error).message, "error"));
  }, [notify]);

  // ── 초기 로딩
  useEffect(() => {
    loadAgents();
    api<{ rooms: RoomSummary[] }>("/api/rooms")
      .then((d) => {
        setRooms(d.rooms);
        if (d.rooms[0]) setRoomId(d.rooms[0].id);
      })
      .catch((e) => notify((e as Error).message, "error"));
  }, [notify, loadAgents]);

  // ── 방 전환 시 메시지 불러오기
  useEffect(() => {
    stopRun(false);
    setMessages([]);
    setNotices([]);
    if (!roomId || freshRoomRef.current === roomId) return;
    api<{ messages: Message[] }>(`/api/rooms/${roomId}`)
      .then((d) => setMessages(d.messages))
      .catch((e) => notify((e as Error).message, "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // ── 자동 스크롤
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, draft?.text, status, notices]);

  function stopRun(callServer = true) {
    const cur = runRef.current;
    if (!cur) return;
    runRef.current = null;
    cur.ctrl.abort();
    if (callServer) fetch(`/api/runs/${cur.runId}/abort`, { method: "POST" }).catch(() => {});
    setDraft(null);
    setStatus(null);
    setBusy(false);
  }

  async function createRoom() {
    try {
      const { room } = await api<{ room: RoomSummary }>("/api/rooms", { method: "POST", body: "{}" });
      freshRoomRef.current = room.id;
      setRooms((r) => [room, ...r]);
      setRoomId(room.id);
      setSidebarOpen(false);
      return room.id;
    } catch (e) {
      notify((e as Error).message, "error");
      return null;
    }
  }

  async function deleteRoom(id: string) {
    if (!confirm("이 대화방을 삭제할까요? 대화 기록이 모두 지워집니다.")) return;
    try {
      await api(`/api/rooms/${id}`, { method: "DELETE" });
      setRooms((r) => {
        const next = r.filter((x) => x.id !== id);
        if (id === roomId) setRoomId(next[0]?.id ?? null);
        return next;
      });
    } catch (e) {
      notify((e as Error).message, "error");
    }
  }

  async function send(text: string) {
    stopRun(false); // 사용자 개입: 진행 중인 대화는 서버에서도 새 메시지 저장 시 중단됨
    const rid = roomId ?? (await createRoom());
    if (!rid) return;
    let runId: string;
    try {
      const res = await api<{ message: Message; runId: string }>(`/api/rooms/${rid}/messages`, {
        method: "POST",
        body: JSON.stringify({ content: text }),
      });
      setMessages((m) => [...m, res.message]);
      runId = res.runId;
      setRooms((r) => {
        const cur = r.find((x) => x.id === rid);
        const title = cur && cur.title === "새 대화" ? text.slice(0, 30) : cur?.title ?? text.slice(0, 30);
        return [{ id: rid, title, updatedAt: res.message.createdAt }, ...r.filter((x) => x.id !== rid)];
      });
    } catch (e) {
      notify((e as Error).message, "error");
      return;
    }
    await loop(runId);
  }

  /** end 이벤트가 올 때까지 스텝을 반복 요청 */
  async function loop(runId: string) {
    const ctrl = new AbortController();
    runRef.current = { runId, ctrl };
    setBusy(true);
    const isCurrent = () => runRef.current?.runId === runId;
    try {
      let more = true;
      while (more && isCurrent()) {
        more = false;
        const res = await fetch(`/api/runs/${runId}/step`, { method: "POST", signal: ctrl.signal });
        if (res.status === 401) {
          window.location.href = "/login";
          return;
        }
        if (!res.ok) throw new Error(`요청 실패 (${res.status})`);
        for await (const ev of readSSE<StepEvent>(res)) {
          if (!isCurrent()) break;
          switch (ev.event) {
            case "thinking":
              setStatus({ label: "누가 이야기할지 고르는 중…" });
              break;
            case "typing":
              setStatus({ agent: ev.agent, label: `${agents.find((a) => a.id === ev.agent)?.name ?? ev.agent} 생각 중…` });
              setDraft({ agent: ev.agent, text: "", createdAt: new Date().toISOString() });
              break;
            case "delta":
              setStatus(null);
              setDraft((d) => (d ? { ...d, text: d.text + ev.text } : { agent: ev.agent, text: ev.text, createdAt: new Date().toISOString() }));
              break;
            case "message":
              setDraft(null);
              setStatus(null);
              setMessages((m) => [...m, ev.message]);
              break;
            case "pass":
            case "discard":
              setDraft(null);
              setStatus(null);
              break;
            case "warning":
              notify(`⚠ ${ev.message}`);
              break;
            case "error":
              setDraft(null);
              notify(ev.agent ? `${agents.find((a) => a.id === ev.agent)?.name ?? ev.agent}: ${ev.message}` : ev.message, "error");
              break;
            case "next":
              more = true;
              break;
            case "end":
              if (END_TEXT[ev.reason]) notify(END_TEXT[ev.reason]);
              break;
          }
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") notify((e as Error).message, "error");
    } finally {
      loadAgents(); // 예산 사용액 갱신
      if (isCurrent()) {
        runRef.current = null;
        setBusy(false);
        setDraft(null);
        setStatus(null);
      }
    }
  }

  const toggleTheme = () => {
    const dark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("theme", dark ? "dark" : "light");
  };

  const currentRoom = rooms.find((r) => r.id === roomId);
  const draftAgent = draft ? agents.find((a) => a.id === draft.agent) : undefined;

  return (
    <div className="flex h-[100dvh] overflow-hidden">
      {/* 사이드바: 데스크톱 고정, 모바일 드로어 */}
      {sidebarOpen && <div className="fixed inset-0 z-30 bg-black/30 md:hidden" onClick={() => setSidebarOpen(false)} />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-zinc-200 bg-zinc-50 transition-transform dark:border-zinc-800 dark:bg-zinc-950 md:static md:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <h1 className="text-lg font-bold tracking-tight">AI Chat</h1>
          <button onClick={toggleTheme} aria-label="다크모드 전환" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
            </svg>
          </button>
        </div>
        <div className="px-3">
          <button
            onClick={createRoom}
            className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
          >
            + 새 대화
          </button>
        </div>
        <nav className="mt-3 flex-1 overflow-y-auto px-2" aria-label="대화방 목록">
          {rooms.length === 0 && <p className="px-3 py-2 text-sm text-zinc-400">대화방이 없습니다</p>}
          {rooms.map((r) => (
            <div
              key={r.id}
              className={`group flex items-center rounded-lg ${r.id === roomId ? "bg-zinc-200/70 dark:bg-zinc-800" : "hover:bg-zinc-100 dark:hover:bg-zinc-900"}`}
            >
              <button
                onClick={() => {
                  setRoomId(r.id);
                  setSidebarOpen(false);
                }}
                className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm"
              >
                {r.title}
              </button>
              <button
                onClick={() => deleteRoom(r.id)}
                aria-label={`${r.title} 삭제`}
                className="mr-1 rounded p-1.5 text-zinc-400 opacity-100 hover:bg-zinc-300 hover:text-zinc-700 dark:hover:bg-zinc-700 md:opacity-0 md:group-hover:opacity-100"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                </svg>
              </button>
            </div>
          ))}
        </nav>
        <div className="border-t border-zinc-200 px-4 py-3 text-xs dark:border-zinc-800">
          <p className="mb-2 font-medium text-zinc-500">참가자</p>
          <ul className="space-y-1.5">
            {agents.map((a) => (
              <li key={a.id} className="flex items-center gap-2">
                <Avatar agent={a} size={20} />
                <span className="font-medium">{a.name}</span>
                <span
                  className={`ml-auto rounded px-1.5 py-0.5 text-[10px] ${
                    a.status === "ready" || a.status === "mock"
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                      : "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                  }`}
                >
                  {STATUS_LABEL[a.status]}
                </span>
              </li>
            ))}
          </ul>
          {budget && budget.limitUsd !== null && budget.level !== "none" && (
            <div className="mt-3">
              <BudgetMeter spentUsd={budget.spentUsd} limitUsd={budget.limitUsd} level={budget.level} compact />
            </div>
          )}
          <button
            onClick={() => setSettingsOpen(true)}
            className="mt-3 w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            설정 · 사용량
          </button>
          {storage === "memory" && <p className="mt-2 text-[11px] text-amber-600">DB 미연결 — 서버 재시작 시 기록이 사라집니다</p>}
        </div>
      </aside>

      {/* 채팅 영역 */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-zinc-200 px-3 dark:border-zinc-800 sm:px-4">
          <button onClick={() => setSidebarOpen(true)} aria-label="대화방 목록 열기" className="rounded-lg p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 md:hidden">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{currentRoom?.title ?? "새 대화"}</p>
          </div>
          <div className="flex -space-x-2">
            {agents
              .filter((a) => a.status === "ready" || a.status === "mock")
              .map((a) => (
                <div key={a.id} className="rounded-full ring-2 ring-white dark:ring-[#0b0b0f]">
                  <Avatar agent={a} size={26} />
                </div>
              ))}
          </div>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 pb-6 sm:px-4">
          <div className="mx-auto max-w-3xl">
            {messages.length === 0 && !draft && (
              <div className="flex flex-col items-center pt-24 text-center text-zinc-500">
                <div className="mb-4 flex -space-x-2">
                  {agents.map((a) => (
                    <div key={a.id} className="rounded-full ring-4 ring-white dark:ring-[#0b0b0f]">
                      <Avatar agent={a} size={44} />
                    </div>
                  ))}
                </div>
                <p className="font-medium text-zinc-700 dark:text-zinc-300">ChatGPT · Claude · Muse 와 단체 대화</p>
                <p className="mt-1 text-sm">할 말이 있는 AI만 대답해요. @이름으로 특정 AI를 부를 수 있어요.</p>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={m.id}>
                <MessageItem message={m} agents={agents} grouped={i > 0 && messages[i - 1].author === m.author} />
                {notices
                  .filter((n) => n.afterId === m.id)
                  .map((n) => (
                    <NoticeLine key={n.id} notice={n} />
                  ))}
              </div>
            ))}
            {notices
              .filter((n) => !n.afterId || !messages.some((m) => m.id === n.afterId))
              .map((n) => (
                <NoticeLine key={n.id} notice={n} />
              ))}
            {draft && draft.text && (
              <MessageItem
                message={{ author: draft.agent, content: draft.text, createdAt: draft.createdAt, status: "complete" }}
                agents={agents}
                streaming
              />
            )}
            {status && (!draft || !draft.text) && (
              <TypingIndicator agent={status.agent ? agents.find((a) => a.id === status.agent) : draftAgent} label={status.label} />
            )}
          </div>
        </div>

        <Composer agents={agents} busy={busy} onSend={send} onStop={() => stopRun(true)} />
      </main>
      {settingsOpen && <SettingsDialog agents={agents} onClose={() => setSettingsOpen(false)} onChanged={loadAgents} />}
    </div>
  );
}

function NoticeLine({ notice }: { notice: Notice }) {
  return (
    <p
      role={notice.tone === "error" ? "alert" : undefined}
      className={`msg-in mx-auto mt-4 w-fit max-w-full rounded-full px-3 py-1 text-center text-xs ${
        notice.tone === "error" ? "bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-300" : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800/60 dark:text-zinc-400"
      }`}
    >
      {notice.text}
    </p>
  );
}
