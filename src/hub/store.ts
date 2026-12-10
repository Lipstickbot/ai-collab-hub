// Persistent storage for the hub, built on Node's built-in SQLite (node >= 22.13).
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { ConflictError, sha256 } from "../api.js";

export { ConflictError, sha256 };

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
}

export interface FileRecord extends FileMeta {
  content: string;
}


export class Store {
  private db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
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
    `);
  }

  close() {
    this.db.close();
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
   * Who a key belongs to: the room key (owner: may use any name and manage invites) or a personal
   * invite token (member: always appears under the name it was issued for, can be revoked).
   */
  auth(id: string, key: string): { role: "owner" } | { role: "member"; name: string } | null {
    if (!key) return null;
    const h = sha256(key);
    const r = this.db.prepare("SELECT key_hash FROM rooms WHERE id = ?").get(id) as any;
    if (!r) return null;
    if (r.key_hash === h) return { role: "owner" };
    const m = this.db
      .prepare("SELECT name FROM members WHERE room = ? AND token_hash = ? AND revoked_at IS NULL")
      .get(id, h) as any;
    return m ? { role: "member", name: m.name } : null;
  }

  /** Whether `key` is a personal invite for this room that its owner revoked. */
  wasRevoked(id: string, key: string): boolean {
    if (!key) return false;
    return !!this.db
      .prepare("SELECT 1 FROM members WHERE room = ? AND token_hash = ? AND revoked_at IS NOT NULL")
      .get(id, sha256(key));
  }

  /** Issue a personal invite token for `name`. */
  addMember(room: string, name: string): string {
    const token = "m_" + randomBytes(24).toString("base64url");
    this.db
      .prepare("INSERT INTO members (room, name, token_hash, created_at) VALUES (?, ?, ?, ?)")
      .run(room, name, sha256(token), new Date().toISOString());
    return token;
  }

  /** Names that hold an active personal invite. */
  invitedNames(room: string): string[] {
    return (this.db.prepare("SELECT DISTINCT name FROM members WHERE room = ? AND revoked_at IS NULL").all(room) as any[]).map((r) => r.name);
  }

  /** Revoke every personal invite issued for `name`. Returns how many were active. */
  revokeMember(room: string, name: string): number {
    return Number(
      this.db
        .prepare("UPDATE members SET revoked_at = ? WHERE room = ? AND name = ? AND revoked_at IS NULL")
        .run(new Date().toISOString(), room, name).changes,
    );
  }

  listInvites(room: string): { name: string; active: number; createdAt: string; revokedAt: string | null }[] {
    return (
      this.db
        .prepare(
          `SELECT name, SUM(revoked_at IS NULL) AS active, MIN(created_at) AS created_at,
             CASE WHEN SUM(revoked_at IS NULL) = 0 THEN MAX(revoked_at) END AS revoked_at
           FROM members WHERE room = ? GROUP BY name ORDER BY name`,
        )
        .all(room) as any[]
    ).map((r) => ({ name: r.name, active: Number(r.active), createdAt: r.created_at, revokedAt: r.revoked_at ?? null }));
  }

  /** Replace the room key (the old one, and every invite link containing it, stop working). */
  rotateKey(room: string): string {
    const key = randomBytes(24).toString("base64url");
    this.db.prepare("UPDATE rooms SET key_hash = ? WHERE id = ?").run(sha256(key), room);
    return key;
  }

  // ---- events ---------------------------------------------------------------

  addEvent(e: Omit<HubEvent, "seq" | "ts">): HubEvent {
    const ts = new Date().toISOString();
    const res = this.db
      .prepare(
        "INSERT INTO events (room, type, author, client, ts, text, path, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(e.room, e.type, e.author, e.client, ts, e.text, e.path, e.version);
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
    return (
      this.db
        .prepare(
          "SELECT author AS name, client, MAX(ts) AS lastSeen FROM events WHERE room = ? GROUP BY author ORDER BY lastSeen DESC",
        )
        .all(room) as any[]
    ).map((r) => ({ name: r.name, client: r.client, lastSeen: r.lastSeen }));
  }

  getCursor(room: string, reader: string): number | null {
    const r = this.db.prepare("SELECT seq FROM cursors WHERE room = ? AND reader = ?").get(room, reader) as any;
    return r ? r.seq : null;
  }

  setCursor(room: string, reader: string, seq: number) {
    this.db
      .prepare(
        "INSERT INTO cursors (room, reader, seq) VALUES (?, ?, ?) ON CONFLICT(room, reader) DO UPDATE SET seq = excluded.seq",
      )
      .run(room, reader, seq);
  }

  // ---- files ----------------------------------------------------------------

  listFiles(room: string): FileMeta[] {
    return (
      this.db
        .prepare(
          "SELECT path, version, sha, size, updated_by, updated_at FROM files WHERE room = ? AND deleted = 0 ORDER BY path",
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
      .prepare("SELECT path, version, sha, size, updated_by, updated_at, deleted FROM files WHERE room = ? AND path = ?")
      .get(room, path) as any;
    return r ? { ...rowToMeta(r), deleted: !!r.deleted } : null;
  }

  getFile(room: string, path: string, version?: number): FileRecord | null {
    if (version !== undefined) {
      const v = this.db
        .prepare("SELECT path, version, content, author, ts FROM file_versions WHERE room = ? AND path = ? AND version = ?")
        .get(room, path, version) as any;
      if (!v || v.content === null) return null;
      return {
        path: v.path, version: v.version, content: v.content, sha: sha256(v.content),
        size: Buffer.byteLength(v.content), updatedBy: v.author, updatedAt: v.ts,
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
  putFile(room: string, path: string, content: string, author: string, baseVersion?: number): FileMeta {
    const cur = this.fileMeta(room, path);
    const curVersion = cur && !cur.deleted ? cur.version : 0;
    if (baseVersion !== undefined && baseVersion !== curVersion) {
      throw new ConflictError(cur && !cur.deleted ? cur : null);
    }
    const sha = sha256(content);
    if (cur && !cur.deleted && cur.sha === sha) return cur; // no-op write
    const version = (cur?.version ?? 0) + 1;
    const now = new Date().toISOString();
    const size = Buffer.byteLength(content);
    this.db
      .prepare(
        `INSERT INTO files (room, path, version, sha, size, content, updated_by, updated_at, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(room, path) DO UPDATE SET version = excluded.version, sha = excluded.sha,
           size = excluded.size, content = excluded.content, updated_by = excluded.updated_by,
           updated_at = excluded.updated_at, deleted = 0`,
      )
      .run(room, path, version, sha, size, content, author, now);
    this.db
      .prepare("INSERT INTO file_versions (room, path, version, content, author, ts) VALUES (?, ?, ?, ?, ?, ?)")
      .run(room, path, version, content, author, now);
    return { path, version, sha, size, updatedBy: author, updatedAt: now };
  }

  deleteFile(room: string, path: string, author: string, baseVersion?: number): FileMeta | null {
    const cur = this.fileMeta(room, path);
    if (!cur || cur.deleted) return null;
    if (baseVersion !== undefined && baseVersion !== cur.version) throw new ConflictError(cur);
    const version = cur.version + 1;
    const now = new Date().toISOString();
    this.db
      .prepare(
        "UPDATE files SET deleted = 1, version = ?, content = '', sha = '', size = 0, updated_by = ?, updated_at = ? WHERE room = ? AND path = ?",
      )
      .run(version, author, now, room, path);
    this.db
      .prepare("INSERT INTO file_versions (room, path, version, content, author, ts) VALUES (?, ?, ?, NULL, ?, ?)")
      .run(room, path, version, author, now);
    return { path, version, sha: "", size: 0, updatedBy: author, updatedAt: now };
  }
}

function rowToMeta(r: any): FileMeta {
  return {
    path: r.path, version: r.version, sha: r.sha, size: r.size,
    updatedBy: r.updated_by, updatedAt: r.updated_at,
  };
}
