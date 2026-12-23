// The hub on Cloudflare: a Worker hands every request to one Durable Object, which keeps all rooms in its
// built-in SQLite database (free plan, nothing to back up: the data stays when it sleeps). Bundled into
// cloudflare/worker.mjs by scripts/bundle-cloudflare.mjs; deployed with the "Deploy to Cloudflare" button.
import { Store, type SqlDb } from "./store.js";
import { RoomService } from "./service.js";
import { failure, finish, hubApp, openRoutes, pathParts } from "./app.js";
import { HubError } from "../api.js";

/** The browser extension's selectors, put in by the bundler. */
declare const COLLAB_SITES_JSON: string;

// the parts of Cloudflare's types used here (no dependency on @cloudflare/workers-types)
interface SqlCursor {
  toArray(): Record<string, unknown>[];
  one(): Record<string, unknown>;
}
interface DurableObjectState {
  storage: { sql: { exec(query: string, ...bindings: unknown[]): SqlCursor }; transactionSync<T>(fn: () => T): T };
}
interface Env {
  HUB: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
  /** The password for creating rooms (a secret, set when deploying). */
  COLLAB_ADMIN_TOKEN?: string;
}

/** The Durable Object's SQLite, shaped like node:sqlite's, for Store. */
export function durableDb(state: DurableObjectState): SqlDb {
  const sql = state.storage.sql;
  const args = (a: unknown[]) => a.map((v) => (v === undefined ? null : typeof v === "boolean" ? Number(v) : v));
  return {
    exec: (q) => void sql.exec(q).toArray(),
    prepare: (q) => ({
      get: (...a) => sql.exec(q, ...args(a)).toArray()[0],
      all: (...a) => sql.exec(q, ...args(a)).toArray(),
      run: (...a) => {
        sql.exec(q, ...args(a)).toArray();
        const r = sql.exec("SELECT changes() AS c, last_insert_rowid() AS id").one();
        return { changes: Number(r.c), lastInsertRowid: Number(r.id) };
      },
    }),
    transaction: (fn) => state.storage.transactionSync(fn),
  };
}

/** The Worker's own address (https://<name>.<account>.workers.dev, or a custom domain). */
const baseUrl = (req: Request) => new URL(req.url).origin;
const sites = async () => COLLAB_SITES_JSON;
const log = (m: string) => console.log(m);

/** The Durable Object that holds every room. */
export class Hub {
  private app?: (req: Request) => Promise<Response>;
  constructor(private state: DurableObjectState, private env: Env) {}

  fetch(req: Request): Promise<Response> {
    // opened with the first request rather than when the object is made: if the database can't be opened right now (the
    // free allowance is used up), people are told so, and the next request tries again
    try {
      if (!this.app) {
        const store = new Store(durableDb(this.state));
        this.app = hubApp({
          store,
          svc: new RoomService(store),
          adminToken: this.env.COLLAB_ADMIN_TOKEN?.trim() || undefined,
          needsPassword: true,
          from: (r) => r.headers.get("cf-connecting-ip") ?? "",
          baseUrl,
          sites,
          log,
        });
      }
    } catch (e) {
      return Promise.resolve(failure(e, log));
    }
    return this.app(req);
  }
}

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Hand the request to the rooms' object; what only reads is tried again when Cloudflare restarts or moves it. */
async function toHub(req: Request, env: Env): Promise<Response> {
  for (let i = 0; ; i++) {
    try {
      // a new stub each time: one that failed stays broken
      return await env.HUB.get(env.HUB.idFromName("hub")).fetch(req);
    } catch (e: any) {
      if (req.method !== "GET" || !e?.retryable || e?.overloaded || i >= 2) throw e;
      await pause(100 * 2 ** i + Math.random() * 100);
    }
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(req.url);
      // room keys never travel unencrypted (wrangler dev on this computer aside)
      if (url.protocol === "http:" && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) {
        url.protocol = "https:";
        return finish(new Response(null, { status: 308, headers: { location: url.href } }));
      }
      // what needs no room data is answered here: it costs nothing and works even when the rooms can't be reached
      const open = await openRoutes(req, pathParts(url), { baseUrl, sites });
      const res = open ? finish(open) : await toHub(req, env);
      // a program of someone who was removed keeps asking for news: answered slowly, it can't use up the free allowance
      if ((res.status === 401 || res.status === 404) && Number(url.searchParams.get("wait")) > 0) await pause(20_000);
      if (url.protocol !== "https:") return res;
      const h = new Headers(res.headers);
      h.set("strict-transport-security", "max-age=31536000");
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
    } catch (e: any) {
      return failure(e instanceof HubError || !(e?.retryable || e?.remote || e?.overloaded) ? e : Object.assign(new Error(String(e?.message ?? e)), { retryable: true }), log);
    }
  },
};
