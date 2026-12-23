// The hub: a small HTTP server that hosts rooms, the REST API, and a remote MCP endpoint.
import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { RoomService } from "./service.js";
import { Store } from "./store.js";
import { openNodeDb } from "./sqlite-node.js";
import { hubApp } from "./app.js";
import { openBackup, sealBackup, type BackupOptions } from "./backup.js";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// next to the extension in the repository / npm package, or next to the bundled CLI in the Claude Code plugin
const SITES_FILE = [new URL("../../extension/sites.json", import.meta.url), new URL("./sites.json", import.meta.url)]
  .map((u) => fileURLToPath(u))
  .find((f) => existsSync(f)) ?? "";

export interface HubOptions {
  port: number;
  host?: string;
  dbFile: string;
  /** Public base URL used in invite links (defaults to http://host:port). */
  publicUrl?: string;
  /** If set, creating rooms requires `Authorization: Bearer <adminToken>`. */
  adminToken?: string;
  /** Selectors for the browser extension (default: the bundled extension/sites.json). Raise its "version" to override. */
  sitesFile?: string;
  log?: (msg: string) => void;
  /** Keep an encrypted copy of the database elsewhere, and restore it when starting with an empty disk. */
  backup?: BackupOptions;
}

/** Restore the database from its backup when this hub starts with none (free hosting wipes the disk). */
async function restore(opts: HubOptions, log: (m: string) => void) {
  const b = opts.backup!;
  const { stat, writeFile, mkdir } = await import("node:fs/promises");
  const { dirname } = await import("node:path");
  const size = await stat(opts.dbFile).then((s) => s.size, () => 0);
  if (size > 0) return;
  let data: Buffer | null = null;
  for (let i = 0; ; i++) {
    try {
      data = await b.target.load();
      break;
    } catch (e: any) {
      // starting empty and then saving over a good copy would lose everything: never do that
      if (i >= 4) throw new Error(`can't read the backup at ${b.target.name}, so the hub won't start empty: ${e?.message ?? e}`);
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  if (!data) return log(`no backup at ${b.target.name} yet: starting fresh`);
  const db = openBackup(data, b.secret);
  await mkdir(dirname(opts.dbFile), { recursive: true });
  await writeFile(opts.dbFile, db);
  log(`restored the data from the backup at ${b.target.name} (${Math.round(db.length / 1024)} KB)`);
}

export async function startHub(opts: HubOptions): Promise<{ server: Server; url: string; close: () => Promise<void>; backupNow: () => Promise<boolean> }> {
  const log = opts.log ?? (() => {});
  if (opts.backup) await restore(opts, log);
  const store = new Store(openNodeDb(opts.dbFile));
  const svc = new RoomService(store);

  // save a copy when something changed, at most every few minutes, and when stopping
  let backedUp = -1;
  let saving: Promise<boolean> | null = null;
  const backupNow = (): Promise<boolean> => {
    const b = opts.backup;
    if (!b) return Promise.resolve(false);
    if (saving) return saving;
    const n = store.changeCount();
    if (n === backedUp) return Promise.resolve(false);
    saving = (async () => {
      const { mkdtemp, readFile, rm } = await import("node:fs/promises");
      const { tmpdir } = await import("node:os");
      const { join } = await import("node:path");
      const dir = await mkdtemp(join(tmpdir(), "collab-backup-"));
      try {
        store.snapshotTo(join(dir, "db"));
        await b.target.save(sealBackup(await readFile(join(dir, "db")), b.secret));
        backedUp = n;
        return true;
      } catch (e: any) {
        log(`backup to ${b.target.name} failed: ${e?.message ?? e}`);
        return false;
      } finally {
        await rm(dir, { recursive: true, force: true });
        saving = null;
      }
    })();
    return saving;
  };
  const backupTimer = opts.backup ? setInterval(() => void backupNow(), opts.backup.everyMs ?? 5 * 60_000) : null;
  backupTimer?.unref();

  let baseUrl = opts.publicUrl?.replace(/\/+$/, "") ?? "";
  const app = hubApp({
    store,
    svc,
    adminToken: opts.adminToken,
    from: (req) => req.headers.get(FROM) ?? "",
    baseUrl: () => baseUrl,
    sites: () => readFile(opts.sitesFile ?? SITES_FILE),
    log,
  });
  const server = createServer((req, res) => {
    serveNode(app, req, res).catch((err) => {
      log(`error: ${err?.stack ?? err}`);
      if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: "internal error" }));
      else res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(opts.port, opts.host ?? "0.0.0.0", resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : opts.port;
  const url = `http://${opts.host && opts.host !== "0.0.0.0" ? opts.host : "localhost"}:${port}`;
  baseUrl ||= url;

  return {
    server,
    url: baseUrl,
    backupNow,
    close: () =>
      new Promise<void>((resolve) => {
        if (backupTimer) clearInterval(backupTimer);
        server.closeAllConnections();
        server.close(async () => {
          await saving;
          await backupNow();
          store.close();
          resolve();
        });
      }),
  };
}

/** The header serveNode puts the caller's address in (whatever the caller wrote there is dropped). */
const FROM = "x-collab-from";

/** The caller's address; behind a tunnel or a host's proxy, what the nearest one says it is. */
function callerOf(req: IncomingMessage): string {
  const ip = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  if (!/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$|f[cd])/i.test(ip)) return ip;
  return String(req.headers["x-forwarded-for"] ?? "").split(",").pop()!.trim() || ip;
}

/** Hand a node:http request to the app and write its answer back. */
async function serveNode(app: (req: Request) => Promise<Response>, req: IncomingMessage, res: ServerResponse) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) headers.append(k, one);
  }
  headers.set(FROM, callerOf(req));
  let body: Buffer | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      // the app answers 413 for anything over its own limits; don't hold more than that in memory
      if (size > 8 * 1024 * 1024) {
        res.writeHead(413, { "content-type": "application/json" }).end(JSON.stringify({ error: "request body too large" }));
        req.destroy();
        return;
      }
      chunks.push(c as Buffer);
    }
    body = Buffer.concat(chunks);
  }
  const answer = await app(new Request(new URL(req.url ?? "/", "http://localhost"), { method: req.method, headers, body: body as BodyInit | undefined }));
  const out: Record<string, string> = {};
  answer.headers.forEach((v, k) => (out[k] = v));
  res.writeHead(answer.status, out);
  if (answer.body) for await (const c of answer.body as any) res.write(c);
  res.end();
}
