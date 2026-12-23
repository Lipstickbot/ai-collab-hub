// `collab-hub start`: everything in one command.
//   start                     host a hub on this machine (or use --hub), create a room for this folder, connect the
//                             AI tools found on this computer, live-sync the folder and print the link for friends
//   start '<invite link>'     the friend's side: join, connect their AI tools, live-sync
//   start (again)             resume: restart the local hub if this folder hosts it, and sync
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { HubClient, makeInvite, TEMP_TUNNEL_HOST as TUNNEL_HOSTS } from "./client.js";
import type { Task } from "./api.js";
import { postAddress } from "./rendezvous.js";
import { dnsFailed, robustFetch } from "./net.js";
import { findProjectRoot, loadConfig, sendModeOn, updateJson, userSettings } from "./config.js";
import { joinFolder, setup } from "./setup.js";
import { ensureCloudflared } from "./cloudflared.js";
import { RUN } from "./version.js";
import { pointAgentsToMemory } from "./agents-md.js";

export interface StartOptions {
  invite?: string;
  roomName?: string;
  name?: string;
  hub?: string;
  tunnel?: boolean;
  port?: number;
  dir?: string;
  shareChat?: boolean;
  setup?: boolean;
  command?: string;
  adminToken?: string;
  /** Host the room on this computer even if a server is set up (`collab-hub server`). */
  local?: boolean;
}

/** What `start` remembers in .collab/config.json when this folder's room lives on a hub this machine hosts. */
interface HostedHub {
  port: number;
  db: string;
  /** Reachable from anywhere through a tunnel (else the local network). */
  tunnel?: boolean;
}

type Stop = () => Promise<void> | void;
const ts = () => new Date().toTimeString().slice(0, 8);

export interface OpenedRoom {
  /** What happened: a new room, this folder's room resumed, or a teammate's room joined. */
  how: "created" | "resumed" | "joined";
  root: string;
  /** Address friends use, when this computer hosts the hub (LAN or tunnel). */
  publicBase: string | null;
  /** Hub and tunnel started by this process: call them to shut down. */
  stops: Stop[];
  /** Something the person should know, e.g. why the room is only on the local network. */
  notice?: string;
}

/**
 * The part of `start` that gets the folder into a room: join with an invite, resume this folder's room (restarting
 * the hub if this computer hosts it), or create one (on --hub, or on a hub started here). Used by the CLI and by
 * the collab_start_room / collab_join_room tools. Never touches stdout unless `say` does.
 */
export async function openRoom(o: StartOptions, say: (m: string) => void, client = "cli"): Promise<OpenedRoom> {
  const root = resolve(o.dir ?? ".");
  const stops: Stop[] = [];
  let publicBase: string | null = null;
  let how: OpenedRoom["how"];
  const notices: string[] = [];

  const joined = findProjectRoot(root) === root;
  const saved = joined ? (readSaved(root) as { hostedHub?: HostedHub }) : {};

  try {
    if (o.invite) {
      await joinFolder(o.invite, { name: o.name, dir: root, shareChat: o.shareChat, say, client });
      how = "joined";
    } else if (joined && !o.roomName && !o.hub) {
      // resume this folder's room
      if (saved.hostedHub) {
        const h = await ensureLocalHub(saved.hostedHub.port, saved.hostedHub.db, stops, false, say);
        publicBase = await publicAddress(h.port, o.tunnel ?? saved.hostedHub.tunnel ?? true, stops, say, notices, root);
      }
      say(`Resuming the room of ${root}.`);
      how = "resumed";
      const server = userSettings().server;
      if (saved.hostedHub && server) {
        notices.push(
          `This room is hosted on this computer, though there is a server (${server}). To have it there, with a link ` +
            `that works while this computer is off: collab_move_room_to_server (CLI: collab-hub server move).`,
        );
      }
    } else {
      // create a room: on the hub asked for, else on the team's server if this computer has one, else here
      const mine = userSettings();
      let hubUrl = o.hub ?? (o.local ? undefined : mine.server);
      const adminToken = o.adminToken ?? (hubUrl && hubUrl === mine.server ? mine.serverPassword : undefined);
      if (hubUrl && hubUrl === mine.server) say(`Creating the room on your server, ${hubUrl} (it may take a minute to wake up).`);
      let hosted: HostedHub | undefined;
      if (!hubUrl) {
        const home = process.env.COLLAB_HOME ?? join(homedir(), ".collab-hub");
        const db = join(home, "hub.db");
        const h = await ensureLocalHub(o.port ?? 8787, db, stops, o.port === undefined, say);
        hubUrl = h.url;
        const tunnel = o.tunnel ?? true;
        hosted = { port: h.port, db, tunnel };
        publicBase = await publicAddress(h.port, tunnel, stops, say, notices, root);
      }
      const room = await createRoom(hubUrl, o.roomName ?? basename(root), adminToken);
      await joinFolder(makeInvite(hubUrl, room.id, room.key), { name: o.name, dir: root, shareChat: o.shareChat, say, client });
      if (hosted) await updateJson(join(root, ".collab", "config.json"), (d) => void (d.hostedHub = hosted));
      how = "created";
    }
    // any AI tool opening the folder (also without the plugin) reads the project memory first. Not when joining: the
    // room's own AGENTS.md is on its way, and a second one made here would collide with it
    if (how !== "joined") pointAgentsToMemory(root);
    if (publicBase) {
      await updateJson(join(root, ".collab", "config.json"), (d) => void (d.publicHub = publicBase));
      if (how !== "joined") announceNew(root, publicBase);
    }
  } catch (e) {
    for (const s of stops) await Promise.resolve(s()).catch(() => {});
    throw e;
  }
  return { how, root, publicBase, stops, ...(notices.length ? { notice: notices.join("\n") } : {}) };
}

