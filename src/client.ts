// HTTP implementation of RoomApi.
import { redactSecrets } from "./redact.js";
import { ConflictError, HubError, type ChatEntry, type Memory, type MemoryUpdate, type RoomApi, type RoomStatus, type TeamPerson, type Contribution, type NewTask, type Task, type TaskBoard, type TaskChange, type UpdatesOptions, type UpdatesResult, type WhoAmI } from "./api.js";
import type { FileMeta, FileRecord, HubEvent } from "./hub/store.js";

export interface Connection {
  hub: string; // e.g. https://collab.example.com
  room: string;
  key: string;
  name: string;
  client?: string; // "claude-code", "gemini-cli", ...
  /** Literal secret values (from .env) to mask in anything this client shares. */
  secrets?: string[];
}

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
async function fetchOrExplain(url: URL, init: RequestInit): Promise<Response> {
  const tunnel = /\.(trycloudflare\.com|lhr\.life|pinggy\.(link|online))$/i.test(url.hostname);
  const explain = () =>
    new HubError(
      0,
      `can't reach the room's server at ${url.origin}: the computer hosting the room may be off, or the AI session that ` +
        `runs it closed. Files you change stay on disk and are shared when the room is back.` +
        (tunnel
          ? ` This is a temporary internet link: it changes when the room's owner restarts their AI ` +
            `session. Ask them for the current link (they type /collab:start) and join with it: /collab:join <new link>.`
          : ""),
    );
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e: any) {
    if (e?.name === "AbortError" || init.signal?.aborted) throw e;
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

  constructor(private c: Connection) {
    this.me = c.name;
  }

  private async req(method: string, path: string, query: Record<string, any> = {}, body?: any, signal?: AbortSignal) {
    const url = new URL(`/api/rooms/${encodeURIComponent(this.c.room)}${path}`, this.c.hub);
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const res = await fetchOrExplain(url, {
      method,
      signal,
      headers: {
        authorization: `Bearer ${this.c.key}`,
        "x-collab-name": encodeURIComponent(this.c.name),
        ...(this.c.client ? { "x-collab-client": this.c.client } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (res.status === 409 && data?.error === "conflict") throw new ConflictError(data.current ?? null);
    if (!res.ok) throw new HubError(res.status, data?.error ?? `HTTP ${res.status}`, data);
    return data;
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

  listFiles(opts: { includeDeleted?: boolean } = {}): Promise<(FileMeta & { deleted?: boolean })[]> {
    return this.req("GET", "/files", { includeDeleted: opts.includeDeleted ? 1 : undefined });
  }

  async readFile(path: string, version?: number): Promise<FileRecord | null> {
    try {
      return await this.req("GET", "/file", { path, version });
    } catch (e) {
      if (e instanceof HubError && e.status === 404) return null;
      throw e;
    }
  }

  writeFile(path: string, content: string, opts: { baseVersion?: number; summary?: string } = {}): Promise<FileMeta> {
    return this.req("PUT", "/file", {}, { path, content, ...opts });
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

  /** Owner only: replace the room key. Returns the new key; links with the old key stop working. */
  async rotateKey(): Promise<string> {
    return (await this.req("POST", "/rotate-key")).key;
  }
}
