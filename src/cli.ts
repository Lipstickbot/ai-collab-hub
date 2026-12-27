#!/usr/bin/env node
import { parseArgs } from "node:util";
import { join, resolve } from "node:path";
import { HubClient, makeInvite, parseInvite } from "./client.js";
import { loadConfig, saveConfig, sendModeOn } from "./config.js";
import { joinFolder, setup } from "./setup.js";
import { formatEvent, renderMemory } from "./mcp/tools.js";
import { RUN, VERSION } from "./version.js";

const HELP = `ai-collab-hub ${VERSION} — connect several AI chats to one live, shared project room.

Quick start (one command each):
  collab-hub start [--name Alice] [--local] ["room name"]
                                    in your project folder: hosts a hub on this computer, reachable from anywhere
                                    through a free Cloudflare tunnel (--local: local network only; --hub <url>: use a
                                    hosted one), creates a room, connects the AI tools found on this computer,
                                    live-syncs the folder, prints the link
  collab-hub start '<invite link>'  your friend, in their (empty) folder: joins, connects their AI tools, syncs

Who can get in (room owner):
  collab-hub invite <name>          personal link: they always appear as <name>; revocable
  collab-hub revoke <name>          cut off their access at once
  collab-hub members                who is in the room, and the personal invites
  collab-hub rotate-key             replace the shared room link (after a leak)
  collab-hub rollback <time> [--yes]  the whole project as it was then, e.g. "2026-12-23 18:00" (first shows what changes)
  collab-hub delete-room "<name>"   delete the room and all it holds from the server, for good

Something doesn't work?
  collab-hub doctor                 check the room, the connection, the version and the sync, with fixes

Your team's own server (permanent address; rooms work while your computer is off):
  collab-hub server <address> <password>   create new rooms there from now on (free on Cloudflare or Render: see the README)
  collab-hub server move                   move this folder's room to that server (files, memory, open tasks)
  collab-hub notify on|off                 notifications on the screen when teammates change something
  collab-hub send-mode on|off              changes wait to be sent for review instead of going out live
  collab-hub propose "what it does"        send this folder's changes for review (send mode)
  collab-hub server off                    host new rooms on this computer again

Host a hub (once, anywhere reachable by your team):
  collab-hub serve [--port 8787] [--db collab-hub.db] [--public-url https://hub.example.com] [--admin-token T]
                   [--sites-file sites.json]   (fix the browser extension's page selectors for everyone)
                   backups for free hosting: COLLAB_BACKUP_REPO=owner/private-repo COLLAB_BACKUP_TOKEN=<GitHub token>

Create a room and invite people:
  collab-hub create "<room name>" --hub https://hub.example.com [--admin-token T]

Codex (once per computer; then ask Codex to start or join a room in any folder):
  collab-hub install codex

Google Antigravity (CLI, IDE and app), the same; or: agy plugin install https://github.com/Lipstickbot/ai-collab-hub
  collab-hub install antigravity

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

  collab-hub update                 get the latest version now (the plugin also does this by itself)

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
      tunnel: { type: "boolean" },
      local: { type: "boolean" },
      "sites-file": { type: "string" },
      plugin: { type: "boolean" },
      "no-setup": { type: "boolean" },
      yes: { type: "boolean", short: "y" },
    },
  });
  const env = process.env;

  switch (cmd) {
    case "serve": {
      const emit = process.emitWarning;
      process.emitWarning = ((w: any, ...rest: any[]) =>
        String(w).includes("SQLite") ? undefined : emit.call(process, w, ...rest)) as typeof process.emitWarning;
      const { startHub } = await import("./hub/server.js");
      const { backupFromEnv } = await import("./hub/backup.js");
      const backup = backupFromEnv();
      const hub = await startHub({
        port: Number(o.port ?? env.PORT ?? 8787),
        host: o.host ?? env.HOST,
        dbFile: o.db ?? env.COLLAB_DB ?? "collab-hub.db",
        // Render tells the service its own address
        publicUrl: o["public-url"] ?? env.COLLAB_PUBLIC_URL ?? env.RENDER_EXTERNAL_URL,
        adminToken: o["admin-token"] ?? env.COLLAB_ADMIN_TOKEN,
        sitesFile: o["sites-file"] ?? env.COLLAB_SITES_FILE,
        log: (m) => console.log(`[${new Date().toISOString()}] ${m}`),
        ...(backup ? { backup } : {}),
      });
      if (backup) console.log(`backups: ${backup.target.name} (encrypted)`);
      // the host stops or puts the server to sleep: save the latest data first
      let stopping = false;
      const stop = async () => {
        if (stopping) return;
        stopping = true;
        console.log("stopping: saving the data");
        await hub.close().catch(() => {});
        process.exit(0);
      };
      process.once("SIGTERM", stop);
      process.once("SIGINT", stop);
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
      await joinFolder(args[0], { name: o.name ?? env.COLLAB_NAME, dir: o.dir, shareChat: shareChatFlag(o) });
      console.log(`Next: connect your AI, e.g.\n  collab-hub setup claude-code\n  collab-hub setup gemini\n  collab-hub setup cursor\n  collab-hub setup remote     (ChatGPT / claude.ai connector URL)`);
      console.log(
        `\nThen hand over what your AI already knows: in your chat, use the "save_context" prompt ` +
          `(Claude Code: /mcp__collab__save_context) or just ask: "save our project context to the collab project memory".`,
      );
      return;
    }

    case "start": {
      const { start } = await import("./start.js");
      return start({
        invite: args[0]?.includes("/join/") ? args[0] : undefined,
        roomName: args[0]?.includes("/join/") ? undefined : args.join(" ") || undefined,
        name: o.name ?? env.COLLAB_NAME,
        hub: o.hub ?? env.COLLAB_HUB,
        tunnel: o.local ? false : o.tunnel ? true : undefined,
        port: o.port ? Number(o.port) : undefined,
        dir: o.dir,
        shareChat: shareChatFlag(o),
        setup: !o["no-setup"],
        command: o.command,
        adminToken: o["admin-token"],
        local: !!o.local,
      });
    }

    case "doctor": {
      const { doctor } = await import("./doctor.js");
      console.log(await doctor(o.dir ?? process.cwd()));
      return;
    }

    case "server": {
      // collab-hub server <url> [password] | server off | server
      const { useServer } = await import("./start.js");
      const { userSettings } = await import("./config.js");
      if (!args[0]) {
        const s = userSettings();
        console.log(s.server ? `New rooms are created on ${s.server}.` : `No server set: new rooms are hosted on this computer. Set one: collab-hub server <address> <password>`);
        return;
      }
      if (args[0] === "move") {
        // collab-hub server move: this folder's room goes to the server
        const { moveRoomToServer } = await import("./start.js");
        const r = await moveRoomToServer(o.dir ?? process.cwd(), (m) => console.log(m));
        console.log(`\nMoved: ${r.files} file(s), ${r.tasks} open task(s). New link for friends:\n${r.invite}`);
        return;
      }
      console.log(await useServer(/^(off|none|local)$/i.test(args[0]) ? null : args[0], args[1]));
      return;
    }

    case "invite": {
      const cfg = loadConfig(o.dir);
      const who = args.join(" ").trim();
      if (!who) throw new Error("usage: collab-hub invite <name>   (a personal link: they always appear as <name>, and you can revoke it)");
      const r = await new HubClient(cfg).invite(who, cfg.publicHub);
      console.log(`Personal invite for ${r.name} (send it only to them):\n\n  ${r.invite}\n\nThey join with:  ${RUN} start '${r.invite}'`);
      console.log(`Revoke it any time:  collab-hub revoke ${JSON.stringify(r.name)}`);
      return;
    }

    case "revoke": {
      const cfg = loadConfig(o.dir);
      const who = args.join(" ").trim();
      if (!who) throw new Error("usage: collab-hub revoke <name>");
      const { revoked, teamLink } = await new HubClient(cfg).revoke(who, cfg.publicHub);
      console.log(revoked ? `Removed ${who}: they can no longer read or write the room.` : `${who} has no access of their own to remove.`);
      if (teamLink) console.log(`They had joined with the team link, so it was replaced. New team link:  ${teamLink}`);
      else if (revoked) console.log(`If they also had the owner's room link, run: collab-hub rotate-key`);
      return;
    }

    case "members":
    case "invites": {
      const cfg = loadConfig(o.dir);
      const api = new HubClient(cfg);
      const [st, inv] = await Promise.all([api.status(), api.invites().catch(() => null)]);
      console.log(`Room "${st.room.name}" — people who have been active:`);
      for (const m of st.members) console.log(`  ${m.name}${m.client ? ` (${m.client})` : ""} — last active ${m.lastSeen.slice(0, 16).replace("T", " ")}`);
      if (inv) {
        console.log(`\nPersonal invites:`);
        if (!inv.length) console.log(`  none yet (collab-hub invite <name>)`);
        for (const i of inv) console.log(`  ${i.name}: ${i.active ? `active (${i.active})` : `revoked ${i.revokedAt?.slice(0, 10)}`}`);
      }
      return;
    }

    case "rollback": {
      if (!args[0]) throw new Error('usage: collab-hub rollback "2026-12-23 18:00" [--yes]');
      const at = new Date(args.join(" ")); // without a time zone: this computer's
      if (Number.isNaN(at.getTime())) throw new Error(`"${args.join(" ")}" isn't a time; it looks like "2026-12-23 18:00"`);
      const r = await new HubClient(loadConfig(o.dir)).rollback(at.toISOString(), { apply: !!o.yes });
      for (const c of r.changes) console.log(`  ${c.path}: ${c.change}`);
      if (!r.changes.length) console.log("Nothing to do: the shared files are as they were then.");
      else console.log(r.applied ? `Done: ${r.changes.length} file(s), for everyone.` : `\n${r.changes.length} file(s) would change for everyone. To do it, add --yes`);
      return;
    }

    case "delete-room": {
      const cfg = loadConfig(o.dir);
      if (!args[0]) throw new Error(`usage: collab-hub delete-room "<the room's name>" (deletes it for everyone, for good)`);
      await new HubClient(cfg).deleteRoom(args.join(" "));
      console.log(`The room was deleted from ${cfg.hub}. The files in this folder stay.`);
      return;
    }

    case "rotate-key": {
      const cfg = loadConfig(o.dir);
      const api = new HubClient(cfg);
      const key = await api.rotateKey();
      await saveConfig(cfg.root, { ...cfg, key });
      console.log(
        `New room key saved to ${join(cfg.root, ".collab", "config.json")}. The old shared link stops working;\n` +
          `personal invites keep working. Teammates' other folders that used the old link need a personal invite now.\n\n` +
          `New owner link (keep it to yourself):  ${makeInvite(cfg.publicHub ?? cfg.hub, cfg.room, key)}`,
      );
      return;
    }

    case "install":
    case "setup":
      if (args[0] === "codex") {
        const { installCodex } = await import("./codex.js");
        installCodex();
        return;
      }
      if (args[0] === "antigravity" || args[0] === "agy") {
        const { installAntigravity } = await import("./antigravity.js");
        await installAntigravity();
        return;
      }
      if (cmd === "install") throw new Error("usage: collab-hub install codex | antigravity   (Claude Code and Gemini CLI: see the README)");
      return setup(args[0], o.command ?? "collab-hub", o.dir);

    case "mcp": {
      const { runStdioServer } = await import("./mcp/stdio.js");
      return runStdioServer({ dir: o.dir, sync: !o["no-sync"] });
    }

    case "sync": {
      const cfg = loadConfig(o.dir);
      const { FolderSync } = await import("./sync.js");
      const { GuardedSync } = await import("./sync-guard.js");
      const log = (m: string) => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${m}`);
      const { notifierFor } = await import("./notify.js");
      const note = notifierFor(cfg);
      const s = new GuardedSync(
        () => cfg.root,
        () => new FolderSync(new HubClient({ ...cfg, client: "sync" }), cfg.room, cfg.root, { secrets: cfg.secrets, log, sendMode: () => sendModeOn(cfg.root), onEvent: (e) => note?.push(e) }),
        log,
      );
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

    case "notify": {
      // notifications on the screen when teammates change something (every room on this computer)
      const { userSettingsFile, updateJson } = await import("./config.js");
      const sub = args[0] ?? "status";
      if (sub === "on" || sub === "off") {
        await updateJson(userSettingsFile(), (d) => void (sub === "off" ? (d.notify = false) : delete d.notify));
        console.log(sub === "on" ? "Notifications are on: teammates' changes and messages show up on your screen." : "Notifications are off.");
        if (sub === "on") {
          const { desktopNotify } = await import("./notify.js");
          if (!(await desktopNotify("collab hub", "Notifications are on"))) console.log("(This computer couldn't show one: on Linux, install notify-send.)");
        }
        return;
      }
      const { notificationsOn } = await import("./notify.js");
      console.log(`Notifications are ${notificationsOn() ? "on" : "off"}. Change: collab-hub notify on|off`);
      return;
    }

    case "send-mode": {
      // send mode: this folder's changes wait to be sent for review instead of going out live
      const cfg = loadConfig(o.dir);
      const { updateJson } = await import("./config.js");
      const sub = args[0] ?? "status";
      if (sub === "on" || sub === "off") {
        await updateJson(join(cfg.root, ".collab", "config.json"), (d) => void (sub === "on" ? (d.sendMode = true) : delete d.sendMode));
        console.log(sub === "on" ? "Send mode is on: changes stay here until you send them (collab-hub propose \"what it does\")." : "Live mode: changes are shared right away again.");
        return;
      }
      console.log(`${sendModeOn(cfg.root) ? "Send mode" : "Live mode"} for ${cfg.root}. Change: collab-hub send-mode on|off`);
      return;
    }

    case "propose": {
      // send this folder's changes for review
      const cfg = loadConfig(o.dir);
      const title = args.join(" ").trim();
      if (!title) throw new Error('usage: collab-hub propose "what the changes do"');
      const { pendingChanges } = await import("./sync.js");
      const { files, skipped } = await pendingChanges(cfg.root, cfg.secrets, new HubClient(cfg));
      if (skipped.length) console.log(`Left out: ${skipped.join("; ")}`);
      if (!files.length) {
        console.log(sendModeOn(cfg.root) ? "Nothing to send: no changes that aren't in the room yet." : "Nothing to send: this folder is live-synced. Turn on send mode first: collab-hub send-mode on");
        return;
      }
      const p = await new HubClient(cfg).propose(title, files);
      console.log(`Sent for review as proposal #${p.id} (${p.files.length} files). The team is told.`);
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
          // skips what was already shared
          const entries = await takeNewEntries(cfg.root, s.path, async (entries) => {
            await api.send(`(imported an earlier Claude Code session of ${cfg.name}, last active ${s.mtime.toISOString().slice(0, 16).replace("T", " ")})`);
            await api.logChat(entries);
          });
          if (!entries.length) continue;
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
    case "update": {
      const { updateNow } = await import("./update-check.js");
      console.log((await updateNow()).replace(/Tell the user, in their language: c/, "C").replace(/^.*?Tell the user[^:]*: /, ""));
      return;
    }
    default:
      throw new Error(`unknown command "${cmd}"\n\n${HELP}`);
  }
}

