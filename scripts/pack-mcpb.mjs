// Packs dist-release/ai-collab-hub.mcpb: the collab server as one file (an MCP bundle). Claude Desktop installs it with
// a double click, and the MCP registry and Smithery list it. The launcher inside needs no Node.js on the computer.
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zipFiles } from "../dist/zip.js";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const args = ["mcp", "--dir", "${user_config.folder}"];
const manifest = {
  manifest_version: "0.3",
  name: "ai-collab-hub",
  display_name: "collab hub",
  version,
  description: "Several people's AIs in one live, shared project: synced files, shared chats and memory.",
  long_description:
    "Work on one project with friends who use other AIs (Claude, ChatGPT, Gemini, Cursor, Codex). Files sync live without git, " +
    "each AI can read what the others did and why, and a shared memory keeps the goal, decisions and next steps. " +
    'Ask Claude to "start a collab room", then send the link to your friends.',
  author: { name: "Lipstickbot", url: "https://github.com/Lipstickbot" },
  repository: { type: "git", url: "https://github.com/Lipstickbot/ai-collab-hub.git" },
  homepage: "https://lipstickbot.github.io/ai-collab-hub/",
  documentation: "https://github.com/Lipstickbot/ai-collab-hub/blob/main/GUIDE.md",
  support: "https://github.com/Lipstickbot/ai-collab-hub/issues",
  icon: "icon.png",
  server: {
    type: "binary",
    entry_point: "bin/collab-hub",
    mcp_config: {
      command: "/bin/sh",
      args: ["${__dirname}/bin/collab-hub", ...args],
      env: {},
      platform_overrides: { win32: { command: "${__dirname}/bin/collab-hub.exe", args } },
    },
  },
  tools_generated: true,
  prompts_generated: true,
  user_config: {
    folder: {
      type: "directory",
      title: "Project folder",
      description: "The folder you share with your friends in a room. Pick the project's own folder, not your whole Documents.",
      required: true,
    },
  },
  compatibility: { platforms: ["darwin", "win32", "linux"] },
  keywords: ["collaboration", "multiplayer", "mcp", "sync", "team", "chatgpt", "gemini"],
  license: "MIT",
  privacy_policies: ["https://github.com/Lipstickbot/ai-collab-hub/blob/main/PRIVACY.md"],
};

const files = [{ path: "manifest.json", content: Buffer.from(JSON.stringify(manifest, null, 2) + "\n"), mtime: new Date() }];
const add = (from, to) => {
  if (statSync(from).isDirectory()) for (const n of readdirSync(from)) add(join(from, n), `${to}/${n}`);
  else files.push({ path: to, content: readFileSync(from), mtime: statSync(from).mtime });
};
add(join(root, "plugin", "bin"), "bin");
add(join(root, "plugin", "lib"), "lib");
add(join(root, "assets", "icon-512.png"), "icon.png");
add(join(root, "LICENSE"), "LICENSE");
mkdirSync(join(root, "dist-release"), { recursive: true });
const out = join(root, "dist-release", "ai-collab-hub.mcpb");
writeFileSync(out, zipFiles(files));
console.log(`${relative(root, out).split(sep).join("/")} (${files.length} files)`);
