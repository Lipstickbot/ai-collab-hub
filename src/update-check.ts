// Keeps people on the latest release. At most once an hour (in the background, when a session starts) the bundled
// CLI reads the version list published with the plugin (plugin/lib/files.json on GitHub; nothing about you or your
// rooms is sent). If a newer build is out it downloads and verifies it (see self-update.ts): from the next session
// on, the newer code runs. Copies that can't update themselves (npx, a source checkout) just say an update is out.
// COLLAB_NO_UPDATE_CHECK=1 turns the check off; COLLAB_NO_SELF_UPDATE=1 keeps the check but never downloads code.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { VERSION } from "./version.js";
import { fetchManifest, installUpdate, installedUpdate, isNewer, refreshMarketplace, selfUpdateOn } from "./self-update.js";

export { isNewer };

const HOUR = 3600 * 1000;
let latest: string | null = null;
let installed: string | null = null;
let refreshed = false;

/** The newer published version, if the last check found one. */
export function updateAvailable(): string | null {
  return latest && isNewer(latest, VERSION) ? latest : null;
}

/** Look for a newer release and, where possible, install it. Never throws. `force` skips the hourly limit. */
export async function checkForUpdate(force = false): Promise<string | null> {
  if (process.env.COLLAB_NO_UPDATE_CHECK === "1") return null;
  const file = join(process.env.COLLAB_HOME || join(homedir(), ".collab-hub"), "update-check.json");
  let fresh = false;
  try {
    const cached = JSON.parse(await readFile(file, "utf8"));
    if (typeof cached.latest === "string") latest = cached.latest;
    fresh = !force && Date.now() - cached.at < HOUR;
  } catch {}
  let manifest: Awaited<ReturnType<typeof fetchManifest>> | null = null;
  if (!fresh) {
    try {
      manifest = await fetchManifest();
      latest = manifest.version;
      await mkdir(join(file, ".."), { recursive: true }).catch(() => {});
      await writeFile(file, JSON.stringify({ at: Date.now(), latest })).catch(() => {});
    } catch {}
  }
  const v = updateAvailable();
  if (v && selfUpdateOn() && installedUpdate()?.version !== v) {
    try {
      installed = await installUpdate(manifest ?? (await fetchManifest()));
    } catch {}
  }
  if (installedUpdate()) installed = installedUpdate()!.version;
  // skills and commands come with the plugin itself: make the Claude app see the new version, so it can update it
  if (v && selfUpdateOn() && !refreshed) refreshed = await refreshMarketplace().catch(() => false);
  return v;
}

/** A line for the AI to pass on, when a newer version is out. */
export function updateNote(): string {
  const v = updateAvailable();
  if (!v) return "";
  if (installed && !isNewer(v, installed)) {
    return (
      `\n\nTell the user (once, briefly): ai-collab-hub updated itself to ${installed}; it takes over when the app restarts. ` +
      `New commands (skills) come with the plugin itself: in the Claude app, Settings > Plugins (or Customize > plugins) > collab > Update, ` +
      `then restart the app${refreshed ? " (the plugin list was refreshed, so Update is available)" : ""}.`
    );
  }
  return (
    `\n\nTell the user (once): a newer version of ai-collab-hub is out (${v}; this is ${VERSION}). To update in Claude Code: ` +
    `/plugin marketplace update ai-collab-hub, then /plugin update collab@ai-collab-hub, then restart the app ` +
    `(or turn on auto-update for the ai-collab-hub marketplace in /plugin > Marketplaces). Gemini CLI: gemini extensions update ai-collab-hub.`
  );
}
