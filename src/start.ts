// `collab-hub start`: everything in one command.
//   start                     host a hub on this machine (or use --hub), create a room for this folder, connect the
//                             AI tools found on this computer, live-sync the folder and print the link for friends
//   start '<invite link>'     the friend's side: join, connect their AI tools, live-sync
//   start (again)             resume: restart the local hub if this folder hosts it, and sync
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { HubClient, makeInvite } from "./client.js";
import { findProjectRoot, loadConfig, updateJson } from "./config.js";
import { joinFolder, setup } from "./setup.js";
import { ensureCloudflared } from "./cloudflared.js";
import { RUN } from "./version.js";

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
    } else {
      // create a room
      let hubUrl = o.hub;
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
      const room = await createRoom(hubUrl, o.roomName ?? basename(root), o.adminToken);
      await joinFolder(makeInvite(hubUrl, room.id, room.key), { name: o.name, dir: root, shareChat: o.shareChat, say, client });
      if (hosted) await updateJson(join(root, ".collab", "config.json"), (d) => void (d.hostedHub = hosted));
      how = "created";
    }
    if (publicBase) await updateJson(join(root, ".collab", "config.json"), (d) => void (d.publicHub = publicBase));
  } catch (e) {
    for (const s of stops) await Promise.resolve(s()).catch(() => {});
    throw e;
  }
  return { how, root, publicBase, stops, ...(notices.length ? { notice: notices.join("\n") } : {}) };
}

/** The lines to show once a room is open: who you are, how to invite people, caveats of hosting here. */
export async function roomSummary(root: string, publicBase: string | null): Promise<string[]> {
  const cfg = loadConfig(root);
  const me = await new HubClient({ ...cfg, client: "cli" }).whoami();
  const roomLink = makeInvite((publicBase ?? cfg.publicHub ?? cfg.hub).replace(/\/+$/, ""), cfg.room, cfg.key);
  const out = [`Room "${me.room.name}" is live. You are ${cfg.name}${me.role === "owner" ? " (owner)" : ""}.`];
  if (me.role === "owner") {
    out.push(
      ``,
      `Send this link to your friends. In Claude Code with the collab plugin they type:`,
      `  /collab:join ${roomLink}`,
      `(without the plugin, in a terminal: ${RUN} start '${roomLink}')`,
      ``,
      `Anyone with the link can join, so share it only with people you trust. To be able to remove one person later,`,
      `give them a personal link instead: /collab:invite <name> (or collab-hub invite <name>).`,
    );
  }
  out.push(``, `Room page (live feed, project memory, files, download): ${roomLink}`);
  if (publicBase && /\/\/(10|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(publicBase)) {
    out.push(``, `This link works for people on the same network. For friends anywhere: use a tunnel,`, `or host a hub online (see "Host a hub online" in the README).`);
  }
  if (publicBase?.includes("trycloudflare.com")) {
    out.push(``, `The tunnel address changes every time it restarts. For a permanent address, host a hub online.`);
  }
  return out;
}

export async function start(o: StartOptions) {
  const say = (m: string) => console.log(m);
  const { root, publicBase, stops } = await openRoom(o, say);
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
    if (!found.length) say(`\nNo AI coding tool found on this computer. Connect one later with "collab-hub setup <tool>",\nor use ChatGPT / claude.ai / Gemini in the browser with the extension (see extension/README.md).`);
  }

  // live-sync the folder
  const { FolderSync } = await import("./sync.js");
  const { GuardedSync } = await import("./sync-guard.js");
  const log = (m: string) => say(`[${ts()}] ${m}`);
  const sync = new GuardedSync(
    () => cfg.root,
    () => new FolderSync(new HubClient({ ...cfg, client: "sync" }), cfg.room, cfg.root, { secrets: cfg.secrets, log }),
    log,
  );
  await sync.start();
  stops.unshift(() => sync.stop());

  // tell the person what to send to friends
  const line = "─".repeat(72);
  say(`\n${line}`);
  for (const l of await roomSummary(root, publicBase)) say(l ? ` ${l}` : "");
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
      (url) => updateJson(join(root, ".collab", "config.json"), (d) => void (d.publicHub = url)),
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

async function createRoom(hub: string, name: string, adminToken?: string) {
  const res = await fetch(new URL("/api/rooms", hub), {
    method: "POST",
    headers: { "content-type": "application/json", ...(adminToken ? { authorization: `Bearer ${adminToken}` } : {}) },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`could not create a room on ${hub}: ${(await res.json().catch(() => ({}))).error ?? res.status}`);
  return (await res.json()) as { id: string; key: string; name: string };
}

/** Use the hub already running on this port (another folder may host it), or start one in this process. */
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
type Keeper = { url: Promise<string>; current?: string; proc?: ChildProcess; roots: Set<string>; timer?: NodeJS.Timeout; busy?: boolean };
const keepers = new Map<number, Keeper>();
const tunnelProcs = new Set<ChildProcess>();
process.once("exit", () => tunnelProcs.forEach((p) => p.kill()));
const envMs = (k: string, d: number) => (process.env[k] !== undefined && process.env[k] !== "" ? Number(process.env[k]) : d);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Whether a hub answers at `url` (its health page). */
async function hubAnswers(url: string, ms: number): Promise<boolean> {
  return fetch(url, { signal: AbortSignal.timeout(ms) })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: any) => j?.name === "ai-collab-hub")
    .catch(() => false);
}

