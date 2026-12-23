// In-process implementation of RoomApi on top of the Store, plus long-poll wakeups.
import { EventEmitter } from "node:events";
import { BATCH_FILES, ConflictError, HubError, MAX_CHAT_CHARS, MAX_FILE_BYTES, type BatchWrite, type BatchWriteResult, type ChatEntry, MAX_MESSAGE_CHARS, normalizePath, type Memory, type MemoryUpdate, type RoomApi, type RoomStatus, type Contribution, type NewTask, type Optimization, type OptimizeMove, type Task, type TaskBoard, type TaskChange, type UpdatesOptions, type UpdatesResult, MAX_PROPOSAL_BYTES, type Proposal, type ProposalDetail, type ProposalFile, type Rollback, type RollbackChange } from "../api.js";
import { unifiedDiff, diffStats } from "../diff.js";
import { merge3 } from "../merge.js";
import { findSecretsInFile, redactSecrets } from "../redact.js";
import { MAX_MEMORY_BYTES, MEMORY_PATH, MEMORY_TEMPLATE, applyMemoryUpdate, memoryIsEmpty } from "../memory.js";
import { AWAY_MS, optimize, type Person } from "../optimize.js";
import { nextFor } from "../tasks.js";
import { Store, type HubEvent } from "./store.js";

const NEW_READER_BACKLOG = 50;

export class RoomService {
  private bus = new EventEmitter();
  /** When the optimizer last went over each room's board. */
  readonly optimized = new Map<string, number>();

  constructor(public store: Store) {
    this.bus.setMaxListeners(0);
  }

  emit(e: HubEvent) {
    this.bus.emit(e.room, e);
  }

  /** Resolve when a new event arrives in the room, or after `ms`. */
  waitForEvent(room: string, ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(t);
        this.bus.off(room, done);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      const t = setTimeout(done, ms);
      this.bus.on(room, done);
      signal?.addEventListener("abort", done);
    });
  }

  /** `manager`: the room's owner or an admin. */
  api(room: string, me: string, client: string | null = null, manager = false): RoomApi {
    if (me && me !== "hub" && client !== "web") this.seen(room, me, client);
    return new LocalRoomApi(this, room, me, client, manager);
  }

  /** Forget who was here (the room was deleted). */
  forget(room: string) {
    this.presence.delete(room);
    this.optimized.delete(room);
    this.bus.emit(room, null);
  }

  // who is connected right now: every request from someone's computer (their sync polls every half minute or so)
  private presence = new Map<string, Map<string, { at: number; clients: Map<string, number> }>>();

  seen(room: string, name: string, client: string | null) {
    let r = this.presence.get(room);
    if (!r) this.presence.set(room, (r = new Map()));
    const now = Date.now();
    let p = r.get(name);
    if (!p) r.set(name, (p = { at: now, clients: new Map() }));
    p.at = now;
    if (client) p.clients.set(client, now);
  }

  /** People seen in the last `ms` (default two minutes), most recent first, with the AI tools they used then. */
  online(room: string, ms = Number(process.env.COLLAB_ONLINE_MS ?? 120_000)): { name: string; clients: string[]; lastSeen: string }[] {
    const since = Date.now() - ms;
    const plumbing = new Set(["sync", "cli", "hook", "mcp"]);
    return [...(this.presence.get(room) ?? new Map()).entries()]
      .filter(([, p]) => p.at >= since)
      .sort((a, b) => b[1].at - a[1].at)
      .map(([name, p]) => ({
        name,
        clients: [...p.clients.entries()].filter(([c, t]) => t >= since && !plumbing.has(c)).map(([c]) => c),
        lastSeen: new Date(p.at).toISOString(),
      }));
  }
}

class LocalRoomApi implements RoomApi {
  constructor(private svc: RoomService, private room: string, public readonly me: string, private client: string | null, private manager = false) {
    if (!me || me.length > 64) throw new HubError(400, "a participant name (1-64 chars) is required");
  }

  private get store() {
    return this.svc.store;
  }

  private event(e: Omit<HubEvent, "seq" | "ts" | "room" | "author" | "client">): HubEvent {
    const ev = this.store.addEvent({ ...e, room: this.room, author: this.me, client: this.client });
    this.svc.emit(ev);
    return ev;
  }

  async status(): Promise<RoomStatus> {
    const room = this.store.getRoom(this.room);
    if (!room) throw new HubError(404, "room not found");
    return {
      room,
      me: this.me,
      members: this.store.members(this.room),
      online: this.svc.online(this.room),
      fileCount: this.store.fileCount(this.room),
      lastSeq: this.store.lastSeq(this.room),
    };
  }

  async updates(opts: UpdatesOptions = {}): Promise<UpdatesResult> {
    const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
    let since = opts.since;
    let fresh = false;
    if (since === undefined && opts.reader) {
      const stored = this.store.getCursor(this.room, opts.reader);
      fresh = stored === null;
      since = stored ?? Math.max(0, this.store.lastSeq(this.room) - NEW_READER_BACKLOG);
    }
    since ??= 0;

    const fetch = () => {
      const raw = this.store.events(this.room, since!, limit);
      const cursor = raw.length ? raw[raw.length - 1].seq : Math.max(since!, 0);
      const events = opts.includeOwn ? raw : raw.filter((e) => e.author !== this.me);
      return { raw, events, cursor };
    };

    let r = fetch();
    const deadline = Date.now() + Math.min(opts.wait ?? 0, 60) * 1000;
    // Long-poll until something relevant arrives (own events advance the cursor but don't count).
    while (r.events.length === 0 && Date.now() < deadline) {
      since = r.cursor;
      await this.svc.waitForEvent(this.room, deadline - Date.now());
      r = fetch();
    }
    if (opts.reader && !opts.peek) this.store.setCursor(this.room, opts.reader, r.cursor);
    return { events: r.events, cursor: r.cursor, ...(fresh ? { fresh } : {}) };
  }

