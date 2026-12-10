// Only one process may sync a folder: two would upload the same change twice and report false conflicts.
// Your AI's MCP server, `collab-hub start` and `collab-hub sync` can all be running for one folder, so the first
// one takes a lock (.collab/sync.lock) and the others wait, taking over if it stops.
import { readFileSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { FolderSync } from "./sync.js";

const lockPath = (root: string) => join(root, ".collab", "sync.lock");

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === "EPERM";
  }
}

/** Take the folder's sync lock. Returns the pid holding it if another live process has it, else null (it's ours). */
export function tryLock(root: string): number | null {
  mkdirSync(join(root, ".collab"), { recursive: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      writeFileSync(lockPath(root), JSON.stringify({ pid: process.pid }), { flag: "wx" });
      return null;
    } catch (e: any) {
      if (e?.code !== "EEXIST") throw e;
    }
    let pid = 0;
    try {
      pid = Number(JSON.parse(readFileSync(lockPath(root), "utf8")).pid) || 0;
    } catch { /* half-written or garbage: treat as stale */ }
    if (pid === process.pid) return null;
    if (pid && alive(pid)) return pid;
    try {
      unlinkSync(lockPath(root)); // stale: its process is gone
    } catch { /* someone else removed it */ }
  }
  return -1;
}

export function releaseLock(root: string) {
  try {
    if (Number(JSON.parse(readFileSync(lockPath(root), "utf8")).pid) === process.pid) unlinkSync(lockPath(root));
  } catch { /* not ours or gone */ }
}

/**
 * Keeps trying to become the folder's syncer: as soon as the folder is connected to a room and no other process
 * syncs it, starts `make()`. Retries every few seconds (also after a failed start, e.g. the hub was unreachable).
 */
export class GuardedSync {
  sync: FolderSync | null = null;
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private busy = false;
  private lockedRoot: string | null = null;
  private waitingFor: number | null = null;

  constructor(
    private root: () => string | null,
    private make: () => FolderSync,
    private log: (m: string) => void,
    private everyMs = 3000,
  ) {}

  async start() {
    process.once("exit", () => this.lockedRoot && releaseLock(this.lockedRoot));
    await this.tick();
    this.timer = setInterval(() => void this.tick(), this.everyMs);
  }

  private async tick() {
    if (this.sync || this.stopped || this.busy) return;
    const root = this.root();
    if (!root) return;
    this.busy = true;
    try {
      const other = tryLock(root);
      if (other !== null) {
        if (this.waitingFor !== other) this.log(`another collab-hub process (pid ${other}) already syncs ${root}; this one takes over if it stops`);
        this.waitingFor = other;
        return;
      }
      this.lockedRoot = root;
      const s = this.make();
      try {
        await s.start();
        this.sync = s;
        this.waitingFor = null;
      } catch (e: any) {
        this.log(`sync could not start (${e?.message ?? e}); retrying`);
        await s.stop().catch(() => {});
        releaseLock(root);
        this.lockedRoot = null;
      }
    } finally {
      this.busy = false;
    }
  }

  /** Start over with fresh settings (the folder rejoined with a new invite). */
  async restart() {
    const s = this.sync;
    this.sync = null;
    await s?.stop().catch(() => {});
    if (this.lockedRoot) releaseLock(this.lockedRoot);
    this.lockedRoot = null;
    await this.tick();
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.sync?.stop();
    if (this.lockedRoot) releaseLock(this.lockedRoot);
  }
}
