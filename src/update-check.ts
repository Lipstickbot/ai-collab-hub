// Tells people when a newer release is out: the Claude app doesn't update third-party plugins by itself unless
// auto-update is on, and an old copy can keep a bug that is long fixed. One small request a day to GitHub for the
// published package.json (no data about you or your rooms is sent). COLLAB_NO_UPDATE_CHECK=1 turns it off.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { VERSION } from "./version.js";

const SOURCE = "https://raw.githubusercontent.com/Lipstickbot/ai-collab-hub/main/package.json";
const DAY = 24 * 3600 * 1000;

/** Whether version `a` is newer than `b` (plain x.y.z). */
export function isNewer(a: string, b: string): boolean {
  const p = (v: string) => v.split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [p(a), p(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

let latest: string | null = null;

/** The newer published version, if the last check found one. */
export function updateAvailable(): string | null {
  return latest && isNewer(latest, VERSION) ? latest : null;
}

/** Look for a newer release (at most once a day; the answer is cached in ~/.collab-hub). Never throws. */
export async function checkForUpdate(): Promise<string | null> {
  if (process.env.COLLAB_NO_UPDATE_CHECK === "1") return null;
  const file = join(process.env.COLLAB_HOME || join(homedir(), ".collab-hub"), "update-check.json");
  try {
    const cached = JSON.parse(await readFile(file, "utf8"));
    if (Date.now() - cached.at < DAY && typeof cached.latest === "string") return (latest = cached.latest), updateAvailable();
  } catch {}
  try {
    const res = await fetch(process.env.COLLAB_UPDATE_URL || SOURCE, { signal: AbortSignal.timeout(4000) });
    const v = String(((await res.json()) as any)?.version ?? "");
    if (!/^\d+\.\d+\.\d+/.test(v)) return null;
    latest = v;
    await mkdir(join(file, ".."), { recursive: true }).catch(() => {});
    await writeFile(file, JSON.stringify({ at: Date.now(), latest: v })).catch(() => {});
  } catch {}
  return updateAvailable();
}

/** A line for the AI to pass on, when a newer version is out. */
export function updateNote(): string {
  const v = updateAvailable();
  if (!v) return "";
  return (
    `\n\nTell the user (once): a newer version of ai-collab-hub is out (${v}; this is ${VERSION}). To update in Claude Code: ` +
    `/plugin marketplace update ai-collab-hub, then /plugin update collab@ai-collab-hub, then restart the app ` +
    `(or turn on auto-update for the ai-collab-hub marketplace in /plugin > Marketplaces). Gemini CLI: gemini extensions update ai-collab-hub.`
  );
}