  async send(text: string): Promise<HubEvent> {
    text = String(text ?? "").trim();
    if (!text) throw new HubError(400, "empty message");
    if (text.length > MAX_MESSAGE_CHARS) throw new HubError(413, "message too long");
    return this.event({ type: "message", text: redactSecrets(text), path: null, version: null });
  }

  async logChat(entries: ChatEntry[]): Promise<HubEvent[]> {
    if (!Array.isArray(entries)) throw new HubError(400, "entries must be an array");
    if (entries.length > 500) throw new HubError(413, "too many entries at once (max 500)");
    const out: HubEvent[] = [];
    for (const e of entries) {
      if (e?.role !== "user" && e?.role !== "ai") throw new HubError(400, 'role must be "user" or "ai"');
      let text = redactSecrets(String(e.text ?? "").trim());
      if (!text) continue;
      if (text.length > MAX_CHAT_CHARS) text = text.slice(0, MAX_CHAT_CHARS) + "\n…(cut)";
      out.push(this.event({ type: e.role === "user" ? "chat_user" : "chat_ai", text, path: null, version: null }));
    }
    return out;
  }

  async retract(seqs: number[]): Promise<{ removed: number[] }> {
    if (!Array.isArray(seqs) || seqs.some((s) => !Number.isInteger(s))) throw new HubError(400, "seqs must be event numbers");
    return { removed: this.store.retract(this.room, this.me, seqs) };
  }