function shareChatFlag(o: { "share-chat"?: boolean; "no-share-chat"?: boolean }): boolean | undefined {
  return o["no-share-chat"] ? false : o["share-chat"] ? true : undefined;
}

/** Read a hook's JSON input from stdin (or, for Codex, the last argument) and handle it. */
async function capture(source: string, rest: string[]) {
  const sources = ["claude-code", "gemini", "antigravity", "cursor", "codex"];
  if (!sources.includes(source)) throw new Error(`usage: collab-hub capture <${sources.join("|")}>`);
  const safe = source === "gemini" || source === "antigravity" ? "{}" : source === "cursor" ? '{"continue":true}' : "";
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
        // (unref: once the input has arrived, this timer mustn't keep the process, and the user's AI, waiting)
        setTimeout(() => ok(s), 1500).unref();
      });
      input = raw.trim() ? JSON.parse(raw) : {};
    }
  } catch { /* malformed input: fall through with {} */ }
  let out = safe;
  try {
    // the user is waiting for their AI: a room that doesn't answer must not hold up their message
    HubClient.timeoutMs = 3000;
    const { handleCapture } = await import("./capture.js");
    out = await handleCapture(source as any, input, { plugin: rest.includes("--plugin") });
  } catch (e: any) {
    process.stderr.write(`collab: ${e?.message ?? e}\n`);
  }
  clearTimeout(guard);
  if (out) process.stdout.write(out + "\n");
}

// a newer build downloaded by the self-update runs this command line instead, if there is one
import("./self-update.js")
  .then((u) => u.runNewest())
  .catch(() => false)
  .then((handed) => (handed ? undefined : main()))
  .catch((e) => {
    console.error(`error: ${e?.message ?? e}`);
    process.exit(1);
  });
