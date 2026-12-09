// Where connection details live: <project>/.collab/config.json (written by `collab-hub join`),
// overridable with environment variables. The file contains the room key: never commit it.
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseInvite, type Connection } from "./client.js";

export interface ProjectConfig extends Connection {
  /** Folder that is synced with the room (the one containing .collab/). */
  root: string;
  /** Share my conversation with my AI with the room (default true). */
  shareChat: boolean;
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

export function loadConfig(start = process.cwd()): ProjectConfig {
  const env = process.env;
  const root = env.COLLAB_DIR ? resolve(env.COLLAB_DIR) : findProjectRoot(start);
  let file: Partial<Connection> & { shareChat?: boolean } = {};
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
  return { hub: c.hub, room: c.room, key: c.key, name: c.name, client: c.client, root: root ?? resolve(start), shareChat };
}

export async function saveConfig(root: string, c: Connection & { shareChat?: boolean }) {
  await mkdir(join(root, ".collab"), { recursive: true });
  const data = { hub: c.hub, room: c.room, key: c.key, name: c.name, shareChat: c.shareChat !== false };
  await writeFile(join(root, ".collab", "config.json"), JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  await writeFile(join(root, ".collab", ".gitignore"), "*\n");
}

/** Read-modify-write a JSON file, creating it if needed. */
export async function updateJson(file: string, fn: (data: any) => void) {
  let data: any = {};
  try {
    data = JSON.parse(await readFile(file, "utf8"));
  } catch { /* new file */ }
  fn(data);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(data, null, 2) + "\n");
}
