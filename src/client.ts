// HTTP implementation of RoomApi.
import { redactSecrets } from "./redact.js";
import { findRoomAgain } from "./rendezvous.js";
import { robustFetch } from "./net.js";
import { ConflictError, HubError, type BatchWrite, type BatchWriteResult, type ChatEntry, type FileVersion, type Memory, type MemoryUpdate, type RoomApi, type RoomStatus, type TeamPerson, type Contribution, type NewTask, type Optimization, type Task, type TaskBoard, type TaskChange, type UpdatesOptions, type UpdatesResult, type WhoAmI, type Proposal, type ProposalDetail, type ProposalFile, type Rollback } from "./api.js";
import type { FileMeta, FileRecord, HubEvent } from "./hub/store.js";

export interface Connection {
  hub: string; // e.g. https://collab.example.com
  room: string;
  key: string;
  name: string;
  client?: string; // "claude-code", "gemini-cli", ...
  /** Literal secret values (from .env) to mask in anything this client shares. */
  secrets?: string[];
  /** The room's public key: lets this client find the room again by itself when its address changes. */
  rendezvous?: string;
  /** The project folder, whose config gets the room's new address. */
  root?: string;
}

/** Temporary public addresses (tunnels): they change when the tunnel is reopened. */
export const TEMP_TUNNEL_HOST = /\.(trycloudflare\.com|lhr\.life|pinggy\.(link|online)|serveo\.net|serveousercontent\.com)$/i;

