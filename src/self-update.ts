// Self-update of the plugin's code. The Claude app updates third-party plugins only when asked (or with auto-update
// on), so a fix could take days to reach people. Instead, the bundled CLI (plugin/lib, also used by the Gemini
// extension and the Codex install) fetches a newer build published in this repository's plugin/lib, checks every
// file against the SHA-256 list in that build's files.json, makes sure it starts, and keeps it in
// ~/.collab-hub/updates. The next time a session starts, the launcher's CLI hands over to it.
// Skills, commands and hooks still come with the plugin itself. COLLAB_NO_SELF_UPDATE=1 turns this off.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { VERSION } from "./version.js";

/** `base`: where this list was read from (its files are fetched from there first). */
export type Manifest = { version: string; files: Record<string, string>; base?: string };

export const UPDATE_BASE = "https://raw.githubusercontent.com/Lipstickbot/ai-collab-hub/main/plugin/lib/";
// a mirror of the same repository files, for networks where raw.githubusercontent.com is slow or blocked; every file is
// still checked against the SHA-256 list, so a mirror can at worst serve an older (complete) build or nothing
export const UPDATE_MIRROR = "https://cdn.jsdelivr.net/gh/Lipstickbot/ai-collab-hub@main/plugin/lib/";
const bases = () => (process.env.COLLAB_UPDATE_BASE ? process.env.COLLAB_UPDATE_BASE.split(",") : [UPDATE_BASE, UPDATE_MIRROR]);
const home = () => process.env.COLLAB_HOME || join(homedir(), ".collab-hub");
const updates = () => join(home(), "updates");

