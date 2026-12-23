// Where connection details live: <project>/.collab/config.json (written by `collab-hub join`),
// overridable with environment variables. The file contains the room key: never commit it.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { parseInvite, type Connection } from "./client.js";
import { looksRandom } from "./redact.js";

export interface ProjectConfig extends Connection {
  /** Folder that is synced with the room (the one containing .collab/). */
  root: string;
  /** Share my conversation with my AI with the room (default true). */
  shareChat: boolean;
  /** Secret values from this project's .env files: masked in everything shared, files containing them aren't synced. */
  secrets: string[];
  /** AI tools whose chat is shared automatically by hooks in this folder (set by `setup`). */
  captured: string[];
  /** Address friends use to reach a hub this computer hosts (LAN or tunnel), if different from `hub`. */
  publicHub?: string;
  /** My AI moves on to my next task by itself when it finishes one (Claude Code). Off unless turned on. */
  autopilot?: boolean;
}

const SECRET_KEY_NAME = /(key|token|secret|pass|pwd|auth|credential|private|dsn|cookie|session|salt|signing|webhook)/i;

/** Collect secret-looking values from .env, .env.local, .env.production, ... in the project root. */
export function loadLocalSecrets(root: string): string[] {
  const out = new Set<string>();
  let names: string[] = [];
  try {
    names = readdirSync(root).filter((n) => /^\.env(\..+)?$/.test(n) || n === ".dev.vars");
  } catch {
    return [];
  }
  for (const n of names) {
    let text = "";
    try {
      text = readFileSync(join(root, n), "utf8");
    } catch {
      continue;
    }
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/);
      if (!m) continue;
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      else v = v.replace(/\s+#.*$/, "");
      if (v.length < 6) continue;
      if (SECRET_KEY_NAME.test(m[1]) || looksRandom(v) || /:\/\/[^\s:/@]+:[^\s@]+@/.test(v)) out.add(v);
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

export function findProjectRoot(start: string): string | null {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, ".collab", "config.json"))) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/**
 * Whether this folder is in send mode: its changes go to the room only when sent for review (collab_send), not live.
 * Read from .collab/config.json ("sendMode": true), again only when the file changed.
 */
const sendModeCache = new Map<string, { mtime: number; on: boolean }>();
export function sendModeOn(root: string): boolean {
  const file = join(root, ".collab", "config.json");
  try {
    const mtime = statSync(file).mtimeMs;
    const hit = sendModeCache.get(root);
    if (hit && hit.mtime === mtime) return hit.on;
    const on = JSON.parse(readFileSync(file, "utf8")).sendMode === true;
    sendModeCache.set(root, { mtime, on });
    return on;
  } catch {
    return false;
  }
}

export function loadConfig(start = process.cwd()): ProjectConfig {
  const env = process.env;
  const root = env.COLLAB_DIR ? resolve(env.COLLAB_DIR) : findProjectRoot(start);
  let file: Partial<Connection> & { shareChat?: boolean; captured?: string[]; publicHub?: string; autopilot?: boolean; rendezvous?: string } = {};
  if (root && existsSync(join(root, ".collab", "config.json"))) {
    file = JSON.parse(readFileSync(join(root, ".collab", "config.json"), "utf8"));
  }
  const fromInvite = env.COLLAB_INVITE ? parseInvite(env.COLLAB_INVITE) : {};
  const c = {
    ...file,
    ...fromInvite,
    ...(env.COLLAB_HUB ? { hub: env.COLLAB_HUB } : {}),
    ...(env.COLLAB_ROOM ? { room: env.COLLAB_ROOM } : {}),
    ...(env.COLLAB_KEY ? { key: env.COLLAB_KEY } : {}),
    ...(env.COLLAB_NAME ? { name: env.COLLAB_NAME } : {}),
    ...(env.COLLAB_CLIENT ? { client: env.COLLAB_CLIENT } : {}),
  };
  if (!c.hub || !c.room || !c.key || !c.name) {
    throw new Error(
      "Not connected to a room. Run `collab-hub join <invite-link> --name <you>` in your project folder " +
        "(or set COLLAB_INVITE and COLLAB_NAME).",
    );
  }
  const shareChat = env.COLLAB_SHARE_CHAT ? !/^(0|false|off|no)$/i.test(env.COLLAB_SHARE_CHAT) : file.shareChat !== false;
  const dir = root ?? resolve(start);
  return { hub: c.hub, room: c.room, key: c.key, name: c.name, client: c.client, root: dir, shareChat, secrets: loadLocalSecrets(dir), captured: file.captured ?? [], publicHub: file.publicHub, autopilot: file.autopilot === true, rendezvous: typeof file.rendezvous === "string" ? file.rendezvous : undefined };
}

