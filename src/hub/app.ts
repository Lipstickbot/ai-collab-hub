// The hub's HTTP routes as one function from a standard Request to a Response, so the same code serves rooms
// from a computer or a server (node:http, see server.ts) and from Cloudflare (cloudflare/worker.ts).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { HubError } from "../api.js";
import { projectBriefing, registerCollabTools, serverInstructions } from "../mcp/tools.js";
import { joinPage } from "./page.js";
import { MEMORY_PATH, MEMORY_TEMPLATE } from "../memory.js";
import { RoomService } from "./service.js";
import { ConflictError, sameText, sha256, Store, type Who } from "./store.js";
import { VERSION } from "../version.js";
import { buildContext } from "../context.js";
import { zipChunks } from "../zip.js";
import { signAddress } from "../rendezvous.js";
import { randomBytes } from "node:crypto";
import { Attempts, cleanName, hostingError, pageHeaders, reservedName, SAFE_HEADERS } from "./guard.js";
import { oauthMetadata, oauthRoute, validAccess } from "./oauth.js";

export interface HubAppOptions {
  store: Store;
  svc: RoomService;
  /** If set, creating rooms requires `Authorization: Bearer <adminToken>`. */
  adminToken?: string;
  /** This hub is on the open internet: without a password nobody creates rooms (rather than everybody). */
  needsPassword?: boolean;
  /** Who is asking (their address), to limit wrong passwords. */
  from?: (req: Request) => string;
  /** The hub's public address, used in invite links. */
  baseUrl: (req: Request) => string;
  /** The browser extension's page selectors (extension/sites.json). */
  sites: () => Promise<string | Uint8Array>;
  log?: (msg: string) => void;
}

const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
  "access-control-expose-headers": "mcp-session-id, www-authenticate",
};

/** The headers every answer has. */
export function finish(res: Response): Response {
  const all = (h: Headers) => {
    for (const [k, v] of Object.entries({ ...CORS, ...SAFE_HEADERS })) h.set(k, v);
    if (!h.has("cache-control")) h.set("cache-control", "no-store");
  };
  // the MCP transport's responses can't always be changed: copy them when needed
  try {
    all(res.headers);
    return res;
  } catch {
    const h = new Headers(res.headers);
    all(h);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }
}

/** What to answer when something went wrong. Details of unexpected errors go to the hub's log, not to the caller. */
export function failure(err: any, log: (m: string) => void): Response {
  const known = err instanceof HubError ? err : hostingError(err);
  if (!known) log(`error: ${err?.stack ?? err}`);
  else if (known !== err) log(`hosting: ${err?.message ?? err}`);
  const res = json(known?.status ?? 500, { error: known?.message ?? "something went wrong on the server (its log says what)" });
  if (known?.retryAfter) res.headers.set("retry-after", String(known.retryAfter));
  return finish(res);
}

/** The path's parts, or a 400 when it isn't a proper address. */
export function pathParts(url: URL): string[] {
  try {
    return url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    throw new HubError(400, "not a proper address");
  }
}

/**
 * What needs no room data: the health check, the room's page (its key is read from the link by the browser only) and the
 * extension's selectors. On Cloudflare the Worker answers these itself, without waking the rooms' database.
 */
export async function openRoutes(req: Request, parts: string[], o: Pick<HubAppOptions, "baseUrl" | "sites">): Promise<Response | null> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-max-age": "86400" } });

  // GET /  -> health
  if (parts.length === 0) return json(200, { name: "ai-collab-hub", version: VERSION, ok: true });

  // GET /join/:room  -> human-friendly page (the key is read from the URL fragment client-side)
  if (parts[0] === "join" && parts.length === 2 && req.method === "GET") {
    if (!/^[\w-]{1,64}$/.test(parts[1])) throw new HubError(404, "not a room's link");
    const nonce = randomBytes(16).toString("base64");
    const baseUrl = o.baseUrl(req);
    return new Response(joinPage(parts[1], baseUrl, nonce), { headers: pageHeaders(nonce, baseUrl) });
  }

  // GET /extension/sites.json  -> page selectors for the browser extension (lets a hub upgrade fix a
  // site redesign for every extension user, without waiting for a new extension release)
  if (parts[0] === "extension" && parts[1] === "sites.json" && parts.length === 2 && req.method === "GET") {
    return new Response((await o.sites()) as BodyInit, { headers: { "content-type": "application/json", "cache-control": "max-age=3600" } });
  }
  if (!["api", "mcp", "gemini", ".well-known"].includes(parts[0])) throw new HubError(404, "not found");
  return null;
}

