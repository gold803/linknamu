import { MemoryStore } from "./memory";
import { MongoStore } from "./mongo";
import type { Store } from "./types";

const g = globalThis as unknown as { _aiChatStore?: Store };

/** MONGODB_URI가 있으면 MongoDB, 없으면 개발용 메모리 저장소 */
export function getStore(): Store {
  if (!g._aiChatStore) {
    const uri = process.env.MONGODB_URI;
    if (uri) {
      g._aiChatStore = new MongoStore(uri, process.env.MONGODB_DB || "ai_chat");
    } else {
      console.warn("[ai-chat] MONGODB_URI 미설정 — 메모리 저장소 사용 (재시작 시 기록 삭제)");
      g._aiChatStore = new MemoryStore();
    }
  }
  return g._aiChatStore;
}

export const storageMode = () => (process.env.MONGODB_URI ? "mongodb" : "memory");
