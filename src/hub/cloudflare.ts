// The hub on Cloudflare: a Worker hands every request to one Durable Object, which keeps all rooms in its
// built-in SQLite database (free plan, nothing to back up: the data stays when it sleeps). Bundled into
// cloudflare/worker.mjs by scripts/bundle-cloudflare.mjs; deployed with the "Deploy to Cloudflare" button.
import { Store, type SqlDb } from "./store.js";
import { RoomService } from "./service.js";
import { hubApp } from "./app.js";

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

/** The Durable Object that holds every room. */
export class Hub {
  private app: (req: Request) => Promise<Response>;
  constructor(state: DurableObjectState, env: Env) {
    const store = new Store(durableDb(state));
    this.app = hubApp({
      store,
      svc: new RoomService(store),
      adminToken: env.COLLAB_ADMIN_TOKEN?.trim() || undefined,
      // the Worker's own address (https://<name>.<account>.workers.dev, or a custom domain)
      baseUrl: (req) => new URL(req.url).origin,
      sites: async () => COLLAB_SITES_JSON,
      log: (m) => console.log(m),
    });
  }
  fetch(req: Request): Promise<Response> {
    return this.app(req);
  }
}

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return env.HUB.get(env.HUB.idFromName("hub")).fetch(req);
  },
};
