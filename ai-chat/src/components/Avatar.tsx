import type { AgentPublic } from "@/lib/types";

export default function Avatar({ agent, size = 36 }: { agent: Pick<AgentPublic, "initial" | "color" | "name">; size?: number }) {
  return (
    <div
      aria-hidden="true"
      className="flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: agent.color, fontSize: size * 0.42 }}
      title={agent.name}
    >
      {agent.initial}
    </div>
  );
}
