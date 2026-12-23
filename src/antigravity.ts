// Google Antigravity (CLI "agy", IDE and app), which replaced Gemini CLI for personal accounts in June 2026.
// `agy plugin install https://github.com/Lipstickbot/ai-collab-hub` takes the repository as it is (.antigravity-plugin/,
// mcp_config.json and hooks.json at its root). From another AI on this computer, installAntigravity() does the same with
// the copy that is already here: through agy if it's installed, else straight into the folder all three apps read.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { pluginDir } from "./codex.js";
import { VERSION } from "./version.js";

export const ANTIGRAVITY_REPO = "https://github.com/Lipstickbot/ai-collab-hub";

/** Where Antigravity's CLI, IDE and app look for plugins. */
export const antigravityPlugin = () => join(homedir(), ".gemini", "config", "plugins", "collab");

/** The plugin's own files, for a plugin whose bin/ is in `at` ("" or "plugin/"). The copies in the repository are the same. */
export function antigravityFiles(at: "" | "plugin/", version = VERSION): Record<string, unknown> {
  // One command for sh and for Windows' cmd: cmd doesn't know "./collab-hub" and goes on to collab-hub.exe.
  const command = `cd ${at}bin && ./collab-hub capture antigravity || collab-hub capture antigravity`;
  const hook = [{ type: "command", command, timeout: 10 }];
  return {
    [at ? ".antigravity-plugin/plugin.json" : "plugin.json"]: {
      name: "collab",
      version,
      description:
        "Work on one project with friends who use other AIs (Claude, ChatGPT, Cursor, Codex...): live-synced files without git, " +
        "shared conversations, shared project memory.",
      author: { name: "Lipstickbot", url: "https://github.com/Lipstickbot" },
      homepage: ANTIGRAVITY_REPO,
      repository: ANTIGRAVITY_REPO,
      license: "MIT",
      ...(at ? { skills: ["./plugin/skills"] } : {}),
    },
    "mcp_config.json": {
      mcpServers: { collab: { command: `${at}bin/collab-hub`, args: ["mcp"], env: { COLLAB_PLUGIN: "1", COLLAB_WAIT_FOR_FOLDER: "1" } } },
    },
    "hooks.json": { collab: { PreInvocation: hook, Stop: hook } },
  };
}

/** The version of the plugin installed in Antigravity for this user, if any. */
export function antigravityPluginVersion(): string | null {
  for (const f of ["plugin.json", join(".antigravity-plugin", "plugin.json")]) {
    try {
      return JSON.parse(readFileSync(join(antigravityPlugin(), f), "utf8")).version ?? null;
    } catch {}
  }
  return null;
}

export async function installAntigravity(log: (m: string) => void = console.log): Promise<string> {
  const src = pluginDir();
  if (!src) throw new Error("run this from an installed copy (npx -y github:Lipstickbot/ai-collab-hub install antigravity)");
  const { runQuiet } = await import("./self-update.js");
  const staged = mkdtempSync(join(tmpdir(), "collab-agy-"));
  try {
    const from = join(staged, "collab");
    mkdirSync(from);
    for (const d of ["bin", "lib", "skills"]) if (existsSync(join(src, d))) cpSync(join(src, d), join(from, d), { recursive: true });
    for (const [f, data] of Object.entries(antigravityFiles(""))) writeFileSync(join(from, f), JSON.stringify(data, null, 2) + "\n");
    const to = antigravityPlugin();
    if (!((await runQuiet("agy", ["plugin", "install", from])) && antigravityPluginVersion() === VERSION)) {
      mkdirSync(to, { recursive: true });
      cpSync(from, to, { recursive: true, force: true });
    }
    log(
      `Antigravity is set up (${to}), for its CLI, IDE and app, in every folder:\n` +
        `  tools: start / join rooms, shared files, project memory, team chat, tasks\n` +
        `  hooks: teammates' news with each message, each turn shared with the project's room (only in folders that are in a room)\n` +
        `  commands: /collab:start, /collab:join <link>, /collab:tasks and the others\n` +
        `\nRestart Antigravity, open your project folder in it and type /collab:start or /collab:join <link>.`,
    );
    return to;
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}
