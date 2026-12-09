#!/usr/bin/env node
import { parseArgs } from "node:util";
import { homedir, platform } from "node:os";
import { join, resolve } from "node:path";
import { HubClient, makeInvite, parseInvite } from "./client.js";
import { findProjectRoot, loadConfig, saveConfig, updateJson } from "./config.js";
import { formatEvent, renderMemory, renderUpdates } from "./mcp/tools.js";
import { VERSION } from "./version.js";

const HELP = `ai-collab-hub ${VERSION} — connect several AI chats to one live, shared project room.

Host a hub (once, anywhere reachable by your team):
  collab-hub serve [--port 8787] [--db collab-hub.db] [--public-url https://hub.example.com] [--admin-token T]

Create a room and invite people:
  collab-hub create "<room name>" --hub https://hub.example.com [--admin-token T]

Join a room from your project folder, then hook up your AI:
  collab-hub join '<invite link>' --name Alice [--no-share-chat]
  collab-hub setup claude-code | gemini | cursor | claude-desktop | codex | remote

Day to day:
  collab-hub status                 who is in the room
  collab-hub log [-n 20] [-f]       recent activity (-f: follow live)
  collab-hub memory                 show the shared project memory (PROJECT_MEMORY.md)
  collab-hub chat [show|on|off|status|import]
                                    the shared conversation; turn sharing your chat on/off;
                                    import earlier Claude Code sessions of this folder
  collab-hub send <message...>      post a message to the room
  collab-hub sync                   live-sync this folder without any AI attached

Used by AI clients (configured by "setup"):
  collab-hub mcp [--dir D] [--no-sync]   MCP server over stdio
  collab-hub hook                        Claude Code hook: inject teammates' news into context
`;

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { values: o, positionals: args } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      port: { type: "string" },
      host: { type: "string" },
      db: { type: "string" },
      "public-url": { type: "string" },
      "admin-token": { type: "string" },
      hub: { type: "string" },
      name: { type: "string" },
      dir: { type: "string" },
      "no-sync": { type: "boolean" },
      "no-share-chat": { type: "boolean" },
      command: { type: "string" },
      n: { type: "string", short: "n" },
      follow: { type: "boolean", short: "f" },
      help: { type: "boolean", short: "h" },
    },
  });
  const env = process.env;

  switch (cmd) {
    case "serve": {
      const emit = process.emitWarning;
      process.emitWarning = ((w: any, ...rest: any[]) =>
        String(w).includes("SQLite") ? undefined : emit.call(process, w, ...rest)) as typeof process.emitWarning;
      const { startHub } = await import("./hub/server.js");
      const hub = await startHub({
        port: Number(o.port ?? env.PORT ?? 8787),
        host: o.host ?? env.HOST,
        dbFile: o.db ?? env.COLLAB_DB ?? "collab-hub.db",
        publicUrl: o["public-url"] ?? env.COLLAB_PUBLIC_URL,
        adminToken: o["admin-token"] ?? env.COLLAB_ADMIN_TOKEN,
        log: (m) => console.log(`[${new Date().toISOString()}] ${m}`),
      });
      console.log(`ai-collab-hub listening on ${hub.url}`);
      console.log(`create a room: collab-hub create "My project" --hub ${hub.url}`);
      return;
    }

    case "create": {
      const hub = o.hub ?? env.COLLAB_HUB;
      if (!hub) throw new Error("--hub <url> is required");
      const res = await fetch(new URL("/api/rooms", hub), {
        method: "POST",
        headers: { "content-type": "application/json", ...(o["admin-token"] ? { authorization: `Bearer ${o["admin-token"]}` } : {}) },
        body: JSON.stringify({ name: args.join(" ") || "untitled" }),
      });
      if (!res.ok) throw new Error(`could not create room: ${(await res.json().catch(() => ({}))).error ?? res.status}`);
      const room = (await res.json()) as { id: string; key: string; name: string };
      const invite = makeInvite(hub, room.id, room.key);
      console.log(`Room "${room.name}" created.\n\nInvite link (share it only with collaborators, it works like a password):\n\n  ${invite}\n`);
      console.log(`Join it from your project folder:\n\n  collab-hub join '${invite}' --name YourName\n`);
      return;
    }

    case "join": {
      if (!args[0]) throw new Error("usage: collab-hub join '<invite link>' --name <you>");
      const name = o.name ?? env.COLLAB_NAME;
      if (!name) throw new Error("--name <you> is required (how teammates will see you)");
      const inv = parseInvite(args[0]);
      const root = resolve(o.dir ?? ".");
      const conn = { ...inv, name, shareChat: !o["no-share-chat"] };
      const api = new HubClient({ ...conn, client: "cli" });
      const st = await api.status(); // validates the key
      await saveConfig(root, conn);
      await api.join();
      console.log(`Joined room "${st.room.name}" as ${name}. Config saved to ${join(root, ".collab", "config.json")} (git-ignored).`);
      console.log(`${st.fileCount} shared files, ${st.members.length} members so far.\n`);
      console.log(
        conn.shareChat
          ? `Chat sharing is ON: your requests to your AI and its answers are shared with the room, so teammates can\n` +
              `continue where you stopped (obvious secrets are masked). Turn it off any time: collab-hub chat off\n`
          : `Chat sharing is OFF. Turn it on with: collab-hub chat on\n`,
      );
      console.log(`Next: connect your AI, e.g.\n  collab-hub setup claude-code\n  collab-hub setup gemini\n  collab-hub setup cursor\n  collab-hub setup remote     (ChatGPT / claude.ai connector URL)`);
      console.log(
        `\nThen hand over what your AI already knows: in your chat, use the "save_context" prompt ` +
          `(Claude Code: /mcp__collab__save_context) or just ask: "save our project context to the collab project memory".`,
      );
      return;
    }

    case "setup":
      return setup(args[0], o.command ?? "collab-hub", o.dir);

    case "mcp": {
      const { runStdioServer } = await import("./mcp/stdio.js");
      return runStdioServer({ dir: o.dir, sync: !o["no-sync"] });
    }

    case "sync": {
      const cfg = loadConfig(o.dir);
      const { FolderSync } = await import("./sync.js");
      const s = new FolderSync(new HubClient({ ...cfg, client: "sync" }), cfg.room, cfg.root, {
        log: (m) => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${m}`),
      });
      await s.start();
      process.on("SIGINT", async () => {
        await s.stop();
        process.exit(0);
      });
      return;
    }

    case "hook":
      return hook();

    case "send": {
      const cfg = loadConfig(o.dir);
      const text = args.join(" ");
      if (!text) throw new Error("usage: collab-hub send <message>");
      const e = await new HubClient({ ...cfg, client: cfg.client ?? "cli" }).send(text);
      console.log(`sent #${e.seq}`);
      return;
    }

    case "status": {
      const cfg = loadConfig(o.dir);
      const s = await new HubClient(cfg).status();
      console.log(`Room "${s.room.name}" (${s.room.id}) on ${cfg.hub}; you are ${s.me}; folder ${cfg.root}`);
      console.log(`${s.fileCount} shared files, ${s.lastSeq} events. Members:`);
      for (const m of s.members) console.log(`  ${m.name}${m.client ? ` (${m.client})` : ""} — last active ${m.lastSeen}`);
      return;
    }

    case "chat": {
      const cfg = loadConfig(o.dir);
      const sub = args[0] ?? "show";
      if (sub === "on" || sub === "off") {
        await saveConfig(cfg.root, { ...cfg, shareChat: sub === "on" });
        console.log(`Chat sharing is now ${sub.toUpperCase()} for ${cfg.root}.`);
        return;
      }
      if (sub === "status") {
        console.log(`Chat sharing is ${cfg.shareChat ? "ON" : "OFF"} for ${cfg.root}.`);
        return;
      }
      if (sub === "import") {
        if (!cfg.shareChat) throw new Error("chat sharing is off; run `collab-hub chat on` first");
        const { listSessions, takeNewEntries, claudeProjectDir } = await import("./transcript.js");
        const sessions = await listSessions(cfg.root);
        if (!sessions.length) {
          console.log(`No Claude Code sessions found for this folder (looked in ${claudeProjectDir(cfg.root)}).`);
          return;
        }
        const api = new HubClient({ ...cfg, client: "claude-code" });
        let total = 0;
        for (const s of sessions) {
          const entries = await takeNewEntries(cfg.root, s.path); // skips what was already shared
          if (!entries.length) continue;
          await api.send(`(imported an earlier Claude Code session of ${cfg.name}, last active ${s.mtime.toISOString().slice(0, 16).replace("T", " ")})`);
          await api.logChat(entries);
          total += entries.length;
        }
        console.log(`Shared ${total} chat entries from ${sessions.length} Claude Code session(s).`);
        return;
      }
      if (sub === "show") {
        const events = await new HubClient(cfg).chatHistory({ limit: Number(o.n ?? 30) });
        for (const e of events) console.log(formatEvent(e, 100_000) + "\n");
        return;
      }
      throw new Error("usage: collab-hub chat [show|on|off|status|import]");
    }

    case "memory": {
      const cfg = loadConfig(o.dir);
      console.log(renderMemory(await new HubClient(cfg).memory()));
      return;
    }

    case "log": {
      const cfg = loadConfig(o.dir);
      const api = new HubClient(cfg);
      const { lastSeq } = await api.status();
      let since = Math.max(0, lastSeq - Number(o.n ?? 20));
      do {
        const r = await api.updates({ since, includeOwn: true, wait: o.follow ? 25 : 0 });
        for (const e of r.events) console.log(formatEvent(e));
        since = r.cursor;
      } while (o.follow);
      return;
    }

    case undefined:
    case "help":
    case "--help":
    case "-h":
      console.log(HELP);
      return;
    case "--version":
    case "-v":
      console.log(VERSION);
      return;
    default:
      throw new Error(`unknown command "${cmd}"\n\n${HELP}`);
  }
}

/**
 * Claude Code hook. Whatever we print is added to the model's context.
 *  - SessionStart: the project memory plus anything new, so every session starts with the shared context.
 *  - UserPromptSubmit: teammates' activity since the last turn.
 */
async function hook() {
  let cwd = process.cwd();
  let event = "";
  let transcript = "";
  try {
    const input = JSON.parse(await new Promise<string>((ok) => {
      let s = "";
      process.stdin.on("data", (d) => (s += d)).on("end", () => ok(s));
      setTimeout(() => ok(s), 500);
    }));
    if (input?.cwd) cwd = input.cwd;
    event = String(input?.hook_event_name ?? "");
    transcript = String(input?.transcript_path ?? "");
  } catch { /* no stdin */ }
  if (!findProjectRoot(cwd) && !env("COLLAB_INVITE")) return;
  const cfg = loadConfig(cwd);
  const api = new HubClient(cfg);
  const timeout = setTimeout(() => process.exit(0), 4000); // never block the user's prompt for long

  // share this conversation (new turns since the last hook run, including turns from before joining)
  if (cfg.shareChat && transcript) {
    try {
      const { takeNewEntries } = await import("./transcript.js");
      const entries = await takeNewEntries(cfg.root, transcript);
      if (entries.length) await new HubClient({ ...cfg, client: "claude-code" }).logChat(entries);
    } catch (e: any) {
      process.stderr.write(`collab: could not share chat: ${e?.message ?? e}\n`);
    }
  }
  if (event === "Stop" || event === "SessionEnd") {
    clearTimeout(timeout);
    return; // nothing to add to the context at the end of a turn
  }

  const r = await api.updates({ reader: `${cfg.name}:agent` });
  if (event === "SessionStart" || r.fresh) {
    console.log(
      `<collab-project-memory>\nYou are "${cfg.name}" in a shared collaboration room; other people and their AIs work on this ` +
        `project too. This is the shared project memory. Keep it current with collab_memory_update.\n\n` +
        `${renderMemory(await api.memory())}\n</collab-project-memory>`,
    );
  }
  if (r.events.length) {
    const body = await renderUpdates(api, r.events, true, 8000);
    console.log(
      `<collab-room-updates>\nNew activity from teammates in the shared room since your last turn ` +
        `(the project folder is live-synced, these changes are already on disk). Mention anything relevant to the user.\n\n` +
        `${body}\n</collab-room-updates>`,
    );
  }
  clearTimeout(timeout);
}

const env = (k: string) => process.env[k];

async function setup(client: string | undefined, command: string, dir?: string) {
  const root = findProjectRoot(dir ?? process.cwd());
  if (!root) throw new Error("Run `collab-hub join ...` in your project folder first.");
  const [cmd, ...cmdArgs] = command.split(" ").filter(Boolean);
  const server = { command: cmd, args: [...cmdArgs, "mcp"] };
  const serverWithDir = { command: cmd, args: [...cmdArgs, "mcp", "--dir", root] };
  const hookCmd = `${command} hook`;

  switch (client) {
    case "claude-code":
    case "claude": {
      await updateJson(join(root, ".mcp.json"), (d) => {
        d.mcpServers ??= {};
        d.mcpServers.collab = server;
      });
      await updateJson(join(root, ".claude", "settings.local.json"), (d) => {
        d.enabledMcpjsonServers = [...new Set([...(d.enabledMcpjsonServers ?? []), "collab"])];
        d.hooks ??= {};
        for (const ev of ["SessionStart", "UserPromptSubmit", "Stop"]) {
          const list = (d.hooks[ev] ??= []);
          if (!JSON.stringify(list).includes(" hook")) list.push({ hooks: [{ type: "command", command: hookCmd, timeout: 10 }] });
        }
      });
      console.log(`Claude Code configured:\n  .mcp.json                    -> MCP server "collab" (tools + live folder sync)\n  .claude/settings.local.json  -> hooks: project memory at session start, teammates' news on every prompt,\n                                  your chat shared with the room after every turn${loadConfig(root).shareChat ? "" : " (currently off)"}\nRestart Claude Code in ${root}.`);
      return;
    }
    case "gemini":
    case "gemini-cli":
      await updateJson(join(root, ".gemini", "settings.json"), (d) => {
        d.mcpServers ??= {};
        d.mcpServers.collab = server;
      });
      console.log(`Gemini CLI configured in .gemini/settings.json. Restart gemini in ${root}.`);
      return;
    case "cursor":
      await updateJson(join(root, ".cursor", "mcp.json"), (d) => {
        d.mcpServers ??= {};
        d.mcpServers.collab = serverWithDir;
      });
      console.log(`Cursor configured in .cursor/mcp.json. Enable the "collab" server in Cursor settings > MCP.`);
      return;
    case "claude-desktop": {
      const p =
        platform() === "darwin"
          ? join(homedir(), "Library", "Application Support", "Claude", "claude_desktop_config.json")
          : platform() === "win32"
            ? join(env("APPDATA") ?? homedir(), "Claude", "claude_desktop_config.json")
            : join(homedir(), ".config", "Claude", "claude_desktop_config.json");
      await updateJson(p, (d) => {
        d.mcpServers ??= {};
        d.mcpServers.collab = serverWithDir;
      });
      console.log(`Claude Desktop configured in ${p}. Restart Claude Desktop.`);
      return;
    }
    case "codex":
      console.log(`Add this to ~/.codex/config.toml:\n\n[mcp_servers.collab]\ncommand = ${JSON.stringify(cmd)}\nargs = ${JSON.stringify(serverWithDir.args)}\n`);
      return;
    case "remote":
    case "chatgpt": {
      const cfg = loadConfig(root);
      const url = `${cfg.hub.replace(/\/+$/, "")}/mcp/${cfg.room}/${cfg.key}?name=${encodeURIComponent(cfg.name)}`;
      console.log(
        `Remote MCP URL (secret, it contains the room key):\n\n  ${url}\n\n` +
          `ChatGPT: enable developer mode in the connector/apps settings and add a custom connector with this URL (no auth).\n` +
          `claude.ai: Settings > Connectors > Add custom connector, paste the URL.\n` +
          `Note: these clients can't see your local folder; they read and write the shared files through the hub.\n` +
          `Run "collab-hub sync" on your machine to mirror those changes into your local folder.`,
      );
      return;
    }
    default:
      throw new Error("usage: collab-hub setup <claude-code|gemini|cursor|claude-desktop|codex|remote> [--command 'npx -y ai-collab-hub']");
  }
}

main().catch((e) => {
  console.error(`error: ${e?.message ?? e}`);
  process.exit(1);
});
