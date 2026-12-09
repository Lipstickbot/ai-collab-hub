#!/usr/bin/env node
import { parseArgs } from "node:util";
import { homedir, platform } from "node:os";
import { join, resolve } from "node:path";
import { HubClient, makeInvite, parseInvite } from "./client.js";
import { findProjectRoot, loadConfig, saveConfig, updateJson } from "./config.js";
import { formatEvent, renderMemory } from "./mcp/tools.js";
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
  collab-hub chat [show|on|off|status|import|delete]
                                    the shared conversation; turn sharing your chat on/off;
                                    import earlier Claude Code sessions of this folder;
                                    import-file <conversations.json> --match <title>: share an older
                                      ChatGPT / claude.ai chat from their official data export
                                    delete [#seq ...] or -n N: take back your last N shared entries
  (start a message with #private to keep that exchange out of the room)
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
      "share-chat": { type: "boolean" },
      command: { type: "string" },
      n: { type: "string", short: "n" },
      follow: { type: "boolean", short: "f" },
      help: { type: "boolean", short: "h" },
      list: { type: "boolean" },
      match: { type: "string" },
      id: { type: "string" },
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
      let shareChat = !o["no-share-chat"];
      if (!o["no-share-chat"] && !o["share-chat"] && process.stdin.isTTY) {
        const { createInterface } = await import("node:readline/promises");
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        const a = await rl.question(
          "Share your conversation with your AI in this room, so teammates can continue where you stop?\n" +
            "(secrets are masked; messages marked #private are never shared; you can change this later) [Y/n] ",
        );
        rl.close();
        shareChat = !/^n/i.test(a.trim());
      }
      const conn = { ...inv, name, shareChat };
      const api = new HubClient({ hub: conn.hub, room: conn.room, key: conn.key, name, client: "cli" });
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
        secrets: cfg.secrets,
        log: (m) => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${m}`),
      });
      await s.start();
      process.on("SIGINT", async () => {
        await s.stop();
        process.exit(0);
      });
      return;
    }

    case "hook": // kept for configs written by older versions
      return capture("claude-code", []);
    case "capture":
      return capture(args[0] ?? "", process.argv.slice(4));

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
      if (sub === "import-file") {
        const file = args[1];
        if (!file) throw new Error("usage: collab-hub chat import-file <conversations.json> [--list] [--match <title words> | --id <id>]");
        const { readFile } = await import("node:fs/promises");
        const { parseExport, withoutPrivate } = await import("./exports.js");
        const convs = parseExport(JSON.parse(await readFile(file, "utf8")));
        const show = (c: (typeof convs)[number]) => `  ${c.updated.slice(0, 10)}  ${c.source.padEnd(9)}  ${c.id.slice(0, 13).padEnd(13)}  ${c.title}  (${c.entries.length} messages)`;
        const pick = o.id ? convs.filter((c) => c.id.startsWith(o.id!)) : o.match ? convs.filter((c) => c.title.toLowerCase().includes(o.match!.toLowerCase())) : convs.length === 1 ? convs : [];
        if (o.list || pick.length !== 1) {
          if (!o.list && pick.length > 1) console.log(`${pick.length} conversations match; pick one with --id:\n`);
          else if (!o.list) console.log(`Choose the conversation to share with --match "<words from the title>" or --id <id>:\n`);
          for (const c of (pick.length > 1 ? pick : convs).slice(0, 200)) console.log(show(c));
          return;
        }
        if (!cfg.shareChat) throw new Error("chat sharing is off; run `collab-hub chat on` first");
        const c = pick[0];
        const entries = withoutPrivate(c.entries);
        const api = new HubClient({ ...cfg, client: c.source });
        await api.send(`(${cfg.name} shared an earlier ${c.source} conversation: "${c.title}", last active ${c.updated.slice(0, 10)})`);
        for (let i = 0; i < entries.length; i += 200) await api.logChat(entries.slice(i, i + 200));
        console.log(`Shared "${c.title}" (${entries.length} messages) with the room. Secrets were masked before sending.`);
        return;
      }
      if (sub === "delete") {
        const api = new HubClient(cfg);
        let seqs = args.slice(1).map((a) => Number(a.replace(/^#/, ""))).filter(Number.isInteger);
        if (!seqs.length) {
          const n = Number(o.n ?? 2);
          const mine = (await api.chatHistory({ author: cfg.name, limit: 200 })).filter((e) => e.text !== "(removed by its author)");
          seqs = mine.slice(-n).map((e) => e.seq);
        }
        const { removed } = await api.retract(seqs);
        console.log(removed.length ? `Removed from the room: #${removed.join(", #")}` : "Nothing removed (only your own chat turns and messages can be removed).");
        return;
      }
      throw new Error("usage: collab-hub chat [show|on|off|status|import|delete [#seq...] [-n N]]");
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

/** Read a hook's JSON input from stdin (or, for Codex, the last argument) and handle it. */
async function capture(source: string, rest: string[]) {
  const sources = ["claude-code", "gemini", "cursor", "codex"];
  if (!sources.includes(source)) throw new Error(`usage: collab-hub capture <${sources.join("|")}>`);
  const safe = source === "gemini" ? "{}" : source === "cursor" ? '{"continue":true}' : "";
  // never block the user's AI for long, whatever happens
  const guard = setTimeout(() => {
    if (safe) process.stdout.write(safe + "\n");
    process.exit(0);
  }, 8000);
  let input: any = {};
  try {
    if (source === "codex") input = JSON.parse(rest[rest.length - 1] ?? "{}");
    else {
      const raw = await new Promise<string>((ok) => {
        let s = "";
        if (process.stdin.isTTY) return ok("");
        process.stdin.on("data", (d) => (s += d)).on("end", () => ok(s));
        setTimeout(() => ok(s), 1500);
      });
      input = raw.trim() ? JSON.parse(raw) : {};
    }
  } catch { /* malformed input: fall through with {} */ }
  let out = safe;
  try {
    const { handleCapture } = await import("./capture.js");
    out = await handleCapture(source as any, input);
  } catch (e: any) {
    process.stderr.write(`collab: ${e?.message ?? e}\n`);
  }
  clearTimeout(guard);
  if (out) process.stdout.write(out + "\n");
}

const env = (k: string) => process.env[k];

async function setup(client: string | undefined, command: string, dir?: string) {
  const root = findProjectRoot(dir ?? process.cwd());
  if (!root) throw new Error("Run `collab-hub join ...` in your project folder first.");
  const [cmd, ...cmdArgs] = command.split(" ").filter(Boolean);
  const server = { command: cmd, args: [...cmdArgs, "mcp"] };
  const serverWithDir = { command: cmd, args: [...cmdArgs, "mcp", "--dir", root] };
  const capture = (src: string) => `${command} capture ${src}`;
  const isOurs = (list: any[]) => JSON.stringify(list).includes(" capture ") || JSON.stringify(list).includes(" hook\"");
  /** Remember which AI tools share chat automatically (the MCP server then won't ask them to log by hand). */
  const markCaptured = (key: string) =>
    updateJson(join(root, ".collab", "config.json"), (d) => {
      d.captured = [...new Set([...(d.captured ?? []), key])];
    });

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
          if (!isOurs(list)) list.push({ hooks: [{ type: "command", command: capture("claude-code"), timeout: 10 }] });
        }
      });
      await markCaptured("claude-code");
      console.log(`Claude Code configured:\n  .mcp.json                    -> MCP server "collab" (tools + live folder sync)\n  .claude/settings.local.json  -> hooks: project memory at session start, teammates' news on every prompt,\n                                  your chat shared with the room after every turn${loadConfig(root).shareChat ? "" : " (currently off)"}\nRestart Claude Code in ${root}.`);
      return;
    }
    case "gemini":
    case "gemini-cli":
      await updateJson(join(root, ".gemini", "settings.json"), (d) => {
        d.mcpServers ??= {};
        d.mcpServers.collab = server;
        d.hooks ??= {};
        for (const ev of ["SessionStart", "BeforeAgent", "AfterAgent"]) {
          const list = (d.hooks[ev] ??= []);
          if (!isOurs(list)) list.push({ hooks: [{ type: "command", name: "collab", command: capture("gemini"), timeout: 10000 }] });
        }
      });
      await markCaptured("gemini");
      console.log(
        `Gemini CLI configured in .gemini/settings.json:\n  MCP server "collab" (tools + live folder sync)\n` +
          `  hooks: project memory at session start, teammates' news before each prompt, your chat shared after each answer\n` +
          `Restart gemini in ${root}. If Gemini asks whether you trust this folder, answer yes: Gemini runs\n` +
          `project hooks only in trusted folders (it also shows a one-time notice listing them).`,
      );
      return;
    case "cursor":
      await updateJson(join(root, ".cursor", "mcp.json"), (d) => {
        d.mcpServers ??= {};
        d.mcpServers.collab = serverWithDir;
      });
      await updateJson(join(root, ".cursor", "hooks.json"), (d) => {
        d.version ??= 1;
        d.hooks ??= {};
        for (const ev of ["beforeSubmitPrompt", "afterAgentResponse"]) {
          const list = (d.hooks[ev] ??= []);
          if (!isOurs(list)) list.push({ command: capture("cursor") });
        }
      });
      await markCaptured("cursor");
      console.log(
        `Cursor configured:\n  .cursor/mcp.json   -> MCP server "collab" (enable it in Cursor settings > MCP)\n` +
          `  .cursor/hooks.json -> your chat shared with the room after each prompt and answer`,
      );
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
      await markCaptured("codex");
      console.log(
        `Codex reads ~/.codex/config.toml (user level). Add:\n\n` +
          `notify = ${JSON.stringify([cmd, ...cmdArgs, "capture", "codex"])}   # shares each turn with the room\n\n` +
          `(Codex allows one notify program: if you already have one, keep yours and call\n` +
          ` "${command} capture codex '<payload>'" from it with the same JSON argument.)\n`,
      );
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
          `Run "collab-hub sync" on your machine to mirror those changes into your local folder.\n\n` +
          `To share your ChatGPT / claude.ai / Gemini conversation automatically, install the browser extension\n` +
          `(see extension/README.md) and use this URL instead, so the AI doesn't log turns twice:\n\n  ${url}&chat=auto`,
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
