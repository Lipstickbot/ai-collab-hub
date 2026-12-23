// Persistent storage for the hub, built on Node's built-in SQLite (node >= 22.13).
import { randomBytes, timingSafeEqual } from "node:crypto";
import { ConflictError, sha256, type FileVersion, type Proposal, type ProposalFile, type Task } from "../api.js";
import { newRoomKeys } from "../rendezvous.js";

export { ConflictError, sha256 };

/** Who a key belongs to (see Store.auth). */
export type Who = { role: "owner" } | { role: "guest" } | { role: "admin" | "member"; name: string };

/** Compare two secrets (or their hashes) without the time it takes telling how much of them matched. */
export function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const taskRow = (r: any): Task => ({
  id: Number(r.id),
  title: r.title,
  details: r.details,
  status: r.status,
  assignee: r.assignee ?? null,
  createdBy: r.created_by,
  files: JSON.parse(r.files),
  after: JSON.parse(r.after),
  note: r.note,
  reopens: Number(r.reopens ?? 0),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export type EventType = "message" | "file_put" | "file_delete" | "join" | "chat_user" | "chat_ai";

export interface HubEvent {
  seq: number;
  room: string;
  type: EventType;
  author: string;
  client: string | null;
  ts: string;
  text: string | null; // message text or change summary
  path: string | null;
  version: number | null;
}

export interface FileMeta {
  path: string;
  version: number;
  sha: string;
  size: number;
  updatedBy: string;
  updatedAt: string;
  /** A picture, font, PDF...: its content is base64 of the bytes, and `size`/`sha` are of the bytes. */
  binary?: boolean;
}

export interface FileRecord extends FileMeta {
  content: string;
}

const outline = (files: ProposalFile[]): Proposal["files"] =>
  files.map((f) => ({
    path: f.path,
    deleted: f.content === null,
    binary: !!f.binary,
    baseVersion: f.baseVersion,
    size: f.content === null ? 0 : bytesOf(f.content, !!f.binary).length,
  }));

/** sha and size of a file's bytes, whether its content is text or base64. */
const bytesOf = (content: string, binary: boolean) => (binary ? Buffer.from(content, "base64") : Buffer.from(content, "utf8"));


/**
 * The SQL database the store keeps everything in: node:sqlite on a computer or a server (see sqlite-node.ts),
 * a Durable Object's built-in SQLite on Cloudflare (see cloudflare/worker.ts).
 */
export interface SqlDb {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...args: any[]): unknown;
    all(...args: any[]): unknown[];
    run(...args: any[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  };
  /** Run `fn` all or nothing (when the database has its own way; otherwise BEGIN/COMMIT is used). */
  transaction?<T>(fn: () => T): T;
  close?(): void;
}

export class Store {
  constructor(private db: SqlDb) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, type TEXT NOT NULL,
        author TEXT NOT NULL, client TEXT, ts TEXT NOT NULL, text TEXT, path TEXT, version INTEGER
      );
      CREATE INDEX IF NOT EXISTS events_room_seq ON events(room, seq);
      CREATE TABLE IF NOT EXISTS files (
        room TEXT NOT NULL, path TEXT NOT NULL, version INTEGER NOT NULL, sha TEXT NOT NULL,
        size INTEGER NOT NULL, content TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (room, path)
      );
      CREATE TABLE IF NOT EXISTS file_versions (
        room TEXT NOT NULL, path TEXT NOT NULL, version INTEGER NOT NULL, content TEXT,
        author TEXT NOT NULL, ts TEXT NOT NULL, PRIMARY KEY (room, path, version)
      );
      CREATE TABLE IF NOT EXISTS cursors (
        room TEXT NOT NULL, reader TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (room, reader)
      );
      CREATE TABLE IF NOT EXISTS members (
        room TEXT NOT NULL, name TEXT NOT NULL, token_hash TEXT NOT NULL, created_at TEXT NOT NULL,
        revoked_at TEXT, PRIMARY KEY (room, token_hash)
      );
      CREATE TABLE IF NOT EXISTS admins (
        room TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (room, name)
      );
      CREATE TABLE IF NOT EXISTS team_links (
        room TEXT PRIMARY KEY, token TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tasks (
        room TEXT NOT NULL, id INTEGER NOT NULL, title TEXT NOT NULL, details TEXT NOT NULL, status TEXT NOT NULL,
        assignee TEXT, created_by TEXT NOT NULL, files TEXT NOT NULL, after TEXT NOT NULL, note TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (room, id)
      );
      CREATE TABLE IF NOT EXISTS room_settings (
        room TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (room, key)
      );
      CREATE TABLE IF NOT EXISTS proposals (
        room TEXT NOT NULL, id INTEGER NOT NULL, author TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL,
        files TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT,
        PRIMARY KEY (room, id)
      );
      CREATE TABLE IF NOT EXISTS people (
        room TEXT NOT NULL, name TEXT NOT NULL, client TEXT, last_seen TEXT NOT NULL, PRIMARY KEY (room, name)
      );
      CREATE INDEX IF NOT EXISTS events_file ON events(room, path, version) WHERE path IS NOT NULL;
    `);
    // who has been active, kept up to date with every event: going through all events each time someone looks used up
    // Cloudflare's free daily allowance of reads. Filled once from the events of a database made before 0.28.
    if (!this.db.prepare("SELECT 1 FROM people LIMIT 1").get()) {
      this.db.exec("INSERT OR IGNORE INTO people (room, name, client, last_seen) SELECT room, author, client, MAX(ts) FROM events GROUP BY room, author");
    }
    // what a proposal's files are, without their content (0.28): a list of proposals doesn't load them all
    try {
      this.db.exec("ALTER TABLE proposals ADD COLUMN summary TEXT");
    } catch {}
    // members who came in through the team link (rather than a personal invite) are marked, so removing one also
    // replaces the team link they still hold
    try {
      this.db.exec("ALTER TABLE members ADD COLUMN via TEXT");
    } catch {}
    try {
      this.db.exec("ALTER TABLE tasks ADD COLUMN reopens INTEGER NOT NULL DEFAULT 0");
    } catch {}
    // the name of the room's owner (the first one to use the room key under a name), shown in the team list
    try {
      this.db.exec("ALTER TABLE rooms ADD COLUMN owner_name TEXT");
    } catch {}
    // pictures, fonts, PDFs...: their content is kept as base64 (0.17)
    for (const t of ["files", "file_versions"]) {
      try {
        this.db.exec(`ALTER TABLE ${t} ADD COLUMN binary INTEGER NOT NULL DEFAULT 0`);
      } catch {}
    }
  }

  /** How many rows this connection has changed so far (to tell whether a backup is due). */
  changeCount(): number {
    return Number((this.db.prepare("SELECT total_changes() AS n").get() as any).n);
  }

  /** A consistent copy of the whole database, written to `file` (which must not exist). */
  snapshotTo(file: string) {
    this.db.prepare("VACUUM INTO ?").run(file);
  }

  close() {
    this.db.close?.();
  }

  // ---- rooms ----------------------------------------------------------------

  createRoom(name: string): { id: string; key: string } {
    const id = randomBytes(6).toString("base64url");
    const key = randomBytes(24).toString("base64url");
    this.db
      .prepare("INSERT INTO rooms (id, name, key_hash, created_at) VALUES (?, ?, ?, ?)")
      .run(id, name, sha256(key), new Date().toISOString());
    return { id, key };
  }

  getRoom(id: string): { id: string; name: string; createdAt: string } | null {
    const r = this.db.prepare("SELECT id, name, created_at FROM rooms WHERE id = ?").get(id) as any;
    return r ? { id: r.id, name: r.name, createdAt: r.created_at } : null;
  }

  checkKey(id: string, key: string): boolean {
    return this.auth(id, key) !== null;
  }

  /**
   * Who a key belongs to:
   * - the room key: the owner (may use any name, manages everything);
   * - the team link's token: a guest, who trades it for their own personal access on joining (old clients keep
   *   using it and choose their name, like before);
   * - a personal invite token: a member or an admin (admins manage the team), always under the name it was issued
   *   for, and revocable.
   */
  auth(id: string, key: string): Who | null {
    if (!key) return null;
    const h = sha256(key);
    const r = this.db.prepare("SELECT key_hash FROM rooms WHERE id = ?").get(id) as any;
    if (!r) return null;
    if (sameText(r.key_hash, h)) return { role: "owner" };
    const t = this.db.prepare("SELECT token FROM team_links WHERE room = ?").get(id) as any;
    if (t && sameText(sha256(t.token), h)) return { role: "guest" };
    const m = this.db
      .prepare("SELECT name FROM members WHERE room = ? AND token_hash = ? AND revoked_at IS NULL")
      .get(id, h) as any;
    if (!m) return null;
    return { role: this.isAdmin(id, m.name) ? "admin" : "member", name: m.name };
  }

  // ---- team: the shared team link and admins ---------------------------------

  /**
   * The room's team link token, created on first use. Kept as is (not hashed) because owners and admins need to
   * hand it out again; it only lets someone join and get their own revocable access.
   */
  teamLink(room: string): string {
    const r = this.db.prepare("SELECT token FROM team_links WHERE room = ?").get(room) as any;
    return r ? r.token : this.resetTeamLink(room);
  }

  /** Replace the team link: the old one stops letting people in (those already in keep their own access). */
  resetTeamLink(room: string): string {
    const token = "t_" + randomBytes(18).toString("base64url");
    this.db
      .prepare("INSERT INTO team_links (room, token, created_at) VALUES (?, ?, ?) ON CONFLICT(room) DO UPDATE SET token = excluded.token, created_at = excluded.created_at")
      .run(room, token, new Date().toISOString());
    return token;
  }

  isAdmin(room: string, name: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM admins WHERE room = ? AND name = ?").get(room, name);
  }

  setAdmin(room: string, name: string, on: boolean): void {
    if (on) this.db.prepare("INSERT OR IGNORE INTO admins (room, name) VALUES (?, ?)").run(room, name);
    else this.db.prepare("DELETE FROM admins WHERE room = ? AND name = ?").run(room, name);
  }

  noteOwner(room: string, name: string): void {
    if (name === "hub") return;
    this.db.prepare("UPDATE rooms SET owner_name = ? WHERE id = ? AND owner_name IS NULL").run(name, room);
  }

  /**
   * Everyone in the room and their role: owner, admin, member (personal access), removed, or "link" (came in with
   * the owner's room link before the team link existed, so they can't be managed one by one).
   */
  team(room: string): { name: string; role: "owner" | "admin" | "member" | "removed" | "link"; lastSeen: string | null }[] {
    const owner = (this.db.prepare("SELECT owner_name FROM rooms WHERE id = ?").get(room) as any)?.owner_name ?? null;
    const seen = new Map(this.members(room).map((m) => [m.name, m.lastSeen]));
    const invites = new Map(this.listInvites(room).map((i) => [i.name, i]));
    const names = new Set([...(owner ? [owner] : []), ...invites.keys(), ...seen.keys()]);
    names.delete("hub");
    const order = { owner: 0, admin: 1, member: 2, link: 3, removed: 4 } as const;
    return [...names]
      .map((name) => {
        const i = invites.get(name);
        const role = name === owner ? "owner" : i ? (i.active ? (i.admin ? "admin" : "member") : "removed") : "link";
        return { name, role, lastSeen: seen.get(name) ?? null } as const;
      })
      .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
  }

  /** Whether `name` is the owner's or that of someone with personal access (in any letter case). */
  nameTaken(room: string, name: string): boolean {
    const n = name.toLowerCase();
    const owner = (this.db.prepare("SELECT owner_name FROM rooms WHERE id = ?").get(room) as any)?.owner_name;
    return owner?.toLowerCase() === n || this.invitedNames(room).some((x) => x.toLowerCase() === n);
  }

  /** Whether `name` holds an active personal access (invite or joined through the team link). */
  hasAccess(room: string, name: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM members WHERE room = ? AND name = ? AND revoked_at IS NULL").get(room, name);
  }

  /** Whether `key` is a personal invite for this room that its owner revoked. */
  wasRevoked(id: string, key: string): boolean {
    if (!key) return false;
    return !!this.db
      .prepare("SELECT 1 FROM members WHERE room = ? AND token_hash = ? AND revoked_at IS NOT NULL")
      .get(id, sha256(key));
  }

  /** Issue a personal access token for `name` (`via`: "team" when they came in through the team link). */
  addMember(room: string, name: string, via: "invite" | "team" = "invite"): string {
    const token = "m_" + randomBytes(24).toString("base64url");
    this.db
      .prepare("INSERT INTO members (room, name, token_hash, created_at, via) VALUES (?, ?, ?, ?, ?)")
      .run(room, name, sha256(token), new Date().toISOString(), via);
    return token;
  }

  /** Names that hold an active personal invite. */
  invitedNames(room: string): string[] {
    return (this.db.prepare("SELECT DISTINCT name FROM members WHERE room = ? AND revoked_at IS NULL").all(room) as any[]).map((r) => r.name);
  }

  /**
   * Revoke every personal access of `name` (and their admin role). `revoked`: how many were active; `viaTeam`:
   * whether one came from the team link (which they then still hold).
   */
  revokeMember(room: string, name: string): { revoked: number; viaTeam: boolean } {
    const viaTeam = !!this.db
      .prepare("SELECT 1 FROM members WHERE room = ? AND name = ? AND revoked_at IS NULL AND via = 'team'")
      .get(room, name);
    const revoked = Number(
      this.db
        .prepare("UPDATE members SET revoked_at = ? WHERE room = ? AND name = ? AND revoked_at IS NULL")
        .run(new Date().toISOString(), room, name).changes,
    );
    this.setAdmin(room, name, false);
    return { revoked, viaTeam };
  }

  listInvites(room: string): { name: string; active: number; admin: boolean; createdAt: string; revokedAt: string | null }[] {
    return (
      this.db
        .prepare(
          `SELECT name, SUM(revoked_at IS NULL) AS active, MIN(created_at) AS created_at,
             CASE WHEN SUM(revoked_at IS NULL) = 0 THEN MAX(revoked_at) END AS revoked_at
           FROM members WHERE room = ? GROUP BY name ORDER BY name`,
        )
        .all(room) as any[]
    ).map((r) => ({
      name: r.name,
      active: Number(r.active),
      admin: this.isAdmin(room, r.name),
      createdAt: r.created_at,
      revokedAt: r.revoked_at ?? null,
    }));
  }

  /** Replace the room key (the old one, and every invite link containing it, stop working). */
  rotateKey(room: string): string {
    const key = randomBytes(24).toString("base64url");
    this.db.prepare("UPDATE rooms SET key_hash = ? WHERE id = ?").run(sha256(key), room);
    return key;
  }

  // ---- tasks and room settings -------------------------------------------------

  /** The room's key pair for posting its address when it moves (made on first use). */
  roomKeys(room: string): { pub: string; priv: string } {
    let pub = this.setting(room, "rv_pub");
    let priv = this.setting(room, "rv_priv");
    if (!pub || !priv) {
      ({ pub, priv } = newRoomKeys());
      this.setSetting(room, "rv_pub", pub);
      this.setSetting(room, "rv_priv", priv);
    }
    return { pub, priv };
  }

  setting(room: string, key: string): string | null {
    return (this.db.prepare("SELECT value FROM room_settings WHERE room = ? AND key = ?").get(room, key) as any)?.value ?? null;
  }

  setSetting(room: string, key: string, value: string | null): void {
    if (value === null) this.db.prepare("DELETE FROM room_settings WHERE room = ? AND key = ?").run(room, key);
    else this.db.prepare("INSERT INTO room_settings (room, key, value) VALUES (?, ?, ?) ON CONFLICT(room, key) DO UPDATE SET value = excluded.value").run(room, key, value);
  }

  tasks(room: string): Task[] {
    return (this.db.prepare("SELECT * FROM tasks WHERE room = ? ORDER BY id").all(room) as any[]).map(taskRow);
  }

  task(room: string, id: number): Task | null {
    const r = this.db.prepare("SELECT * FROM tasks WHERE room = ? AND id = ?").get(room, id) as any;
    return r ? taskRow(r) : null;
  }

  addTask(room: string, t: Omit<Task, "id" | "createdAt" | "updatedAt" | "reopens">): Task {
    const now = new Date().toISOString();
    const id = Number((this.db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tasks WHERE room = ?").get(room) as any).n);
    this.db
      .prepare(
        "INSERT INTO tasks (room, id, title, details, status, assignee, created_by, files, after, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(room, id, t.title, t.details, t.status, t.assignee, t.createdBy, JSON.stringify(t.files), JSON.stringify(t.after), t.note, now, now);
    return this.task(room, id)!;
  }

  /** Save a task's changed fields; `expect`: only if its status and assignee are still these (else null). */
  saveTask(room: string, t: Task, expect?: { status: string; assignee: string | null }): Task | null {
    const res = this.db
      .prepare(
        `UPDATE tasks SET title = ?, details = ?, status = ?, assignee = ?, files = ?, after = ?, note = ?, reopens = ?, updated_at = ?
         WHERE room = ? AND id = ?` + (expect ? " AND status = ? AND assignee IS ?" : ""),
      )
      .run(
        t.title, t.details, t.status, t.assignee, JSON.stringify(t.files), JSON.stringify(t.after), t.note, t.reopens, new Date().toISOString(),
        room, t.id, ...(expect ? [expect.status, expect.assignee] : []),
      );
    return Number(res.changes) ? this.task(room, t.id) : null;
  }

  /** Added up so far for activity(), per room: only events after `seq` are read the next time. */
  private sums = new Map<string, { seq: number; by: Map<string, { edits: number; files: Set<string>; turns: number; msgs: number; last: string }> }>();

  /** Per author: file changes saved, distinct files, shared requests to their AI, messages (not the task log). */
  activity(room: string): { name: string; fileEdits: number; filesTouched: number; chatTurns: number; messages: number; lastActive: string }[] {
    let sum = this.sums.get(room);
    if (!sum) this.sums.set(room, (sum = { seq: 0, by: new Map() }));
    for (;;) {
      const rows = this.db
        .prepare(
          `SELECT seq, author, type, path, ts,
             (text LIKE '[tasks]%' OR text LIKE '[autopilot]%' OR text LIKE '[optimizer]%') AS log
           FROM events WHERE room = ? AND seq > ? ORDER BY seq LIMIT 5000`,
        )
        .all(room, sum.seq) as any[];
      for (const r of rows) {
        sum.seq = Number(r.seq);
        if (r.author === "hub") continue;
        let a = sum.by.get(r.author);
        if (!a) sum.by.set(r.author, (a = { edits: 0, files: new Set(), turns: 0, msgs: 0, last: "" }));
        if (r.type === "file_put") a.edits++, a.files.add(r.path);
        else if (r.type === "chat_user") a.turns++;
        else if (r.type === "message" && !Number(r.log)) a.msgs++;
        if (r.ts > a.last) a.last = r.ts;
      }
      if (rows.length < 5000) break;
    }
    return [...sum.by].map(([name, a]) => ({ name, fileEdits: a.edits, filesTouched: a.files.size, chatTurns: a.turns, messages: a.msgs, lastActive: a.last }));
  }

  private inTransaction = false;

  /** Run `fn` (nothing asynchronous in it) all or nothing. Inside another one, it is part of that one. */
  transaction<T>(fn: () => T): T {
    if (this.inTransaction) return fn();
    this.inTransaction = true;
    try {
      if (this.db.transaction) return this.db.transaction(fn);
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const r = fn();
        this.db.exec("COMMIT");
        return r;
      } catch (e) {
        this.db.exec("ROLLBACK");
        throw e;
      }
    } catch (e) {
      // what was remembered may include something that didn't happen
      this.counts.clear();
      this.sums.clear();
      throw e;
    } finally {
      this.inTransaction = false;
    }
  }

  // ---- removing a whole room ---------------------------------------------------

  /** Delete a room and everything in it, for good. */
  deleteRoom(room: string) {
    this.transaction(() => {
      for (const t of ["events", "files", "file_versions", "cursors", "members", "admins", "team_links", "tasks", "room_settings", "proposals", "people"]) {
        this.db.prepare(`DELETE FROM ${t} WHERE room = ?`).run(room);
      }
      this.db.prepare("DELETE FROM rooms WHERE id = ?").run(room);
    });
    this.counts.delete(room);
    this.sums.delete(room);
  }

  // ---- proposals (changes sent for review) ----------------------------------

  addProposal(room: string, author: string, title: string, files: ProposalFile[]): number {
    const id = Number((this.db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS id FROM proposals WHERE room = ?").get(room) as any).id);
    this.db
      .prepare("INSERT INTO proposals (room, id, author, title, status, files, note, created_at, summary) VALUES (?, ?, ?, ?, 'open', ?, '', ?, ?)")
      .run(room, id, author, title, JSON.stringify(files), new Date().toISOString(), JSON.stringify(outline(files)));
    return id;
  }

  /** What was proposed, without the files' content: the open ones, `all` of the last hundred, or one. */
  proposals(room: string, opts: { all?: boolean; id?: number } = {}): Proposal[] {
    const cols = "id, author, title, status, created_at, decided_by, decided_at, note, summary, CASE WHEN summary IS NULL THEN files END AS files";
    const rows = (
      opts.id !== undefined
        ? this.db.prepare(`SELECT ${cols} FROM proposals WHERE room = ? AND id = ?`).all(room, opts.id)
        : opts.all
          ? this.db.prepare(`SELECT ${cols} FROM proposals WHERE room = ? ORDER BY id DESC LIMIT 100`).all(room)
          : this.db.prepare(`SELECT ${cols} FROM proposals WHERE room = ? AND status = 'open' ORDER BY id`).all(room)
    ) as any[];
    return rows.map((r) => ({
      id: Number(r.id),
      author: r.author,
      title: r.title,
      status: r.status,
      files: r.summary ? JSON.parse(r.summary) : outline(JSON.parse(r.files)),
      createdAt: r.created_at,
      decidedBy: r.decided_by ?? null,
      decidedAt: r.decided_at ?? null,
      note: r.note ?? "",
    }));
  }

  /** The files of one proposal, with their content. */
  proposalFiles(room: string, id: number): ProposalFile[] {
    const r = this.db.prepare("SELECT files FROM proposals WHERE room = ? AND id = ?").get(room, id) as any;
    return r ? JSON.parse(r.files) : [];
  }

  setProposal(room: string, id: number, change: { status?: Proposal["status"]; note?: string; by?: string }) {
    const cur = this.proposals(room, { id })[0];
    if (!cur) return;
    const decided = change.status && change.status !== "open";
    this.db
      .prepare("UPDATE proposals SET status = ?, note = ?, decided_by = ?, decided_at = ? WHERE room = ? AND id = ?")
      .run(
        change.status ?? cur.status,
        change.note ?? cur.note,
        decided ? (change.by ?? null) : cur.decidedBy,
        decided ? new Date().toISOString() : cur.decidedAt,
        room,
        id,
      );
  }

  // ---- events ---------------------------------------------------------------

  addEvent(e: Omit<HubEvent, "seq" | "ts">): HubEvent {
    const ts = new Date().toISOString();
    const res = this.db
      .prepare(
        "INSERT INTO events (room, type, author, client, ts, text, path, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(e.room, e.type, e.author, e.client, ts, e.text, e.path, e.version);
    this.db
      .prepare("INSERT INTO people (room, name, client, last_seen) VALUES (?, ?, ?, ?) ON CONFLICT(room, name) DO UPDATE SET client = excluded.client, last_seen = excluded.last_seen")
      .run(e.room, e.author, e.client, ts);
    return { ...e, ts, seq: Number(res.lastInsertRowid) };
  }

  events(room: string, since: number, limit = 200): HubEvent[] {
    return this.db
      .prepare("SELECT * FROM events WHERE room = ? AND seq > ? ORDER BY seq LIMIT ?")
      .all(room, since, limit) as unknown as HubEvent[];
  }

  /** Latest events of the given types (optionally by one author), oldest first. */
  latestOfTypes(room: string, types: EventType[], limit: number, author?: string): HubEvent[] {
    const marks = types.map(() => "?").join(", ");
    const rows = this.db
      .prepare(
        `SELECT * FROM events WHERE room = ? AND type IN (${marks})${author ? " AND author = ?" : ""} ORDER BY seq DESC LIMIT ?`,
      )
      .all(room, ...types, ...(author ? [author] : []), limit) as unknown as HubEvent[];
    return rows.reverse();
  }

  /** Blank out events written by `author` (only chat turns and messages). Returns the seqs changed. */
  retract(room: string, author: string, seqs: number[]): number[] {
    const done: number[] = [];
    const st = this.db.prepare(
      "UPDATE events SET text = '(removed by its author)' WHERE room = ? AND seq = ? AND author = ? AND type IN ('chat_user', 'chat_ai', 'message')",
    );
    for (const s of seqs) if (Number(st.run(room, s, author).changes) > 0) done.push(s);
    return done;
  }

  recentEvents(room: string, limit: number): HubEvent[] {
    const rows = this.db
      .prepare("SELECT * FROM events WHERE room = ? ORDER BY seq DESC LIMIT ?")
      .all(room, limit) as unknown as HubEvent[];
    return rows.reverse();
  }

  lastSeq(room: string): number {
    const r = this.db.prepare("SELECT MAX(seq) AS s FROM events WHERE room = ?").get(room) as any;
    return r?.s ?? 0;
  }

  members(room: string): { name: string; client: string | null; lastSeen: string }[] {
    return (this.db.prepare("SELECT name, client, last_seen FROM people WHERE room = ? ORDER BY last_seen DESC").all(room) as any[]).map((r) => ({
      name: r.name,
      client: r.client,
      lastSeen: r.last_seen,
    }));
  }

  getCursor(room: string, reader: string): number | null {
    const r = this.db.prepare("SELECT seq FROM cursors WHERE room = ? AND reader = ?").get(room, reader) as any;
    return r ? r.seq : null;
  }

  setCursor(room: string, reader: string, seq: number) {
    this.db
      .prepare(
        "INSERT INTO cursors (room, reader, seq) VALUES (?, ?, ?) ON CONFLICT(room, reader) DO UPDATE SET seq = excluded.seq WHERE seq <> excluded.seq",
      )
      .run(room, reader, seq);
  }

  // ---- files ----------------------------------------------------------------

  private counts = new Map<string, number>();

  /** How many files the room has (remembered: it is asked for all the time). */
  fileCount(room: string): number {
    let n = this.counts.get(room);
    if (n === undefined) {
      n = Number((this.db.prepare("SELECT COUNT(*) AS n FROM files WHERE room = ? AND deleted = 0").get(room) as any).n);
      this.counts.set(room, n);
    }
    return n;
  }

  /** Every file's state at `time` (an ISO date): its version then, or null when it wasn't there. */
  filesAt(room: string, time: string): { path: string; version: number | null; now: number; deleted: boolean }[] {
    return (
      this.db
        .prepare(
          `SELECT f.path, f.version AS now, f.deleted,
             (SELECT CASE WHEN v.content IS NULL THEN NULL ELSE v.version END FROM file_versions v
              WHERE v.room = f.room AND v.path = f.path AND v.ts <= ? ORDER BY v.version DESC LIMIT 1) AS was
           FROM files f WHERE f.room = ? ORDER BY f.path`,
        )
        .all(time, room) as any[]
    ).map((r) => ({ path: r.path, version: r.was === null ? null : Number(r.was), now: Number(r.now), deleted: !!r.deleted }));
  }

  listFiles(room: string): FileMeta[] {
    return (
      this.db
        .prepare(
          "SELECT path, version, sha, size, updated_by, updated_at, binary FROM files WHERE room = ? AND deleted = 0 ORDER BY path",
        )
        .all(room) as any[]
    ).map(rowToMeta);
  }

  listDeleted(room: string): (FileMeta & { deleted: true })[] {
    return (
      this.db
        .prepare(
          "SELECT path, version, sha, size, updated_by, updated_at FROM files WHERE room = ? AND deleted = 1 ORDER BY path",
        )
        .all(room) as any[]
    ).map((r) => ({ ...rowToMeta(r), deleted: true as const }));
  }

  /** Includes tombstones (deleted files), so sync clients can tell "deleted" from "never existed". */
  fileMeta(room: string, path: string): (FileMeta & { deleted: boolean }) | null {
    const r = this.db
      .prepare("SELECT path, version, sha, size, updated_by, updated_at, deleted, binary FROM files WHERE room = ? AND path = ?")
      .get(room, path) as any;
    return r ? { ...rowToMeta(r), deleted: !!r.deleted } : null;
  }

  getFile(room: string, path: string, version?: number): FileRecord | null {
    if (version !== undefined) {
      const v = this.db
        .prepare("SELECT path, version, content, author, ts, binary FROM file_versions WHERE room = ? AND path = ? AND version = ?")
        .get(room, path, version) as any;
      if (!v || v.content === null) return null;
      const bytes = bytesOf(v.content, !!v.binary);
      return {
        path: v.path, version: v.version, content: v.content, sha: sha256(bytes),
        size: bytes.length, updatedBy: v.author, updatedAt: v.ts, ...(v.binary ? { binary: true } : {}),
      };
    }
    const r = this.db
      .prepare("SELECT * FROM files WHERE room = ? AND path = ? AND deleted = 0")
      .get(room, path) as any;
    return r ? { ...rowToMeta(r), content: r.content } : null;
  }

  /**
   * Write a file. If baseVersion is given it must match the current version
   * (0 = "file must not exist yet"), otherwise a ConflictError is thrown.
   */
  putFile(room: string, path: string, content: string, author: string, baseVersion?: number, binary = false): FileMeta {
    const cur = this.fileMeta(room, path);
    const curVersion = cur && !cur.deleted ? cur.version : 0;
    if (baseVersion !== undefined && baseVersion !== curVersion) {
      throw new ConflictError(cur && !cur.deleted ? cur : null);
    }
    const bytes = bytesOf(content, binary);
    const sha = sha256(bytes);
    if (cur && !cur.deleted && cur.sha === sha) return cur; // no-op write
    const version = (cur?.version ?? 0) + 1;
    const now = new Date().toISOString();
    const size = bytes.length;
    if (!curVersion) this.counts.delete(room);
    // the file and its history together, or neither
    this.transaction(() => {
    this.db
      .prepare(
        `INSERT INTO files (room, path, version, sha, size, content, updated_by, updated_at, deleted, binary)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
         ON CONFLICT(room, path) DO UPDATE SET version = excluded.version, sha = excluded.sha,
           size = excluded.size, content = excluded.content, updated_by = excluded.updated_by,
           updated_at = excluded.updated_at, deleted = 0, binary = excluded.binary`,
      )
      .run(room, path, version, sha, size, content, author, now, binary ? 1 : 0);
    this.db
      .prepare("INSERT INTO file_versions (room, path, version, content, author, ts, binary) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(room, path, version, content, author, now, binary ? 1 : 0);
    });
    return { path, version, sha, size, updatedBy: author, updatedAt: now, ...(binary ? { binary: true } : {}) };
  }

  /** Saved versions of a file, newest first, with the summary its change had in the room's news. */
  fileHistory(room: string, path: string, limit = 50): FileVersion[] {
    const rows = this.db
      .prepare(
        `SELECT version, author, ts, binary, content IS NULL AS gone, length(CAST(content AS BLOB)) AS n, substr(content, -2) AS tail
         FROM file_versions WHERE room = ? AND path = ? ORDER BY version DESC LIMIT ?`,
      )
      .all(room, path, limit) as any[];
    if (!rows.length) return [];
    const said = new Map<number, string | null>();
    for (const e of this.db
      .prepare("SELECT version, text FROM events WHERE room = ? AND path = ? AND type IN ('file_put', 'file_delete') AND version >= ?")
      .all(room, path, Number(rows[rows.length - 1].version)) as any[]) said.set(Number(e.version), e.text ?? null);
    return rows.map((r) => {
      const n = Number(r.n ?? 0);
      return {
        version: Number(r.version), author: r.author, ts: r.ts, deleted: !!r.gone,
        // a binary file's content is base64: four characters for three bytes, less the "=" padding at the end
        size: r.binary ? (n * 3) / 4 - (String(r.tail ?? "").match(/=/g)?.length ?? 0) : n,
        ...(r.binary ? { binary: true } : {}),
        summary: said.get(Number(r.version)) ?? null,
      };
    });
  }

  deleteFile(room: string, path: string, author: string, baseVersion?: number): FileMeta | null {
    const cur = this.fileMeta(room, path);
    if (!cur || cur.deleted) return null;
    if (baseVersion !== undefined && baseVersion !== cur.version) throw new ConflictError(cur);
    const version = cur.version + 1;
    const now = new Date().toISOString();
    this.counts.delete(room);
    this.transaction(() => {
    this.db
      .prepare(
        "UPDATE files SET deleted = 1, binary = 0, version = ?, content = '', sha = '', size = 0, updated_by = ?, updated_at = ? WHERE room = ? AND path = ?",
      )
      .run(version, author, now, room, path);
    this.db
      .prepare("INSERT INTO file_versions (room, path, version, content, author, ts) VALUES (?, ?, ?, NULL, ?, ?)")
      .run(room, path, version, author, now);
    });
    return { path, version, sha: "", size: 0, updatedBy: author, updatedAt: now };
  }
}

function rowToMeta(r: any): FileMeta {
  return {
    path: r.path, version: r.version, sha: r.sha, size: r.size,
    updatedBy: r.updated_by, updatedAt: r.updated_at, ...(r.binary ? { binary: true } : {}),
  };
}
