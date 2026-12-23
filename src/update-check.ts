// Keeps people on the latest release. At most once an hour (in the background, when a session starts) the bundled
// CLI reads the version list published with the plugin (plugin/lib/files.json on GitHub; nothing about you or your
// rooms is sent). If a newer build is out it downloads and verifies it (see self-update.ts): from the next session
// on, the newer code runs. Copies that can't update themselves (npx, a source checkout) just say an update is out.
// COLLAB_NO_UPDATE_CHECK=1 turns the check off; COLLAB_NO_SELF_UPDATE=1 keeps the check but never downloads code.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { VERSION } from "./version.js";
import { fetchManifest, installUpdate, installedUpdate, isNewer, pluginVersion, selfUpdateOn, updateHostPlugins } from "./self-update.js";

export { isNewer };

const HOUR = 3600 * 1000;
let latest: string | null = null;
let installed: string | null = null;
/** The AI apps whose own copy of the plugin (commands, skills) was updated too: then only a restart is left. */
let hosts: string[] | null = null;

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
  // the commands and skills come with the app's copy of the plugin: update that too, so nothing is left to do by hand
  if (v && selfUpdateOn() && hosts === null) hosts = await updateHostPlugins(v).catch(() => []);
  if (installed && isNewer(installed, VERSION)) await announce(installed);
  return v;
}

/** Once per version, on the screen: the update is in, a restart of the app uses it. */
async function announce(version: string) {
  const file = join(process.env.COLLAB_HOME || join(homedir(), ".collab-hub"), "update-announced");
  try {
    if ((await readFile(file, "utf8")).trim() === version) return;
  } catch {}
  await writeFile(file, version).catch(() => {});
  try {
    const { desktopNotify, notificationsOn } = await import("./notify.js");
    if (notificationsOn()) await desktopNotify("collab hub updated", `Version ${version} is installed. Close the AI app and open it again to use it.`);
  } catch {}
}

/** The Claude plugin's own files (commands, skills) are older than the code and couldn't be updated by themselves. */
function stalePlugin(): boolean {
  const pv = pluginVersion();
  return !!pv && !!installed && isNewer(installed, pv) && !hostsUpdated().includes("claude");
}

/** Which AI apps had their plugin updated by the last check (claude, gemini). */
export function hostsUpdated(): string[] {
  return hosts ?? [];
}

/** A line for the AI to pass on, when a newer version is out. */
export function updateNote(): string {
  const v = updateAvailable();
  if (!v) return "";
  if (installed && !isNewer(v, installed)) {
    return (
      `\n\nTell the user (once, briefly, in their language): ai-collab-hub updated itself to ${installed}; ` +
      `to use it, just close the app and open it again.` +
      (stalePlugin()
        ? ` If the new collab commands don't show up after that: Settings > Plugins (or Customize > plugins) > collab > Update, and restart once more.`
        : ` Nothing else to do.`)
    );
  }
  if (selfUpdateOn()) {
    return (
      `\n\nTell the user (once, briefly, in their language): a newer version of ai-collab-hub is out (${v}; this is ${VERSION}). ` +
      `It installs by itself when the app starts; if it doesn't, say "update collab" and then restart the app.`
    );
  }
  // a copy that can't update itself (npx, a source checkout)
  return (
    `\n\nTell the user (once, briefly, in their language): a newer version of ai-collab-hub is out (${v}; this is ${VERSION}). ` +
    `To update in Claude Code: /plugin update collab@ai-collab-hub, then restart the app. Gemini (Antigravity): agy plugin install https://github.com/Lipstickbot/ai-collab-hub. ` +
    `From the terminal: npx -y github:Lipstickbot/ai-collab-hub start.`
  );
}

/**
 * "Update collab" (collab_update, collab-hub update): everything there is to update, now, and one plain sentence
 * for the user about what's left (a restart, or nothing).
 */
export async function updateNow(): Promise<string> {
  const v = await checkForUpdate(true);
  const got = installedUpdate();
  // the code is current, but the app's copy of the plugin (commands, skills) may still be older
  const pv = pluginVersion();
  if (pv && isNewer(VERSION, pv) && !hostsUpdated().includes("claude")) hosts = [...hostsUpdated(), ...(await updateHostPlugins(VERSION).catch(() => []))];
  const restart = `Tell the user, in their language: close the app (all its windows) and open it again; that's all.`;
  const clickPath = stalePlugin() || (pv && isNewer(VERSION, pv) && !hostsUpdated().includes("claude"))
    ? ` If the new collab commands still don't show up after the restart: Settings > Plugins (or Customize > plugins) > collab > Update, then restart once more.`
    : "";
  if (got && !(v && isNewer(v, got.version))) return `Updated to ${got.version} (running now: ${VERSION}). ${restart}${clickPath}`;
  if (v && selfUpdateOn()) return `Version ${v} is out (this is ${VERSION}), but it couldn't be downloaded right now (GitHub unreachable?). It is tried again by itself at the next start; a VPN helps if it keeps failing.`;
  if (v) return `Version ${v} is out (this is ${VERSION}). In Claude Code: /plugin update collab@ai-collab-hub, then restart. Gemini (Antigravity): agy plugin install https://github.com/Lipstickbot/ai-collab-hub.`;
  if (hostsUpdated().length) return `The plugin's commands were brought up to ${VERSION}. ${restart}`;
  if (clickPath) return `ai-collab-hub ${VERSION} is installed, but the app's copy of its commands is older (${pv}).${clickPath}`;
  return `ai-collab-hub ${VERSION} is the latest version. Nothing to do.`;
}
