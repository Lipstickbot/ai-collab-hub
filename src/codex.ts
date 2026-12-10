// One-command install for OpenAI Codex (CLI, IDE extension and app all read ~/.codex/config.toml):
// copies the self-contained plugin (launcher + bundled CLI) to ~/.collab-hub/app, registers it as the
// MCP server "collab" (rooms, shared files, memory, team chat) and as Codex's notify program (shares each
// finished turn with the room), and adds the collab skills. Works in every folder, like the Claude plugin.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { dirname, join, resolve } from "node:path";

/** The plugin folder (bin/ + lib/) of this installation, or null when running from the TypeScript sources. */
export function pluginDir(entry = process.argv[1] ?? ""): string | null {
  const here = dirname(entry);
  for (const p of [dirname(here), join(dirname(here), "plugin")]) {
    if (existsSync(join(p, "lib", "cli.mjs")) && existsSync(join(p, "bin", "collab-hub"))) return p;
  }
  return null;
}

const tomlStr = (s: string) => JSON.stringify(s);
const tomlArr = (a: string[]) => `[${a.map(tomlStr).join(", ")}]`;

/** config.toml with our [mcp_servers.collab] table (replaced if present) and, if Codex has none yet, our notify. */
export function codexConfig(text: string, launcher: string): { text: string; notify: "added" | "ours" | "other" } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  // drop an earlier [mcp_servers.collab] table (and its sub-tables) up to the next table header
  const out: string[] = [];
  let skipping = false;
  for (const l of lines) {
    if (l.startsWith("# ai-collab-hub: shared project rooms")) continue;
    const header = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(l);
    if (header) skipping = /^mcp_servers\.(collab|"collab")(\.|$)/.test(header[1]);
    if (!skipping) out.push(l);
  }
  // notify is a top-level key: it must come before the first table header
  const firstTable = out.findIndex((l) => /^\s*\[/.test(l));
  const top = firstTable < 0 ? out : out.slice(0, firstTable);
  const existing = top.find((l) => /^\s*notify\s*=/.test(l));
  let notify: "added" | "ours" | "other" = "other";
  if (!existing) {
    out.splice(0, 0, `notify = ${tomlArr([launcher, "capture", "codex"])}  # ai-collab-hub: shares each turn with the project's room`);
    notify = "added";
  } else if (/capture["']?\s*,\s*["']codex/.test(existing)) {
    out[out.indexOf(existing)] = `notify = ${tomlArr([launcher, "capture", "codex"])}  # ai-collab-hub: shares each turn with the project's room`;
    notify = "ours";
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  out.push(
    "",
    "# ai-collab-hub: shared project rooms (https://github.com/Lipstickbot/ai-collab-hub)",
    "[mcp_servers.collab]",
    `command = ${tomlStr(launcher)}`,
    `args = ["mcp"]`,
    "startup_timeout_sec = 120",
    "",
    // with our notify program the chat is shared automatically; without it the AI logs its turns itself
    ...(notify === "other" ? [] : ["[mcp_servers.collab.env]", `COLLAB_PLUGIN = "1"`, ""]),
  );
  return { text: out.join("\n"), notify };
}

/** A Claude Code plugin skill, renamed for Codex ("start" -> "collab-start"). */
export function codexSkill(name: string, text: string): string {
  return text
    .replace(/^name:\s*.+$/m, `name: collab-${name}`)
    .replace(/^argument-hint:.*\n/m, "")
    .replace(/\$ARGUMENTS/g, "(the user's message)")
    .replace(/`?\/collab:([a-z-]+)`?/g, "the collab-$1 skill");
}

export function installCodex(log: (m: string) => void = console.log): string {
  const src = pluginDir();
  if (!src) throw new Error("run this from an installed copy (npx -y github:Lipstickbot/ai-collab-hub install codex)");
  const home = process.env.COLLAB_HOME || join(homedir(), ".collab-hub");
  const app = join(home, "app");
  mkdirSync(app, { recursive: true });
  if (resolve(src) !== resolve(app)) for (const d of ["bin", "lib", "skills"]) if (existsSync(join(src, d))) cpSync(join(src, d), join(app, d), { recursive: true, force: true });
  const launcher = join(app, "bin", platform() === "win32" ? "collab-hub.exe" : "collab-hub");

  const codexHome = process.env.CODEX_HOME || join(homedir(), ".codex");
  mkdirSync(codexHome, { recursive: true });
  const file = join(codexHome, "config.toml");
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (before && !existsSync(file + ".before-collab")) writeFileSync(file + ".before-collab", before);
  const { text, notify } = codexConfig(before, launcher);
  writeFileSync(file, text);

  const skills = join(src, "skills");
  const names = existsSync(skills) ? readdirSync(skills).filter((n) => existsSync(join(skills, n, "SKILL.md"))) : [];
  for (const n of names) {
    const dir = join(codexHome, "skills", `collab-${n}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), codexSkill(n, readFileSync(join(skills, n, "SKILL.md"), "utf8")));
  }

  log(
    `Codex is set up (${file}):\n` +
      `  MCP server "collab": start / join rooms, shared files, project memory, team chat\n` +
      (notify === "other"
        ? `  Your config already has a notify program, so your turns aren't shared automatically: Codex allows one.\n` +
          `  To share them, call this from your notify program with the same JSON argument:\n    "${launcher}" capture codex '<payload>'\n`
        : `  notify: each finished turn is shared with the project's room (only in folders that are in a room)\n`) +
      (names.length ? `  skills: ${names.map((n) => `collab-${n}`).join(", ")}\n` : "") +
      `\nRestart Codex. Then, in your project folder, just ask: "start a collab room" or "join this collab room: <link>".`,
  );
  return file;
}
