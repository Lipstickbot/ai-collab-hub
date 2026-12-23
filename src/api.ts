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

// ---- the room's task board (the orchestrator model) ----
// A coordinator's AI splits the goal into tasks and assigns them; each person's AI takes its task, works on it and
// marks it finished; finished tasks wait for the coordinator's review. Files listed on a task that someone is working
// on are flagged to everyone else's AI, so two people don't change the same thing at once.

export type TaskStatus = "todo" | "doing" | "review" | "blocked" | "done" | "cancelled";

export interface Task {
  id: number;
  title: string;
  details: string;
  status: TaskStatus;
  assignee: string | null;
  createdBy: string;
  /** Files (or folders) the task changes: others are told to leave them alone while it is in progress. */
  files: string[];
  /** Tasks that must be done first. */
  after: number[];
  /** Latest note: what was done, why it's blocked, review feedback. */
  note: string;
  /** How many times it was sent back for fixes. */
  reopens: number;
  createdAt: string;
  updatedAt: string;
}

export interface NewTask {
  title: string;
  details?: string;
  assignee?: string | null;
  files?: string[];
  /** Earlier tasks this one waits for: ids, or 1-based positions in the same plan as negative numbers (-1 = first). */
  after?: number[];
  /** The assignee was chosen on purpose: the optimizer doesn't give it to someone else while they're around. */
  keep?: boolean;
}

/** take: assign to me and start; done: finished (goes to review if someone else coordinates); approve: coordinator accepts. */
export type TaskAction = "take" | "done" | "approve" | "reopen" | "block" | "assign" | "drop" | "note" | "cancel";

export interface TaskChange {
  action: TaskAction;
  note?: string;
  /** For assign. */
  assignee?: string | null;
}

export interface TaskBoard {
  coordinator: string | null;
  /** The room's autopilot: when a task is accepted, its person gets the next free task and a message, and people whose tasks were waiting for it are told they can start. */
  autopilot: boolean;
  tasks: Task[];
  /** The optimizer hands out the tasks by itself (default). */
  auto?: boolean;
  /** For the coordinator while it doesn't: the optimizer found a better hand-out (tasks to move, steps left now and after; null: never done). */
  speedup?: { moves: number; now: number | null; after: number | null };
}

/** Something that slows the team down (see src/optimize.ts). */
export interface OptimizeFinding {
  kind: "loop" | "blocked" | "review" | "stalled" | "away" | "same_files" | "idle" | "nobody";
  tasks: number[];
  /** The person (or people) it's about. */
  who?: string;
  /** How long it has been so. */
  hours?: number;
  /** How many open tasks wait for it. */
  unlocks?: number;
}

export interface OptimizeMove {
  task: number;
  title: string;
  from: string | null;
  to: string;
  /** free: nobody had it; away: its person is away; faster: its person has other work, so the project is done sooner. */
  why: "free" | "away" | "faster";
}

/** What the optimizer found: steps left (one step = everyone does one task; null: some tasks would never get done). */
export interface Optimization {
  open: number;
  now: number | null;
  after: number | null;
  /** The steps at which the tasks get done, added up, now and after: less means tasks are done earlier. */
  finish: [number, number];
  findings: OptimizeFinding[];
  /** The better hand-out. */
  moves: OptimizeMove[];
  /** Tasks to do (or review) first, with how many others wait for each. */
  first: { task: number; unlocks: number }[];
  /** The optimizer works by itself in this room. */
  auto?: boolean;
  /** Moves carried out now (with `apply`). */
  applied: OptimizeMove[];
}

/** What one person contributed to the room. */
export interface Contribution {
  name: string;
  /** Tasks they finished that were accepted. */
  tasksDone: number;
  /** Of those, accepted the first time (never sent back). */
  firstTime: number;
  /** Times their tasks were sent back for fixes. */
  sentBack: number;
  inProgress: number;
  inReview: number;
  blocked: number;
  /** Changes they saved to shared files, and how many different files. */
  fileEdits: number;
  filesTouched: number;
  /** Requests to their AI shared with the room, and messages to the team. */
  chatTurns: number;
  messages: number;
  lastActive: string | null;
}

/** Of a text (its UTF-8 bytes) or of a binary file's bytes. */
export const sha256 = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");

/** A picture, font, PDF...: shared as is, byte for byte (its content travels as base64). Text that isn't UTF-8 too. */
export function isBinary(buf: Uint8Array): boolean {
  if (buf.subarray(0, 8000).includes(0)) return true;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return false;
  } catch {
    return true;
  }
}

export interface BatchWrite {
  path: string;
  content: string;
  baseVersion?: number;
  binary?: boolean;
  summary?: string;
}
/** ok: saved; conflict: someone saved first (current = theirs); error: refused (status as HTTP: 413, 422...). */
export type BatchWriteResult =
  | { path: string; ok: FileMeta }
  | { path: string; conflict: FileMeta | null }
  | { path: string; error: string; status: number };

/** One request carries at most this much file content (the hub reads requests up to 2 MB). */
export const BATCH_BYTES = 1_500_000;

/** One file in a proposal: its new content (null: delete it), and the room's version it was changed from (0: new). */
export interface ProposalFile {
  path: string;
  content: string | null;
  binary?: boolean;
  baseVersion: number;
}

/**
 * Changes sent for review ("send mode"): they reach the room's files only when a teammate applies them. Everyone is
 * told when one is sent, applied, rejected or withdrawn.
 */
