// The room API shared by every way of talking to a hub:
//  - HubClient implements it over HTTP (local MCP server, sync agent, CLI, hooks)
//  - the hub implements it in-process for its remote MCP endpoint.
// This module must not import the hub's storage (node:sqlite): clients load it too.
import { createHash } from "node:crypto";
import type { FileMeta, FileRecord, HubEvent } from "./hub/store.js";

export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_MESSAGE_CHARS = 20_000;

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
}

export interface UpdatesResult {
  events: HubEvent[];
  cursor: number;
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