/** The lines to show once a room is open: who you are, how to invite people, caveats of hosting here. */
export async function roomSummary(root: string, publicBase: string | null): Promise<string[]> {
  const cfg = loadConfig(root);
  const api = new HubClient({ ...cfg, client: "cli" });
  const me = await api.whoami();
  const roomLink = makeInvite((publicBase ?? cfg.publicHub ?? cfg.hub).replace(/\/+$/, ""), cfg.room, cfg.key);
  const base = (publicBase ?? cfg.publicHub ?? cfg.hub).replace(/\/+$/, "");
  const roleNote = me.role === "owner" ? " (owner)" : me.role === "admin" ? " (admin)" : "";
  const out = [`Room "${me.room.name}" is live. You are ${cfg.name}${roleNote}.`];
  if (me.role === "owner" || me.role === "admin") {
    // the team link: everyone who joins with it gets their own access, which the owner and admins can take away
    const team = await api.teamLink({ publicHub: base }).catch(() => null);
    const link = team ?? roomLink;
    out.push(
      ``,
      `Send this link to your friends. In Claude Code with the collab plugin they type:`,
      `  /collab:join ${link}`,
      `(without the plugin, in a terminal: ${RUN} start '${link}')`,
      ``,
      team
        ? `Everyone who joins with it appears under their own name, and you can manage the team: make someone an admin ` +
            `(they can then invite and remove people), or remove someone (/collab:team).\n` +
            `Share it only with people you trust. A personal link for one person: /collab:invite <name> (or collab-hub invite <name>).`
        : `Anyone with the link can join, so share it only with people you trust. To be able to remove one person later,\n` +
            `give them a personal link instead: /collab:invite <name> (or collab-hub invite <name>).`,
    );
  }
  out.push(
    ``,
    me.role === "owner"
      ? `Your room page (live feed, conversations, project memory, files; it uses your owner key, so keep it to yourself): ${roomLink}`
      : `Room page (live feed, conversations, project memory, files): ${roomLink}`,
  );
  if (publicBase && /\/\/(10|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(publicBase)) {
    out.push(``, `This link works for people on the same network. For friends anywhere: use a tunnel,`, `or host a hub online (see "Host a hub online" in the README).`);
  }
  if (publicBase && TEMP_TUNNEL_HOST.test(new URL(publicBase).hostname)) {
    out.push(
      ``,
      `The tunnel address changes every time it restarts; friends' computers find the new address by themselves.`,
      `For an address that never changes (and a room that works while this computer is off), host a hub online.`,
    );
  }
  return out;
}

export async function start(o: StartOptions) {
  const say = (m: string) => console.log(m);
  const { root, publicBase, stops, notice } = await openRoom(o, say);
  const cfg = loadConfig(root);

  // connect the AI tools on this computer
  if (o.setup !== false) {
    const found = detectClients();
    const command = o.command ?? defaultCommand();
    for (const c of found.filter((c) => c !== "codex" && !cfg.captured.includes(c))) {
      say("");
      // the plugin / extension already brings the tools and hooks: a second copy in the project would run twice
      if (c === "claude-code" && hasClaudePlugin()) say("Claude Code: the collab plugin is installed, nothing to set up. Open Claude Code in this folder.");
      else if (c === "gemini" && hasGeminiExtension()) say("Gemini CLI: the ai-collab-hub extension is installed, nothing to set up. Open Gemini CLI in this folder.");
      else await setup(c, command, root);
    }
    if (found.includes("codex") && !codexInstalled()) say(`\nCodex found: run "collab-hub install codex" once, then restart Codex.`);
    if (hasAntigravity()) {
      const { antigravityPluginVersion } = await import("./antigravity.js");
      if (!antigravityPluginVersion()) say(`\nAntigravity found: run "collab-hub install antigravity" once, then restart Antigravity.`);
    }
    if (!found.length) say(`\nNo AI coding tool found on this computer. Connect one later with "collab-hub setup <tool>",\nor use ChatGPT / claude.ai / Gemini in the browser with the extension (see extension/README.md).`);
  }

  // live-sync the folder
  const { FolderSync } = await import("./sync.js");
  const { GuardedSync } = await import("./sync-guard.js");
  const log = (m: string) => say(`[${ts()}] ${m}`);
  const { notifierFor } = await import("./notify.js");
  const note = notifierFor(cfg);
  const sync = new GuardedSync(
    () => cfg.root,
    () => new FolderSync(new HubClient({ ...cfg, client: "sync" }), cfg.room, cfg.root, { secrets: cfg.secrets, log, sendMode: () => sendModeOn(cfg.root), onEvent: (e) => note?.push(e) }),
    log,
  );
  await sync.start();
  stops.unshift(() => sync.stop());

  // tell the person what to send to friends
  const line = "─".repeat(72);
  say(`\n${line}`);
  for (const l of await roomSummary(root, publicBase)) say(l ? ` ${l}` : "");
  if (notice) say(`\n Note: ${notice.split("\n").join("\n Note: ")}`);
  say(`${line}\n\nSyncing ${cfg.root}. Keep this running; Ctrl+C to stop.`);

  const shutdown = async () => {
    for (const s of stops) await Promise.resolve(s()).catch(() => {});
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

/** If this folder's room lives on a hub this computer hosts and it isn't running, start it (in this process). */
export async function resumeHostedHub(root: string, say: (m: string) => void): Promise<Stop[]> {
  const saved = readSaved(root) as { hostedHub?: HostedHub };
  if (!saved.hostedHub) return [];
  const stops: Stop[] = [];
  await ensureLocalHub(saved.hostedHub.port, saved.hostedHub.db, stops, false, say);
  // the old tunnel address died with the last session: open a new one in the background and save it,
  // so the room's link (collab_status, /collab:start, invites) works again
  if (saved.hostedHub.tunnel !== false) {
    void publicAddress(saved.hostedHub.port, true, [], say, [], root).then(
      async (url) => {
        await updateJson(join(root, ".collab", "config.json"), (d) => void (d.publicHub = url));
        announceNew(root, url);
      },
      () => {},
    );
  }
  return stops;
}

function readSaved(root: string): any {
  try {
    return JSON.parse(readFileSync(join(root, ".collab", "config.json"), "utf8"));
  } catch {
    return {};
  }
}

/**
 * Use the team's own server (a hub on Render or elsewhere) for new rooms on this computer: checks that it answers and
 * that the password lets you create rooms there, then saves it in ~/.collab-hub/settings.json. `url` null: stop using it.
 * The address may carry the password after "#", like a room link.
 */
export async function useServer(url: string | null, password?: string): Promise<string> {
  const { userSettingsFile } = await import("./config.js");
  const file = userSettingsFile();
  if (url === null) {
    await updateJson(file, (d) => void (delete d.server, delete d.serverPassword));
    return "New rooms will be hosted on this computer again (through a temporary tunnel).";
  }
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    throw new Error(`"${url}" isn't a web address; it looks like https://ai-collab-hub-xxxx.onrender.com`);
  }
  const pw = (password ?? decodeURIComponent(u.hash.replace(/^#/, ""))).trim();
  const base = u.origin;
  const r = await robustFetch(`${base}/api/server`, {
    headers: pw ? { authorization: `Bearer ${pw}` } : {},
    signal: AbortSignal.timeout(120_000), // a free server may take a minute to wake up
  })
    .then((x) => (x.ok ? x.json() : null))
    .catch(() => null);
  if (r?.name !== "ai-collab-hub") {
    throw new Error(`${base} doesn't answer as a collab hub (version 0.13 or newer). Check the address; a free server may still be starting: try again in a minute.`);
  }
  if (!r.canCreate) throw new Error(pw ? `The password for ${base} is wrong.` : `${base} needs its password (COLLAB_ADMIN_TOKEN).`);
  await updateJson(file, (d) => {
    d.server = base;
    if (pw) d.serverPassword = pw;
    else delete d.serverPassword;
  });
  return `From now on, new rooms on this computer are created on ${base}: a permanent address, and the room works even when this computer is off. Rooms that already exist stay where they are.` +
    (pw && pw.length < 12 ? ` The server's password is short (${pw.length} characters): a longer one is safer (change COLLAB_ADMIN_TOKEN in the server's settings, then give it here again).` : "");
}

/**
 * Move this folder's room to the team's own server (`useServer`): a new room there gets the shared files (pictures
 * too), the project memory and the unfinished tasks, then the folder is connected to it. The old room is left as it
 * was. Files come from the old room when it can be reached (its hub is started here if this computer hosts it),
 * and from the folder in any case: the folder is synced with the new room right after.
 */
export async function moveRoomToServer(dir: string, say: (m: string) => void, client = "cli"): Promise<{ root: string; invite: string; files: number; tasks: number }> {
  const mine = userSettings();
  if (!mine.server) throw new Error("No server set up yet. First the server's address and password: collab-hub server <address> <password> (or /collab:server).");
  const root = findProjectRoot(dir);
  if (!root) throw new Error("This folder isn't in a room yet: just start one (collab-hub start), it goes on the server.");
  const old = loadConfig(root);
  if (new URL(old.hub).origin === new URL(mine.server).origin) throw new Error(`This folder's room is already on ${mine.server}.`);
  const saved = readSaved(root) as { hostedHub?: HostedHub };
  const stops: Stop[] = [];
  let files = 0;
  let tasks = 0;
  try {
    const from = new HubClient({ hub: old.hub, room: old.room, key: old.key, name: old.name, client });
    let st = await from.status().catch(() => null);
    if (!st && saved.hostedHub) {
      await ensureLocalHub(saved.hostedHub.port, saved.hostedHub.db, stops, false, () => {}).catch(() => null);
      st = await from.status().catch(() => null);
    }
    say(`Moving the room "${st?.room.name ?? basename(root)}" to ${mine.server} (it may take a minute to wake up).`);
    const room = await createRoom(mine.server, st?.room.name ?? basename(root), mine.serverPassword);
    const to = new HubClient({ hub: mine.server, room: room.id, key: room.key, name: old.name, client });
    if (st) {
      // the files, in batches; memory is one of them (PROJECT_MEMORY.md)
      const list = (await from.listFiles({ binary: true })).map((f) => f.path);
      for (let i = 0; i < list.length; i += 50) {
        const part = list.slice(i, i + 50);
        const got: any[] = await from.readFiles(part).catch(() => part.map((path) => ({ path, later: true })));
        for (const [n, f] of got.entries()) if (f.later) got[n] = await from.readFile(f.path).catch(() => f);
        const batch = got
          .filter((f) => typeof f.content === "string")
          .map((f) => ({ path: f.path as string, content: f.content as string, binary: !!f.binary, baseVersion: 0, summary: "moved to the server" }));
        if (batch.length) {
          const res = await to.writeFiles(batch);
          files += res.filter((r) => "ok" in r).length;
          // a new room starts with its own (empty) project memory: the old one replaces it
          const again = res.flatMap((r) => ("conflict" in r && r.conflict ? [{ ...batch.find((f) => f.path === r.path)!, baseVersion: r.conflict.version }] : []));
          if (again.length) files += (await to.writeFiles(again)).filter((r) => "ok" in r).length;
        }
      }
      const open = (await from.tasks().catch(() => ({ tasks: [] as Task[] }))).tasks.filter((t) => t.status !== "done" && t.status !== "cancelled");
      if (open.length) {
        await to.plan(open.map((t) => ({ title: t.title, details: t.details, assignee: t.assignee, files: t.files })), { coordinate: false });
        tasks = open.length;
      }
    }
    // connect the folder to the new room; the sync starts over with it (its state is per room)
    await updateJson(join(root, ".collab", "config.json"), (d) => {
      for (const k of ["room", "key", "hub", "hostedHub", "publicHub", "rendezvous"]) delete d[k];
    });
    await joinFolder(makeInvite(mine.server, room.id, room.key), { name: old.name, dir: root, shareChat: old.shareChat, say, client });
    return { root, invite: makeInvite(mine.server, room.id, room.key), files, tasks };
  } finally {
    for (const s of stops) await Promise.resolve(s()).catch(() => {});
  }
}

async function createRoom(hub: string, name: string, adminToken?: string) {
  const res = await robustFetch(new URL("/api/rooms", hub), {
    method: "POST",
    headers: { "content-type": "application/json", ...(adminToken ? { authorization: `Bearer ${adminToken}` } : {}) },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`could not create a room on ${hub}: ${(await res.json().catch(() => ({}))).error ?? res.status}`);
  return (await res.json()) as { id: string; key: string; name: string };
}

/** Use the hub already running on this port (another folder may host it), or start one in this process. */
/** Whether this Node has the built-in SQLite the hub stores rooms in (Node 22.13 and newer). */
async function hasSqlite(): Promise<boolean> {
  if (process.env.COLLAB_TEST_NO_SQLITE) return false; // tests: act like an older Node
  quietSqliteWarning();
  return import("node:sqlite").then(() => true, () => false);
}

/**
 * The plugin's launcher next to the running CLI (plugin/bin/collab-hub, or collab-hub.exe on Windows): it finds a Node
 * new enough on this computer, or downloads the official one from nodejs.org once.
 */
function launcherPath(): string | null {
  const cli = process.argv[1];
  if (!cli) return null;
  const bin = join(resolve(cli, "..", ".."), "bin", process.platform === "win32" ? "collab-hub.exe" : "collab-hub");
  return existsSync(bin) ? bin : null;
}

/**
 * Start the hub in its own process with a Node that has SQLite, for an AI tool that runs this one on an older Node.
 * Resolves with its address once it answers; null if the port is taken. Stopped with the other `stops`.
 */
async function hubWithNewerNode(port: number, db: string, stops: Stop[], say: (m: string) => void): Promise<{ url: string; port: number } | null> {
  const bin = launcherPath();
  if (!bin) {
    throw new Error(
      `Hosting a room on this computer needs Node.js 22.13 or newer (this is ${process.versions.node}). Install it from ` +
        `https://nodejs.org, or put the room on your own free server (/collab:server), or join a friend's room.`,
    );
  }
  if (port === 0) port = await freePort();
  say(`Starting the hub with a newer Node.js (the first time it is downloaded once, about 50 MB; this can take a minute)…`);
  const child = spawn(bin, ["serve", "--port", String(port), "--db", db], {
    stdio: ["ignore", "ignore", "pipe"],
    env: { ...process.env, COLLAB_HOME: process.env.COLLAB_HOME ?? join(homedir(), ".collab-hub") },
    windowsHide: true,
  });
  let err = "";
  child.stderr?.on("data", (d) => void (err = (err + d).slice(-2000)));
  let exited: number | null = null;
  child.once("exit", (code) => void (exited = code ?? 1));
  const kill = () => void child.kill();
  process.once("exit", kill);
  const url = `http://localhost:${port}`;
  const deadline = Date.now() + 5 * 60_000; // a first download over a slow line
  while (Date.now() < deadline) {
    if (exited !== null) {
      if (/EADDRINUSE/.test(err)) return null;
      throw new Error(`the hub could not start: ${err.trim().split("\n").slice(-3).join(" ") || `exit code ${exited}`}`);
    }
    const ok = await fetch(url, { signal: AbortSignal.timeout(1500) })
      .then((r) => r.json())
      .then((j: any) => j?.name === "ai-collab-hub", () => false);
    if (ok) {
      stops.push(() => {
        process.removeListener("exit", kill);
        child.kill();
      });
      say(`Hub started on this computer at ${url} (data: ${db}).`);
      return { url, port };
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error("the hub took too long to start (downloading Node.js?). Try again in a minute.");
}

async function freePort(): Promise<number> {
  const { createServer } = await import("node:net");
  return new Promise((ok, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
}

export async function ensureLocalHub(port: number, db: string, stops: Stop[], tryOtherPorts: boolean, say: (m: string) => void) {
  for (let p = port; p < port + (tryOtherPorts ? 20 : 1); p++) {
    const url = `http://localhost:${p}`;
    const running = await fetch(url, { signal: AbortSignal.timeout(1500) })
      .then((r) => r.json())
      .then((j: any) => j?.name === "ai-collab-hub")
      .catch(() => null);
    if (running) {
      say(`Using the hub already running at ${url}.`);
      return { url, port: p };
    }
    try {
      const { mkdir } = await import("node:fs/promises");
      await mkdir(resolve(db, ".."), { recursive: true });
      if (!(await hasSqlite())) {
        // an older Node (e.g. Gemini CLI on Node 20): run the hub with a newer one, through the plugin's launcher
        const h = await hubWithNewerNode(p, db, stops, say);
        if (h) return h;
        continue; // the port is taken: the next one
      }
      quietSqliteWarning();
      const { startHub } = await import("./hub/server.js");
      const h = await startHub({ port: p, dbFile: db, log: (m) => say(`[${ts()}] hub: ${m}`) });
      stops.push(() => h.close());
      const actual = (h.server.address() as { port: number }).port; // p may be 0 (any free port)
      say(`Hub started on this computer at http://localhost:${actual} (data: ${db}).`);
      return { url: `http://localhost:${actual}`, port: actual };
    } catch (e: any) {
      if (e?.code !== "EADDRINUSE" || !tryOtherPorts) throw e;
    }
  }
  throw new Error(`no free port between ${port} and ${port + 19}; pass --port`);
}

/**
 * The address friends use: a public tunnel (the default), else this computer's address on the local network. If the
 * tunnel can't start (offline, blocked), the room still opens on the local network and `notices` says why.
 */
/**
 * Tunnels kept by this process, one per local hub port. A room asked for again reuses its tunnel; a watchdog checks
 * the public address every minute and, when it stops answering (cloudflared died, the edge dropped it, or it never
 * came up), opens a new tunnel and saves the new address in the config of every folder that uses it.
 */
type Keeper = {
  url: Promise<string>;
  current?: string;
  proc?: ChildProcess;
  roots: Set<string>;
  timer?: NodeJS.Timeout;
  busy?: boolean;
  posted?: number;
  /** The address couldn't be checked from this network (it blocks the service): it likely works from elsewhere. */
  unverified?: boolean;
};
const keepers = new Map<number, Keeper>();
const tunnelProcs = new Set<ChildProcess>();
process.once("exit", () => tunnelProcs.forEach((p) => p.kill()));
const envMs = (k: string, d: number) => (process.env[k] !== undefined && process.env[k] !== "" ? Number(process.env[k]) : d);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Whether a hub answers at `url` (its health page). */
/**
 * How the address answers from this computer: "ok" (our hub), "answered" (something else did: the tunnel isn't routed
 * yet, or never will be), "blocked" (the connection was cut or timed out: this network blocks the service, so the
 * address may still work from other networks), "gone" (the name doesn't exist).
 */
async function hubCheck(url: string, ms: number): Promise<"ok" | "answered" | "blocked" | "gone"> {
  if (process.env.COLLAB_TEST_TUNNELS_GONE) return "gone"; // tests: made-up addresses, not looked up on the real internet
  try {
    const r = await robustFetch(url, { signal: AbortSignal.timeout(ms) });
    const j: any = r.ok ? await r.json().catch(() => null) : null;
    return j?.name === "ai-collab-hub" ? "ok" : "answered";
  } catch (e) {
    return dnsFailed(e) ? "gone" : "blocked";
  }
}

async function hubAnswers(url: string, ms: number): Promise<boolean> {
  return robustFetch(url, { signal: AbortSignal.timeout(ms) })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: any) => j?.name === "ai-collab-hub")
    .catch(() => false);
}

/**
 * Free services that give this computer a public https address, tried in order until one actually answers from the
 * internet: some networks block Cloudflare's tunnel connections (port 7844) while plain SSH still works.
 * COLLAB_TUNNEL=cloudflare,localhost.run,pinggy picks and orders them.
 */
const TUNNELS: Record<string, (port: number, say: (m: string) => void) => Promise<{ url: string; proc: ChildProcess }>> = {
  cloudflare: (port, say) => startTunnel(port, say),
  "localhost.run": (port, say) => startSshTunnel(port, say, "localhost.run"),
  pinggy: (port, say) => startSshTunnel(port, say, "pinggy"),
  serveo: (port, say) => startSshTunnel(port, say, "serveo"),
  // tests: a "tunnel" at a given address (COLLAB_TUNNEL=test)
  ...(process.env.COLLAB_TEST_TUNNEL_URL
    ? { test: async () => ({ url: process.env.COLLAB_TEST_TUNNEL_URL!, proc: spawn(process.execPath, ["-e", "setTimeout(() => {}, 600000)"]) }) }
    : {}),
};

/** Temporary public addresses: they change when the tunnel is reopened. */
export const TEMP_TUNNEL_HOST = TUNNEL_HOSTS;

/**
 * Tell friends' computers where the room is now: the hub signs the address with the room's key and it is posted on
 * a public notice board, where their AI looks when the old address stops answering (see rendezvous.ts).
 */
async function announceRoom(root: string, url: string): Promise<boolean> {
  try {
    const cfg = loadConfig(root);
    const r = await new HubClient({ ...cfg, client: "cli" }).announce(url);
    return (await postAddress(cfg.room, r.pub, r.message)) > 0;
  } catch {
    return false; // an older hub, or no internet: friends then need the new link
  }
}

/** After a room's public address is saved in its folder: post it (tunnels only; a local-network address isn't news). */
function announceNew(root: string, url: string) {
  if (!/^https:/.test(url)) return;
  for (const k of keepers.values()) if (k.roots.has(root)) k.posted = Date.now();
  void announceRoom(root, url);
}

async function announceAll(k: Keeper, url: string) {
  k.posted = Date.now();
  for (const r of k.roots) await announceRoom(r, url);
}

async function openTunnel(port: number, say: (m: string) => void, k: Keeper): Promise<string> {
  const order = (process.env.COLLAB_TUNNEL || "cloudflare,localhost.run,pinggy,serveo").split(",").map((x) => x.trim()).filter((x) => TUNNELS[x]);
  const wait = envMs("COLLAB_TUNNEL_WAIT_MS", 30_000);
  const problems: string[] = [];
  // tunnels that started but can't be reached from this network (it blocks them): kept in case none can be checked
  const blockedHere: { name: string; t: { url: string; proc: ChildProcess } }[] = [];
  const done = (name: string, t: { url: string; proc: ChildProcess }, unverified: boolean) => {
    for (const b of blockedHere) if (b.t !== t) b.t.proc.kill();
    k.proc = t.proc;
    k.current = t.url;
    k.unverified = unverified;
    say(unverified ? `Public link (${name}; this network blocks it, so it couldn't be checked from here): ${t.url}` : `Public link (${name}): ${t.url}`);
    return t.url;
  };
  for (const name of order) {
    let t: { url: string; proc: ChildProcess };
    try {
      t = await TUNNELS[name](port, say);
    } catch (e: any) {
      problems.push(`${name}: ${String(e?.message ?? e).split("\n")[0]}`);
      continue;
    }
    tunnelProcs.add(t.proc);
    t.proc.once("exit", () => {
      tunnelProcs.delete(t.proc);
      if (k.proc === t.proc) k.proc = undefined;
    });
    // the address must work from the internet before anyone gets it (Cloudflare answers 530 / 1033 until it routes,
    // and forever if this network blocks its tunnel connections)
    let ok = wait <= 0;
    let onlyBlocked = true; // every check was cut off (never an answer, never a missing name)
    const until = Date.now() + wait;
    while (!ok && Date.now() < until) {
      const r = await hubCheck(t.url, 5000);
      ok = r === "ok";
      if (r !== "blocked") onlyBlocked = false;
      if (!ok) await sleep(1500);
    }
    if (ok) return done(name, t, false);
    problems.push(`${name}: ${t.url} didn't answer from the internet`);
    if (onlyBlocked && t.proc.exitCode === null) {
      blockedHere.push({ name, t });
      say(`${name} is blocked on this network; trying the next way.`);
      continue;
    }
    say(`${name} didn't work from this network; trying the next way.`);
    t.proc.kill();
  }
  const first = blockedHere.find((b) => b.t.proc.exitCode === null);
  if (first) return done(first.name, first.t, true);
  throw new Error(problems.join("; ") || "no tunnel service configured");
}

function watchTunnel(port: number, k: Keeper, say: (m: string) => void) {
  const every = envMs("COLLAB_TUNNEL_CHECK_MS", 60_000);
  if (!every) return;
  let fails = 0;
  k.timer = setInterval(async () => {
    if (k.busy) return;
    // an address this network can't reach can't be checked from here either: keep it while its tunnel runs
    const alive = k.proc && k.proc.exitCode === null;
    if (k.proc && k.current && ((k.unverified && alive) || (await hubAnswers(k.current, 10_000)))) {
      fails = 0;
      // the notice board forgets after a while (ntfy.sh: 12 hours): post the address again now and then
      if (Date.now() - (k.posted ?? 0) > envMs("COLLAB_REPOST_MS", 6 * 3600_000)) await announceAll(k, k.current);
      return;
    }
    if (k.proc && k.current && ++fails < 3) return; // a hiccup: give it three minutes
    if (!(await hubAnswers(`http://localhost:${port}`, 2000))) return; // the hub itself is gone: nothing to publish
    k.busy = true;
    fails = 0;
    try {
      k.proc?.kill();
      const url = await openTunnel(port, say, k);
      k.url = Promise.resolve(url);
      say(`The room has a new public link (${url}); friends' computers find it by themselves.`);
      for (const r of k.roots) await updateJson(join(r, ".collab", "config.json"), (d) => void (d.publicHub = url)).catch(() => {});
      await announceAll(k, url);
    } catch {
      /* offline or blocked: try again at the next check */
    } finally {
      k.busy = false;
    }
  }, every);
  k.timer.unref();
}

function stopTunnel(port: number) {
  const k = keepers.get(port);
  if (!k) return;
  keepers.delete(port);
  if (k.timer) clearInterval(k.timer);
  k.proc?.kill();
}

async function publicAddress(
  port: number,
  tunnel: boolean,
  stops: Stop[],
  say: (m: string) => void,
  notices: string[] = [],
  root?: string,
): Promise<string> {
  if (tunnel) {
    let k = keepers.get(port);
    if (!k) {
      const fresh: Keeper = { url: Promise.resolve(""), roots: new Set() };
      fresh.url = openTunnel(port, say, fresh);
      fresh.url.catch(() => {});
      keepers.set(port, fresh);
      watchTunnel(port, fresh, say);
      stops.push(() => stopTunnel(port));
      k = fresh;
    }
    if (root) k.roots.add(root);
    try {
      const url = await k.url;
      if (k.unverified) {
        notices.push(
          `This computer's network blocks the tunnel service the room's link goes through (it happens in some countries, ` +
            `e.g. Russia), so the link couldn't be checked from here. Friends in other countries can most likely open it; ` +
            `people on a network like this one can't. If a friend can't open it: turn on a VPN on this computer and start ` +
            `the room again, or put the room on your own free server (/collab:server), or let the friend start the room.`,
        );
      }
      return url;
    } catch (e: any) {
      const why = String(e?.message ?? e).split("\n")[0];
      say(`Tunnel not available (${why}); using the local network.`);
      notices.push(
        `The room couldn't get an address reachable from anywhere (${why}), so for now it works only for people on ` +
          `the same network. It keeps trying in the background; ask for the link again later. If it never works, this network ` +
          `blocks these services (it happens in some countries, e.g. Russia). Then: let a teammate on another network ` +
          `start the room and join theirs, or turn on a VPN on this computer and start the room again, or use a hub on a server.`,
      );
    }
  }
  return `http://${lanAddress() ?? "localhost"}:${port}`;
}

export function lanAddress(): string | null {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  }
  return null;
}

/** Public HTTPS address through a Cloudflare quick tunnel (no account needed; cloudflared is fetched if missing). */
/** Start a program that prints its public address, and wait for the address. */
function spawnForUrl(bin: string, args: string[], pattern: RegExp, label: string, ms = 45_000): Promise<{ url: string; proc: ChildProcess }> {
  return new Promise((ok, fail) => {
    const proc = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let seen = "";
    const timer = setTimeout(() => {
      proc.kill();
      fail(new Error(`${label} did not report an address in ${Math.round(ms / 1000)} s: ${seen.trim().split("\n").pop() ?? ""}`));
    }, ms);
    const onData = (d: Buffer) => {
      seen += d.toString();
      const m = seen.match(pattern);
      if (m) {
        clearTimeout(timer);
        ok({ url: m[0], proc });
      }
    };
    proc.stdout!.on("data", onData);
    proc.stderr!.on("data", onData);
    proc.on("error", (e) => (clearTimeout(timer), fail(e)));
    proc.on("exit", (c) => (clearTimeout(timer), fail(new Error(`${label} exited (${c}): ${seen.trim().split("\n").pop() ?? ""}`))));
  });
}

/** Public HTTPS address through a Cloudflare quick tunnel (no account needed; cloudflared is fetched if missing). */
export async function startTunnel(port: number, say: (m: string) => void): Promise<{ url: string; proc: ChildProcess }> {
  const bin = await ensureCloudflared(say);
  return spawnForUrl(bin, ["tunnel", "--no-autoupdate", "--url", `http://localhost:${port}`], /https:\/\/[a-z0-9-]+\.trycloudflare\.com/, "cloudflared");
}

/** The SSH client (built into Windows 10+, macOS and Linux). */
function sshProgram(): string | null {
  const names = process.platform === "win32" ? ["ssh.exe"] : ["ssh"];
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  if (process.platform === "win32") dirs.push(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "OpenSSH"));
  for (const d of dirs) for (const n of names) if (existsSync(join(d, n))) return join(d, n);
  return null;
}

/** Public HTTPS address through a free SSH tunnel service (no account, nothing to install). */
export async function startSshTunnel(port: number, _say: (m: string) => void, service: "localhost.run" | "pinggy" | "serveo") {
  const ssh = sshProgram();
  if (!ssh) throw new Error("no ssh program on this computer");
  const home = process.env.COLLAB_HOME ?? join(homedir(), ".collab-hub");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(home, { recursive: true });
  const common = [
    "-T",
    "-o", "StrictHostKeyChecking=accept-new",
    "-o", `UserKnownHostsFile=${join(home, "known_hosts")}`,
    "-o", "BatchMode=yes",
    "-o", "ConnectTimeout=15",
    "-o", "ServerAliveInterval=30",
    "-o", "ServerAliveCountMax=3",
    "-o", "ExitOnForwardFailure=yes",
  ];
  if (service === "serveo")
    return spawnForUrl(ssh, [...common, "-R", `80:localhost:${port}`, "serveo.net"], /https:\/\/[a-z0-9-]+\.(?:serveo\.net|serveousercontent\.com)/i, "serveo", 30_000);
  return service === "localhost.run"
    ? spawnForUrl(ssh, [...common, "-R", `80:localhost:${port}`, "nokey@localhost.run"], /https:\/\/[a-z0-9-]+\.lhr\.life/, "localhost.run", 30_000)
    : spawnForUrl(ssh, [...common, "-p", "443", "-R", `0:localhost:${port}`, "a.pinggy.io"], /https:\/\/[a-z0-9.-]+\.pinggy\.(?:link|online)/i, "pinggy", 30_000);
}

function onPath(bin: string): boolean {
  const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  return (process.env.PATH ?? "").split(delimiter).some((d) => d && exts.some((e) => existsSync(join(d, bin + e))));
}

/** Whether `collab-hub install codex` registered the collab MCP server in Codex's config. */
export function codexInstalled(): boolean {
  try {
    return /^\[mcp_servers\.collab\]/m.test(readFileSync(join(process.env.CODEX_HOME || join(homedir(), ".codex"), "config.toml"), "utf8"));
  } catch {
    return false;
  }
}

/** AI coding tools installed on this computer (by their program or their settings folder). */
export function detectClients(): string[] {
  const home = homedir();
  const has = (bin: string, dir: string) => onPath(bin) || existsSync(join(home, dir));
  const out: string[] = [];
  if (has("claude", ".claude")) out.push("claude-code");
  // (Antigravity, its successor, keeps its settings in ~/.gemini too)
  if (onPath("gemini") || existsSync(join(home, ".gemini", "settings.json")) || (existsSync(join(home, ".gemini")) && !hasAntigravity())) out.push("gemini");
  if (has("cursor", ".cursor")) out.push("cursor");
  if (has("codex", ".codex")) out.push("codex");
  return out;
}

/** Whether Google Antigravity is on this computer. */
export function hasAntigravity(): boolean {
  const g = join(homedir(), ".gemini");
  return onPath("agy") || ["antigravity-cli", "antigravity", "config"].some((d) => existsSync(join(g, d)));
}

/** Whether the Claude Code plugin from this repository's marketplace is installed for this user. */
export function hasClaudePlugin(): boolean {
  const dir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  try {
    const list = JSON.parse(readFileSync(join(dir, "plugins", "installed_plugins.json"), "utf8"));
    return Object.keys(list.plugins ?? {}).some((k) => k === "collab@ai-collab-hub");
  } catch {
    return false;
  }
}

/** Whether the Gemini CLI extension is installed for this user. */
export function hasGeminiExtension(): boolean {
  return existsSync(join(homedir(), ".gemini", "extensions", "ai-collab-hub", "gemini-extension.json"));
}

/** How AI tools should call us back: the installed command if there is one, else through npx. */
function defaultCommand(): string {
  if (onPath("collab-hub")) return "collab-hub";
  if ((process.argv[1] ?? "").includes("_npx")) return RUN;
  const script = process.argv[1] ?? "";
  return !/\s/.test(process.execPath + script) ? `${process.execPath} ${script}` : RUN;
}

function quietSqliteWarning() {
  const emit = process.emitWarning;
  process.emitWarning = ((w: any, ...rest: any[]) =>
    String(w).includes("SQLite") ? undefined : emit.call(process, w, ...rest)) as typeof process.emitWarning;
}