async function openTunnel(port: number, say: (m: string) => void, k: Keeper): Promise<string> {
  const t = await startTunnel(port, say);
  tunnelProcs.add(t.proc);
  k.proc = t.proc;
  t.proc.once("exit", () => {
    tunnelProcs.delete(t.proc);
    if (k.proc === t.proc) k.proc = undefined;
  });
  // Cloudflare needs a few seconds to route a new quick tunnel (error 530 until then): hand out the link once it works
  const until = Date.now() + envMs("COLLAB_TUNNEL_WAIT_MS", 60_000);
  let ok = false;
  while (!(ok = await hubAnswers(t.url, 5000)) && Date.now() < until) await sleep(2000);
  if (!ok && envMs("COLLAB_TUNNEL_WAIT_MS", 60_000) > 0) say(`The tunnel ${t.url} doesn't answer yet; it may need another minute.`);
  k.current = t.url;
  return t.url;
}

function watchTunnel(port: number, k: Keeper, say: (m: string) => void) {
  const every = envMs("COLLAB_TUNNEL_CHECK_MS", 60_000);
  if (!every) return;
  let fails = 0;
  k.timer = setInterval(async () => {
    if (k.busy) return;
    if (k.proc && k.current && (await hubAnswers(k.current, 10_000))) return void (fails = 0);
    if (k.proc && k.current && ++fails < 3) return; // a hiccup: give it three minutes
    if (!(await hubAnswers(`http://localhost:${port}`, 2000))) return; // the hub itself is gone: nothing to publish
    k.busy = true;
    fails = 0;
    try {
      k.proc?.kill();
      const url = await openTunnel(port, say, k);
      k.url = Promise.resolve(url);
      say(`The room has a new public link (${url}): send friends the new link.`);
      for (const r of k.roots) await updateJson(join(r, ".collab", "config.json"), (d) => void (d.publicHub = url)).catch(() => {});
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
      return await k.url;
    } catch (e: any) {
      const why = String(e?.message ?? e).split("\n")[0];
      say(`Tunnel not available (${why}); using the local network.`);
      notices.push(
        `The room couldn't get an address reachable from anywhere (${why}), so for now it works only for people on ` +
          `the same network. It keeps trying in the background; ask for the link again later, or check that this ` +
          `computer can reach github.com and trycloudflare.com.`,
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
export async function startTunnel(port: number, say: (m: string) => void): Promise<{ url: string; proc: ChildProcess }> {
  const bin = await ensureCloudflared(say);
  return new Promise((ok, fail) => {
    const proc = spawn(bin, ["tunnel", "--no-autoupdate", "--url", `http://localhost:${port}`], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let seen = "";
    const timer = setTimeout(() => {
      proc.kill();
      fail(new Error(`cloudflared did not report a tunnel address in 45 s:\n${seen.slice(-800)}`));
    }, 45_000);
    const onData = (d: Buffer) => {
      seen += d.toString();
      const m = seen.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m) {
        clearTimeout(timer);
        say(`Public tunnel: ${m[0]}`);
        ok({ url: m[0], proc });
      }
    };
    proc.stdout!.on("data", onData);
    proc.stderr!.on("data", onData);
    proc.on("error", (e) => (clearTimeout(timer), fail(e)));
    proc.on("exit", (c) => (clearTimeout(timer), fail(new Error(`cloudflared exited (${c}):\n${seen.slice(-800)}`))));
  });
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
  if (has("gemini", ".gemini")) out.push("gemini");
  if (has("cursor", ".cursor")) out.push("cursor");
  if (has("codex", ".codex")) out.push("codex");
  return out;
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
