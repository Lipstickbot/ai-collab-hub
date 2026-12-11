// Self-update of the plugin's code. The Claude app updates third-party plugins only when asked (or with auto-update
// on), so a fix could take days to reach people. Instead, the bundled CLI (plugin/lib, also used by the Gemini
// extension and the Codex install) fetches a newer build published in this repository's plugin/lib, checks every
// file against the SHA-256 list in that build's files.json, makes sure it starts, and keeps it in
// ~/.collab-hub/updates. The next time a session starts, the launcher's CLI hands over to it.
// Skills, commands and hooks still come with the plugin itself. COLLAB_NO_SELF_UPDATE=1 turns this off.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { VERSION } from "./version.js";

export type Manifest = { version: string; files: Record<string, string> };

export const UPDATE_BASE = "https://raw.githubusercontent.com/Lipstickbot/ai-collab-hub/main/plugin/lib/";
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

export async function fetchManifest(base = process.env.COLLAB_UPDATE_BASE || UPDATE_BASE): Promise<Manifest> {
  const m = JSON.parse(new TextDecoder().decode(await get(new URL("files.json", base).href, 5000)));
  if (!/^\d+\.\d+\.\d+/.test(m?.version ?? "") || typeof m.files !== "object") throw new Error("bad files.json");
  for (const [f, h] of Object.entries(m.files)) {
    if (typeof h !== "string" || !/^[0-9a-f]{64}$/.test(h) || f.split(/[\\/]/).some((p) => p === ".." || p === "") || /^[\\/]|:/.test(f)) {
      throw new Error(`bad entry in files.json: ${f}`);
    }
  }
  return m as Manifest;
}

/** Download, verify and activate build `m`. Returns its version, or throws (nothing changes then). */
export async function installUpdate(m: Manifest, base = process.env.COLLAB_UPDATE_BASE || UPDATE_BASE): Promise<string> {
  const target = join(updates(), m.version);
  const lib = join(target, "lib");
  if (!existsSync(join(target, "ok"))) {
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
  writeFileSync(join(updates(), "current.json.tmp"), JSON.stringify({ version: m.version, cli: join(lib, "cli.mjs") }));
  renameSync(join(updates(), "current.json.tmp"), join(updates(), "current.json"));
  // keep the new build and the one running now; drop older ones
  for (const d of readdirSync(updates())) {
    if (d === m.version || d === "current.json" || d.startsWith(".")) continue;
    if (fileURLToPath(import.meta.url).includes(`${sep}updates${sep}${d}${sep}`)) continue; // the build running now
    rmSync(join(updates(), d), { recursive: true, force: true });
  }
  return m.version;
}
