import { MongoClient, ObjectId, type Db, type Document, type WithId } from "mongodb";
import type { Message, PriceEntry, Room, Run, Settings, UsageRecord } from "../types";
import { DEFAULT_SETTINGS } from "../types";
import type { Store } from "./types";

const now = () => new Date().toISOString();

function toEntity<T extends { id: string }>(doc: WithId<Document> | null): T | null {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return { ...(rest as object), id: _id.toHexString() } as T;
}
const oid = (id: string) => (ObjectId.isValid(id) ? new ObjectId(id) : null);

// 개발 모드 HMR 시 연결이 계속 늘어나지 않도록 전역 캐시
const g = globalThis as unknown as { _aiChatMongo?: Promise<MongoClient> };

export class MongoStore implements Store {
  private dbPromise: Promise<Db>;
  private indexed = false;

  constructor(uri: string, dbName: string) {
    g._aiChatMongo ??= new MongoClient(uri).connect();
    this.dbPromise = g._aiChatMongo.then((c) => c.db(dbName));
  }

  private async db() {
    const db = await this.dbPromise;
    if (!this.indexed) {
      this.indexed = true;
      await Promise.all([
        db.collection("messages").createIndex({ roomId: 1, createdAt: 1 }),
        db.collection("runs").createIndex({ roomId: 1, status: 1 }),
        db.collection("runs").createIndex({ createdAt: 1 }),
        db.collection("usage").createIndex({ createdAt: 1, provider: 1 }),
      ]).catch((e) => console.error("인덱스 생성 실패:", (e as Error).message));
    }
    return db;
  }

  async listRooms() {
    const docs = await (await this.db()).collection("rooms").find().sort({ updatedAt: -1 }).limit(200).toArray();
    return docs.map((d) => toEntity<Room>(d)!);
  }
  async getRoom(id: string) {
    const _id = oid(id);
    if (!_id) return null;
    return toEntity<Room>(await (await this.db()).collection("rooms").findOne({ _id }));
  }
  async createRoom(title: string) {
    const t = now();
    const doc = { title, createdAt: t, updatedAt: t, memory: [] };
    const res = await (await this.db()).collection("rooms").insertOne(doc);
    return { ...doc, id: res.insertedId.toHexString() } as Room;
  }
  async updateRoom(id: string, patch: Partial<Omit<Room, "id">>) {
    const _id = oid(id);
    if (_id) await (await this.db()).collection("rooms").updateOne({ _id }, { $set: patch });
  }
  async deleteRoom(id: string) {
    const _id = oid(id);
    if (!_id) return false;
    const db = await this.db();
    const res = await db.collection("rooms").deleteOne({ _id });
    await Promise.all([db.collection("messages").deleteMany({ roomId: id }), db.collection("runs").deleteMany({ roomId: id })]);
    return res.deletedCount > 0;
  }
  async listMessages(roomId: string, opts?: { after?: string }) {
    const q: Document = { roomId };
    if (opts?.after) q.createdAt = { $gt: opts.after };
    const docs = await (await this.db()).collection("messages").find(q).sort({ createdAt: 1 }).toArray();
    return docs.map((d) => toEntity<Message>(d)!);
  }
  async addMessage(m: Omit<Message, "id">) {
    const res = await (await this.db()).collection("messages").insertOne({ ...m });
    return { ...m, id: res.insertedId.toHexString() };
  }
  async createRun(r: Omit<Run, "id">) {
    const res = await (await this.db()).collection("runs").insertOne({ ...r });
    return { ...r, id: res.insertedId.toHexString() };
  }
  async getRun(id: string) {
    const _id = oid(id);
    if (!_id) return null;
    return toEntity<Run>(await (await this.db()).collection("runs").findOne({ _id }));
  }
  async abortRunsInRoom(roomId: string) {
    await (await this.db())
      .collection("runs")
      .updateMany({ roomId, status: "running" }, { $set: { status: "aborted", endReason: "superseded" } });
  }
  async lockRun(id: string) {
    const _id = oid(id);
    if (!_id) return null;
    const doc = await (await this.db())
      .collection("runs")
      .findOneAndUpdate({ _id, status: "running", stepping: false }, { $set: { stepping: true } }, { returnDocument: "after" });
    return toEntity<Run>(doc);
  }
  async saveRun(id: string, patch: Partial<Omit<Run, "id">>) {
    const _id = oid(id);
    if (_id) await (await this.db()).collection("runs").updateOne({ _id }, { $set: { ...patch, stepping: false } });
  }
  async addUsage(u: Omit<UsageRecord, "id">) {
    await (await this.db()).collection("usage").insertOne({ ...u });
  }
  async getSettings(): Promise<Settings> {
    const doc = await (await this.db()).collection<{ _id: string } & Partial<Settings>>("settings").findOne({ _id: "global" });
    const { _id, ...rest } = doc ?? { _id: "" };
    void _id;
    return { ...DEFAULT_SETTINGS, ...rest };
  }
  async saveSettings(patch: Partial<Settings>) {
    await (await this.db())
      .collection<{ _id: string }>("settings")
      .updateOne({ _id: "global" }, { $set: patch }, { upsert: true });
    return this.getSettings();
  }
  async listUsage(from: string, to: string) {
    const docs = await (await this.db()).collection("usage").find({ createdAt: { $gte: from, $lt: to } }).toArray();
    return docs.map((d) => toEntity<UsageRecord>(d)!);
  }
  async listRuns(from: string, to: string) {
    const docs = await (await this.db()).collection("runs").find({ createdAt: { $gte: from, $lt: to } }).toArray();
    return docs.map((d) => toEntity<Run>(d)!);
  }
  async listPrices() {
    const docs = await (await this.db()).collection<{ _id: string } & PriceEntry>("pricing").find().toArray();
    return docs.map(({ _id, ...p }) => (void _id, p as PriceEntry));
  }
  async upsertPrice(p: PriceEntry) {
    await (await this.db())
      .collection<{ _id: string }>("pricing")
      .updateOne({ _id: `${p.provider}:${p.model}` }, { $set: p }, { upsert: true });
  }
}
