import { ObjectId } from "mongodb";
import type { Message, PriceEntry, Room, Run, Settings, UsageRecord } from "../types";
import { DEFAULT_SETTINGS } from "../types";
import type { Store } from "./types";

const now = () => new Date().toISOString();
const newId = () => new ObjectId().toHexString();
const clone = <T>(v: T): T => structuredClone(v);

/** 프로세스 메모리 저장소 — MONGODB_URI가 없을 때(개발) 및 테스트에서 사용 */
export class MemoryStore implements Store {
  rooms = new Map<string, Room>();
  messages: Message[] = [];
  runs = new Map<string, Run>();
  usage: UsageRecord[] = [];
  settings: Settings = { ...DEFAULT_SETTINGS };
  prices: PriceEntry[] = [];

  async listRooms() {
    return [...this.rooms.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(clone);
  }
  async getRoom(id: string) {
    const r = this.rooms.get(id);
    return r ? clone(r) : null;
  }
  async createRoom(title: string) {
    const t = now();
    const room: Room = { id: newId(), title, createdAt: t, updatedAt: t, memory: [] };
    this.rooms.set(room.id, room);
    return clone(room);
  }
  async updateRoom(id: string, patch: Partial<Omit<Room, "id">>) {
    const r = this.rooms.get(id);
    if (r) Object.assign(r, patch);
  }
  async deleteRoom(id: string) {
    const existed = this.rooms.delete(id);
    this.messages = this.messages.filter((m) => m.roomId !== id);
    for (const [rid, run] of this.runs) if (run.roomId === id) this.runs.delete(rid);
    return existed;
  }
  async listMessages(roomId: string, opts?: { after?: string }) {
    return this.messages
      .filter((m) => m.roomId === roomId && (!opts?.after || m.createdAt > opts.after))
      .map(clone);
  }
  async addMessage(m: Omit<Message, "id">) {
    // createdAt 이 같은 ms 로 겹치지 않도록 단조 증가 보장
    const last = this.messages[this.messages.length - 1];
    let createdAt = m.createdAt;
    if (last && createdAt <= last.createdAt) createdAt = new Date(Date.parse(last.createdAt) + 1).toISOString();
    const msg: Message = { ...clone(m), createdAt, id: newId() };
    this.messages.push(msg);
    return clone(msg);
  }
  async createRun(r: Omit<Run, "id">) {
    const run: Run = { ...clone(r), id: newId() };
    this.runs.set(run.id, run);
    return clone(run);
  }
  async getRun(id: string) {
    const r = this.runs.get(id);
    return r ? clone(r) : null;
  }
  async abortRunsInRoom(roomId: string) {
    for (const r of this.runs.values())
      if (r.roomId === roomId && r.status === "running") Object.assign(r, { status: "aborted", endReason: "superseded" });
  }
  async lockRun(id: string) {
    const r = this.runs.get(id);
    if (!r || r.status !== "running" || r.stepping) return null;
    r.stepping = true;
    return clone(r);
  }
  async saveRun(id: string, patch: Partial<Omit<Run, "id">>) {
    const r = this.runs.get(id);
    if (r) Object.assign(r, clone(patch), { stepping: false });
  }
  async addUsage(u: Omit<UsageRecord, "id">) {
    this.usage.push({ ...u, id: newId() });
  }
  async getSettings() {
    return { ...this.settings };
  }
  async saveSettings(patch: Partial<Settings>) {
    this.settings = { ...this.settings, ...clone(patch) };
    return { ...this.settings };
  }
  async listUsage(from: string, to: string) {
    return this.usage.filter((u) => u.createdAt >= from && u.createdAt < to).map(clone);
  }
  async listRuns(from: string, to: string) {
    return [...this.runs.values()].filter((r) => r.createdAt >= from && r.createdAt < to).map(clone);
  }
  async listPrices() {
    return this.prices.map(clone);
  }
  async upsertPrice(p: PriceEntry) {
    const i = this.prices.findIndex((x) => x.provider === p.provider && x.model === p.model);
    if (i >= 0) this.prices[i] = clone(p);
    else this.prices.push(clone(p));
  }
}
