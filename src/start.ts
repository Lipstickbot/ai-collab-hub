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
}

const say = (m: string) => console.log(m);
const ts = () => new Date().toTimeString().slice(0, 8);

export async function start(o: StartOptions) {
  const root = resolve(o.dir ?? ".");
  const stops: (() => Promise<void> | void)[] = [];
  let publicBase: string | null = null;

  const joined = findProjectRoot(root) === root;
  const saved = joined ? (readSaved(root) as { hostedHub?: HostedHub }) : {};

  if (o.invite) {
    await joinFolder(o.invite, { name: o.name, dir: root, shareChat: o.shareChat });
  } else if (joined && !o.roomName && !o.hub) {
    // resume this folder's room
    if (saved.hostedHub) {
      const h = await ensureLocalHub(saved.hostedHub.port, saved.hostedHub.db, stops, false);
      publicBase = await publicAddress(h.port, o.tunnel, stops);
    }
    say(`Resuming room of ${root}.`);
  } else {
    // create a room
    let hubUrl = o.hub;
    let hosted: HostedHub | undefined;
    if (!hubUrl) {
      const home = process.env.COLLAB_HOME ?? join(homedir(), ".collab-hub");
      const db = join(home, "hub.db");
      const h = await ensureLocalHub(o.port ?? 8787, db, stops, o.port === undefined);
      hubUrl = h.url;
      hosted = { port: h.port, db };
      publicBase = await publicAddress(h.port, o.tunnel, stops);
    }
    const room = await createRoom(hubUrl, o.roomName ?? basename(root), o.adminToken);
    await joinFolder(makeInvite(hubUrl, room.id, room.key), { name: o.name ?? defaultName(), dir: root, shareChat: o.shareChat });
    if (hosted) await updateJson(join(root, ".collab", "config.json"), (d) => void (d.hostedHub = hosted));
  }

  if (publicBase) await updateJson(join(root, ".collab", "config.json"), (d) => void (d.publicHub = publicBase));
  const cfg = loadConfig(root);
  const api = new HubClient({ ...cfg, client: "cli" });
  const me = await api.whoami();

  // connect the AI tools on this computer
  if (o.setup !== false) {
    const found = detectClients();
    const command = o.command ?? defaultCommand();
    for (const c of found.filter((c) => c !== "codex" && !cfg.captured.includes(c))) {
      say("");
      await setup(c, command, root);
    }
    if (found.includes("codex")) say(`\nCodex found: run "collab-hub setup codex" for the two lines to add to ~/.codex/config.toml.`);
    if (!found.length) say(`\nNo AI coding tool found on this computer. Connect one later with "collab-hub setup <tool>",\nor use ChatGPT / claude.ai / Gemini in the browser with the extension (see extension/README.md).`);
  }

  // live-sync the folder
  const { FolderSync } = await import("./sync.js");
  const sync = new FolderSync(new HubClient({ ...cfg, client: "sync" }), cfg.room, cfg.root, {
    secrets: cfg.secrets,
    log: (m) => say(`[${ts()}] ${m}`),
  });
  await sync.start();
  stops.unshift(() => sync.stop());

  // tell the person what to send to friends
  const base = (publicBase ?? cfg.hub).replace(/\/+$/, "");
  const roomLink = makeInvite(base, cfg.room, cfg.key);
  const line = "─".repeat(72);
  say(`\n${line}`);
  say(` Room "${me.room.name}" is live. You are ${cfg.name}${me.role === "owner" ? " (owner)" : ""}.`);
  if (me.role === "owner") {
    say(`\n Invite a friend with a personal link (they appear under that name, you can revoke it):`);
    say(`   collab-hub invite <their name>`);
    say(`\n Or share the room link (works like a password, anyone with it can join):`);
    say(`   ${RUN} start '${roomLink}'`);
  }
  say(`\n Room page (live feed, project memory, files, download): ${roomLink}`);
  if (publicBase && /\/\/(10|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(publicBase)) {
    say(`\n This link works for people on the same network. For friends anywhere: restart with --tunnel,\n or host a hub online (see "Host a hub" in the README).`);
  }
  if (publicBase?.includes("trycloudflare.com")) {
    say(`\n The tunnel address changes every time you restart. For a permanent address, host a hub online.`);
  }
  say(`${line}\n\nSyncing ${cfg.root}. Keep this running; Ctrl+C to stop.`);

  const shutdown = async () => {
    for (const s of stops) await Promise.resolve(s()).catch(() => {});
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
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
async function ensureLocalHub(port: number, db: string, stops: (() => Promise<void> | void)[], tryOtherPorts: boolean) {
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

/** The address friends use: a public tunnel (--tunnel), else this computer's address on the local network. */
async function publicAddress(port: number, tunnel: boolean | undefined, stops: (() => Promise<void> | void)[]): Promise<string> {
  if (tunnel) {
    const t = await startTunnel(port);
    stops.push(() => void t.proc.kill());
    return t.url;
  }
  return `http://${lanAddress() ?? "localhost"}:${port}`;
}

export function lanAddress(): string | null {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  }
  return null;
}

/** Public HTTPS address through a Cloudflare quick tunnel (no account needed; needs the cloudflared program). */
export function startTunnel(port: number): Promise<{ url: string; proc: ChildProcess }> {
  if (!onPath("cloudflared")) {
    throw new Error(
      "--tunnel needs the free cloudflared program (no account needed):\n" +
        "  macOS:   brew install cloudflared\n" +
        "  Windows: winget install --id Cloudflare.cloudflared\n" +
        "  Linux:   https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/",
    );
  }
  return new Promise((ok, fail) => {
    const proc = spawn("cloudflared", ["tunnel", "--no-autoupdate", "--url", `http://localhost:${port}`], {
      stdio: ["ignore", "pipe", "pipe"],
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

/** How AI tools should call us back: the installed command if there is one, else through npx. */
function defaultCommand(): string {
  if (onPath("collab-hub")) return "collab-hub";
  if ((process.argv[1] ?? "").includes("_npx")) return RUN;
  const script = process.argv[1] ?? "";
  return !/\s/.test(process.execPath + script) ? `${process.execPath} ${script}` : RUN;
}

function defaultName(): string | undefined {
  return process.env.USER || process.env.USERNAME || undefined;
}

function quietSqliteWarning() {
  const emit = process.emitWarning;
  process.emitWarning = ((w: any, ...rest: any[]) =>
    String(w).includes("SQLite") ? undefined : emit.call(process, w, ...rest)) as typeof process.emitWarning;
}
