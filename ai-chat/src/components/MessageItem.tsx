import type { AgentPublic, Message } from "@/lib/types";
import Avatar from "./Avatar";

const timeFmt = new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit" });

/** @멘션을 강조 표시 */
function renderContent(text: string, agents: AgentPublic[]) {
  const names = agents.map((a) => a.name).join("|");
  if (!names) return text;
  const parts = text.split(new RegExp(`(@(?:${names}))(?![A-Za-z0-9_])`, "gi"));
  return parts.map((p, i) =>
    i % 2 === 1 ? (
      <span key={i} className="font-semibold text-indigo-600 dark:text-indigo-300">
        {p}
      </span>
    ) : (
      p
    ),
  );
}

export default function MessageItem({
  message,
  agents,
  streaming = false,
  grouped = false,
}: {
  message: Pick<Message, "author" | "content" | "createdAt" | "status">;
  agents: AgentPublic[];
  streaming?: boolean;
  grouped?: boolean;
}) {
  const time = timeFmt.format(new Date(message.createdAt));

  if (message.author === "user") {
    return (
      <div className={`msg-in flex justify-end ${grouped ? "mt-1" : "mt-4"}`}>
        <div className="flex max-w-[85%] items-end gap-2 sm:max-w-[70%]">
          <time className="shrink-0 pb-0.5 text-[11px] text-zinc-400">{time}</time>
          <div className="whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-indigo-600 px-3.5 py-2 text-[15px] leading-relaxed text-white">
            {renderContent(message.content, agents)}
          </div>
        </div>
      </div>
    );
  }

  const agent = agents.find((a) => a.id === message.author) ?? { name: message.author, color: "#71717a", initial: "?" };
  return (
    <div className={`msg-in flex gap-2.5 ${grouped ? "mt-1" : "mt-4"}`}>
      <div className="w-9 shrink-0">{!grouped && <Avatar agent={agent} />}</div>
      <div className="min-w-0 max-w-[85%] sm:max-w-[70%]">
        {!grouped && (
          <div className="mb-1 text-[13px] font-semibold" style={{ color: agent.color }}>
            {agent.name}
          </div>
        )}
        <div className="flex items-end gap-2">
          <div className="whitespace-pre-wrap break-words rounded-2xl rounded-tl-md bg-zinc-100 px-3.5 py-2 text-[15px] leading-relaxed dark:bg-zinc-800/80">
            {renderContent(message.content, agents)}
            {streaming && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-zinc-400" />}
            {message.status === "aborted" && <span className="ml-1 text-xs text-zinc-400">(중단됨)</span>}
          </div>
          {!streaming && <time className="shrink-0 pb-0.5 text-[11px] text-zinc-400">{time}</time>}
        </div>
      </div>
    </div>
  );
}
