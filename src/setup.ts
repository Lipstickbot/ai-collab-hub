// Connecting a folder to a room ("join") and hooking AI tools up to it ("setup").
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir, platform, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { HubClient, parseInvite } from "./client.js";
import { findProjectRoot, loadConfig, rememberRendezvous, saveConfig, updateJson } from "./config.js";

export interface JoinResult {
  root: string;
  name: string;
  shareChat: boolean;
  role: "owner" | "admin" | "member" | "guest";
  roomName: string;
  fileCount: number;
  members: string[];
}

/** Connect a folder to a room: validate the link, ask about chat sharing, save .collab/config.json. */
function readJsonSafe(file: string): any {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export async function joinFolder(
  invite: string,
  o: { name?: string; dir?: string; shareChat?: boolean; say?: (m: string) => void; client?: string },
): Promise<JoinResult> {
  const say = o.say ?? ((m: string) => say(m));
  const inv = parseInvite(invite);
  const root = resolve(o.dir ?? ".");
  const prev = readJsonSafe(join(root, ".collab", "config.json"));
  if (prev?.room && prev.room !== inv.room) {
    throw new Error(`This folder is already connected to another room (${prev.room}). Join this room from another, empty folder.`);
  }
  const guest = new HubClient({ ...inv, name: o.name ?? "", client: o.client ?? "cli" });
  const who = await guest.whoami();
  // a personal invite fixes the name; with the shared room link it's the name given, else one from this computer
  // (git user.name or the login name), made unique in the room: nobody has to type anything
  let name: string = who.name ?? o.name ?? "";
  if (!name?.trim()) {
    const taken = new Set((who.taken ?? []).map((n) => n.toLowerCase()));
    name = uniqueName(defaultName(), taken);
  }
  if (who.name && o.name && o.name !== who.name) say(`(this is ${who.name}'s personal invite, so you appear as ${who.name})`);
  let shareChat = o.shareChat ?? true;
  if (o.shareChat === undefined) {
    const a = await ask(
      "Share your conversation with your AI in this room, so teammates can continue where you stop?\n" +
        "(secrets are masked; messages marked #private are never shared; you can change this later) [Y/n] ",
    );
    if (a !== null) shareChat = !/^n/i.test(a.trim());
  }
  let key = inv.key;
  name = name.trim();
  // back in the same room with the team link (say, after its address changed): keep the access this folder already has
  let kept = false;
  if (who.role === "guest" && prev?.room === inv.room && typeof prev.key === "string" && prev.key !== inv.key) {
    const mine = await new HubClient({ ...inv, key: prev.key, name: prev.name ?? name, client: o.client ?? "cli" }).whoami().catch(() => null);
    if (mine) {
      key = prev.key;
      name = (mine.name ?? prev.name ?? name).trim();
      kept = true;
    }
  }
  if (who.role === "guest" && !kept) {
    // the team link: trade it for this person's own access, so the owner and admins can manage them one by one
    const mine = await guest.joinSelf(name);
    key = mine.token;
    if (mine.name !== name) say(`("${name}" is taken in this room, so you appear as ${mine.name})`);
    name = mine.name;
  }
  const conn = { ...inv, key, name, shareChat };
  const api = new HubClient({ hub: conn.hub, room: conn.room, key: conn.key, name: conn.name, client: o.client ?? "cli" });
  const st = await api.status();
  await saveConfig(root, conn);
  await rememberRendezvous(root, api);
  await api.join();
  say(`Joined room "${st.room.name}" as ${conn.name}. Config saved to ${join(root, ".collab", "config.json")} (git-ignored).`);
  say(`${st.fileCount} shared files, ${st.members.length} members so far.\n`);
  say(
    shareChat
      ? `Chat sharing is ON: your requests to your AI and its answers are shared with the room, so teammates can\n` +
          `continue where you stopped (obvious secrets are masked). Turn it off any time: collab-hub chat off\n`
      : `Chat sharing is OFF. Turn it on with: collab-hub chat on\n`,
  );
  return { root, name: conn.name, shareChat, role: who.role === "guest" ? "member" : who.role, roomName: st.room.name, fileCount: st.fileCount, members: st.members.map((m) => m.name) };
}

/** Ask on the terminal; null when there is no terminal. */
/** A name for this person without asking: git's user.name, else the computer's login name. */
export function defaultName(): string {
  let n = "";
  try {
    n = execFileSync("git", ["config", "--get", "user.name"], { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {}
  if (!n) {
    try {
      n = userInfo().username;
    } catch {}
    n ||= process.env.USER || process.env.USERNAME || "";
    n = n.replace(/[._-]+/g, " ").trim();
    n = n.charAt(0).toUpperCase() + n.slice(1);
  }
  return n.slice(0, 40) || "Friend";
}

/** `name`, or "name 2", "name 3"... if someone in the room already uses it. */
export function uniqueName(name: string, taken: Set<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) if (!taken.has(`${name} ${i}`.toLowerCase())) return `${name} ${i}`;
}

export async function ask(q: string): Promise<string | null> {
  if (!process.stdin.isTTY) return null;
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(q);
  } finally {
    rl.close();
  }
}

const env = (k: string) => process.env[k];

export async function setup(client: string | undefined, command: string, dir?: string) {
  const root = findProjectRoot(dir ?? process.cwd());
  if (!root) throw new Error("Run `collab-hub join ...` in your project folder first.");
  let [cmd, ...cmdArgs] = command.split(" ").filter(Boolean);
  // Windows: AI tools start MCP servers without a shell, which can't run npx.cmd / collab-hub.cmd directly
  if (platform() === "win32" && !/\.exe$/i.test(cmd)) [cmd, cmdArgs] = ["cmd", ["/c", cmd, ...cmdArgs]];
  const server = { command: cmd, args: [...cmdArgs, "mcp"] };
  const serverWithDir = { command: cmd, args: [...cmdArgs, "mcp", "--dir", root] };
  const capture = (src: string) => `${command} capture ${src}`;
  const isOurs = (list: any[]) => JSON.stringify(list).includes(" capture ") || JSON.stringify(list).includes(" hook\"");
  /** Remember which AI tools share chat automatically (the MCP server then won't ask them to log by hand). */
  const markCaptured = (key: string) =>
    updateJson(join(root, ".collab", "config.json"), (d) => {
      d.captured = [...new Set([...(d.captured ?? []), key])];
    });

  switch (client) {
    case "claude-code":
    case "claude": {
      await updateJson(join(root, ".mcp.json"), (d) => {
        d.mcpServers ??= {};
        d.mcpServers.collab = server;
      });
      await updateJson(join(root, ".claude", "settings.local.json"), (d) => {
        d.enabledMcpjsonServers = [...new Set([...(d.enabledMcpjsonServers ?? []), "collab"])];
        d.hooks ??= {};
        for (const ev of ["SessionStart", "UserPromptSubmit", "Stop"]) {
          const list = (d.hooks[ev] ??= []);
          if (!isOurs(list)) list.push({ hooks: [{ type: "command", command: capture("claude-code"), timeout: 10 }] });
        }
      });
      await markCaptured("claude-code");
      console.log(`Claude Code configured:\n  .mcp.json                    -> MCP server "collab" (tools + live folder sync)\n  .claude/settings.local.json  -> hooks: project memory at session start, teammates' news on every prompt,\n                                  your chat shared with the room after every turn${loadConfig(root).shareChat ? "" : " (currently off)"}\nRestart Claude Code in ${root}.`);
      return;
    }
    case "gemini":
    case "gemini-cli":
      await updateJson(join(root, ".gemini", "settings.json"), (d) => {
        d.mcpServers ??= {};
        d.mcpServers.collab = server;
        d.hooks ??= {};
        for (const ev of ["SessionStart", "BeforeAgent", "AfterAgent"]) {
          const list = (d.hooks[ev] ??= []);
          if (!isOurs(list)) list.push({ hooks: [{ type: "command", name: "collab", command: capture("gemini"), timeout: 10000 }] });
        }
      });
      await markCaptured("gemini");
      console.log(
        `Gemini CLI configured in .gemini/settings.json:\n  MCP server "collab" (tools + live folder sync)\n` +
          `  hooks: project memory at session start, teammates' news before each prompt, your chat shared after each answer\n` +
          `Restart gemini in ${root}. If Gemini asks whether you trust this folder, answer yes: Gemini runs\n` +
          `project hooks only in trusted folders (it also shows a one-time notice listing them).`,
      );
      return;
    case "cursor":
      await updateJson(join(root, ".cursor", "mcp.json"), (d) => {
        d.mcpServers ??= {};
        d.mcpServers.collab = serverWithDir;
      });
      await updateJson(join(root, ".cursor", "hooks.json"), (d) => {
        d.version ??= 1;
        d.hooks ??= {};
        for (const ev of ["beforeSubmitPrompt", "afterAgentResponse"]) {
          const list = (d.hooks[ev] ??= []);
          if (!isOurs(list)) list.push({ command: capture("cursor") });
        }
      });
      await markCaptured("cursor");
      console.log(
        `Cursor configured:\n  .cursor/mcp.json   -> MCP server "collab" (enable it in Cursor settings > MCP)\n` +
          `  .cursor/hooks.json -> your chat shared with the room after each prompt and answer`,
      );
      return;
    case "claude-desktop": {
      const p =
        platform() === "darwin"
          ? join(homedir(), "Library", "Application Support", "Claude", "claude_desktop_config.json")
          : platform() === "win32"
            ? join(env("APPDATA") ?? homedir(), "Claude", "claude_desktop_config.json")
            : join(homedir(), ".config", "Claude", "claude_desktop_config.json");
      await updateJson(p, (d) => {
        d.mcpServers ??= {};
        d.mcpServers.collab = serverWithDir;
      });
      console.log(`Claude Desktop configured in ${p}. Restart Claude Desktop.`);
      return;
    }
    case "codex": {
      const { installCodex } = await import("./codex.js");
      installCodex();
      return;
    }
    case "remote":
    case "chatgpt": {
      const cfg = loadConfig(root);
      const url = `${cfg.hub.replace(/\/+$/, "")}/mcp/${cfg.room}/${cfg.key}?name=${encodeURIComponent(cfg.name)}`;
      console.log(
        `Remote MCP URL (secret, it contains the room key):\n\n  ${url}\n\n` +
          `ChatGPT: enable developer mode in the connector/apps settings and add a custom connector with this URL (no auth).\n` +
          `claude.ai: Settings > Connectors > Add custom connector, paste the URL.\n` +
          `Note: these clients can't see your local folder; they read and write the shared files through the hub.\n` +
          `Run "collab-hub sync" on your machine to mirror those changes into your local folder.\n\n` +
          `To share your ChatGPT / claude.ai / Gemini conversation automatically, install the browser extension\n` +
          `(see extension/README.md) and use this URL instead, so the AI doesn't log turns twice:\n\n  ${url}&chat=auto`,
      );
      return;
    }
    default:
      throw new Error("usage: collab-hub setup <claude-code|gemini|cursor|claude-desktop|codex|remote> [--command '<how to run collab-hub>']");
  }
}

