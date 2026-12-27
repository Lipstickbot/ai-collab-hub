// Live two-way sync between a local folder and a room.
//
// Local edits (by you or your AI) are uploaded within a fraction of a second; teammates' edits are
// written to disk as soon as the hub announces them. Every file carries a version number; uploads
// say which version they were based on, so concurrent edits are detected instead of lost.
// When two people changed a file from the same version, changes in different places are merged (three-way,
// like git). When both changed the same lines, the room's version wins on disk and your copy is kept next to it
// as "<file>.conflict-<you>-<time>", so nothing is ever silently overwritten; your AI then merges the two.
import { watch, type FSWatcher } from "node:fs";
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import type { HubEvent, RoomApi } from "./api.js";
import { BATCH_BYTES, BATCH_FILES, ConflictError, HubError, MAX_FILE_BYTES, isBinary, sha256, type BatchWriteResult, type FileRecord, type ProposalFile } from "./api.js";
import { findSecretsInFile } from "./redact.js";
import { Ignore } from "./ignore.js";
import { merge3 } from "./merge.js";
import { writeAtomic } from "./config.js";

/** A file as read from disk: a binary one (picture, font, PDF, text that isn't UTF-8...) as base64 of its bytes. */
interface Local { content: string; sha: string; binary?: boolean }

