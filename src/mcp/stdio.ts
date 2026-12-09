// Local MCP server (stdio) started by Claude Code, Gemini CLI, Cursor, Claude Desktop, Codex...
// It talks to the hub over HTTP and, by default, live-syncs the project folder with the room.
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { HubClient } from "../client.js";
import { loadConfig } from "../config.js";
import { FolderSync } from "../sync.js";
import { VERSION } from "../version.js";
import { registerCollabTools, serverInstructions } from "./tools.js";

export async function runStdioServer(opts: { dir?: string; sync: boolean }) {
  const cfg = loadConfig(opts.dir);
  const conn = { ...cfg };
  const api = new HubClient(conn);
  const logFile = join(cfg.root, ".collab", "sync.log");
  // stdout belongs to the MCP protocol: log to stderr and a file only
  const log = (m: string) => {
    const line = `[${new Date().toISOString()}] ${m}`;
    process.stderr.write(line + "\n");
    try { appendFileSync(logFile, line + "\n"); } catch { /* ignore */ }
  };

  let sync: FolderSync | undefined;
  if (opts.sync) {
    sync = new FolderSync(api, cfg.room, cfg.root, { log, secrets: cfg.secrets });
    sync.start().catch((e) => log(`sync failed to start: ${e?.message ?? e}`));
  }

  const toolOpts = {
    reader: `${cfg.name}:agent`, // shared with the Claude Code hook, so updates are shown once
    syncedFolder: sync ? cfg.root : undefined,
    takeNotices: () => (sync ? sync.notices.splice(0) : []),
    memoryOnFirstUpdate: true,
    shareChat: cfg.shareChat,
    // hooks set up by `collab-hub setup` share the chat of these clients automatically
    autoChat: () => !!conn.client && cfg.captured.some((k) => conn.client!.toLowerCase().includes(k)),
  };
  const server = new McpServer({ name: "ai-collab-hub", version: VERSION }, { instructions: serverInstructions(api, toolOpts) });
  registerCollabTools(server, api, toolOpts);

  // Tell teammates which AI we are (claude-code, gemini-cli, cursor, ...), as reported by the client.
  server.server.oninitialized = () => {
    const info = server.server.getClientVersion();
    if (!conn.client && info?.name) conn.client = info.name.slice(0, 40);
  };

  const shutdown = async () => {
    await sync?.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.stdin.on("close", shutdown);

  await server.connect(new StdioServerTransport());
}