  async chatHistory(opts: { limit?: number; author?: string } = {}): Promise<HubEvent[]> {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500);
    return this.store.latestOfTypes(this.room, ["chat_user", "chat_ai", "message"], limit, opts.author || undefined);
  }

  async join(): Promise<HubEvent> {
    const e = this.event({ type: "join", text: null, path: null, version: null });
    this.autoOptimize();
    return e;
  }

  async listFiles(opts: { includeDeleted?: boolean; binary?: boolean } = {}) {
    // clients before 0.17 would write a picture's base64 to disk as text: they don't ask for binary files
    const live = this.store.listFiles(this.room).filter((f) => opts.binary || !f.binary);
    if (!opts.includeDeleted) return live;
    // include tombstones so sync clients can tell "deleted" from "never existed"
    return [...live, ...this.store.listDeleted(this.room)];
  }

  async readFile(path: string, version?: number) {
    return this.store.getFile(this.room, normalizePath(path), version);
  }

  async writeFile(path: string, content: string, opts: { baseVersion?: number; summary?: string; binary?: boolean } = {}) {
    path = normalizePath(path);
    if (typeof content !== "string") throw new HubError(400, "content must be a string");
    if (opts.binary) return this.writeBinary(path, content, opts);
    if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new HubError(413, "file too large (max 1 MiB)");
    const secrets = findSecretsInFile(content);
    if (secrets.length) {
      throw new HubError(
        422,
        `${path} looks like it contains a secret (${secrets.join(", ")}), so it was not shared. Move the secret to .env ` +
          `(never synced), or if it is a fake/test value add a "collab:allow-secrets" comment to the file.`,
      );
    }
    const before = this.store.getFile(this.room, path);
    const meta = this.store.putFile(this.room, path, content, this.me, opts.baseVersion);
    if (!before || before.version !== meta.version) {
      const { added, removed } = diffStats(before && !before.binary ? before.content : "", content);
      const stats = before ? `+${added} -${removed}` : `new file, ${content.split("\n").length} lines`;
      this.event({
        type: "file_put",
        path,
        version: meta.version,
        text: opts.summary ? `${opts.summary} (${stats})` : stats,
      });
    }
    return meta;
  }

  /** A picture, font, PDF...: content is base64 of its bytes; kept byte for byte, shown as a file, never as text. */
  private writeBinary(path: string, content: string, opts: { baseVersion?: number; summary?: string }) {
    if (content.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(content)) throw new HubError(400, "a binary file's content must be base64");
    const size = Buffer.from(content, "base64").length;
    if (size > MAX_FILE_BYTES) throw new HubError(413, "file too large (max 1 MiB)");
    const before = this.store.fileMeta(this.room, path);
    const meta = this.store.putFile(this.room, path, content, this.me, opts.baseVersion, true);
    if (!before || before.deleted || before.version !== meta.version) {
      const stats = `${before && !before.deleted ? "" : "new "}binary file, ${kb(size)}`;
      this.event({ type: "file_put", path, version: meta.version, text: opts.summary ? `${opts.summary} (${stats})` : stats });
    }
    return meta;
  }

  async readFiles(paths: string[]) {
    if (!Array.isArray(paths) || paths.length > BATCH_FILES) throw new HubError(400, `paths: a list of at most ${BATCH_FILES}`);
    // answers stay a few MB (a server's memory, a slow link): what doesn't fit is read on its own afterwards
    let budget = 4_000_000;
    return paths.map((p) => {
      const path = normalizePath(String(p));
      const meta = this.store.fileMeta(this.room, path);
      if (!meta || meta.deleted) return { path, missing: true as const };
      if (budget <= 0) return { path, later: true as const };
      const f = this.store.getFile(this.room, path)!;
      budget -= f.content.length;
      return f;
    });
  }

  async writeFiles(files: BatchWrite[]): Promise<BatchWriteResult[]> {
    if (!Array.isArray(files) || files.length > BATCH_FILES) throw new HubError(400, `files: a list of at most ${BATCH_FILES}`);
    const out: BatchWriteResult[] = [];
    for (const f of files) {
      const path = String(f?.path ?? "");
      try {
        out.push({ path, ok: await this.writeFile(path, f.content, { baseVersion: f.baseVersion, summary: f.summary, binary: !!f.binary }) });
      } catch (e) {
        if (e instanceof ConflictError) out.push({ path, conflict: e.current });
        else if (e instanceof HubError) out.push({ path, error: e.message, status: e.status });
        else throw e;
      }
    }
    return out;
  }

  async history(path: string, limit?: number) {
    return this.store.fileHistory(this.room, normalizePath(path), Math.min(Math.max(Number(limit) || 50, 1), 200));
  }

  async restore(path: string, version: number) {
    path = normalizePath(path);
    const old = this.store.getFile(this.room, path, Number(version));
    if (!old) {
      const was = this.store.fileHistory(this.room, path, 200).find((v) => v.version === Number(version));
      throw new HubError(404, was?.deleted ? `v${version} of ${path} is the file being deleted: pick an earlier version` : `${path} has no version ${version}`);
    }
    const cur = this.store.fileMeta(this.room, path);
    if (cur && !cur.deleted && cur.sha === old.sha) return cur; // already like that
    return this.writeFile(path, old.content, { binary: !!old.binary, summary: `restored v${version}` });
  }

  /**
   * Every shared file as it was at `to` (someone or their AI broke or deleted a lot): only what would change, or
   * (`apply`, the owner and admins) done. Saved as new versions, so nothing is lost and it can be undone the same way.
   * The project memory stays: it's the team's notes, with its own history.
   */
  async rollback(to: string, opts: { apply?: boolean } = {}): Promise<Rollback> {
    const at = Date.parse(String(to));
    if (!Number.isFinite(at)) throw new HubError(400, "to: a date and time, like 2026-12-23T18:00:00Z");
    if (at > Date.now()) throw new HubError(400, "that time hasn't come yet");
    const room = this.store.getRoom(this.room)!;
    if (at < Date.parse(room.createdAt)) throw new HubError(400, `the room didn't exist then: it was made at ${room.createdAt}`);
    if (opts.apply && !this.manager) throw new HubError(403, "only the room's owner or an admin can put the whole project back; one file: collab_restore");
    const time = new Date(at).toISOString();
    const look = () => {
      const out: (RollbackChange & { was: number | null })[] = [];
      for (const f of this.store.filesAt(this.room, time)) {
        if (f.path === MEMORY_PATH || f.version === f.now || (f.version === null && f.deleted)) continue;
        if (f.version === null) out.push({ path: f.path, change: "removed", was: null });
        else if (f.deleted) out.push({ path: f.path, change: "brought back", was: f.version });
        else if (this.store.getFile(this.room, f.path, f.version)?.sha !== this.store.fileMeta(this.room, f.path)?.sha) out.push({ path: f.path, change: "earlier version", was: f.version });
      }
      return out;
    };
    const changes = look();
    if (opts.apply && changes.length) {
      const summary = `the project as it was at ${time.slice(0, 16).replace("T", " ")} UTC`;
      const said: HubEvent[] = [];
      const note = (e: Pick<HubEvent, "type" | "path" | "version" | "text">) => said.push(this.store.addEvent({ ...e, room: this.room, author: this.me, client: this.client }));
      this.store.transaction(() => {
        for (const c of changes) {
          if (c.was === null) {
            const m = this.store.deleteFile(this.room, c.path, this.me);
            if (m) note({ type: "file_delete", path: c.path, version: m.version, text: summary });
          } else {
            const old = this.store.getFile(this.room, c.path, c.was)!;
            const m = this.store.putFile(this.room, c.path, old.content, this.me, undefined, !!old.binary);
            note({ type: "file_put", path: c.path, version: m.version, text: `${summary} (v${c.was})` });
          }
        }
        note({ type: "message", path: null, version: null, text: `[rollback] ${this.me} put the project back as it was at ${time.slice(0, 16).replace("T", " ")} UTC: ${changes.length} file(s)` });
      });
      for (const e of said) this.svc.emit(e);
    }
    return { to: time, changes: changes.map(({ path, change }) => ({ path, change })), applied: !!opts.apply };
  }

  // ---- proposals: changes sent for review -----------------------------------

  async propose(title: string, files: ProposalFile[]): Promise<Proposal> {
    title = String(title ?? "").trim().slice(0, 200) || "changes";
    if (!Array.isArray(files) || !files.length || files.length > BATCH_FILES) throw new HubError(400, `files: 1 to ${BATCH_FILES} files`);
    let bytes = 0;
    const clean: ProposalFile[] = [];
    const seen = new Set<string>();
    for (const f of files) {
      const path = normalizePath(String(f?.path ?? ""));
      if (seen.has(path)) throw new HubError(400, `${path} is in the proposal twice`);
      seen.add(path);
      const content = f?.content === null || f?.content === undefined ? null : String(f.content);
      if (content !== null) bytes += content.length;
      // what would stop it from being applied, said now rather than halfway through applying it
      if (content !== null && f?.binary && Buffer.from(content, "base64").length > MAX_FILE_BYTES) throw new HubError(413, `${path} is too large (max 1 MiB)`);
      if (content !== null && !f?.binary) {
        if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new HubError(413, `${path} is too large (max 1 MiB)`);
        const secrets = findSecretsInFile(content);
        if (secrets.length) throw new HubError(422, `${path} looks like it contains a secret (${secrets.join(", ")}): move it to .env (never shared) and send again`);
      }
      clean.push({ path, content, binary: !!f?.binary, baseVersion: Math.max(0, Number(f?.baseVersion) || 0) });
    }
    if (bytes > MAX_PROPOSAL_BYTES) throw new HubError(413, `the proposal is too big (more than ${MAX_PROPOSAL_BYTES / 1024 / 1024} MB)`);
    const id = this.store.addProposal(this.room, this.me, redactSecrets(title), clean);
    const names = clean.map((f) => f.path);
    this.event({
      type: "message",
      text:
        `[proposal #${id}] ${this.me} sent ${clean.length === 1 ? "1 file" : `${clean.length} files`} for review: "${title}" ` +
        `(${names.slice(0, 6).join(", ")}${names.length > 6 ? ", …" : ""}). Apply it or reject it: collab_review, or the Proposals tab on the room's page.`,
      path: null,
      version: null,
    });
    return this.store.proposals(this.room, { id })[0];
  }

  async proposals(opts: { all?: boolean } = {}): Promise<Proposal[]> {
    return this.store.proposals(this.room, { all: !!opts.all });
  }

  async proposal(id: number): Promise<ProposalDetail> {
    const p = this.store.proposals(this.room, { id: Number(id) })[0];
    if (!p) throw new HubError(404, `there is no proposal #${id}`);
    const changes = this.store.proposalFiles(this.room, p.id).map((f) => {
      const cur = this.store.fileMeta(this.room, f.path);
      const now = cur && !cur.deleted ? this.store.getFile(this.room, f.path) : null;
      if (f.binary || now?.binary) {
        return { path: f.path, diff: f.content === null ? `${f.path}: deleted (binary file)` : `${f.path}: binary file, ${kb(Buffer.from(f.content, "base64").length)}` };
      }
      return { path: f.path, diff: unifiedDiff(now?.content ?? "", f.content ?? "", f.path) };
    });
    return { ...p, changes };
  }

  async decideProposal(id: number, action: "apply" | "reject" | "withdraw", note = ""): Promise<Proposal> {
    const p = this.store.proposals(this.room, { id: Number(id) })[0];
    if (!p) throw new HubError(404, `there is no proposal #${id}`);
    if (p.status !== "open") throw new HubError(409, `proposal #${id} is already ${p.status}${p.decidedBy ? ` (by ${p.decidedBy})` : ""}`);
    note = redactSecrets(String(note ?? "").trim().slice(0, 2000));
    const say = (text: string) => this.event({ type: "message", text, path: null, version: null });
    if (action === "withdraw") {
      if (p.author !== this.me) throw new HubError(403, `only ${p.author} can withdraw proposal #${id}; reject it instead`);
      this.store.setProposal(this.room, p.id, { status: "withdrawn", by: this.me, note });
      say(`[proposal #${id}] ${this.me} withdrew "${p.title}"`);
    } else if (action === "reject") {
      this.store.setProposal(this.room, p.id, { status: "rejected", by: this.me, note });
      say(`[proposal #${id}] ${this.me} rejected ${p.author}'s "${p.title}"${note ? `: ${note}` : ""}`);
    } else if (action === "apply") {
      if (p.author === this.me) throw new HubError(403, `a proposal is applied by someone else, so a second pair of eyes sees it: ask a teammate, or withdraw it`);
      // decide every file first: nothing is written if one of them clashes with what changed since it was sent
      const plan: { f: ProposalFile; content: string | null; base: number }[] = [];
      const clashes: string[] = [];
      for (const f of this.store.proposalFiles(this.room, p.id)) {
        const cur = this.store.fileMeta(this.room, f.path);
        const curVersion = cur && !cur.deleted ? cur.version : 0;
        if (curVersion === f.baseVersion || (cur?.deleted && f.baseVersion === cur.version)) {
          plan.push({ f, content: f.content, base: cur?.version ?? 0 });
          continue;
        }
        if (f.content === null && curVersion === 0) continue; // already gone
        const now = curVersion ? this.store.getFile(this.room, f.path) : null;
        const was = f.baseVersion ? this.store.getFile(this.room, f.path, f.baseVersion) : null;
        if (f.content !== null && now && !f.binary && !now.binary && was && !was.binary) {
          const merged = merge3(was.content, now.content, f.content);
          if (merged !== null) {
            plan.push({ f, content: merged, base: curVersion });
            continue;
          }
        }
        if (now && f.content !== null && now.content === f.content) continue; // the room has it already
        clashes.push(f.path);
      }
      if (clashes.length) {
        const why = `changed in the room since it was sent, in the same places: ${clashes.join(", ")}`;
        this.store.setProposal(this.room, p.id, { note: why });
        throw new HubError(409, `proposal #${id} can't be applied: ${why}. Ask ${p.author} to send it again from the current files, or reject it.`);
      }
      const summary = `proposal #${id} by ${p.author}: ${p.title}`;
      for (const x of plan) {
        if (x.content === null) await this.deleteFile(x.f.path, { baseVersion: x.base || undefined, summary });
        else await this.writeFile(x.f.path, x.content, { baseVersion: x.base, summary, binary: !!x.f.binary });
      }
      this.store.setProposal(this.room, p.id, { status: "applied", by: this.me, note: "" });
      say(`[proposal #${id}] ${this.me} applied ${p.author}'s "${p.title}" (${p.files.length === 1 ? "1 file" : `${p.files.length} files`})`);
    } else throw new HubError(400, "action: apply, reject or withdraw");
    return this.store.proposals(this.room, { id: p.id })[0];
  }

  async deleteFile(path: string, opts: { baseVersion?: number; summary?: string } = {}) {
    path = normalizePath(path);
    const meta = this.store.deleteFile(this.room, path, this.me, opts.baseVersion);
    if (meta) this.event({ type: "file_delete", path, version: meta.version, text: opts.summary ?? null });
    return meta;
  }

  async memory(): Promise<Memory> {
    const f = this.store.getFile(this.room, MEMORY_PATH);
    const content = f?.content ?? MEMORY_TEMPLATE;
    return { content, version: f?.version ?? 0, empty: memoryIsEmpty(content) };
  }

  async updateMemory(u: MemoryUpdate): Promise<Memory> {
    if (u?.mode !== "append" && u?.mode !== "replace") throw new HubError(400, 'mode must be "append" or "replace"');
    if (typeof u.section !== "string" || typeof u.text !== "string") throw new HubError(400, "section and text are required");
    // Read-modify-write runs without any await in between, so it is atomic within the hub process.
    for (let attempt = 0; ; attempt++) {
      const cur = this.store.getFile(this.room, MEMORY_PATH);
      let next: string;
      try {
        next = applyMemoryUpdate(cur?.content ?? null, { ...u, text: redactSecrets(u.text) }, this.client ? `${this.me} (${this.client})` : this.me);
      } catch (e: any) {
        throw new HubError(400, e.message);
      }
      if (Buffer.byteLength(next) > MAX_MEMORY_BYTES) {
        throw new HubError(413, `project memory would exceed ${MAX_MEMORY_BYTES / 1024} KiB: condense a section with mode "replace" first`);
      }
      const verb = u.mode === "append" ? "added to" : "rewrote";
      try {
        await this.writeFile(MEMORY_PATH, next, { baseVersion: cur?.version ?? 0, summary: `memory: ${verb} "${u.section.trim()}"` });
        return this.memory();
      } catch (e) {
        if (!(e instanceof ConflictError) || attempt >= 3) throw e;
      }
    }
  }

  async diff(path: string, fromVersion: number, toVersion?: number): Promise<string> {
    path = normalizePath(path);
    const to = toVersion ?? this.store.fileMeta(this.room, path)?.version;
    if (to === undefined) throw new HubError(404, "file not found");
    const a = fromVersion > 0 ? this.store.getFile(this.room, path, fromVersion) : null;
    const b = this.store.getFile(this.room, path, to);
    if (a?.binary || b?.binary) {
      const sz = (f: typeof a) => (f ? kb(f.size) : "none");
      return `${path} is a binary file (a picture, font, PDF...): it has no lines to compare. v${fromVersion}: ${sz(a)} → v${to}: ${sz(b)}.`;
    }
    return unifiedDiff(a?.content ?? "", b?.content ?? "", path);
  }

  // ---- task board ----------------------------------------------------------

  async tasks(): Promise<TaskBoard> {
    this.autoOptimize(5 * 60_000); // people come and go without anything happening on the board
    const coordinator = this.store.setting(this.room, "coordinator");
    const tasks = this.store.tasks(this.room);
    const auto = this.auto();
    const board: TaskBoard = { coordinator, autopilot: this.store.setting(this.room, "autopilot") === "1", auto, tasks };
    if (!auto && coordinator === this.me && tasks.some((t) => t.status === "todo" || t.status === "doing")) {
      // only what really helps: people pick up tasks that nobody has by themselves
      const o = this.plan0(tasks);
      if (o.moves.some((m) => m.why !== "free")) board.speedup = { moves: o.moves.length, now: o.now, after: o.after };
    }
    return board;
  }

  /** The optimizer hands out the tasks by itself, unless the room turned that off. */
  private auto() {
    return this.store.setting(this.room, "optimizer") !== "off";
  }

  private rules(): { keep: number[]; refused: Record<string, string[]> } {
    try {
      return { keep: [], refused: {}, ...JSON.parse(this.store.setting(this.room, "task_rules") ?? "{}") };
    } catch {
      return { keep: [], refused: {} };
    }
  }

  /** `keep`: the task stays with its person (or no longer does). `refusedBy`: they put it back. */
  private rule(id: number, o: { keep?: boolean; refusedBy?: string }) {
    const r = this.rules();
    if (o.keep !== undefined) r.keep = [...r.keep.filter((x) => x !== id), ...(o.keep ? [id] : [])];
    if (o.refusedBy) r.refused[id] = [...new Set([...(r.refused[id] ?? []), o.refusedBy])];
    this.store.setSetting(this.room, "task_rules", JSON.stringify(r));
  }

  private plan0(tasks: Task[]): Optimization {
    return optimize(tasks, this.people(), { coordinator: this.store.setting(this.room, "coordinator"), ...this.rules() });
  }

  /**
   * The orchestrator at work: whenever the board changes, someone joins, or (at most every `every` ms) someone looks at
   * the board, hand out what gets everything done sooner, and tell the people it concerns. Never fails its caller.
   */
  private autoOptimize(every = 0) {
    try {
      if (!this.auto() || (every && Date.now() - (this.svc.optimized.get(this.room) ?? 0) < every)) return;
      this.svc.optimized.set(this.room, Date.now());
      const tasks = this.store.tasks(this.room);
      if (!tasks.some((t) => t.status === "todo" || t.status === "doing")) return;
      // someone alone doesn't need telling that a task nobody has is theirs
      const several = this.people().filter((p) => p.online || Date.now() - Date.parse(p.lastActive!) < AWAY_MS).length > 1;
      const done = this.move(this.plan0(tasks).moves.filter((m) => several || m.why !== "free"));
      if (!done.length) return;
      const lines = done.map((m) => {
        const was = m.from && m.from !== m.to ? (m.why === "away" ? ` (${m.from} is away)` : `, so the work is done sooner. @${m.from}: you don't need to do it`) : "";
        return `@${m.to}: #${m.task} ${m.title} is yours now${was}.`;
      });
      const ev = this.store.addEvent({ type: "message", room: this.room, author: "hub", client: "autopilot", text: clip(`[optimizer] ${lines.join("\n")}`, 3000), path: null, version: null });
      this.svc.emit(ev);
    } catch (e) {
      console.error(`optimizer: ${(e as Error)?.message ?? e}`);
    }
  }

  /** Who the optimizer can count on: everyone with access who has ever done something here, and who is connected now. */
  private people(): Person[] {
    const online = new Set(this.svc.online(this.room).map((p) => p.name));
    const out = this.store.team(this.room).filter((p) => p.role !== "removed" && p.name !== "viewer").map((p) => ({ name: p.name, online: online.has(p.name), lastActive: p.lastSeen }));
    return out.filter((p) => p.online || p.lastActive);
  }

  /** `manager`: an owner or admin of the room may apply it too, like the coordinator. */
  async optimize(opts: { apply?: boolean; tasks?: number[]; auto?: boolean; manager?: boolean } = {}): Promise<Optimization> {
    const coordinator = this.store.setting(this.room, "coordinator");
    const look = () => ({ ...this.plan0(this.store.tasks(this.room)), auto: this.auto() });
    if (!opts.apply && opts.auto === undefined) return look();
    if (coordinator && coordinator !== this.me && !opts.manager) throw new HubError(403, `only the coordinator (${coordinator}) hands out the tasks; ask them to run the optimizer`);
    if (opts.auto !== undefined && opts.auto !== this.auto()) {
      this.store.setSetting(this.room, "optimizer", opts.auto ? null : "off");
      this.event({ type: "message", text: `[tasks] turned the optimizer ${opts.auto ? "on: it hands out the tasks so that the work is done sooner" : "off: tasks stay with whoever has them"}`, path: null, version: null });
      if (opts.auto) this.autoOptimize();
    }
    if (!opts.apply) return look();
    const o = look();
    const only = Array.isArray(opts.tasks) ? new Set(opts.tasks.map(Number)) : null;
    const done = this.move(o.moves.filter((m) => !only || only.has(m.task)));
    if (done.length) {
      const lines = done.map((m) => `@${m.to}: #${m.task} ${m.title} is yours now${m.from && m.from !== m.to ? ` (was ${m.from}'s)` : ""}`);
      this.event({ type: "message", text: clip(`[tasks] optimized the plan, so that the work is done sooner:\n${lines.join("\n")}`, 3000), path: null, version: null });
    }
    return { ...look(), applied: done };
  }

  /** Give the tasks to their new people; a task that changed in the meantime is left alone. Returns what was done. */
  private move(moves: OptimizeMove[]): OptimizeMove[] {
    return this.store.transaction(() =>
      moves.filter((m) => {
        const t = this.store.task(this.room, m.task);
        if (!t || t.assignee !== m.from || (t.status !== "todo" && t.status !== "doing")) return false;
        return !!this.store.saveTask(this.room, { ...t, assignee: m.to, status: "todo" }, { status: t.status, assignee: t.assignee });
      }),
    );
  }

  async setAutopilot(on: boolean): Promise<TaskBoard> {
    const coordinator = this.store.setting(this.room, "coordinator");
    if (coordinator && coordinator !== this.me) throw new HubError(403, `only the coordinator (${coordinator}) turns the room's autopilot on or off`);
    this.store.setSetting(this.room, "autopilot", on ? "1" : null);
    this.event({
      type: "message",
      text: on
        ? "[tasks] turned the autopilot on: when a task is accepted, its person gets the next free task, and people are told when their task can start"
        : "[tasks] turned the autopilot off",
      path: null,
      version: null,
    });
    return this.tasks();
  }

  async contributions(): Promise<Contribution[]> {
    const tasks = this.store.tasks(this.room);
    const act = new Map(this.store.activity(this.room).map((a) => [a.name, a]));
    const names = new Set([...act.keys(), ...tasks.map((t) => t.assignee).filter((n): n is string => !!n)]);
    names.delete("viewer");
    return [...names]
      .map((name) => {
        const mine = tasks.filter((t) => t.assignee === name);
        const done = mine.filter((t) => t.status === "done");
        const a = act.get(name);
        return {
          name,
          tasksDone: done.length,
          firstTime: done.filter((t) => t.reopens === 0).length,
          sentBack: mine.reduce((n, t) => n + t.reopens, 0),
          inProgress: mine.filter((t) => t.status === "doing").length,
          inReview: mine.filter((t) => t.status === "review").length,
          blocked: mine.filter((t) => t.status === "blocked").length,
          fileEdits: a?.fileEdits ?? 0,
          filesTouched: a?.filesTouched ?? 0,
          chatTurns: a?.chatTurns ?? 0,
          messages: a?.messages ?? 0,
          lastActive: a?.lastActive ?? null,
        };
      })
      .sort((x, y) => y.tasksDone - x.tasksDone || y.fileEdits - x.fileEdits || x.name.localeCompare(y.name));
  }

  /**
   * The room's autopilot, after a task was accepted: its person gets their next task (theirs if they have one ready,
   * else a free one), people whose tasks waited for it are told they can start, and when nothing is left the
   * coordinator is told to check the result and plan what's next. Posted as one message that mentions each person.
   */
  private async autopilot(t: Task) {
    if (this.store.setting(this.room, "autopilot") !== "1") return;
    const all = this.store.tasks(this.room);
    const byId = new Map(all.map((x) => [x.id, x]));
    const ready = (x: Task) => x.status === "todo" && x.after.every((id) => ["done", "cancelled"].includes(byId.get(id)?.status ?? "done"));
    const lines: string[] = [];
    const told = new Set<string>();
    const who = t.assignee;
    if (who) {
      const next = nextFor({ coordinator: null, autopilot: true, tasks: all }, who);
      if (next?.status === "todo" && next.assignee) {
        lines.push(`@${who}: next for you: #${next.id} ${next.title} (collab_task take ${next.id}).`);
        told.add(who);
      } else if (next?.status === "todo") {
        const free = next;
        if (this.store.saveTask(this.room, { ...free, assignee: who }, { status: free.status, assignee: null })) {
          lines.push(`@${who}: #${free.id} ${free.title} is yours now (collab_task take ${free.id}).`);
          told.add(who);
        }
      }
    }
    for (const x of all) {
      if (x.after.includes(t.id) && ready(x)) {
        if (x.assignee && !told.has(x.assignee)) {
          lines.push(`@${x.assignee}: #${x.id} ${x.title} can start now (#${t.id} is done).`);
          told.add(x.assignee);
        } else if (!x.assignee) lines.push(`#${x.id} ${x.title} can start now; anyone can take it.`);
      }
    }
    if (all.every((x) => x.status === "done" || x.status === "cancelled")) {
      const c = this.store.setting(this.room, "coordinator");
      lines.push(`${c ? `@${c}: ` : ""}all tasks are done. Check the result against the goal, then plan the next step (/collab:plan).`);
    }
    if (!lines.length) return;
    await this.svc.api(this.room, "hub", "autopilot").send(clip(`[autopilot] ${lines.join("\n")}`, 3000));
  }

  async plan(list: NewTask[], opts: { coordinate?: boolean; replace?: boolean } = {}): Promise<Task[]> {
    if (!Array.isArray(list) || list.length < 1 || list.length > 50) throw new HubError(400, "a plan has 1 to 50 tasks");
    const clean = list.map((t, i) => {
      const title = String(t?.title ?? "").trim().replace(/\s+/g, " ");
      if (!title || title.length > 200) throw new HubError(400, `task ${i + 1}: a title (1-200 characters) is required`);
      const details = String(t?.details ?? "").trim();
      if (details.length > 4000) throw new HubError(400, `task ${i + 1}: details are limited to 4000 characters`);
      const files = (Array.isArray(t?.files) ? t.files : []).slice(0, 30).map((f: unknown) => normalizePath(String(f)));
      const assignee = t?.assignee ? String(t.assignee).trim().slice(0, 64) || null : null;
      const after = (Array.isArray(t?.after) ? t.after : []).map(Number).filter((n: number) => Number.isInteger(n) && n !== 0);
      for (const n of after) if (n < 0 && -n > i) throw new HubError(400, `task ${i + 1}: "after" ${n} must point to an earlier task of this plan`);
      return { title: redactSecrets(title), details: redactSecrets(details), files, assignee, after, keep: !!assignee && t?.keep === true };
    });
    const made = this.store.transaction(() => {
      if (opts.replace) {
        for (const t of this.store.tasks(this.room)) {
          if (t.status === "todo") this.store.saveTask(this.room, { ...t, status: "cancelled", note: `replaced by ${this.me}'s new plan` });
        }
      }
      const ids: number[] = [];
      const out: Task[] = [];
      for (const t of clean) {
        const after = t.after.map((n) => (n < 0 ? ids[-n - 1] : n));
        const task = this.store.addTask(this.room, { ...t, after, status: "todo", createdBy: this.me, note: "" });
        ids.push(task.id);
        if (t.keep) this.rule(task.id, { keep: true });
        out.push(task);
      }
      if (opts.coordinate !== false) this.store.setSetting(this.room, "coordinator", this.me);
      return out;
    });
    const lines = made.map((t) => `#${t.id} ${t.title}${t.assignee ? ` → ${t.assignee}` : ""}`);
    this.event({
      type: "message",
      text: clip(`[tasks] ${opts.coordinate !== false ? "coordinating, " : ""}planned ${made.length} task(s):\n${lines.join("\n")}`, 3000),
      path: null,
      version: null,
    });
    this.autoOptimize();
    return made.map((t) => this.store.task(this.room, t.id)!);
  }

  async updateTask(id: number, change: TaskChange): Promise<Task> {
    const t = this.store.task(this.room, Number(id));
    if (!t) throw new HubError(404, `there is no task #${id}`);
    const note = change.note === undefined ? undefined : redactSecrets(String(change.note).trim());
    if (note && note.length > 4000) throw new HubError(400, "a note is limited to 4000 characters");
    const coordinator = this.store.setting(this.room, "coordinator");
    const next: Task = { ...t, ...(note !== undefined && note !== "" ? { note } : {}) };
    const busy = (who: string | null) => who && who !== this.me;
    let says: string;
    switch (change.action) {
      case "take":
        if (t.status === "done" || t.status === "cancelled") throw new HubError(409, `task #${t.id} is ${t.status}; reopen it first`);
        if ((t.status === "doing" || t.status === "review") && busy(t.assignee)) {
          throw new HubError(409, `task #${t.id} is already being done by ${t.assignee}; pick another task or ask them`);
        }
        next.assignee = this.me;
        next.status = "doing";
        says = `took #${t.id} "${t.title}"`;
        break;
      case "done":
        if (t.status === "done" || t.status === "cancelled") throw new HubError(409, `task #${t.id} is already ${t.status}`);
        if (busy(t.assignee) && t.status === "doing") throw new HubError(409, `task #${t.id} is ${t.assignee}'s; they mark it done`);
        next.assignee ??= this.me;
        next.status = coordinator && coordinator !== this.me ? "review" : "done";
        says = `finished #${t.id} "${t.title}"${next.status === "review" ? ` (for ${coordinator} to review)` : ""}`;
        break;
      case "approve":
        if (coordinator && coordinator !== this.me) throw new HubError(403, `only the coordinator (${coordinator}) approves tasks`);
        next.status = "done";
        says = `approved #${t.id} "${t.title}"`;
        break;
      case "reopen":
        if (t.status === "review" || t.status === "done") next.reopens = t.reopens + 1;
        next.status = "todo";
        says = `reopened #${t.id} "${t.title}"${t.assignee ? ` for ${t.assignee}` : ""}`;
        break;
      case "block":
        if (!note) throw new HubError(400, "say what blocks the task in note");
        next.status = "blocked";
        next.assignee ??= this.me;
        says = `is blocked on #${t.id} "${t.title}"`;
        break;
      case "assign": {
        const a = change.assignee ? String(change.assignee).trim().slice(0, 64) || null : null;
        next.assignee = a;
        if (t.status === "doing" && a !== t.assignee) next.status = "todo";
        says = a ? `assigned #${t.id} "${t.title}" to ${a}` : `unassigned #${t.id} "${t.title}"`;
        break;
      }
      case "drop":
        next.assignee = null;
        if (t.status !== "done" && t.status !== "cancelled") next.status = "todo";
        says = `put #${t.id} "${t.title}" back (anyone can take it)`;
        break;
      case "note":
        if (!note) throw new HubError(400, "a note is required");
        says = `noted on #${t.id} "${t.title}"`;
        break;
      case "cancel":
        next.status = "cancelled";
        says = `cancelled #${t.id} "${t.title}"`;
        break;
      default:
        throw new HubError(400, `unknown action "${(change as any).action}"`);
    }
    const saved = this.store.saveTask(this.room, next, { status: t.status, assignee: t.assignee });
    if (!saved) throw new HubError(409, `task #${t.id} changed just now; look at it again (collab_tasks)`);
    this.event({ type: "message", text: clip(`[tasks] ${says}${note ? `: ${note}` : ""}`, 1500), path: null, version: null });
    // whoever was given it on purpose, or began it, keeps it; whoever puts it back doesn't get it again
    if (change.action === "take") this.rule(t.id, { keep: true });
    if (change.action === "assign") this.rule(t.id, { keep: !!saved.assignee });
    if (change.action === "drop") this.rule(t.id, { keep: false, refusedBy: t.assignee ?? this.me });
    if (saved.status === "done" && t.status !== "done") await this.autopilot(saved).catch(() => {});
    if (change.action !== "note") this.autoOptimize();
    return this.store.task(this.room, t.id)!;
  }
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** 34 KB, 1.2 MB */
function kb(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
