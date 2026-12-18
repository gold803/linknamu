import type { Message, PriceEntry, Room, Run, Settings, UsageRecord } from "../types";

/** 저장소 추상화 — MongoDB 구현과 메모리 구현(개발·테스트용) */
export interface Store {
  listRooms(): Promise<Room[]>;
  getRoom(id: string): Promise<Room | null>;
  createRoom(title: string): Promise<Room>;
  updateRoom(id: string, patch: Partial<Omit<Room, "id">>): Promise<void>;
  /** 방과 그 방의 메시지·런을 함께 삭제 */
  deleteRoom(id: string): Promise<boolean>;

  listMessages(roomId: string, opts?: { after?: string }): Promise<Message[]>;
  addMessage(m: Omit<Message, "id">): Promise<Message>;

  createRun(r: Omit<Run, "id">): Promise<Run>;
  getRun(id: string): Promise<Run | null>;
  /** 진행 중인 런을 모두 중단 (새 사용자 메시지가 들어온 경우) */
  abortRunsInRoom(roomId: string): Promise<void>;
  /** stepping=false 인 running 런을 원자적으로 잠금. 실패 시 null */
  lockRun(id: string): Promise<Run | null>;
  /** 런 갱신 + 잠금 해제 */
  saveRun(id: string, patch: Partial<Omit<Run, "id">>): Promise<void>;

  addUsage(u: Omit<UsageRecord, "id">): Promise<void>;
  getSettings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<Settings>;

  /** [from, to) 기간의 사용 기록 (ISO 문자열) */
  listUsage(from: string, to: string): Promise<UsageRecord[]>;
  listRuns(from: string, to: string): Promise<Run[]>;

  listPrices(): Promise<PriceEntry[]>;
  upsertPrice(p: PriceEntry): Promise<void>;
}
