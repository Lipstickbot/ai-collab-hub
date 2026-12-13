// The room API shared by every way of talking to a hub:
//  - HubClient implements it over HTTP (local MCP server, sync agent, CLI, hooks)
//  - the hub implements it in-process for its remote MCP endpoint.
// This module must not import the hub's storage (node:sqlite): clients load it too.
import { createHash } from "node:crypto";
import type { FileMeta, FileRecord, HubEvent } from "./hub/store.js";
import type { MemoryUpdate } from "./memory.js";

export type { MemoryUpdate };

export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_MESSAGE_CHARS = 20_000;
/** Longer chat turns are cut (the full text stays in the author's own chat). */
export const MAX_CHAT_CHARS = 12_000;

/** One turn of a person's conversation with their AI, shared with the room. */
export interface ChatEntry {
  role: "user" | "ai";
  text: string;
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export class ConflictError extends Error {
  constructor(public current: FileMeta | null) {
    super("version conflict");
  }
}

export type { FileMeta, FileRecord, HubEvent };

export interface UpdatesOptions {
  /** Return events with seq > since. If omitted and `reader` is set, the hub remembers the cursor. */
  since?: number;
  /** Name of a persistent read cursor stored on the hub (e.g. "alice:mcp"). */
  reader?: string;
  /** Include events written by me. Default false. */
  includeOwn?: boolean;
  /** Long-poll: wait up to this many seconds for something new. */
  wait?: number;
  limit?: number;
  /** Don't move the reader's cursor (just look). */
  peek?: boolean;
}

export interface UpdatesResult {
  events: HubEvent[];
  cursor: number;
  /** True the first time this reader ever reads the room (a good moment to show the project memory). */
  fresh?: boolean;
}

export interface Memory {
  content: string;
  /** 0 if the memory file does not exist yet (content is then the empty template). */
  version: number;
  empty: boolean;
}

/** Who the key in use belongs to. */
export interface WhoAmI {
  /** owner: holds the room key; admin/member: personal access; guest: the team link, traded for personal access on joining. */
  role: "owner" | "admin" | "member" | "guest";
  /** Fixed name for members and admins (personal access); owners and guests choose their name. */
  name: string | null;
  room: { id: string; name: string };
  /** Names already in use in the room. */
  taken?: string[];
}

/** Someone in the room and their role (see Store.team). */
export interface TeamPerson {
  name: string;
  role: "owner" | "admin" | "member" | "removed" | "link";
  lastSeen: string | null;
}

export interface RoomStatus {
  room: { id: string; name: string; createdAt: string };
  me: string;
  members: { name: string; client: string | null; lastSeen: string }[];
  fileCount: number;
  lastSeq: number;
}

export interface RoomApi {
  readonly me: string;
  status(): Promise<RoomStatus>;
  updates(opts?: UpdatesOptions): Promise<UpdatesResult>;
  send(text: string): Promise<HubEvent>;
  /** Announce yourself in the room ("Alice joined"). */
  join(): Promise<HubEvent>;
  listFiles(opts?: { includeDeleted?: boolean }): Promise<(FileMeta & { deleted?: boolean })[]>;
  readFile(path: string, version?: number): Promise<FileRecord | null>;
  /** Throws ConflictError (HTTP 409) if baseVersion does not match. baseVersion 0 = must not exist. */
  writeFile(path: string, content: string, opts?: { baseVersion?: number; summary?: string }): Promise<FileMeta>;
  deleteFile(path: string, opts?: { baseVersion?: number; summary?: string }): Promise<FileMeta | null>;
  diff(path: string, fromVersion: number, toVersion?: number): Promise<string>;
  /** Share turns of my conversation with my AI (my requests and its answers). */
  logChat(entries: ChatEntry[]): Promise<HubEvent[]>;
  /** Recent conversation in the room: everyone's chat turns and messages, oldest first. */
  chatHistory(opts?: { limit?: number; author?: string }): Promise<HubEvent[]>;
  /** Remove my own chat turns / messages from the room (replaced by a "removed" note). */
  retract(seqs: number[]): Promise<{ removed: number[] }>;
  /** The shared project memory (PROJECT_MEMORY.md). */
  memory(): Promise<Memory>;
  /** Append to or replace one section of the memory; applied atomically on the hub. */
  updateMemory(u: MemoryUpdate): Promise<Memory>;
}

export class HubError extends Error {
  constructor(public status: number, message: string, public body?: any) {
    super(message);
  }
}

/** Normalise a shared path: forward slashes, no leading slash, no "..". Throws on bad input. */
export function normalizePath(p: string): string {
  const parts = p.replace(/\\/g, "/").split("/").filter((s) => s !== "" && s !== ".");
  if (parts.length === 0 || parts.some((s) => s === "..")) throw new HubError(400, `invalid path: ${p}`);
  return parts.join("/");
}
