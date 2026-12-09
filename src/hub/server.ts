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

export interface HubOptions {
  port: number;
  host?: string;
  dbFile: string;
  /** Public base URL used in invite links (defaults to http://host:port). */
  publicUrl?: string;
  /** If set, creating rooms requires `Authorization: Bearer <adminToken>`. */
  adminToken?: string;
  log?: (msg: string) => void;
}

export async function startHub(opts: HubOptions): Promise<{ server: Server; url: string; close: () => Promise<void> }> {
  const store = new Store(opts.dbFile);
  const svc = new RoomService(store);
  const log = opts.log ?? (() => {});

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

    // /mcp/:room/:key  -> remote MCP endpoint (Streamable HTTP, stateless)
    if (parts[0] === "mcp") return handleMcp(req, res, url, parts);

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

    // everything else is per room and needs the room key
    const roomId = parts[2];
    if (!roomId) throw new HubError(404, "not found");
    if (!store.getRoom(roomId)) throw new HubError(404, "room not found");
    if (!store.checkKey(roomId, bearer(req) ?? "")) throw new HubError(401, "invalid room key");
    const name = decodeURIComponent(String(req.headers["x-collab-name"] ?? "")).trim();
    const client = req.headers["x-collab-client"] ? String(req.headers["x-collab-client"]).slice(0, 40) : null;
    const api = svc.api(roomId, name, client);
    const route = `${req.method} /${parts.slice(3).join("/")}`;
    const q = url.searchParams;
    const num = (k: string) => (q.has(k) && q.get(k) !== "" ? Number(q.get(k)) : undefined);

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
      case "GET /diff":
        return sendJson(res, 200, { diff: await api.diff(q.get("path") ?? "", num("from") ?? 0, num("to")) });
    }
    throw new HubError(404, "not found");
  }

  async function handleMcp(req: IncomingMessage, res: ServerResponse, url: URL, parts: string[]) {
    // /mcp/:room/:key  or  /mcp/:room with "Authorization: Bearer <key>"
    const roomId = parts[1];
    const key = parts[2] ?? bearer(req) ?? "";
    if (!roomId || !store.getRoom(roomId) || !store.checkKey(roomId, key)) throw new HubError(401, "invalid room or key");
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST" });
      return void res.end();
    }
    const name = (url.searchParams.get("name") ?? req.headers["x-collab-name"]?.toString() ?? "").trim();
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
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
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