export interface Proposal {
  id: number;
  author: string;
  title: string;
  status: "open" | "applied" | "rejected" | "withdrawn";
  files: { path: string; deleted: boolean; binary: boolean; baseVersion: number; size: number }[];
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  /** Why it was rejected, or what kept it from applying. */
  note: string;
}

/** A proposal with what each file would change, against the room's files as they are now. */
export interface ProposalDetail extends Proposal {
  changes: { path: string; diff: string }[];
}

export const MAX_PROPOSAL_BYTES = 8 * 1024 * 1024;
export const BATCH_FILES = 200;

/** One saved version of a file (see RoomApi.history). */
export interface FileVersion {
  version: number;
  author: string;
  ts: string;
  /** This version is the file being deleted. */
  deleted: boolean;
  size: number;
  binary?: boolean;
  /** The change as the team's news showed it, e.g. "+3 -1" or 'memory: added to "Decisions"'. */
  summary: string | null;
}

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
  /** People whose computer is connected right now (seen in the last two minutes), with the AI tools they use. */
  online?: { name: string; clients: string[]; lastSeen: string }[];
  fileCount: number;
  lastSeq: number;
}

/** What putting the whole project back to an earlier time changes (see RoomApi.rollback). */
export interface RollbackChange {
  path: string;
  change: "earlier version" | "brought back" | "removed";
}
export interface Rollback {
  to: string;
  changes: RollbackChange[];
  applied: boolean;
}

export interface RoomApi {
  readonly me: string;
  status(): Promise<RoomStatus>;
  updates(opts?: UpdatesOptions): Promise<UpdatesResult>;
  send(text: string): Promise<HubEvent>;
  /** Announce yourself in the room ("Alice joined"). */
  join(): Promise<HubEvent>;
  /** `binary`: also pictures and other binary files (marked `binary`; clients before 0.17 can't handle them). */
  listFiles(opts?: { includeDeleted?: boolean; binary?: boolean }): Promise<(FileMeta & { deleted?: boolean })[]>;
  /** A binary file's content is base64 (and the record says `binary: true`). */
  readFile(path: string, version?: number): Promise<FileRecord | null>;
  /**
   * Throws ConflictError (HTTP 409) if baseVersion does not match. baseVersion 0 = must not exist.
   * `binary`: content is base64 of the file's bytes.
   */
  writeFile(path: string, content: string, opts?: { baseVersion?: number; summary?: string; binary?: boolean }): Promise<FileMeta>;
  deleteFile(path: string, opts?: { baseVersion?: number; summary?: string }): Promise<FileMeta | null>;
  /**
   * Many files in one go (a first sync of a whole project): binary ones too. A file left out to keep the answer small
   * comes back as { path, later: true }: read it on its own. Optional: hubs before 0.19 don't have it.
   */
  readFiles?(paths: string[]): Promise<(FileRecord | { path: string; later: true } | { path: string; missing: true })[]>;
  /** Many writes in one go, each with its own outcome (as writeFile would have ended). Optional like readFiles. */
  writeFiles?(files: BatchWrite[]): Promise<BatchWriteResult[]>;
  /** Send changes for review instead of writing them (see Proposal). Optional: hubs before 0.24 have no proposals. */
  propose?(title: string, files: ProposalFile[]): Promise<Proposal>;
  /** Open proposals (all: the decided ones too, newest first). */
  proposals?(opts?: { all?: boolean }): Promise<Proposal[]>;
  proposal?(id: number): Promise<ProposalDetail>;
  /** apply: write its files into the room (merged with changes made since, when they don't clash); reject; withdraw (its author). */
  decideProposal?(id: number, action: "apply" | "reject" | "withdraw", note?: string): Promise<Proposal>;
  diff(path: string, fromVersion: number, toVersion?: number): Promise<string>;
  /** A file's saved versions, newest first: who, when, what (the change's summary). */
  history(path: string, limit?: number): Promise<FileVersion[]>;
  /** Bring a file back as it was in an older version (saved as a new version; nothing is lost). */
  restore(path: string, version: number): Promise<FileMeta>;
  /** The whole project as it was at a time (ISO date): what would change, or (`apply`; owner, admins) done. Hubs since 0.28. */
  rollback?(to: string, opts?: { apply?: boolean }): Promise<Rollback>;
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
  /** The task board: every task (cancelled ones too) and who coordinates. */
  tasks(): Promise<TaskBoard>;
  /** Add tasks (a plan). `coordinate`: I become the room's coordinator (default true). `replace`: cancel open unstarted tasks first. */
  plan(tasks: NewTask[], opts?: { coordinate?: boolean; replace?: boolean }): Promise<Task[]>;
  /** Move a task along (take it, finish it, approve it...). Throws ConflictError if someone else is working on it. */
  updateTask(id: number, change: TaskChange): Promise<Task>;
  /** Turn the room's autopilot on or off (the coordinator, or anyone while nobody coordinates). */
  setAutopilot(on: boolean): Promise<TaskBoard>;
  /**
   * Find what slows the team down and a better hand-out of the tasks. `apply`: carry it out (the coordinator, a room
   * manager, or anyone while nobody coordinates); `tasks`: only the moves of these tasks; `auto`: whether the room
   * does it by itself all the time (on unless turned off). (`manager` is set by the hub itself.)
   */
  optimize?(opts?: { apply?: boolean; tasks?: number[]; auto?: boolean; manager?: boolean }): Promise<Optimization>;
  /** Who did how much: tasks, file changes, conversation. */
  contributions(): Promise<Contribution[]>;
}

export class HubError extends Error {
  /** Seconds to wait before trying again, when the hub said so. */
  retryAfter?: number;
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
