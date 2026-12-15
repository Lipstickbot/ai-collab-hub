// Keeping a hub's data safe on free hosting, whose disk is wiped whenever the server restarts or falls asleep
// (Render's free plan, for example). The hub saves an encrypted copy of its database to a private GitHub repository
// when something changed (at most every few minutes, and when it is told to stop), and restores it when it starts with
// an empty disk. Nothing is readable without the secret: the copy is encrypted with a key derived from it.
//
//   COLLAB_BACKUP_REPO    owner/name of a private repository
//   COLLAB_BACKUP_TOKEN   a GitHub token that can read and write that repository's contents
//   COLLAB_BACKUP_SECRET  what the copy is encrypted with (default: COLLAB_ADMIN_TOKEN)
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

export interface BackupTarget {
  /** Where the copy lives, for messages. */
  name: string;
  load(): Promise<Buffer | null>;
  save(data: Buffer): Promise<void>;
}

export interface BackupOptions {
  target: BackupTarget;
  secret: string;
  /** Least time between two copies (ms). */
  everyMs?: number;
}

const MAGIC = Buffer.from("ACHB1");

function keyFor(secret: string) {
  return scryptSync(secret, "ai-collab-hub backup", 32);
}

export function sealBackup(db: Buffer, secret: string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyFor(secret), iv);
  const body = Buffer.concat([c.update(gzipSync(db)), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}

export function openBackup(data: Buffer, secret: string): Buffer {
  if (!data.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("not a collab hub backup");
  const iv = data.subarray(5, 17), tag = data.subarray(17, 33), body = data.subarray(33);
  const d = createDecipheriv("aes-256-gcm", keyFor(secret), iv);
  d.setAuthTag(tag);
  try {
    return gunzipSync(Buffer.concat([d.update(body), d.final()]));
  } catch {
    throw new Error("the backup can't be opened with this secret (was COLLAB_BACKUP_SECRET or COLLAB_ADMIN_TOKEN changed?)");
  }
}

/** A file in a GitHub repository, through GitHub's contents API. */
export function githubTarget(repo: string, token: string, path = "collab-hub.db.enc"): BackupTarget {
  const api = (process.env.COLLAB_GITHUB_API ?? "https://api.github.com").replace(/\/+$/, "");
  const url = `${api}/repos/${repo}/contents/${path}`;
  const headers = (accept: string) => ({
    authorization: `Bearer ${token}`,
    accept,
    "x-github-api-version": "2022-11-28",
    "user-agent": "ai-collab-hub",
  });
  let sha: string | undefined;
  const why = async (r: Response, what: string) =>
    new Error(`GitHub ${what} failed (HTTP ${r.status}): ${(await r.text().catch(() => "")).slice(0, 200)}`);
  const currentSha = async () => {
    const r = await fetch(url, { headers: headers("application/vnd.github.object"), signal: AbortSignal.timeout(30_000) });
    if (r.status === 404) return undefined;
    if (!r.ok) throw await why(r, "read");
    return ((await r.json()) as any).sha as string;
  };
  return {
    name: `github.com/${repo}`,
    async load() {
      const r = await fetch(url, { headers: headers("application/vnd.github.raw"), signal: AbortSignal.timeout(60_000) });
      if (r.status === 404) return null;
      if (!r.ok) throw await why(r, "download");
      return Buffer.from(await r.arrayBuffer());
    },
    async save(data) {
      for (let attempt = 0; ; attempt++) {
        if (sha === undefined) sha = await currentSha();
        const r = await fetch(url, {
          method: "PUT",
          headers: { ...headers("application/vnd.github+json"), "content-type": "application/json" },
          body: JSON.stringify({ message: "collab hub backup", content: data.toString("base64"), ...(sha ? { sha } : {}) }),
          signal: AbortSignal.timeout(60_000),
        });
        if (r.ok) {
          sha = ((await r.json()) as any)?.content?.sha;
          return;
        }
        // someone else changed it (or our sha is stale): read it again once
        if ((r.status === 409 || r.status === 422) && attempt === 0) {
          sha = undefined;
          continue;
        }
        throw await why(r, "upload");
      }
    },
  };
}

/** The backup configured by environment variables, if any. */
export function backupFromEnv(env = process.env): BackupOptions | null {
  const repo = env.COLLAB_BACKUP_REPO?.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/+$/, "");
  const token = env.COLLAB_BACKUP_TOKEN?.trim();
  if (!repo || !token) return null;
  const secret = env.COLLAB_BACKUP_SECRET || env.COLLAB_ADMIN_TOKEN;
  if (!secret) throw new Error("COLLAB_BACKUP_REPO is set: set COLLAB_ADMIN_TOKEN (or COLLAB_BACKUP_SECRET) too, to encrypt the backup");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`COLLAB_BACKUP_REPO must look like owner/name, not "${repo}"`);
  return { target: githubTarget(repo, token), secret, everyMs: Number(env.COLLAB_BACKUP_EVERY_MS || 5 * 60_000) };
}