export function hubApp(o: HubAppOptions): (req: Request) => Promise<Response> {
  const { store, svc } = o;
  const log = o.log ?? (() => {});
  const attempts = new Attempts();

  return async (req) => {
    try {
      return finish(await handle(req));
    } catch (err: any) {
      return failure(err, log);
    }
  };

  /** Whether the request has the server's password; a wrong one counts against the address it came from. */
  function hasPassword(req: Request): boolean {
    const given = bearer(req);
    if (!o.adminToken) return !o.needsPassword;
    if (!given) return false;
    const from = o.from?.(req) ?? "";
    attempts.check(from);
    if (sameText(sha256(given), sha256(o.adminToken))) return true;
    attempts.wrong(from);
    return false;
  }

  /**
   * The name someone acts under. Personal access: the name it was made for. The owner and holders of the team link say
   * who they are, but nobody can pass for the hub, nor (with the team link, which anyone may have) for someone else.
   */
  function actingAs(roomId: string, who: Who, said: string): string {
    const name = "name" in who ? who.name : cleanName(said);
    if (/^hub$/i.test(name)) return `${name} (guest)`;
    if (who.role !== "guest" || !name) return name;
    return store.nameTaken(roomId, name) ? `${name.slice(0, 57)} (link)` : name;
  }

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const parts = pathParts(url);
    const open = await openRoutes(req, parts, o);
    if (open) return open;
    const baseUrl = o.baseUrl(req);

    // /mcp/:room/:key  -> remote MCP endpoint (Streamable HTTP, stateless)
    if (parts[0] === "mcp") return handleMcp(req, url, parts);

    // /gemini/:room/:key  -> the same for the Gemini app, which insists on signing in (see oauth.ts)
    if (parts[0] === "gemini" || (parts[0] === ".well-known" && parts[2] === "gemini")) return handleGemini(req, url, parts, baseUrl);

    // GET /api/server  -> whether rooms can be created here with this password (for /collab:server)
    if (parts[0] === "api" && parts[1] === "server" && parts.length === 2 && req.method === "GET") {
      return json(200, { name: "ai-collab-hub", version: VERSION, needsPassword: !!o.adminToken || !!o.needsPassword, canCreate: hasPassword(req) });
    }

    if (parts[0] !== "api" || parts[1] !== "rooms") throw new HubError(404, "not found");

    // POST /api/rooms  -> create a room
    if (parts.length === 2 && req.method === "POST") {
      if (!hasPassword(req)) {
        throw o.adminToken
          ? new HubError(401, "admin token required to create rooms")
          : new HubError(403, "this server has no password yet, so nobody can create rooms on it: set COLLAB_ADMIN_TOKEN in its settings (Cloudflare: Workers > this Worker > Settings > Variables and Secrets)");
      }
      const body = await readJson(req);
      const name = String(body?.name ?? "").trim().slice(0, 100) || "untitled";
      const { id, key } = store.createRoom(name);
      // start every room with an empty memory file, so it shows up in everyone's folder
      await svc.api(id, "hub", "hub").writeFile(MEMORY_PATH, MEMORY_TEMPLATE, { summary: "project memory created" });
      log(`room created: ${id}`);
      return json(201, { id, key, name, invite: `${baseUrl}/join/${id}#${key}` });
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
    const manager = who.role === "owner" || who.role === "admin";
    const myName = actingAs(roomId, who, decoded(req.headers.get("x-collab-name") ?? ""));
    if (who.role === "owner" && myName && req.headers.get("x-collab-client") !== "web") store.noteOwner(roomId, myName);
    const teamInvite = (token: string) => `${baseUrl}/join/${roomId}#${token}`;
    const say = (m: string) => svc.api(roomId, "hub", "hub").send(m);

    // routes that don't need a participant name
    switch (route) {
      case "GET /whoami":
        return json(200, {
          role: who.role,
          name: "name" in who ? who.name : null,
          room: { id: room.id, name: room.name },
          // names already in use, so a newcomer can pick a free one without asking
          taken: [...new Set([...store.members(roomId).map((m) => m.name), ...store.invitedNames(roomId)])].filter((n) => n !== "hub"),
        });
      case "GET /rendezvous":
        // everyone in the room gets the room's public key, to find the room again when its address changes
        return json(200, { pub: store.roomKeys(roomId).pub });
      case "POST /announce": {
        // the computer hosting the room has a new public address: sign it, to post where friends' computers look
        ownerOnly();
        const u = String((await readJson(req))?.url ?? "").trim().replace(/\/+$/, "");
        if (!/^https?:\/\/[^\s/]+$/i.test(u)) throw new HubError(400, "url must be an address like https://name.example.com");
        const k = store.roomKeys(roomId);
        return json(200, { pub: k.pub, message: signAddress(roomId, k.priv, u) });
      }
      case "GET /invites":
        managerOnly();
        return json(200, store.listInvites(roomId));
      case "GET /team":
        return json(200, { you: { role: who.role, name: myName || null }, people: store.team(roomId) });
      case "GET /team-link":
        managerOnly();
        return json(200, { token: store.teamLink(roomId), invite: teamInvite(store.teamLink(roomId)) });
      case "POST /team-link": {
        managerOnly();
        const token = store.resetTeamLink(roomId);
        log(`team link replaced in ${roomId}`);
        return json(200, { token, invite: teamInvite(token) });
      }
      case "POST /join-self": {
        // a guest (holder of the team link) gets their own personal access, so the owner and admins can manage them
        if (who.role !== "guest") throw new HubError(400, "only needed when joining with the team link");
        const wanted = cleanName((await readJson(req))?.name).slice(0, 60);
        if (!wanted) throw new HubError(400, "a name is required");
        const taken = new Set(["hub", "viewer"]);
        for (const n of store.team(roomId).filter((p) => p.role !== "removed").map((p) => p.name.toLowerCase())) taken.add(n);
        let n = wanted;
        for (let i = 2; taken.has(n.toLowerCase()); i++) n = `${wanted} ${i}`;
        const token = store.addMember(roomId, n, "team");
        log(`someone joined ${roomId} with the team link`);
        return json(201, { name: n, token });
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
        return json(200, { name: n, admin: on });
      }
      case "POST /invites": {
        managerOnly();
        const n = cleanName((await readJson(req))?.name);
        if (!n || n.length > 64) throw new HubError(400, "a name (1-64 chars) is required");
        if (reservedName(n)) throw new HubError(400, `"${n}" is a name the room itself uses: pick another one`);
        const token = store.addMember(roomId, n);
        log(`personal invite issued in ${roomId}`);
        return json(201, { name: n, token, invite: `${baseUrl}/join/${roomId}#${token}` });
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
        return json(200, { revoked, teamLink: token ? teamInvite(token) : null });
      }
      case "DELETE /": {
        ownerOnly();
        // the name is asked for so that nothing deletes a room by mistake
        if (cleanName((await readJson(req))?.name) !== cleanName(room.name)) throw new HubError(400, `to delete this room for good, give its name: "${room.name}"`);
        store.deleteRoom(roomId);
        svc.forget(roomId);
        log(`room deleted: ${roomId}`);
        return json(200, { deleted: true });
      }
      case "POST /rotate-key":
        ownerOnly();
        log(`room key rotated for ${roomId}`);
        return json(200, { key: store.rotateKey(roomId) });
      case "GET /archive.zip": {
        // one file after the other: a big project doesn't have to fit in the server's memory
        const entries = function* () {
          for (const m of store.listFiles(roomId)) {
            const f = store.getFile(roomId, m.path);
            if (f) yield { path: f.path, content: f.binary ? Buffer.from(f.content, "base64") : f.content, mtime: new Date(f.updatedAt) };
          }
        };
        const chunks = zipChunks(entries());
        const zip = new ReadableStream<Uint8Array>({
          pull(c) {
            const next = chunks.next();
            if (next.done) c.close();
            else c.enqueue(new Uint8Array(next.value));
          },
          cancel: () => void chunks.return(undefined),
        });
        return new Response(zip, {
          headers: {
            "content-type": "application/zip",
            "content-disposition": `attachment; filename="${room.name.replace(/[^\w.-]+/g, "_") || "project"}.zip"`,
          },
        });
      }
    }

    // members and admins always act under the name their invite was issued for; owners and guests say who they are
    const name = myName;
    const client = req.headers.get("x-collab-client") ? String(req.headers.get("x-collab-client")).slice(0, 40) : null;
    const api = svc.api(roomId, name, client, manager);

    switch (route) {
      case "GET /status":
        return json(200, await api.status());
      case "GET /events": {
        return json(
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
        return json(201, await api.send((await readJson(req))?.text));
      case "POST /join":
        return json(201, await api.join());
      case "GET /files":
        return json(200, await api.listFiles({ includeDeleted: q.get("includeDeleted") === "1", binary: q.get("binary") === "1" }));
      case "GET /file": {
        const f = await api.readFile(q.get("path") ?? "", num("version"));
        // clients before 0.17 don't ask for binary files: to them a picture isn't there (rather than text to save)
        return f && (!f.binary || q.get("binary") === "1") ? json(200, f) : json(404, { error: "file not found" });
      }
      case "PUT /file":
      case "PUT /blob": {
        // binary files have their own address, so a client can tell a hub that can't keep them (404) from one that can
        const b = await readJson(req);
        try {
          return json(200, await api.writeFile(b?.path ?? "", b?.content, { baseVersion: b?.baseVersion, summary: b?.summary, binary: route === "PUT /blob" }));
        } catch (e) {
          if (e instanceof ConflictError) return json(409, { error: "conflict", current: e.current });
          throw e;
        }
      }
      case "POST /files/read":
        return json(200, await api.readFiles!((await readJson(req))?.paths));
      case "POST /files/write":
        return json(200, await api.writeFiles!((await readJson(req))?.files));
      case "GET /history":
        return json(200, await api.history(q.get("path") ?? "", num("limit")));
      case "POST /restore": {
        const b = await readJson(req);
        return json(200, await api.restore(b?.path ?? "", Number(b?.version)));
      }
      case "POST /rollback": {
        const b = (await readJson(req)) ?? {};
        return json(200, await api.rollback!(b.to, { apply: b.apply === true }));
      }
      case "DELETE /file":
        try {
          return json(200, await api.deleteFile(q.get("path") ?? "", { baseVersion: num("baseVersion"), summary: q.get("summary") ?? undefined }));
        } catch (e) {
          if (e instanceof ConflictError) return json(409, { error: "conflict", current: e.current });
          throw e;
        }
      case "POST /chat":
        return json(201, await api.logChat((await readJson(req))?.entries));
      case "GET /chat":
        return json(200, await api.chatHistory({ limit: num("limit"), author: q.get("author") ?? undefined }));
      case "POST /retract":
        return json(200, await api.retract((await readJson(req))?.seqs));
      case "GET /memory":
        return json(200, await api.memory());
      case "POST /memory":
        return json(200, await api.updateMemory(await readJson(req)));
      case "GET /context": {
        // the catch-up block a web chat pastes into its prompt (see extension/); one cursor per chat
        const chat = (q.get("chat") ?? "web").slice(0, 80);
        const mem = q.get("memory");
        return json(
          200,
          await buildContext(api, {
            reader: `${name}:chat:${chat}`,
            memory: mem === "always" || mem === "never" ? mem : "fresh",
            audience: "chat",
            peek: q.get("peek") === "1",
          }),
        );
      }
      case "GET /briefing":
        // everything about the project in one text, for an AI that can't connect (pasted into any chat, see the page)
        return json(200, { text: await projectBriefing(api) });
      case "GET /proposals":
        return json(200, await api.proposals!({ all: q.get("all") === "1" }));
      case "POST /proposals": {
        const b = (await readJson(req)) ?? {};
        return json(201, await api.propose!(b.title, b.files));
      }
      case "GET /proposal":
        return json(200, await api.proposal!(Number(q.get("id"))));
      case "POST /proposal": {
        const b = (await readJson(req)) ?? {};
        return json(200, await api.decideProposal!(Number(b.id), b.action, b.note));
      }
      case "GET /tasks":
        return json(200, await api.tasks());
      case "POST /tasks": {
        const b = (await readJson(req)) ?? {};
        return json(201, await api.plan(b.tasks, { coordinate: b.coordinate, replace: b.replace }));
      }
      case "POST /autopilot":
        return json(200, await api.setAutopilot(!!(await readJson(req))?.on));
      case "POST /optimize": {
        const b = (await readJson(req)) ?? {};
        return json(200, await api.optimize!({ apply: b.apply === true, tasks: b.tasks, auto: typeof b.auto === "boolean" ? b.auto : undefined, manager }));
      }
      case "GET /contributions":
        return json(200, await api.contributions());
      case "POST /task": {
        const b = (await readJson(req)) ?? {};
        return json(200, await api.updateTask(Number(b.id), { action: b.action, note: b.note, assignee: b.assignee }));
      }
      case "GET /diff":
        return json(200, { diff: await api.diff(q.get("path") ?? "", num("from") ?? 0, num("to")) });
    }
    throw new HubError(404, "not found");
  }

  async function handleGemini(req: Request, url: URL, parts: string[], baseUrl: string): Promise<Response> {
    // the metadata is asked for at /.well-known/<document>/gemini/:room/:key, by some at /gemini/:room/:key/.well-known/<document>
    const [doc, [, roomId = "", key = "", action = "", sub = ""]] = parts[0] === ".well-known" ? [parts[1], parts.slice(2)] : ["", parts];
    const who = store.auth(roomId, key);
    const room = store.getRoom(roomId);
    if (!who || !room || !("name" in who)) throw new HubError(401, "invalid room or key (or your access to this room was removed)");
    const address = `${baseUrl}/gemini/${encodeURIComponent(roomId)}/${encodeURIComponent(key)}`;
    if (doc || action === ".well-known") return oauthMetadata(doc || sub, address, room.name);
    if (action) return oauthRoute(req, action, key, { room: room.name, name: who.name });
    if (!validAccess(key, bearer(req))) {
      return new Response(JSON.stringify({ error: "invalid_token", error_description: "sign in first" }), {
        status: 401,
        headers: {
          "content-type": "application/json",
          "www-authenticate": `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource/gemini/${encodeURIComponent(roomId)}/${encodeURIComponent(key)}"`,
        },
      });
    }
    url.searchParams.set("client", "gemini");
    return handleMcp(req, url, ["mcp", roomId, key]);
  }

  async function handleMcp(req: Request, url: URL, parts: string[]): Promise<Response> {
    // /mcp/:room/:key  or  /mcp/:room with "Authorization: Bearer <key>"
    const roomId = parts[1];
    const key = parts[2] ?? bearer(req) ?? "";
    const who = roomId ? store.auth(roomId, key) : null;
    if (!who) throw new HubError(401, "invalid room or key (or your access to this room was removed)");
    if (req.method !== "POST") {
      return new Response(null, { status: 405, headers: { allow: "POST" } });
    }
    const name = actingAs(roomId, who, url.searchParams.get("name") ?? decoded(req.headers.get("x-collab-name") ?? ""));
    if (!name) throw new HubError(400, "add ?name=YourName to the MCP URL so teammates know who you are");
    const client = url.searchParams.get("client") ?? "remote-mcp";
    const api = svc.api(roomId, name, client, who.role === "owner" || who.role === "admin");
    const toolOpts = { reader: `${name}:mcp`, autoChat: () => url.searchParams.get("chat") === "auto" };

    const mcp = new McpServer({ name: "ai-collab-hub", version: VERSION }, { instructions: serverInstructions(api, toolOpts) });
    registerCollabTools(mcp, api, toolOpts);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await mcp.connect(transport);
    try {
      return await transport.handleRequest(req, { parsedBody: await readJson(req) });
    } finally {
      void transport.close();
      void mcp.close();
    }
  }

}

/** A header's value that may be percent-encoded (names in any language). */
function decoded(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function bearer(req: Request): string | undefined {
  const h = req.headers.get("authorization");
  return h?.startsWith("Bearer ") ? h.slice(7).trim() : undefined;
}

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

async function readJson(req: Request, limit = 2 * 1024 * 1024): Promise<any> {
  if (Number(req.headers.get("content-length") ?? 0) > limit) throw new HubError(413, "request body too large");
  const buf = req.body ? new Uint8Array(await req.arrayBuffer()) : new Uint8Array();
  if (buf.length > limit) throw new HubError(413, "request body too large");
  if (!buf.length) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(buf));
  } catch {
    throw new HubError(400, "invalid JSON body");
  }
}