/** Rename, waiting a moment when Windows refuses because another program (an editor, an antivirus) has the file open. */
async function renameRetry(from: string, to: string) {
  for (let i = 0; ; i++) {
    try {
      return await rename(from, to);
    } catch (e: any) {
      if (i >= 8 || !["EPERM", "EACCES", "EBUSY"].includes(e?.code)) throw e;
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
}

interface Entry { version: number; sha: string }
interface StateFile { room: string; cursor: number; files: Record<string, Entry> }

export interface SyncOptions {
  log?: (msg: string) => void;
  /** Full rescan interval as a safety net for missed watcher events (ms). Default 15000. */
  rescanMs?: number;
  debounceMs?: number;
  /** Secret values from the user's .env: files containing them are never uploaded. */
  secrets?: string[];
  /**
   * Send mode: local changes stay here until they are sent for review (`pendingChanges`, collab_send); teammates'
   * changes still arrive. Asked each time, so it can be switched while the sync runs.
   */
  sendMode?: () => boolean;
  /** Every event of the room as it arrives (notifications). */
  onEvent?: (e: HubEvent) => void;
}

const isConflictCopy = (rel: string) => /\.conflict-[^/]*-\d{8}T\d{6}$/.test(rel);

/**
 * Local changes not in the room yet (send mode): new, changed and deleted files against what this folder last had
 * from the room (.collab/sync-state.json). Files with a secret, too large, and conflict copies are left out (`skipped`).
 * `api`: also leaves out what the room already has. A teammate's file is on the disk a moment before it's recorded
 * there, and would otherwise be sent for review as this person's own.
 */
export async function pendingChanges(root: string, secrets?: string[], api?: Pick<RoomApi, "listFiles">): Promise<{ files: ProposalFile[]; skipped: string[] }> {
  let state: StateFile = { room: "", cursor: 0, files: {} };
  try {
    state = JSON.parse(await readFile(join(root, ".collab", "sync-state.json"), "utf8"));
  } catch { /* nothing synced yet: every file is new */ }
  const ignore = Ignore.forFolder(root);
  const walk = async (dir: string): Promise<string[]> => {
    const out: string[] = [];
    const entries = await readdir(join(root, dir), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (ignore.ignores(rel)) continue;
      if (e.isDirectory()) out.push(...(await walk(rel)));
      else if (e.isFile()) out.push(rel);
    }
    return out;
  };
  const files: ProposalFile[] = [];
  const skipped: string[] = [];
  const here = new Set(await walk(""));
  for (const rel of [...here].sort()) {
    if (isConflictCopy(rel) || rel.endsWith(".collab-tmp")) continue;
    const st = await stat(join(root, rel)).catch(() => null);
    if (!st) continue;
    if (st.size > MAX_FILE_BYTES) {
      skipped.push(`${rel} (larger than 1 MiB)`);
      continue;
    }
    const buf = await readFile(join(root, rel));
    const known = state.files[rel];
    if (known && known.sha === sha256(buf)) continue;
    const binary = isBinary(buf);
    const content = binary ? buf.toString("base64") : buf.toString("utf8");
    const found = binary ? [] : findSecretsInFile(content, secrets);
    if (found.length) {
      skipped.push(`${rel} (looks like it contains a secret: ${found.join(", ")})`);
      continue;
    }
    files.push({ path: rel, content, ...(binary ? { binary: true } : {}), baseVersion: known?.version ?? 0 });
  }
  for (const [rel, known] of Object.entries(state.files)) {
    if (!here.has(rel) && !ignore.ignores(rel)) files.push({ path: rel, content: null, baseVersion: known.version });
  }
  if (api && files.length) {
    const room = new Map((await api.listFiles({ binary: true })).map((f) => [f.path, f.sha]));
    const mine = files.filter((f) => f.content === null ? room.has(f.path) : room.get(f.path) !== sha256(f.binary ? Buffer.from(f.content, "base64") : Buffer.from(f.content)));
    return { files: mine, skipped };
  }
  return { files, skipped };
}

/** The subset of RoomApi the sync agent needs, with long-poll cancellation. */
/** Where a local version that lost to the room's is kept: "<file>.conflict-<who>-<time>" (any alphabet). */
export function conflictName(rel: string, who: string, stamp: string): string {
  return `${rel}.conflict-${who.replace(/[^\p{L}\p{N}.-]+/gu, "_")}-${stamp}`;
}

type SyncApi = RoomApi & { updates(o: Parameters<RoomApi["updates"]>[0], signal?: AbortSignal): ReturnType<RoomApi["updates"]> };

export class FolderSync {
  private state: StateFile;
  private ignore: Ignore;
  private watcher?: FSWatcher;
  private timers = new Map<string, NodeJS.Timeout>();
  private queue: Promise<unknown> = Promise.resolve();
  private stopped = false;
  private abort = new AbortController();
  private rescanTimer?: NodeJS.Timeout;
  private skipped = new Set<string>();
  /** Files a teammate changed that couldn't be written here yet (locked, offline): fetched again on the next rescan. */
  private retry = new Set<string>();
  /** Size and time of change of each file when it was last found in step with the room: unchanged ones aren't re-read. */
  private stamps = new Map<string, string>();
  /** Local changes waiting to be sent (see the watcher). */
  private pending = new Set<string>();
  private flushQueued = false;
  private blocked = new Map<string, string>(); // path -> sha of the version held back because of a secret
  /** The room's server is too old to keep binary files (said once). */
  private oldHub = false;
  /** Human-readable notes about conflicts etc., drained by the MCP server into collab_updates. */
  readonly notices: string[] = [];
  private log: (m: string) => void;

  constructor(private api: SyncApi, private roomId: string, readonly root: string, private opts: SyncOptions = {}) {
    this.ignore = Ignore.forFolder(root);
    this.state = { room: roomId, cursor: 0, files: {} };
    this.log = opts.log ?? (() => {});
  }

  private get stateFile() {
    return join(this.root, ".collab", "sync-state.json");
  }

  async start() {
    await mkdir(join(this.root, ".collab"), { recursive: true });
    try {
      const s = JSON.parse(await readFile(this.stateFile, "utf8")) as StateFile;
      if (s.room === this.roomId) this.state = s;
    } catch { /* first run */ }

    const { lastSeq } = await this.api.status();
    await this.serial(() => this.reconcile());
    this.state.cursor = Math.max(this.state.cursor, lastSeq);
    await this.save();

    try {
      this.watcher = watch(this.root, { recursive: true }, (_ev, filename) => {
      if (!filename) return;
      const rel = filename.toString().split(sep).join("/");
      if (this.ignore.ignores(rel)) return;
      clearTimeout(this.timers.get(rel));
      this.timers.set(rel, setTimeout(() => {
        this.timers.delete(rel);
        // files that settle while earlier work is still going are sent together
        this.pending.add(rel);
        if (!this.flushQueued) {
          this.flushQueued = true;
          this.attempt(() => {
            this.flushQueued = false;
            const rels = [...this.pending];
            this.pending.clear();
            return this.onLocalChanges(rels);
          });
        }
      }, this.opts.debounceMs ?? 250));
      });
      // e.g. the folder was moved, or too many files to watch: the rescan below still catches every change
      this.watcher.on("error", (e) => this.log(`not watching for changes any more (${e?.message ?? e}); checking every few seconds instead`));
    } catch (e: any) {
      this.log(`can't watch the folder for changes (${e?.message ?? e}); checking every few seconds instead`);
    }
    this.rescanTimer = setInterval(() => this.attempt(() => this.rescan()), this.opts.rescanMs ?? 15_000);
    this.pollLoop();
    this.log(`syncing ${this.root} <-> room ${this.roomId}`);
  }

  async stop() {
    this.stopped = true;
    this.abort.abort();
    this.watcher?.close();
    clearInterval(this.rescanTimer);
    clearTimeout(this.again);
    for (const t of this.timers.values()) clearTimeout(t);
    await this.queue.catch(() => {});
    await this.save();
  }

  /** Wait until queued work is done (useful in tests). */
  async idle() {
    await this.queue.catch(() => {});
  }

  private serial<T>(fn: () => Promise<T>): Promise<T | void> {
    const p = this.queue.then(fn).catch((e) => this.log(`sync error: ${e?.message ?? e}`));
    this.queue = p;
    return p;
  }

  /** A check of the whole folder soon, after something couldn't be sent or fetched (the connection was cut...). */
  private again?: NodeJS.Timeout;
  private failures = 0;

  private retrySoon() {
    if (this.stopped || this.again) return;
    this.again = setTimeout(() => {
      this.again = undefined;
      void this.attempt(() => this.rescan());
    }, Math.min(1000 * 2 ** this.failures++, 15_000));
  }

  private attempt(fn: () => Promise<unknown>) {
    return this.serial(async () => {
      if (this.stopped) return;
      try {
        await fn();
        if (!this.retry.size) this.failures = 0;
      } catch (e) {
        this.retrySoon();
        throw e;
      }
    });
  }

  private async save() {
    // in one step: a half-written state would make every file look changed on the next start
    await writeAtomic(this.stateFile, JSON.stringify(this.state, null, 1));
  }

  private abs(rel: string) {
    return join(this.root, ...rel.split("/"));
  }

  /** Read a local file; null if missing, a directory or too large. */
  private async readLocal(rel: string): Promise<Local | null> {
    try {
      const st = await stat(this.abs(rel));
      if (!st.isFile()) return null;
      if (st.size > MAX_FILE_BYTES) return this.skip(rel, "larger than 1 MiB");
      const buf = await readFile(this.abs(rel));
      // pictures, fonts, PDFs, and text that isn't UTF-8 (e.g. Windows-1251, whose letters would turn into "?"):
      // shared byte for byte
      if (isBinary(buf)) return { content: buf.toString("base64"), sha: sha256(buf), binary: true };
      return { content: buf.toString("utf8"), sha: sha256(buf) };
    } catch {
      return null;
    }
  }

  private skip(rel: string, why: string): null {
    if (!this.skipped.has(rel)) {
      this.skipped.add(rel);
      this.log(`not syncing ${rel}: ${why}`);
    }
    return null;
  }

  private async exists(rel: string) {
    // only "there is no such file" counts as gone: one that is locked or can't be read right now wasn't deleted
    return stat(this.abs(rel)).then(() => true, (e) => e?.code !== "ENOENT" && e?.code !== "ENOTDIR");
  }

  /**
   * All the room's files gone from here at once (the folder emptied, moved, or on a disk that isn't connected) is far
   * more often an accident than a wish to delete the whole project for everybody: that isn't passed on.
   */
  private async emptied(): Promise<boolean> {
    const known = Object.keys(this.state.files).filter((f) => !this.ignore.ignores(f));
    if (known.length < 3) return false;
    for (const f of known) if (await this.exists(f)) return false;
    if (!this.saidEmptied) {
      this.saidEmptied = true;
      const m = `all ${known.length} shared files disappeared from this folder at once, so nothing was deleted in the room: teammates still have them, and they come back here when the AI is restarted in this folder. To really delete files for everyone, delete them in the room (collab_delete_file).`;
      this.log(m);
      this.notices.push(m);
    }
    return true;
  }
  private saidEmptied = false;

  private async walk(dir = ""): Promise<string[]> {
    const out: string[] = [];
    let entries;
    try {
      entries = await readdir(join(this.root, dir), { withFileTypes: true });
    } catch {
      return out;
    }
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (this.ignore.ignores(rel)) continue;
      if (e.isDirectory()) out.push(...(await this.walk(rel)));
      else if (e.isFile()) out.push(rel);
    }
    return out;
  }

  // ---- writing to disk ---------------------------------------------------------

  private async writeLocal(rel: string, content: string | Buffer, entry: Entry) {
    // update state first so the watcher recognises this write as ours
    const before = this.state.files[rel];
    this.state.files[rel] = entry;
    const tmp = this.abs(rel) + ".collab-tmp";
    try {
      await mkdir(dirname(this.abs(rel)), { recursive: true });
      await writeFile(tmp, content);
      await renameRetry(tmp, this.abs(rel));
    } catch (e) {
      // not written (the file is locked, the disk is full): the state must keep saying what's really on disk, or the
      // old content would later look like a local edit and be uploaded over the teammate's version
      if (before) this.state.files[rel] = before;
      else delete this.state.files[rel];
      await rm(tmp, { force: true }).catch(() => {});
      this.retry.add(rel);
      throw e;
    }
  }

  private async keepLocalCopy(rel: string, why: string) {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
    const copy = conflictName(rel, this.api.me, stamp);
    // the local version must be safe before the room's is written over it: if it can't be set aside, stop here
    await renameRetry(this.abs(rel), this.abs(copy)).catch(() => copyFile(this.abs(rel), this.abs(copy)));
    const note = `Conflict on ${rel} (${why}): the room's version is now in ${rel}; your local version was saved as ${copy}. Call collab_conflicts and merge the two into one version (the best of both), then delete the copy.`;
    this.notices.push(note);
    this.log(note);
  }

  private async download(rel: string, local: { sha: string } | null, depth = 0) {
    const pre = this.fetched.get(rel);
    this.fetched.delete(rel);
    const f = pre ?? (await this.api.readFile(rel));
    if (!f) return;
    let known: Entry | undefined = this.state.files[rel];
    if (local && local.sha !== f.sha && this.unsure.has(rel)) {
      // an earlier version of mine did get there, only its answer was lost: it's mine, not a teammate's, so go on from it
      const mine = await this.arrived(rel, known?.version ?? 0);
      if (mine) {
        known = this.state.files[rel] = mine;
        const now = mine.version === f.version && depth < 3 ? await this.readLocal(rel) : null;
        if (now) return this.upload(rel, now, depth + 1);
      }
    }
    if (local && local.sha !== f.sha && (!known || local.sha !== known.sha)) {
      // both changed it: combine the two when they touched different parts, like git does
      if (known && depth < 3) {
        const mine = await this.readLocal(rel);
        // pictures and other binary files can't be combined: the room's version wins and yours is kept aside
        const text = mine && !mine.binary && !f.binary;
        // no answer (the connection was cut) isn't "no such version": then it's tried again later, not called a conflict
        const base = text
          ? await this.api.readFile(rel, known.version).catch((e) => {
              if (e instanceof HubError && e.status >= 400 && e.status < 500) return null;
              throw e;
            })
          : null;
        const merged = mine && base && !base.binary ? merge3(base.content, mine.content, f.content) : null;
        if (mine && merged !== null) {
          await this.writeLocal(rel, merged, { version: f.version, sha: f.sha });
          const note = `Merged your changes to ${rel} with ${f.updatedBy}'s (you edited different parts): both are kept.`;
          this.notices.push(note);
          this.log(note);
          if (merged !== f.content) await this.upload(rel, { content: merged, sha: sha256(merged) }, depth + 1);
          return;
        }
      }
      await this.keepLocalCopy(rel, `changed both locally and by ${f.updatedBy}`);
    }
    await this.writeLocal(rel, f.binary ? Buffer.from(f.content, "base64") : f.content, { version: f.version, sha: f.sha });
    this.log(`↓ ${rel} v${f.version} (${f.updatedBy})`);
  }

  private holdBack(rel: string, sha: string, why: string) {
    if (this.blocked.get(rel) === sha) return;
    this.blocked.set(rel, sha);
    this.notices.push(why);
    this.log(why);
  }

  /** Send mode is on: local changes wait to be sent for review. */
  private holding(): boolean {
    return !!this.opts.sendMode?.();
  }

  /** What was sent for a file without an answer coming back (the connection was cut): the room may have it or not. */
  private unsure = new Map<string, Set<string>>();

  private sending(rel: string, sha: string) {
    const s = this.unsure.get(rel) ?? new Set();
    this.unsure.set(rel, s.add(sha));
  }

  /** The newest version in the room, after `since`, that is one of my unanswered ones. */
  private async arrived(rel: string, since: number): Promise<Entry | null> {
    const sent = this.unsure.get(rel);
    for (const v of await this.api.history(rel, 20)) {
      if (v.version <= since) break;
      if (v.deleted || v.author !== this.api.me) continue;
      const f = await this.api.readFile(rel, v.version);
      if (f && sent?.has(f.sha)) return { version: v.version, sha: f.sha };
    }
    return null;
  }

  private async upload(rel: string, local: Local, depth = 0) {
    if (this.holding()) return;
    const found = local.binary ? [] : findSecretsInFile(local.content, this.opts.secrets);
    if (found.length) {
      return this.holdBack(
        rel,
        local.sha,
        `Not shared: ${rel} contains what looks like a secret (${found.join(", ")}). Move it to .env (never synced) ` +
          `or, if it's a fake/test value, add a "collab:allow-secrets" comment to the file.`,
      );
    }
    this.blocked.delete(rel);
    const base = this.state.files[rel]?.version ?? 0;
    try {
      this.sending(rel, local.sha);
      const m = await this.api.writeFile(rel, local.content, { baseVersion: base, ...(local.binary ? { binary: true } : {}) });
      this.unsure.delete(rel);
      this.state.files[rel] = { version: m.version, sha: m.sha };
      this.log(`↑ ${rel} v${m.version}`);
    } catch (e) {
      if (e instanceof HubError && e.status === 422) return this.holdBack(rel, local.sha, `Not shared: ${e.message}`);
      if (e instanceof HubError && e.status === 426) {
        // tried again on every rescan, so it goes out as soon as the server is updated
        if (!this.oldHub) this.notices.push(`Pictures and other binary files (${rel}...) aren't shared yet: ${e.message}.`);
        this.oldHub = true;
        return this.skip(rel, e.message);
      }
      if (!(e instanceof ConflictError)) throw e;
      // someone else changed it first: merge, or take theirs and keep ours aside
      await this.download(rel, local, depth);
      this.unsure.delete(rel);
    }
  }

  private async removeRemote(rel: string) {
    if (this.holding()) return; // the deletion is sent with the other changes
    const known = this.state.files[rel];
    if (!known) return;
    try {
      await this.api.deleteFile(rel, { baseVersion: known.version });
      delete this.state.files[rel];
      this.log(`✕ ${rel} (deleted locally)`);
    } catch (e) {
      // the room didn't hear about it: the file stays known here, so the deletion is sent again (else it would come back)
      if (!(e instanceof ConflictError) && !(e instanceof HubError && e.status === 404)) throw e;
      delete this.state.files[rel];
      await this.download(rel, null); // changed remotely meanwhile: bring it back
    }
  }

  // ---- reconciliation -------------------------------------------------------------

  /** Full comparison of local folder, room and last known state (start-up). */
  private async reconcile() {
    const remote = new Map((await this.api.listFiles({ includeDeleted: true, binary: true })).map((f) => [f.path, f]));
    const localPaths = new Set(await this.walk());
    const all = new Set([...remote.keys(), ...localPaths, ...Object.keys(this.state.files)]);

    // first decide what each file needs, then move them in batches: a whole project in a few requests, not one each
    const downloads: [string, Local | null][] = [];
    const uploads: [string, Local][] = [];
    const removes: string[] = [];
    for (const rel of all) {
      if (this.ignore.ignores(rel)) continue;
      const r = remote.get(rel);
      const known = this.state.files[rel];
      const local = localPaths.has(rel) ? await this.readLocal(rel) : null;
      if (localPaths.has(rel) && !local) continue; // too large

      if (r && !r.deleted) {
        if (!local) {
          if (known && known.version === r.version) removes.push(rel); // deleted here while offline
          else downloads.push([rel, null]);
        } else if (local.sha === r.sha) {
          this.state.files[rel] = { version: r.version, sha: r.sha };
        } else if (known && local.sha === known.sha) {
          downloads.push([rel, local]); // only the room changed
        } else if (known && known.version === r.version) {
          uploads.push([rel, local]); // only we changed
        } else {
          downloads.push([rel, local]); // both changed (or first sync with different content)
        }
      } else {
        // not in the room, or deleted there
        if (local) {
          if (r?.deleted && known && local.sha === known.sha) {
            await rm(this.abs(rel), { force: true });
            delete this.state.files[rel];
            this.log(`✕ ${rel} (deleted in room)`);
          } else {
            delete this.state.files[rel];
            uploads.push([rel, local]);
          }
        } else {
          delete this.state.files[rel];
        }
      }
    }
    // (a folder that couldn't be read looks empty: only what really isn't there was deleted)
    if (removes.length && (await this.emptied())) downloads.push(...removes.splice(0).map((rel): [string, null] => [rel, null]));
    for (const rel of removes) if (!(await this.exists(rel))) await this.removeRemote(rel);
    await this.prefetch(downloads.map(([rel]) => rel));
    for (const [rel, local] of downloads) await this.download(rel, local);
    await this.uploadMany(uploads);
    await this.save();
  }

  /** Files read in batches ahead of download() (start-up), each used once. */
  private fetched = new Map<string, FileRecord>();

  private async prefetch(paths: string[]) {
    if (!this.api.readFiles || paths.length < 2) return;
    for (let i = 0; i < paths.length; i += BATCH_FILES) {
      try {
        for (const f of await this.api.readFiles(paths.slice(i, i + BATCH_FILES))) if ("content" in f) this.fetched.set(f.path, f);
      } catch {
        return; // an older hub, or it didn't answer: download() reads each file on its own
      }
    }
  }

  /** Upload many files with as few requests as the hub allows (one by one with a hub before 0.19). */
  private async uploadMany(list: [string, Local][]) {
    if (this.holding()) return;
    const ready: [string, Local][] = [];
    for (const [rel, local] of list) {
      const found = local.binary ? [] : findSecretsInFile(local.content, this.opts.secrets);
      if (found.length) await this.upload(rel, local); // says why it isn't shared
      else ready.push([rel, local]);
    }
    // bytes on the wire (a Cyrillic letter is two): what the hub's limit on a request counts
    const size = (l: Local) => (l.binary ? l.content.length : Buffer.byteLength(l.content));
    let i = 0;
    while (i < ready.length) {
      if (!this.api.writeFiles || ready.length - i < 2) break;
      if (size(ready[i][1]) > BATCH_BYTES) {
        await this.upload(ready[i][0], ready[i][1]); // a big file goes on its own
        i++;
        continue;
      }
      const chunk: [string, Local][] = [];
      let bytes = 0;
      while (i < ready.length && chunk.length < BATCH_FILES && bytes + size(ready[i][1]) <= BATCH_BYTES) {
        bytes += size(ready[i][1]);
        chunk.push(ready[i++]);
      }
      let results: BatchWriteResult[];
      for (const [rel, l] of chunk) this.sending(rel, l.sha);
      try {
        results = await this.api.writeFiles(chunk.map(([rel, l]) => ({ path: rel, content: l.content, baseVersion: this.state.files[rel]?.version ?? 0, ...(l.binary ? { binary: true } : {}) })));
      } catch {
        i -= chunk.length; // an older hub: the rest one by one
        break;
      }
      for (const [k, res] of results.entries()) {
        const [rel, local] = chunk[k];
        if ("ok" in res) {
          this.blocked.delete(rel);
          this.unsure.delete(rel);
          this.state.files[rel] = { version: res.ok.version, sha: res.ok.sha };
          this.log(`↑ ${rel} v${res.ok.version}`);
        } else await this.upload(rel, local); // a conflict, a refusal...: handled as for one file
      }
    }
    for (; i < ready.length; i++) await this.upload(ready[i][0], ready[i][1]);
  }

  /** Periodic safety net: catch local changes the watcher missed. */
  private async rescan() {
    // teammates' changes that couldn't be written here before
    for (const rel of [...this.retry]) {
      this.retry.delete(rel);
      try {
        await this.refetch(rel);
      } catch (e: any) {
        this.retry.add(rel);
        this.log(`can't update ${rel} yet: ${e?.message ?? e}`);
      }
    }
    const localPaths = new Set(await this.walk());
    const touched = new Map<string, string>();
    for (const rel of localPaths) {
      const st = await stat(this.abs(rel)).catch(() => null);
      const stamp = st ? `${st.mtimeMs}:${st.size}` : "";
      if (stamp && this.stamps.get(rel) === stamp) continue; // not touched since it was last in step
      touched.set(rel, stamp);
    }
    const settled = await this.onLocalChanges([...touched.keys()], false);
    for (const [rel, stamp] of touched) {
      if (settled.has(rel)) this.stamps.set(rel, stamp);
      else this.stamps.delete(rel);
    }
    const gone = Object.keys(this.state.files).some((rel) => !localPaths.has(rel) && !this.ignore.ignores(rel));
    if (gone && (await this.emptied())) return;
    this.saidEmptied = false;
    for (const rel of Object.keys(this.state.files)) {
      if (!localPaths.has(rel) && !this.ignore.ignores(rel) && !(await this.exists(rel))) await this.removeRemote(rel);
    }
    await this.save();
  }

  /** Bring one file up to the room's version (used after it couldn't be written). */
  private async refetch(rel: string) {
    const f = await this.api.readFile(rel);
    const known = this.state.files[rel];
    const local = (await this.exists(rel)) ? await this.readLocal(rel) : null;
    if (f) {
      if (!known || known.version < f.version || (local && local.sha !== f.sha && local.sha === known.sha)) await this.download(rel, local);
    } else if (known && local && local.sha === known.sha) {
      await rm(this.abs(rel), { force: true });
      delete this.state.files[rel];
    }
  }

  /**
   * Send local changes (many at once in as few requests as possible). Returns the files now settled: in step with the
   * room, or deliberately left out (too large, a secret...).
   */
  private async onLocalChanges(rels: string[], persist = true): Promise<Set<string>> {
    const settled = new Set<string>();
    if (this.stopped) return settled;
    const changed: [string, Local][] = [];
    let emptied: boolean | undefined;
    for (const rel of rels) {
      if (rel.endsWith(".collab-tmp")) continue;
      if (!(await this.exists(rel))) {
        this.stamps.delete(rel);
        if (this.state.files[rel] && !(emptied ??= await this.emptied())) await this.removeRemote(rel);
        settled.add(rel);
        continue;
      }
      const local = await this.readLocal(rel);
      if (local && local.sha !== this.state.files[rel]?.sha) changed.push([rel, local]);
      else settled.add(rel);
    }
    await this.uploadMany(changed);
    for (const [rel, local] of changed) {
      if (this.state.files[rel]?.sha === local.sha || this.blocked.get(rel) === local.sha) settled.add(rel);
    }
    if (persist) await this.save();
    return settled;
  }

  /** Wait, but not after stop(). */
  private sleep(ms: number) {
    return new Promise<void>((ok) => {
      const done = () => {
        clearTimeout(t);
        this.abort.signal.removeEventListener("abort", done);
        ok();
      };
      const t = setTimeout(done, ms);
      this.abort.signal.addEventListener("abort", done);
      if (this.abort.signal.aborted) done();
    });
  }

  // ---- remote events ----------------------------------------------------------

  private async pollLoop() {
    let cut = false;
    let failed = 0;
    while (!this.stopped) {
      try {
        const r = await this.api.updates({ since: this.state.cursor, includeOwn: true, wait: 25 }, this.abort.signal);
        // a teammate saved many files at once (switched a branch, a big change by their AI): fetch them in one go
        const puts = [...new Set(r.events.filter((e) => e.type === "file_put" && e.path && (this.state.files[e.path]?.version ?? 0) < (e.version ?? 0)).map((e) => e.path!))];
        if (puts.length > 1) await this.serial(() => this.prefetch(puts.filter((p) => !this.ignore.ignores(p))));
        for (const e of r.events) {
          try {
            this.opts.onEvent?.(e);
          } catch {}
          const ok = await this.serial(() => this.onRemoteEvent(e).then(() => true));
          // couldn't apply it (the file is locked, the room didn't answer): try that file again on the next rescan
          if (ok !== true && e.path) {
            this.retry.add(e.path);
            this.retrySoon();
          }
        }
        if (cut) {
          // back online: what changed here meanwhile goes out now
          cut = false;
          this.failures = 0;
          clearTimeout(this.again);
          this.again = undefined;
          void this.attempt(() => this.rescan());
        }
        failed = 0;
        this.state.cursor = r.cursor;
        if (r.events.length) await this.serial(() => this.save());
      } catch (e: any) {
        if (this.stopped) break;
        failed++;
        // removed from the room, or the server says when to come back: asking every few seconds would only use up its
        // free allowance. Otherwise a single cut connection: again right away; then every 3 seconds, after a minute 10.
        const out = e instanceof HubError && [401, 403, 404].includes(e.status);
        const wait = out ? Math.min(30_000 * failed, 300_000) : e instanceof HubError && e.status >= 429 ? Math.min((e.retryAfter ?? 15) * 1000, 300_000) : !cut ? 300 : failed < 20 ? 3000 : 10_000;
        if (failed < 5 || failed % 20 === 0) this.log(`hub unreachable (${e?.message ?? e}), retrying...`);
        await this.sleep(wait);
        cut = true;
      }
    }
  }

  private async onRemoteEvent(e: HubEvent) {
    if (!e.path || (e.type !== "file_put" && e.type !== "file_delete")) return;
    const rel = e.path;
    if (this.ignore.ignores(rel)) return;
    const known = this.state.files[rel];
    if (known && known.version >= (e.version ?? 0)) return; // already have it (often our own upload)
    const local = (await this.exists(rel)) ? await this.readLocal(rel) : null;

    if (e.type === "file_put") {
      await this.download(rel, local);
    } else {
      delete this.state.files[rel];
      if (local && known && local.sha === known.sha) {
        await rm(this.abs(rel), { force: true });
        this.log(`✕ ${rel} (deleted by ${e.author})`);
      } else if (local) {
        this.notices.push(`${e.author} deleted ${rel}, but you had local changes; it will be re-shared with your version.`);
      }
    }
  }
}
