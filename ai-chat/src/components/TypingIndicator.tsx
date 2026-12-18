import type { AgentPublic } from "@/lib/types";
import Avatar from "./Avatar";

export default function TypingIndicator({ agent, label }: { agent?: AgentPublic; label: string }) {
  return (
    <div className="msg-in mt-4 flex items-center gap-2.5" role="status" aria-live="polite">
      <div className="w-9 shrink-0">{agent && <Avatar agent={agent} />}</div>
      <div className="flex items-center gap-2 rounded-2xl bg-zinc-100 px-3.5 py-2.5 dark:bg-zinc-800/80">
        <span className="flex gap-1">
          <span className="typing-dot h-1.5 w-1.5 rounded-full bg-zinc-400" />
          <span className="typing-dot h-1.5 w-1.5 rounded-full bg-zinc-400" />
          <span className="typing-dot h-1.5 w-1.5 rounded-full bg-zinc-400" />
        </span>
        <span className="text-[13px] text-zinc-500">{label}</span>
      </div>
    </div>
  );
}
