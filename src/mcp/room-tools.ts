// Tools to get a folder into a room from inside the AI chat: start a room, join one, invite and remove people.
// Only the local (stdio) server has them: they act on this computer's folder. They are what /collab:start,
// /collab:join and /collab:invite (Claude Code plugin, Gemini CLI extension) use, so nobody needs a terminal.
import { readdirSync } from "node:fs";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { HubClient, parseInvite } from "../client.js";
import { findProjectRoot, loadConfig } from "../config.js";
import { openRoom, roomSummary } from "../start.js";

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], isError });

export interface RoomToolsContext {
  dir: string;
  /** The AI client's name, for attribution. */
  client: () => string | undefined;
  /** Log (stderr / log file): stdout is the MCP protocol. */
  log: (m: string) => void;
  /** Hub / tunnel processes started here: stopped when the server exits. */
  stops: (() => Promise<void> | void)[];
  /** Forget the cached connection (and restart sync) after the folder's settings changed. */
  reconnect?: () => Promise<void>;
}

/** Files in the folder that would be shared on joining (hidden files and folders aside). */
function visibleEntries(dir: string): string[] {
  try {
    return readdirSync(dir).filter((n) => !n.startsWith(".") && n !== "node_modules");
  } catch {
    return [];
  }
}

export function registerRoomTools(server: McpServer, ctx: RoomToolsContext) {
  const connected = () => (findProjectRoot(ctx.dir) ? loadConfig(ctx.dir) : null);
  const forTool = (lines: string[]) =>
    lines
      .join("\n")
      .replace(/collab-hub invite <their name>/g, `collab-hub invite <their name>   (or ask me: "invite <name>", which uses collab_invite)`);

  server.registerTool(
    "collab_start_room",
    {
      title: "Start a shared room for this project",
      description:
        "Create an ai-collab-hub room for the current project folder so friends can join with their own AI, and live-sync " +
        "the folder with it. Ask the user first for their name, whether to share their conversation, and where the room " +
        "should live. If this folder already has a room, this resumes it (and restarts the hub if this computer hosts it).",
      inputSchema: {
        your_name: z.string().min(1).max(64).describe("How teammates will see the user"),
        share_chat: z.boolean().describe("Share the user's conversation with their AI in the room (secrets masked, #private never)"),
        where: z
          .enum(["tunnel", "local_network", "hub"])
          .describe(
            "tunnel: host the room on this computer, reachable from anywhere through a free Cloudflare quick tunnel (needs the " +
              "cloudflared program); local_network: on this computer, for people on the same network; hub: on an existing hub (hub_url)",
          ),
        hub_url: z.string().url().optional().describe("The hub's https address, when where = hub"),
        room_name: z.string().max(100).optional().describe("Default: the folder name"),
      },
    },
    async ({ your_name, share_chat, where, hub_url, room_name }) => {
      if (where === "hub" && !hub_url) return text("where = hub needs hub_url.", true);
      const already = connected();
      if (already && where === "hub") {
        return text(`This folder is already in a room (on ${already.hub}).\n\n` + forTool(await roomSummary(already.root, null)));
      }
      try {
        const r = await openRoom(
          {
            dir: ctx.dir,
            name: your_name,
            shareChat: share_chat,
            tunnel: where === "tunnel",
            hub: already ? undefined : hub_url,
            roomName: already ? undefined : room_name,
          },
          ctx.log,
          ctx.client() ?? "mcp",
        );
        ctx.stops.push(...r.stops);
        const hosted = r.stops.length > 0;
        return text(
          forTool(await roomSummary(r.root, r.publicBase)) +
            `\n\nThe folder starts syncing with the room in a few seconds.` +
            (hosted
              ? `\nThe room's hub runs inside this AI session on this computer: it is reachable while this session is open.`
              : ""),
        );
      } catch (e: any) {
        return text(`Could not start the room: ${e?.message ?? e}`, true);
      }
    },
  );

  server.registerTool(
    "collab_join_room",
    {
      title: "Join a teammate's room",
      description:
        "Connect the current project folder to a teammate's ai-collab-hub room with their invite link " +
        "(https://…/join/<room>#<key>). The folder is then live-synced with the room: its files are uploaded and the room's " +
        "files are written here. Ask the user whether to share their conversation, and their name if the link isn't personal.",
      inputSchema: {
        invite_link: z.string().describe("The invite link"),
        share_chat: z.boolean().describe("Share the user's conversation with their AI in the room (secrets masked, #private never)"),
        your_name: z.string().max(64).optional().describe("How teammates will see the user; not needed with a personal invite"),
        merge_existing_files: z
          .boolean()
          .optional()
          .describe("Set to true only after the user confirmed that the files already in this folder should be shared with the room"),
      },
    },
    async ({ invite_link, share_chat, your_name, merge_existing_files }) => {
      const already = connected();
      let target: string;
      try {
        target = parseInvite(invite_link).room;
      } catch {
        return text("That doesn't look like an invite link (https://…/join/<room>#<key>). Ask the user to copy the whole link.", true);
      }
      if (already && already.room !== target) {
        return text(`This folder is already connected to another room (${already.room} on ${already.hub}). Join this one from another, empty folder.`, true);
      }
      const rejoin = !!already; // same room, new link: e.g. after the owner revoked the old one or the address changed
      const files = visibleEntries(ctx.dir);
      if (!rejoin && files.length && !merge_existing_files) {
        return text(
          `This folder already contains ${files.length} item(s) (${files.slice(0, 8).join(", ")}${files.length > 8 ? ", …" : ""}). ` +
            `Joining uploads them to everyone in the room and mixes them with the room's files. Ask the user: join from this ` +
            `folder anyway (then call again with merge_existing_files: true), or open a new empty folder for this project.`,
          true,
        );
      }
      try {
        const r = await openRoom({ dir: ctx.dir, invite: invite_link, name: your_name || undefined, shareChat: share_chat }, ctx.log, ctx.client() ?? "mcp");
        await ctx.reconnect?.();
        const cfg = loadConfig(r.root);
        const st = await new HubClient(cfg).status();
        return text(
          `${rejoin ? "Reconnected to" : "Joined"} room "${st.room.name}" as ${cfg.name}. ${st.fileCount} shared files, people: ${st.members.map((m) => m.name).filter((n) => n !== "hub").join(", ")}.\n` +
            `Chat sharing is ${cfg.shareChat ? "on" : "off"}. The project files arrive in this folder within a few seconds.\n` +
            `Next: call collab_memory_read and collab_updates and brief the user on the project.`,
        );
      } catch (e: any) {
        const m = String(e?.message ?? e);
        if (/--name/.test(m)) return text("This link doesn't come with a name: ask the user how teammates should see them, then call again with your_name.", true);
        return text(`Could not join: ${m}`, true);
      }
    },
  );

  server.registerTool(
    "collab_invite",
    {
      title: "Invite someone to the room",
      description:
        "Create a personal invite link for one person (they always appear under this name, and it can be revoked). " +
        "Only the room's owner can. Give the link to the user to send to that person only.",
      inputSchema: { name: z.string().min(1).max(64).describe("The person's name") },
    },
    async ({ name }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room yet: start one with collab_start_room.", true);
      try {
        const r = await new HubClient(cfg).invite(name, cfg.publicHub);
        return text(
          `Personal invite for ${r.name} (send it only to them):\n\n${r.invite}\n\n` +
            `They join with it: in Claude Code with the ai-collab-hub plugin "/collab:join <link>"; in Gemini CLI with the extension, the same; ` +
            `anywhere else "npx -y github:Lipstickbot/ai-collab-hub start '<link>'" in an empty folder; in ChatGPT, claude.ai or Gemini ` +
            `in the browser, with the ai-collab-hub browser extension.`,
        );
      } catch (e: any) {
        return text(String(e?.message ?? e), true);
      }
    },
  );

  server.registerTool(
    "collab_revoke",
    {
      title: "Remove someone from the room",
      description: "Revoke every personal invite of a person: they lose access at once. Only the room's owner can.",
      inputSchema: { name: z.string().min(1).max(64) },
    },
    async ({ name }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room.", true);
      try {
        const { revoked } = await new HubClient(cfg).revoke(name);
        return text(
          revoked
            ? `${name} can no longer read or write the room. If they also had the shared room link, run "collab-hub rotate-key".`
            : `${name} has no active personal invite.`,
        );
      } catch (e: any) {
        return text(String(e?.message ?? e), true);
      }
    },
  );
}