export async function saveConfig(root: string, c: Omit<Connection, "secrets"> & { shareChat?: boolean }) {
  await mkdir(join(root, ".collab"), { recursive: true });
  let prev: any = {};
  try {
    prev = JSON.parse(readFileSync(join(root, ".collab", "config.json"), "utf8"));
  } catch { /* new */ }
  const data = { ...prev, hub: c.hub, room: c.room, key: c.key, name: c.name, shareChat: c.shareChat !== false };
  await writeAtomic(join(root, ".collab", "config.json"), JSON.stringify(data, null, 2) + "\n", 0o600);
  await writeFile(join(root, ".collab", ".gitignore"), "*\n");
}

/**
 * Remember the room's public key in the folder's config, so this computer can find the room by itself when the room's
 * address changes (a tunnel reopened). Asked once; hubs older than 0.12 don't have one.
 */
export async function rememberRendezvous(root: string, api: { rendezvousKey(): Promise<string | null> }): Promise<string | null> {
  const file = join(root, ".collab", "config.json");
  let cur: any = {};
  try {
    cur = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (cur.rendezvous) return cur.rendezvous;
  const pub = await api.rendezvousKey().catch(() => null);
  if (pub) await updateJson(file, (d) => void (d.rendezvous = pub)).catch(() => {});
  return pub;
}

/** Settings for this computer (not one folder): ~/.collab-hub/settings.json. */
export interface UserSettings {
  /** The team's own server: new rooms are created there instead of on this computer. */
  server?: string;
  /** Its password (the server's COLLAB_ADMIN_TOKEN). */
  serverPassword?: string;
  /** false: no notifications on the screen when teammates change something (on by default). */
  notify?: boolean;
}

export function userSettingsFile(): string {
  return join(process.env.COLLAB_HOME ?? join(homedir(), ".collab-hub"), "settings.json");
}

export function userSettings(): UserSettings {
  try {
    return JSON.parse(readFileSync(userSettingsFile(), "utf8"));
  } catch {
    return {};
  }
}

/** Read-modify-write a JSON file, creating it if needed. */
export async function updateJson(file: string, fn: (data: any) => void) {
  let data: any = {};
  for (let i = 0; ; i++) {
    try {
      data = JSON.parse(await readFile(file, "utf8"));
      break;
    } catch (e: any) {
      if (e?.code === "ENOENT") break; // a new file
      // busy (Windows, another process replacing it) or caught half-written: never write a nearly empty file over
      // it, that would forget the room it belongs to
      if (i >= 10) throw new Error(`can't read ${file}: ${e?.message ?? e}`);
      await new Promise((r) => setTimeout(r, 30 * (i + 1)));
    }
  }
  fn(data);
  await mkdir(dirname(file), { recursive: true });
  await writeAtomic(file, JSON.stringify(data, null, 2) + "\n");
}

/**
 * Replace a file's content in one step (write a temporary file, then rename it over), so another process reading it
 * at the same moment (the sync, a hook, the tunnel watchdog) never sees it half written. Keeps the file's permissions.
 */
export async function writeAtomic(file: string, text: string, mode?: number) {
  const m = mode ?? (await stat(file).then((s) => s.mode & 0o777).catch(() => undefined));
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(tmp, text, m === undefined ? {} : { mode: m });
  for (let i = 0; ; i++) {
    try {
      return await rename(tmp, file);
    } catch (e: any) {
      // Windows refuses while another process has the file open: wait a moment, and in the end write it in place
      if (i < 5 && (e?.code === "EPERM" || e?.code === "EACCES" || e?.code === "EBUSY")) await new Promise((r) => setTimeout(r, 20 * (i + 1)));
      else {
        await rm(tmp, { force: true });
        return writeFile(file, text, m === undefined ? {} : { mode: m });
      }
    }
  }
}
