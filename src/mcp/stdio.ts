// Local MCP server (stdio) started by Claude Code, Gemini CLI, Cursor, Claude Desktop, Codex...
// It talks to the hub over HTTP and, by default, live-syncs the project folder with the room.
// It also runs in a folder that isn't connected yet (as installed by the Claude Code plugin or the Gemini CLI
// extension for every project): the tools then explain how to connect, and it connects as soon as the folder is
// joined (`collab-hub start` / `join`, or the /collab:start and /collab:join commands).
import { appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { RootsListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { ChatEntry, MemoryUpdate, RoomApi, UpdatesOptions } from "../api.js";
import { HubClient } from "../client.js";
import { findProjectRoot, loadConfig, rememberRendezvous, sendModeOn, type ProjectConfig } from "../config.js";
import { notifierFor, type Notifier } from "../notify.js";
import { FolderSync } from "../sync.js";
import { GuardedSync } from "../sync-guard.js";
import { VERSION } from "../version.js";
import { registerCollabTools, serverInstructions } from "./tools.js";
import { registerRoomTools } from "./room-tools.js";

export const NOT_CONNECTED =
  "This project folder isn't connected to a collaboration room yet. To work on it together with other people " +
  "and their AIs: start a room (collab_start_room, or /collab:start) or join a teammate's room with their invite " +
  "link (collab_join_room, or /collab:join <link>).";

export async function runStdioServer(opts: { dir?: string; sync: boolean }) {
  // Our Gemini CLI extension, imported into Antigravity (agy plugin import gemini): --dir then names the folder the import
  // was run in, whatever project is open, and the hooks don't run. Go by the folder Antigravity tells us instead.
  const imported = /[\\/]\.gemini[\\/]config[\\/]plugins[\\/]ai-collab-hub[\\/]/.test(process.argv[1] ?? "");
  if (imported) {
    opts = { ...opts, dir: undefined };
    process.env.COLLAB_WAIT_FOR_FOLDER = "1";
    delete process.env.COLLAB_PLUGIN;
  }
  // the project folder: --dir, else where the AI tool started us, else (see useClientFolder) the folder it has open
  let dir = resolve(opts.dir ?? process.cwd());
  // Antigravity starts us in the plugin's own folder and tells the project's folder a moment later: until then, none
  let folderKnown = !!opts.dir || process.env.COLLAB_WAIT_FOR_FOLDER !== "1";
  // a background job that fails (a network hiccup while reposting the room's address...) must not take the AI's
  // collab tools down with it: note it and go on
  process.on("unhandledRejection", (e: any) => process.stderr.write(`collab: ${e?.message ?? e}\n`));
  void import("../update-check.js").then((u) => u.checkForUpdate()); // in the background: tools mention a newer release
  let cfg: ProjectConfig | null = null;
  let client: string | undefined; // the AI client's name, reported at MCP initialization
  let api: HubClient | null = null;
  let conn: (ProjectConfig & { client?: string }) | null = null; // HubClient keeps a reference: client name fills in later

  /** Load the folder's room settings if it has been joined since we last looked. */
  const connect = (): HubClient | null => {
    if (api) return api;
    if (!folderKnown || (!findProjectRoot(dir) && !process.env.COLLAB_INVITE)) return null;
    try {
      cfg = loadConfig(dir);
    } catch {
      return null;
    }
    conn = { ...cfg, client: cfg.client ?? client };
    api = new HubClient(conn);
    log(`connected to room ${cfg.room} on ${cfg.hub} as ${cfg.name}`);
    // so this computer can find the room again by itself if its address changes
    if (!conn.rendezvous) {
      const c = conn;
      void rememberRendezvous(cfg.root, api).then((pub) => void (pub && (c.rendezvous = pub)));
    }
    return api;
  };
  const need = (): HubClient => {
    const a = connect();
    if (!a) throw new Error(NOT_CONNECTED);
    return a;
  };

  // stdout belongs to the MCP protocol: log to stderr and a file only
  function log(m: string) {
    const line = `[${new Date().toISOString()}] ${m}`;
    process.stderr.write(line + "\n");
    if (cfg) {
      try {
        appendFileSync(join(cfg.root, ".collab", "sync.log"), line + "\n");
      } catch { /* ignore */ }
    }
  }

  // teammates' news on the screen (one notifier per room this server is in)
  let note: { room: string; n?: Notifier } | null = null;
  const notifier = () => {
    if (!cfg) return undefined;
    if (note?.room !== cfg.room) note = { room: cfg.room, n: notifierFor(cfg) };
    return note.n;
  };

  connect();
  const guard = opts.sync
    ? new GuardedSync(
        () => (connect() ? cfg!.root : null),
        () => new FolderSync(api!, cfg!.room, cfg!.root, { log, secrets: cfg!.secrets, sendMode: () => sendModeOn(cfg!.root), onEvent: (e) => notifier()?.push(e) }),
        log,
      )
    : null;

  // the room API, resolved on each call so the tools start working once the folder is joined
  const room: RoomApi = {
    get me() {
      return cfg?.name ?? "you";
    },
    status: () => need().status(),
    updates: (o?: UpdatesOptions) => need().updates(o),
    send: (t: string) => need().send(t),
    join: () => need().join(),
    listFiles: (o?) => need().listFiles(o),
    readFile: (p: string, v?: number) => need().readFile(p, v),
    writeFile: (p: string, c: string, o?) => need().writeFile(p, c, o),
    deleteFile: (p: string, o?) => need().deleteFile(p, o),
    diff: (p: string, a: number, b?: number) => need().diff(p, a, b),
    history: (p: string, n?: number) => need().history(p, n),
    readFiles: (p: string[]) => need().readFiles(p),
    writeFiles: (f) => need().writeFiles(f),
    restore: (p: string, v: number) => need().restore(p, v),
    rollback: (t, o?) => need().rollback(t, o),
    propose: (t, f) => need().propose(t, f),
    proposals: (o?) => need().proposals(o),
    proposal: (id) => need().proposal(id),
    decideProposal: (id, a, n?) => need().decideProposal(id, a, n),
    logChat: (e: ChatEntry[]) => need().logChat(e),
    chatHistory: (o?) => need().chatHistory(o),
    retract: (s: number[]) => need().retract(s),
    memory: () => need().memory(),
    updateMemory: (u: MemoryUpdate) => need().updateMemory(u),
    tasks: () => need().tasks(),
    plan: (t, o?) => need().plan(t, o),
    updateTask: (id, c) => need().updateTask(id, c),
    setAutopilot: (on) => need().setAutopilot(on),
    optimize: (o?) => need().optimize({ apply: o?.apply, tasks: o?.tasks, auto: o?.auto }),
    contributions: () => need().contributions(),
  };

  const toolOpts = {
    get reader() {
      return `${cfg?.name ?? "you"}:agent`; // shared with the Claude Code hook, so updates are shown once
    },
    get syncedFolder() {
      // synced by this process, or by another collab-hub process holding the folder's sync lock
      return guard && cfg ? cfg.root : undefined;
    },
    takeNotices: () => (guard?.sync ? guard.sync.notices.splice(0) : []),
    memoryOnFirstUpdate: true,
    get shareChat() {
      return cfg?.shareChat ?? true;
    },
    // hooks (set up by `collab-hub setup`, or the plugin / extension) share the chat of these clients automatically
    autoChat: () =>
      !!client && (process.env.COLLAB_PLUGIN === "1" || !!cfg?.captured.some((k) => client!.toLowerCase().includes(k))),
  };
  const instructions = cfg
    ? serverInstructions(room, toolOpts)
    : `${NOT_CONNECTED}\nOnly bring this up if the user wants to collaborate. Once the folder is connected, these rules apply:\n\n` +
      serverInstructions(room, toolOpts);
  const server = new McpServer({ name: "ai-collab-hub", version: VERSION }, { instructions });
  registerCollabTools(server, room, toolOpts);
  const stops: (() => Promise<void> | void)[] = [];
  registerRoomTools(server, {
    get dir() {
      return dir;
    },
    folder: async () => {
      if (!folderKnown) await useClientFolder();
      return folderKnown;
    },
    client: () => client,
    log,
    stops,
    reconnect: async () => {
      api = null;
      conn = null;
      await guard?.restart();
    },
  });

  // Tell teammates which AI we are (claude-code, gemini-cli, cursor, ...), as reported by the client.
  server.server.oninitialized = () => {
    const info = server.server.getClientVersion();
    if (info?.name) client = info.name.replace(/^antigravity-client$/, "antigravity").slice(0, 40);
    if (conn && !conn.client) conn.client = client;
    void useClientFolder();
  };

  /**
   * Some AI tools start us outside the project (Claude Desktop, Cursor or the Codex app from a global setting: the
   * home folder, "/"). If the tool tells which folders it has open (MCP roots), work in that one: the one in a room
   * if there is one, else the first. A folder given with --dir, or a start folder that is in a room, stays.
   */
  async function useClientFolder() {
    if (opts.dir || (folderKnown && findProjectRoot(dir)) || !server.server.getClientCapabilities()?.roots) return;
    try {
      const { roots } = await server.server.listRoots(undefined, { timeout: 10_000 });
      const open = roots.filter((r) => r.uri.startsWith("file:")).map((r) => resolve(fileURLToPath(r.uri)));
      const pick = open.find((f) => findProjectRoot(f)) ?? open[0];
      if (!pick) return;
      folderKnown = true;
      if (pick === dir) return;
      dir = pick;
      api = null;
      conn = null;
      cfg = null;
      log(`working in the folder the AI tool has open: ${dir}`);
      await guard?.restart();
      if (connect() && cfg) {
        const { resumeHostedHub } = await import("../start.js");
        const root = (cfg as ProjectConfig).root;
        await resumeHostedHub(root, log).then((st) => stops.push(...st), (e) => log(`could not restart this folder's hub: ${e?.message ?? e}`));
      }
    } catch (e: any) {
      log(`couldn't ask the AI tool which folder is open: ${e?.message ?? e}`);
    }
  }
  server.server.setNotificationHandler(RootsListChangedNotificationSchema, () => void useClientFolder());

  const shutdown = async () => {
    setTimeout(() => process.exit(0), 3000).unref(); // never outlive the AI client because a cleanup step hangs
    await guard?.stop().catch(() => {});
    for (const s of stops) await Promise.resolve(s()).catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.stdin.on("close", shutdown);

  await server.connect(new StdioServerTransport());
  // a room hosted on this computer comes back with the AI session
  const joined = cfg as ProjectConfig | null; // (assigned inside connect())
  if (joined) {
    const { resumeHostedHub } = await import("../start.js");
    await resumeHostedHub(joined.root, log).then((s) => stops.push(...s), (e) => log(`could not restart this folder's hub: ${e?.message ?? e}`));
  }
  await guard?.start();
}