/** Whether `a` is a newer x.y.z version than `b`. */
export function isNewer(a: string, b: string): boolean {
  const p = (v: string) => v.split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [p(a), p(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** This process runs the bundled CLI (plugin/lib/cli.mjs), the copy that can update itself. */
export function runningBundle(): boolean {
  return /[\\/]lib[\\/]cli\.mjs$/.test(process.argv[1] ?? "") || /[\\/]updates[\\/][^\\/]+[\\/]lib[\\/]cli\.mjs$/.test(process.argv[1] ?? "");
}

export const selfUpdateOn = () => process.env.COLLAB_NO_SELF_UPDATE !== "1" && runningBundle();

/** The newest downloaded build, if it is newer than this one. */
export function installedUpdate(): { version: string; cli: string } | null {
  try {
    const cur = JSON.parse(readFileSync(join(updates(), "current.json"), "utf8"));
    if (typeof cur?.version === "string" && isNewer(cur.version, VERSION) && existsSync(cur.cli)) return cur;
  } catch {}
  return null;
}

/**
 * Hand this run over to a newer downloaded build, if there is one. Returns true when it did (the newer CLI then
 * runs the command line itself), false to go on with this one.
 */
export async function runNewest(): Promise<boolean> {
  if (process.env.COLLAB_DELEGATED === "1" || !selfUpdateOn()) return false;
  const cur = installedUpdate();
  if (!cur) return false;
  process.env.COLLAB_DELEGATED = "1";
  try {
    await import(pathToFileURL(cur.cli).href);
    return true;
  } catch (e: any) {
    process.stderr.write(`collab: the downloaded update ${cur.version} didn't start (${e?.message ?? e}); using ${VERSION}\n`);
    return false;
  }
}

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function get(url: string, ms: number): Promise<Uint8Array> {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** The newest published version list: from the first source that answers with the newest version. */
export async function fetchManifest(base?: string): Promise<Manifest> {
  if (base) return readManifest(base);
  let best: Manifest | null = null;
  let err: unknown = null;
  for (const b of bases()) {
    try {
      const m = await readManifest(b);
      if (!best || isNewer(m.version, best.version)) best = m;
      if (b === UPDATE_BASE) break; // the main source answered: it is the most current
    } catch (e) {
      err = e;
    }
  }
  if (!best) throw err ?? new Error("no update source answered");
  return best;
}

async function readManifest(base: string): Promise<Manifest> {
  const m = JSON.parse(new TextDecoder().decode(await get(new URL("files.json", base).href, 8000)));
  if (!/^\d+\.\d+\.\d+/.test(m?.version ?? "") || typeof m.files !== "object") throw new Error("bad files.json");
  for (const [f, h] of Object.entries(m.files)) {
    if (typeof h !== "string" || !/^[0-9a-f]{64}$/.test(h) || f.split(/[\\/]/).some((p) => p === ".." || p === "") || /^[\\/]|:/.test(f)) {
      throw new Error(`bad entry in files.json: ${f}`);
    }
  }
  return { version: m.version, files: m.files, base };
}

/** Download, verify and activate build `m`. Returns its version, or throws (nothing changes then). */
export async function installUpdate(m: Manifest, base?: string): Promise<string> {
  const target = join(updates(), m.version);
  const lib = join(target, "lib");
  if (!existsSync(join(target, "ok"))) {
    // the source the list came from first, then the others
    const order = [...new Set([base ?? m.base ?? bases()[0], ...bases()])];
    let last: unknown = null;
    for (const b of order) {
      try {
        await download(m, b, target);
        last = null;
        break;
      } catch (e) {
        last = e;
      }
    }
    if (last) throw last;
  }
  writeFileSync(join(updates(), "current.json.tmp"), JSON.stringify({ version: m.version, cli: join(lib, "cli.mjs") }));
  renameSync(join(updates(), "current.json.tmp"), join(updates(), "current.json"));
  // keep the new build and the one running now; drop older ones, but not the ones installed lately: another AI
  // window may still be running one of them, and it loads parts of it later on
  for (const d of readdirSync(updates())) {
    if (d === m.version || d === "current.json" || d.startsWith(".")) continue;
    if (fileURLToPath(import.meta.url).includes(`${sep}updates${sep}${d}${sep}`)) continue; // the build running now
    try {
      if (Date.now() - statSync(join(updates(), d)).mtimeMs < 3 * 24 * 3600_000) continue;
      rmSync(join(updates(), d), { recursive: true, force: true });
    } catch { /* in use (Windows): next time */ }
  }
  return m.version;
}

/** Fetch every file of build `m` from `base` into a temporary folder, verify it, and move it to `target`. */
async function download(m: Manifest, base: string, target: string): Promise<void> {
  const tmp = join(updates(), `.${m.version}-${process.pid}`);
  rmSync(tmp, { recursive: true, force: true });
  try {
    for (const [f, hash] of Object.entries(m.files)) {
      const bytes = await get(new URL(f.split(/[\\/]/).map(encodeURIComponent).join("/"), base).href, 60_000);
      if (sha256(bytes) !== hash) throw new Error(`${f} doesn't match its checksum (the repository may be mid-update; trying later)`);
      const out = join(tmp, "lib", ...f.split(/[\\/]/));
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, bytes);
    }
    // it must start and say it is that version
    const v = execFileSync(process.execPath, [join(tmp, "lib", "cli.mjs"), "--version"], {
      encoding: "utf8",
      timeout: 20_000,
      env: { ...process.env, COLLAB_DELEGATED: "1" },
    }).trim();
    if (v !== m.version) throw new Error(`the new build says it is ${v}, expected ${m.version}`);
    writeFileSync(join(tmp, "ok"), m.version);
    rmSync(target, { recursive: true, force: true });
    renameSync(tmp, target);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

/**
 * Refresh the Claude app's copy of this plugin's marketplace (a git clone in ~/.claude/plugins/marketplaces), the way
 * "/plugin marketplace update ai-collab-hub" does. The app doesn't refresh third-party marketplaces by itself, so
 * without this its Update button stays off and new skills and commands never arrive. Touches only that one folder,
 * talks only to GitHub, and does nothing if git or the folder isn't there. Returns whether it pulled.
 */
export async function refreshMarketplace(): Promise<boolean> {
  const { execFile } = await import("node:child_process");
  const run = (args: string[]) =>
    new Promise<string>((ok, fail) =>
      execFile("git", args, { timeout: 60_000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (e, out) =>
        e ? fail(e) : ok(String(out)),
      ),
    );
  const roots = [process.env.CLAUDE_CONFIG_DIR, join(homedir(), ".claude")].filter(Boolean) as string[];
  let pulled = false;
  for (const dir of new Set(roots.map((r) => join(r, "plugins", "marketplaces", "ai-collab-hub")))) {
    if (!existsSync(join(dir, ".git"))) continue;
    try {
      if (!/ai-collab-hub/i.test(await run(["-C", dir, "config", "--get", "remote.origin.url"]))) continue;
      await run(["-C", dir, "pull", "--ff-only", "-q"]);
      pulled = true;
    } catch {}
  }
  return pulled;
}

/** The version of the installed Claude plugin itself (its skills and commands), when this runs from it. */
export function pluginVersion(): string | null {
  try {
    const cli = process.argv[1] ?? "";
    if (!/[\\/]lib[\\/]cli\.mjs$/.test(cli) || /[\\/](updates|\.gemini)[\\/]/.test(cli)) return null;
    return JSON.parse(readFileSync(join(dirname(cli), "..", ".claude-plugin", "plugin.json"), "utf8")).version ?? null;
  } catch {
    return null;
  }
}

/** Run a program without a window or a prompt; resolves with whether it succeeded. */
export async function runQuiet(cmd: string, args: string[], ms = 120_000): Promise<boolean> {
  const { execFile } = await import("node:child_process");
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  delete env.CLAUDECODE; // the claude CLI's plugin commands, not a nested session
  return new Promise((ok) => {
    const p = execFile(cmd, args, { timeout: ms, windowsHide: true, env, shell: /\.(cmd|bat)$/i.test(cmd) }, (e) => ok(!e));
    p.stdin?.end();
  });
}

/** The version of the Gemini CLI extension installed for this user, if any. */
export function geminiExtensionVersion(): string | null {
  try {
    return JSON.parse(readFileSync(join(homedir(), ".gemini", "extensions", "ai-collab-hub", "gemini-extension.json"), "utf8")).version ?? null;
  } catch {
    return null;
  }
}

/**
 * Update the AI app's own copy of the plugin (its commands, skills and hooks) to `latest`, the way the user would
 * by hand: `claude plugin update` (the Claude app and Claude Code tell their tools where their claude program is),
 * `gemini extensions update`. Then a restart is all that's left. Returns which apps were updated.
 */
export async function updateHostPlugins(latest: string): Promise<string[]> {
  const done: string[] = [];
  const pv = pluginVersion();
  if (pv && isNewer(latest, pv)) {
    const claude = process.env.CLAUDE_CODE_EXECPATH && existsSync(process.env.CLAUDE_CODE_EXECPATH) ? process.env.CLAUDE_CODE_EXECPATH : "claude";
    await runQuiet(claude, ["plugin", "marketplace", "update", "ai-collab-hub"]);
    for (const scope of [[], ["-s", "project"], ["-s", "local"]]) {
      if (await runQuiet(claude, ["plugin", "update", "collab@ai-collab-hub", ...scope])) {
        done.push("claude");
        break;
      }
    }
    // without the claude program: at least let the app's Update button see the new version
    if (!done.includes("claude")) await refreshMarketplace().catch(() => false);
  }
  const gv = geminiExtensionVersion();
  if (gv && isNewer(latest, gv) && (await runQuiet("gemini", ["extensions", "update", "ai-collab-hub"]))) done.push("gemini");
  const { antigravityPluginVersion, ANTIGRAVITY_REPO } = await import("./antigravity.js");
  const av = antigravityPluginVersion();
  if (av && isNewer(latest, av) && (await runQuiet("agy", ["plugin", "install", ANTIGRAVITY_REPO]))) done.push("antigravity");
  return done;
}
