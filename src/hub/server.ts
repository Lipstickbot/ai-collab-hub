// The hub: a small HTTP server that hosts rooms, the REST API, and a remote MCP endpoint.
import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { HubError } from "../api.js";
import { registerCollabTools, serverInstructions } from "../mcp/tools.js";
import { joinPage } from "./page.js";
import { MEMORY_PATH, MEMORY_TEMPLATE } from "../memory.js";
import { RoomService } from "./service.js";
import { ConflictError, Store } from "./store.js";
import { VERSION } from "../version.js";
import { buildContext } from "../context.js";
import { zipFiles } from "../zip.js";
import { signAddress } from "../rendezvous.js";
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
  const store = new Store(opts.dbFile);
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

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      const status = err instanceof HubError ? err.status : 500;
      if (status === 500) log(`error: ${err?.stack ?? err}`);
      if (!res.headersSent) sendJson(res, status, { error: err?.message ?? "internal error" });
      else res.end();
    });
  });

  let baseUrl = opts.publicUrl?.replace(/\/+$/, "") ?? "";

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "*");
    res.setHeader("access-control-allow-methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("access-control-expose-headers", "mcp-session-id");
    if (req.method === "OPTIONS") return void res.writeHead(204).end();

    // GET /  -> health
    if (parts.length === 0) return sendJson(res, 200, { name: "ai-collab-hub", version: VERSION, ok: true });

    // GET /join/:room  -> human-friendly page (the key is read from the URL fragment client-side)
    if (parts[0] === "join" && parts.length === 2 && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return void res.end(joinPage(parts[1], baseUrl));
    }

    // GET /extension/sites.json  -> page selectors for the browser extension (lets a hub upgrade fix a
    // site redesign for every extension user, without waiting for a new extension release)
    if (parts[0] === "extension" && parts[1] === "sites.json" && parts.length === 2 && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "max-age=3600" });
      return void res.end(await readFile(opts.sitesFile ?? SITES_FILE));
    }

    // /mcp/:room/:key  -> remote MCP endpoint (Streamable HTTP, stateless)
    if (parts[0] === "mcp") return handleMcp(req, res, url, parts);

    // GET /api/server  -> whether rooms can be created here with this password (for /collab:server)
    if (parts[0] === "api" && parts[1] === "server" && parts.length === 2 && req.method === "GET") {
      return sendJson(res, 200, { name: "ai-collab-hub", version: VERSION, needsPassword: !!opts.adminToken, canCreate: !opts.adminToken || bearer(req) === opts.adminToken });
    }

    if (parts[0] !== "api" || parts[1] !== "rooms") throw new HubError(404, "not found");

    // POST /api/rooms  -> create a room
    if (parts.length === 2 && req.method === "POST") {
      if (opts.adminToken && bearer(req) !== opts.adminToken) throw new HubError(401, "admin token required to create rooms");
      const body = await readJson(req);
      const name = String(body?.name ?? "").trim().slice(0, 100) || "untitled";
      const { id, key } = store.createRoom(name);
      // start every room with an empty memory file, so it shows up in everyone's folder
      await svc.api(id, "hub", "hub").writeFile(MEMORY_PATH, MEMORY_TEMPLATE, { summary: "project memory created" });
      log(`room created: ${id} "${name}"`);
      return sendJson(res, 201, { id, key, name, invite: `${baseUrl}/join/${id}#${key}` });
    }

    // everything else is per room and needs the room key or a personal invite token
    const roomId = parts[2];
    if (!roomId) throw new HubError(404, "not found");
    const room = store.getRoom(roomId);
    if (!room) throw new HubError(404, "room not found");
    const who = store.auth(roomId, bearer(req) ?? "");
    if (!who) {
      if (store.wasRevoked(roomId, bearer(req) ?? "")) {
        throw new HubError(401, "your access to this room was removed by the room's owner or an admin; ask them for a new invite link");
      }
      throw new HubError(401, "invalid room key");
    }
    const route = `${req.method} /${parts.slice(3).join("/")}`;
    const q = url.searchParams;
    const num = (k: string) => (q.has(k) && q.get(k) !== "" ? Number(q.get(k)) : undefined);
    const ownerOnly = () => {
      if (who.role !== "owner") throw new HubError(403, "only the room's owner can do this");
    };
    // the owner and the admins they chose manage the team
    const managerOnly = () => {
      if (who.role !== "owner" && who.role !== "admin") {
        throw new HubError(403, "only the room's owner or an admin can do this; ask them to make you an admin if you need to");
      }
    };
    const myName = "name" in who ? who.name : decodeURIComponent(String(req.headers["x-collab-name"] ?? "")).trim();
    if (who.role === "owner" && myName && req.headers["x-collab-client"] !== "web") store.noteOwner(roomId, myName);
    const teamInvite = (token: string) => `${baseUrl}/join/${roomId}#${token}`;
    const say = (m: string) => svc.api(roomId, "hub", "hub").send(m);

    // routes that don't need a participant name
    switch (route) {
      case "GET /whoami":
        return sendJson(res, 200, {
          role: who.role,
          name: "name" in who ? who.name : null,
          room: { id: room.id, name: room.name },
          // names already in use, so a newcomer can pick a free one without asking
          taken: [...new Set([...store.members(roomId).map((m) => m.name), ...store.invitedNames(roomId)])].filter((n) => n !== "hub"),
        });
      case "GET /rendezvous":
        // everyone in the room gets the room's public key, to find the room again when its address changes
        return sendJson(res, 200, { pub: store.roomKeys(roomId).pub });
      case "POST /announce": {
        // the computer hosting the room has a new public address: sign it, to post where friends' computers look
        ownerOnly();
        const u = String((await readJson(req))?.url ?? "").trim().replace(/\/+$/, "");
        if (!/^https?:\/\/[^\s/]+$/i.test(u)) throw new HubError(400, "url must be an address like https://name.example.com");
        const k = store.roomKeys(roomId);
        return sendJson(res, 200, { pub: k.pub, message: signAddress(roomId, k.priv, u) });
      }
      case "GET /invites":
        managerOnly();
        return sendJson(res, 200, store.listInvites(roomId));
      case "GET /team":
        return sendJson(res, 200, { you: { role: who.role, name: myName || null }, people: store.team(roomId) });
      case "GET /team-link":
        managerOnly();
        return sendJson(res, 200, { token: store.teamLink(roomId), invite: teamInvite(store.teamLink(roomId)) });
      case "POST /team-link": {
        managerOnly();
        const token = store.resetTeamLink(roomId);
        log(`team link replaced in ${roomId}`);
        return sendJson(res, 200, { token, invite: teamInvite(token) });
      }
      case "POST /join-self": {
        // a guest (holder of the team link) gets their own personal access, so the owner and admins can manage them
        if (who.role !== "guest") throw new HubError(400, "only needed when joining with the team link");
        const wanted = String((await readJson(req))?.name ?? "").trim().slice(0, 64);
        if (!wanted) throw new HubError(400, "a name is required");
        const taken = new Set(store.team(roomId).filter((p) => p.role !== "removed").map((p) => p.name.toLowerCase()));
        let n = wanted;
        for (let i = 2; taken.has(n.toLowerCase()); i++) n = `${wanted} ${i}`;
        const token = store.addMember(roomId, n, "team");
        log(`"${n}" joined ${roomId} with the team link`);
        return sendJson(res, 201, { name: n, token });
      }
      case "POST /admins": {
        const b = (await readJson(req)) ?? {};
        const n = String(b.name ?? "").trim();
        const on = b.admin !== false;
        if (on) managerOnly();
        else if (!(who.role === "owner" || (who.role === "admin" && who.name === n))) {
          throw new HubError(403, "only the room's owner can take away someone's admin role");
        }
        if (!store.hasAccess(roomId, n)) {
          throw new HubError(
            400,
            `${n || "That person"} has no personal access to this room (they joined with the owner's own link, or aren't in the room). ` +
              `Send them the team link or a personal invite, and make them an admin once they're in with it.`,
          );
        }
        if (store.isAdmin(roomId, n) !== on) {
          store.setAdmin(roomId, n, on);
          await say(on ? `(${n} is now an admin of this room)` : `(${n} is no longer an admin of this room)`);
        }
        return sendJson(res, 200, { name: n, admin: on });
      }
      case "POST /invites": {
        managerOnly();
        const n = String((await readJson(req))?.name ?? "").trim();
        if (!n || n.length > 64) throw new HubError(400, "a name (1-64 chars) is required");
        const token = store.addMember(roomId, n);
        log(`personal invite issued in ${roomId} for "${n}"`);
        return sendJson(res, 201, { name: n, token, invite: `${baseUrl}/join/${roomId}#${token}` });
      }
      case "POST /revoke": {
        managerOnly();
        const n = String((await readJson(req))?.name ?? "").trim();
        if (store.isAdmin(roomId, n) && who.role !== "owner" && n !== myName) {
          throw new HubError(403, `${n} is an admin: only the room's owner can remove an admin`);
        }
        const { revoked, viaTeam } = store.revokeMember(roomId, n);
        if (revoked) await say(`(${n} was removed from this room)`);
        // they still hold the team link they came in with: replace it, so they can't simply join again
        const token = viaTeam ? store.resetTeamLink(roomId) : null;
        return sendJson(res, 200, { revoked, teamLink: token ? teamInvite(token) : null });
      }
      case "POST /rotate-key":
        ownerOnly();
        log(`room key rotated for ${roomId}`);
        return sendJson(res, 200, { key: store.rotateKey(roomId) });
      case "GET /archive.zip": {
        const files = store.listFiles(roomId).map((f) => store.getFile(roomId, f.path)!).filter(Boolean);
        const zip = zipFiles(files.map((f) => ({ path: f.path, content: f.content, mtime: new Date(f.updatedAt) })));
        res.writeHead(200, {
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="${room.name.replace(/[^\w.-]+/g, "_") || "project"}.zip"`,
        });
        return void res.end(zip);
      }
    }

    // members and admins always act under the name their invite was issued for; owners and guests say who they are
    const name = myName;
    const client = req.headers["x-collab-client"] ? String(req.headers["x-collab-client"]).slice(0, 40) : null;
    const api = svc.api(roomId, name, client);

    switch (route) {
      case "GET /status":
        return sendJson(res, 200, await api.status());
      case "GET /events": {
        return sendJson(
          res,
          200,
          await api.updates({
            since: num("since"),
            reader: q.get("reader") ?? undefined,
            includeOwn: q.get("includeOwn") === "1",
            wait: num("wait"),
            limit: num("limit"),
            peek: q.get("peek") === "1",
          }),
        );
      }
      case "POST /messages":
        return sendJson(res, 201, await api.send((await readJson(req))?.text));
      case "POST /join":
        return sendJson(res, 201, await api.join());
      case "GET /files":
        return sendJson(res, 200, await api.listFiles({ includeDeleted: q.get("includeDeleted") === "1" }));
      case "GET /file": {
        const f = await api.readFile(q.get("path") ?? "", num("version"));
        return f ? sendJson(res, 200, f) : sendJson(res, 404, { error: "file not found" });
      }
      case "PUT /file": {
        const b = await readJson(req);
        try {
          return sendJson(res, 200, await api.writeFile(b?.path ?? "", b?.content, { baseVersion: b?.baseVersion, summary: b?.summary }));
        } catch (e) {
          if (e instanceof ConflictError) return sendJson(res, 409, { error: "conflict", current: e.current });
          throw e;
        }
      }
      case "DELETE /file":
        try {
          return sendJson(res, 200, await api.deleteFile(q.get("path") ?? "", { baseVersion: num("baseVersion"), summary: q.get("summary") ?? undefined }));
        } catch (e) {
          if (e instanceof ConflictError) return sendJson(res, 409, { error: "conflict", current: e.current });
          throw e;
        }
      case "POST /chat":
        return sendJson(res, 201, await api.logChat((await readJson(req))?.entries));
      case "GET /chat":
        return sendJson(res, 200, await api.chatHistory({ limit: num("limit"), author: q.get("author") ?? undefined }));
      case "POST /retract":
        return sendJson(res, 200, await api.retract((await readJson(req))?.seqs));
      case "GET /memory":
        return sendJson(res, 200, await api.memory());
      case "POST /memory":
        return sendJson(res, 200, await api.updateMemory(await readJson(req)));
      case "GET /context": {
        // the catch-up block a web chat pastes into its prompt (see extension/); one cursor per chat
        const chat = (q.get("chat") ?? "web").slice(0, 80);
        const mem = q.get("memory");
        return sendJson(
          res,
          200,
          await buildContext(api, {
            reader: `${name}:chat:${chat}`,
            memory: mem === "always" || mem === "never" ? mem : "fresh",
            audience: "chat",
            peek: q.get("peek") === "1",
          }),
        );
      }
      case "GET /tasks":
        return sendJson(res, 200, await api.tasks());
      case "POST /tasks": {
        const b = (await readJson(req)) ?? {};
        return sendJson(res, 201, await api.plan(b.tasks, { coordinate: b.coordinate, replace: b.replace }));
      }
      case "POST /autopilot":
        return sendJson(res, 200, await api.setAutopilot(!!(await readJson(req))?.on));
      case "GET /contributions":
        return sendJson(res, 200, await api.contributions());
      case "POST /task": {
        const b = (await readJson(req)) ?? {};
        return sendJson(res, 200, await api.updateTask(Number(b.id), { action: b.action, note: b.note, assignee: b.assignee }));
      }
      case "GET /diff":
        return sendJson(res, 200, { diff: await api.diff(q.get("path") ?? "", num("from") ?? 0, num("to")) });
    }
    throw new HubError(404, "not found");
  }

  async function handleMcp(req: IncomingMessage, res: ServerResponse, url: URL, parts: string[]) {
    // /mcp/:room/:key  or  /mcp/:room with "Authorization: Bearer <key>"
    const roomId = parts[1];
    const key = parts[2] ?? bearer(req) ?? "";
    const who = roomId ? store.auth(roomId, key) : null;
    if (!who) throw new HubError(401, "invalid room or key (or your access to this room was removed)");
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST" });
      return void res.end();
    }
    const name =
      "name" in who ? who.name : (url.searchParams.get("name") ?? req.headers["x-collab-name"]?.toString() ?? "").trim();
    if (!name) throw new HubError(400, "add ?name=YourName to the MCP URL so teammates know who you are");
    const client = url.searchParams.get("client") ?? "remote-mcp";
    const api = svc.api(roomId, name, client);
    const toolOpts = { reader: `${name}:mcp`, autoChat: () => url.searchParams.get("chat") === "auto" };

    const mcp = new McpServer({ name: "ai-collab-hub", version: VERSION }, { instructions: serverInstructions(api, toolOpts) });
    registerCollabTools(mcp, api, toolOpts);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close();
      mcp.close();
    });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, await readJson(req));
  }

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

function bearer(req: IncomingMessage): string | undefined {
  const h = req.headers.authorization;
  return h?.startsWith("Bearer ") ? h.slice(7).trim() : undefined;
}

function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(data));
}

async function readJson(req: IncomingMessage, limit = 2 * 1024 * 1024): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HubError(413, "request body too large");
    chunks.push(c as Buffer);
  }
  if (!size) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HubError(400, "invalid JSON body");
  }
}