export async function createRoom(hub: string, name: string): Promise<{ id: string; key: string; name: string; invite: string }> {
  const res = await fetchOrExplain(new URL("/api/rooms", hub), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new HubError(res.status, `could not create room: ${await res.text()}`);
  return (await res.json()) as any;
}

/** fetch, with a plain explanation when the room's server can't be reached at all. */
async function fetchOrExplain(url: URL, init: RequestInit, own?: AbortSignal): Promise<Response> {
  const tunnel = TEMP_TUNNEL_HOST.test(url.hostname);
  const explain = () =>
    new HubError(
      0,
      `can't reach the room's server at ${url.origin}: the computer hosting the room may be off, or the AI session that ` +
        `runs it closed. Files you change stay on disk and are shared when the room is back.` +
        (tunnel
          ? ` This is a temporary internet link: it changes when the room's owner restarts their AI session. ` +
            `This computer looks for the room's new address by itself and reconnects as soon as the room is back ` +
            `(the owner just opens their AI in the project folder). If that doesn't happen, ask them for the current ` +
            `link (they type /collab:start) and join with it: /collab:join <new link>.`
          : ""),
    );
  let res: Response;
  try {
    res = await robustFetch(url, init);
  } catch (e: any) {
    // stopped by the caller (not by the time limit): not a problem with the room
    if (own?.aborted) throw e;
    throw explain();
  }
  // a proxy or tunnel in front of the hub answering for it (Cloudflare 502-504, 520-530): the hub itself is unreachable
  if ([502, 503, 504].includes(res.status) || (res.status >= 520 && res.status <= 530)) {
    if (!(res.headers.get("content-type") ?? "").includes("application/json")) throw explain();
  }
  return res;
}

/** Invite format: <hub>/join/<room>#<key>  (the key lives in the fragment, so it never hits server logs). */
export function makeInvite(hub: string, room: string, key: string): string {
  return `${hub.replace(/\/+$/, "")}/join/${room}#${key}`;
}

export function parseInvite(invite: string): { hub: string; room: string; key: string } {
  const u = new URL(invite);
  const m = u.pathname.match(/\/join\/([^/]+)\/?$/);
  const key = u.hash.replace(/^#/, "");
  if (!m || !key) throw new Error(`not a valid invite link: ${invite}`);
  return { hub: u.origin + u.pathname.slice(0, m.index), room: m[1], key };
}

export class HubClient implements RoomApi {
  readonly me: string;
  /**
   * How long one request may take before the room counts as unreachable (plus the wait of a long poll). Without
   * a limit, a connection that silently died (a laptop waking up, a blocked address) would hang for minutes.
   */
  static timeoutMs = Number(process.env.COLLAB_REQUEST_TIMEOUT_MS) || 30_000;

  constructor(private c: Connection) {
    this.me = c.name;
  }

  private async req(method: string, path: string, query: Record<string, any> = {}, body?: any, signal?: AbortSignal): Promise<any> {
    try {
      return await this.req1(method, path, query, body, signal);
    } catch (e) {
      // the server is restarting (it says so itself): reading can simply be tried again
      if (method === "GET" && e instanceof HubError && e.status === 503 && e.retryAfter && e.retryAfter <= 5 && !signal?.aborted) {
        await new Promise((ok) => setTimeout(ok, e.retryAfter! * 1000));
        return this.req1(method, path, query, body, signal);
      }
      // the room's address stopped answering: if it moved, follow it and try once more
      if (!(e instanceof HubError && e.status === 0)) throw e;
      const moved = await findRoomAgain(this.c).catch(() => null);
      if (!moved) throw e;
      this.c.hub = moved;
      return this.req1(method, path, query, body, signal);
    }
  }

  private async req1(method: string, path: string, query: Record<string, any> = {}, body?: any, signal?: AbortSignal) {
    const url = new URL(`/api/rooms/${encodeURIComponent(this.c.room)}${path}`, this.c.hub);
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const limit = AbortSignal.timeout(HubClient.timeoutMs + (Number(query.wait) || 0) * 1000);
    const res = await fetchOrExplain(url, {
      method,
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
      headers: {
        authorization: `Bearer ${this.c.key}`,
        "x-collab-name": encodeURIComponent(this.c.name),
        ...(this.c.client ? { "x-collab-client": this.c.client } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }, signal);
    let text: string;
    try {
      text = await res.text();
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new HubError(0, `the room's server at ${url.origin} stopped answering in the middle of a reply`);
    }
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Cloudflare's own page when the free plan's requests for today are used up
      if (res.status === 429 || /\b1027\b/.test(text)) {
        throw new HubError(429, `the room's server at ${url.origin} has used up its free requests for today: it works again after 00:00 UTC. Files you change stay on disk and are shared then`);
      }
      throw new HubError(res.ok ? 0 : res.status, `something else answered instead of the room's server at ${url.origin} (HTTP ${res.status}): a provider's block page, a Wi-Fi sign-in page, or a problem at the hosting`);
    }
    if (res.status === 409 && data?.error === "conflict") throw new ConflictError(data.current ?? null);
    if (!res.ok) {
      const err = new HubError(res.status, data?.error ?? `HTTP ${res.status}`, data);
      err.retryAfter = Number(res.headers.get("retry-after")) || undefined;
      throw err;
    }
    return data;
  }

  /** The room's public key, for finding the room again when its address changes (null on older hubs). */
  async rendezvousKey(): Promise<string | null> {
    return this.req("GET", "/rendezvous").then((r) => r?.pub ?? null, () => null);
  }

  /** Room owner: the room's new public address, signed by the hub, to post where friends' computers look for it. */
  announce(url: string): Promise<{ pub: string; message: { u: string; t: number; s: string } }> {
    return this.req("POST", "/announce", {}, { url });
  }

  status(): Promise<RoomStatus> {
    return this.req("GET", "/status");
  }

  updates(opts: UpdatesOptions = {}, signal?: AbortSignal): Promise<UpdatesResult> {
    return this.req(
      "GET",
      "/events",
      {
        since: opts.since,
        reader: opts.reader,
        includeOwn: opts.includeOwn ? 1 : undefined,
        wait: opts.wait,
        limit: opts.limit,
        peek: opts.peek ? 1 : undefined,
      },
      undefined,
      signal,
    );
  }

  /** Masking happens here, on the user's machine, before anything leaves it (the hub masks again). */
  private mask(text: string): string {
    return redactSecrets(String(text ?? ""), this.c.secrets);
  }

  send(text: string): Promise<HubEvent> {
    return this.req("POST", "/messages", {}, { text: this.mask(text) });
  }

  join(): Promise<HubEvent> {
    return this.req("POST", "/join");
  }

  listFiles(opts: { includeDeleted?: boolean; binary?: boolean } = {}): Promise<(FileMeta & { deleted?: boolean })[]> {
    return this.req("GET", "/files", { includeDeleted: opts.includeDeleted ? 1 : undefined, binary: opts.binary ? 1 : undefined });
  }

  async readFile(path: string, version?: number): Promise<FileRecord | null> {
    try {
      return await this.req("GET", "/file", { path, version, binary: 1 });
    } catch (e) {
      if (e instanceof HubError && e.status === 404) return null;
      throw e;
    }
  }

  async writeFile(path: string, content: string, opts: { baseVersion?: number; summary?: string; binary?: boolean } = {}): Promise<FileMeta> {
    const { binary, ...rest } = opts;
    if (!binary) return this.req("PUT", "/file", {}, { path, content, ...rest });
    try {
      return await this.req("PUT", "/blob", {}, { path, content, ...rest });
    } catch (e) {
      // a hub from before 0.17 has no such address (its 404 says "not found", a missing room "room not found")
      if (e instanceof HubError && e.status === 404 && /^not found/.test(e.message)) {
        throw new HubError(426, "the room's server is an older version that can't share pictures and other binary files yet (it updates itself, or see /collab:doctor)");
      }
      throw e;
    }
  }

  /** null: the hub is older than 0.19 and has no such address (then one request per file, as before). */
  private batch = true;

  // proposals: a hub before 0.24 answers 404 "not found"
  private async newer<T>(f: () => Promise<T>): Promise<T> {
    try {
      return await f();
    } catch (e) {
      if (e instanceof HubError && e.status === 404 && /^not found/.test(e.message)) {
        throw new HubError(426, "the room's server is an older version without proposals (sending changes for review): it updates itself within a day, or the room's owner updates it");
      }
      throw e;
    }
  }

  propose(title: string, files: ProposalFile[]): Promise<Proposal> {
    return this.newer(() => this.req("POST", "/proposals", {}, { title, files }));
  }

  proposals(opts: { all?: boolean } = {}): Promise<Proposal[]> {
    return this.newer(() => this.req("GET", "/proposals", opts.all ? { all: "1" } : {}));
  }

  proposal(id: number): Promise<ProposalDetail> {
    return this.newer(() => this.req("GET", "/proposal", { id: String(id) }));
  }

  decideProposal(id: number, action: "apply" | "reject" | "withdraw", note?: string): Promise<Proposal> {
    return this.newer(() => this.req("POST", "/proposal", {}, { id, action, note }));
  }

  async readFiles(paths: string[]): Promise<any[]> {
    if (!this.batch) throw new HubError(426, "no batch reads on this hub");
    try {
      return await this.req("POST", "/files/read", {}, { paths });
    } catch (e) {
      if (e instanceof HubError && e.status === 404 && /^not found/.test(e.message)) this.batch = false;
      throw e;
    }
  }

  async writeFiles(files: BatchWrite[]): Promise<BatchWriteResult[]> {
    if (!this.batch) throw new HubError(426, "no batch writes on this hub");
    try {
      return await this.req("POST", "/files/write", {}, { files });
    } catch (e) {
      if (e instanceof HubError && e.status === 404 && /^not found/.test(e.message)) this.batch = false;
      throw e;
    }
  }

  history(path: string, limit?: number): Promise<FileVersion[]> {
    return this.req("GET", "/history", { path, limit });
  }

  restore(path: string, version: number): Promise<FileMeta> {
    return this.req("POST", "/restore", {}, { path, version });
  }

  deleteFile(path: string, opts: { baseVersion?: number; summary?: string } = {}): Promise<FileMeta | null> {
    return this.req("DELETE", "/file", { path, ...opts });
  }

  logChat(entries: ChatEntry[]): Promise<HubEvent[]> {
    return this.req("POST", "/chat", {}, { entries: entries.map((e) => ({ role: e.role, text: this.mask(e.text) })) });
  }

  chatHistory(opts: { limit?: number; author?: string } = {}): Promise<HubEvent[]> {
    return this.req("GET", "/chat", opts);
  }

  /** Remove my own shared chat turns or messages from the room. */
  retract(seqs: number[]): Promise<{ removed: number[] }> {
    return this.req("POST", "/retract", {}, { seqs });
  }

  memory(): Promise<Memory> {
    return this.req("GET", "/memory");
  }

  updateMemory(u: MemoryUpdate): Promise<Memory> {
    return this.req("POST", "/memory", {}, { ...u, text: this.mask(u.text) });
  }

  async diff(path: string, fromVersion: number, toVersion?: number): Promise<string> {
    return (await this.req("GET", "/diff", { path, from: fromVersion, to: toVersion })).diff;
  }

  // ---- task board ----

  tasks(): Promise<TaskBoard> {
    return this.req("GET", "/tasks");
  }

  plan(tasks: NewTask[], opts: { coordinate?: boolean; replace?: boolean } = {}): Promise<Task[]> {
    return this.req("POST", "/tasks", {}, { tasks: tasks.map((t) => ({ ...t, title: this.mask(t.title), details: t.details && this.mask(t.details) })), ...opts });
  }

  setAutopilot(on: boolean): Promise<TaskBoard> {
    return this.req("POST", "/autopilot", {}, { on });
  }

  async optimize(opts: { apply?: boolean; tasks?: number[]; auto?: boolean } = {}): Promise<Optimization> {
    try {
      return await this.req("POST", "/optimize", {}, opts);
    } catch (e) {
      if (e instanceof HubError && e.status === 404) {
        throw new HubError(426, "the room's server is an older version without the optimizer: it updates itself within a day, or the room's owner updates it");
      }
      throw e;
    }
  }

  contributions(): Promise<Contribution[]> {
    return this.req("GET", "/contributions");
  }

  updateTask(id: number, change: TaskChange): Promise<Task> {
    return this.req("POST", "/task", {}, { id, ...change, ...(change.note ? { note: this.mask(change.note) } : {}) });
  }

  // ---- access (owner = holder of the room key) ----

  whoami(): Promise<WhoAmI> {
    return this.req("GET", "/whoami");
  }

  /** Owner only: a personal invite for `name` (they always appear under this name; revocable). */
  async invite(name: string, publicHub?: string): Promise<{ name: string; invite: string }> {
    const r = await this.req("POST", "/invites", {}, { name });
    return { name: r.name, invite: makeInvite(publicHub ?? this.c.hub, this.c.room, r.token) };
  }

  invites(): Promise<{ name: string; active: number; createdAt: string; revokedAt: string | null }[]> {
    return this.req("GET", "/invites");
  }

  /** Owner or admin: remove someone. `teamLink`: the new team link, when the old one had to be replaced. */
  async revoke(name: string, publicHub?: string): Promise<{ revoked: number; teamLink: string | null }> {
    const r = await this.req("POST", "/revoke", {}, { name });
    return { revoked: r.revoked, teamLink: r.teamLink ? this.relink(r.teamLink, publicHub) : null };
  }

  /** Everyone in the room and their role. */
  team(): Promise<{ you: { role: WhoAmI["role"]; name: string | null }; people: TeamPerson[] }> {
    return this.req("GET", "/team");
  }

  /** Owner or admin: the team link (anyone who joins with it gets their own access, which can be removed). */
  async teamLink(o: { reset?: boolean; publicHub?: string } = {}): Promise<string> {
    const r = o.reset ? await this.req("POST", "/team-link") : await this.req("GET", "/team-link");
    return makeInvite(o.publicHub ?? this.c.hub, this.c.room, r.token);
  }

  /** Owner or admin: make someone an admin, or (owner, or an admin about themself) take it away. */
  setAdmin(name: string, admin: boolean): Promise<{ name: string; admin: boolean }> {
    return this.req("POST", "/admins", {}, { name, admin });
  }

  /** Guest (team link): get personal access under this name (made unique). */
  joinSelf(name: string): Promise<{ name: string; token: string }> {
    return this.req("POST", "/join-self", {}, { name });
  }

  /** A link the hub made, moved onto the public address. */
  private relink(link: string, publicHub?: string): string {
    return makeInvite(publicHub ?? this.c.hub, this.c.room, link.split("#")[1] ?? "");
  }

  /** The whole project as it was at a time: what would change, or (owner, admins) done. */
  rollback(to: string, opts: { apply?: boolean } = {}): Promise<Rollback> {
    return this.req("POST", "/rollback", {}, { to, apply: !!opts.apply }).catch((e) => {
      if (e instanceof HubError && e.status === 404 && e.message === "not found") throw new HubError(404, "the room's server is too old for this (it needs version 0.28)");
      throw e;
    });
  }

  /** Owner only: delete the room and everything in it, for good. `name`: the room's name, to be sure. */
  async deleteRoom(name: string): Promise<void> {
    await this.req("DELETE", "", {}, { name });
  }

  /** Owner only: replace the room key. Returns the new key; links with the old key stop working. */
  async rotateKey(): Promise<string> {
    return (await this.req("POST", "/rotate-key")).key;
  }
}
