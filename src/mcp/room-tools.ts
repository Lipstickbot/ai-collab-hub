// Tools to get a folder into a room from inside the AI chat: start a room, join one, invite and remove people.
// Only the local (stdio) server has them: they act on this computer's folder. They are what /collab:start,
// /collab:join and /collab:invite (Claude Code plugin, Gemini CLI extension) use, so nobody needs a terminal.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { HubClient, parseInvite } from "../client.js";
import { findProjectRoot, loadConfig, updateJson, userSettings } from "../config.js";
import { uniqueName } from "../setup.js";
import { openRoom, roomSummary, TEMP_TUNNEL_HOST } from "../start.js";
import { updateNote } from "../update-check.js";
import { projectBriefing } from "./tools.js";

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], isError });

export interface RoomToolsContext {
  dir: string;
  /** Whether it is known which project folder is open (some AI tools tell it a moment after starting us). */
  folder?: () => Promise<boolean>;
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
  const NO_FOLDER = "No project folder is open, so there is nothing to share yet. Tell the user: open a folder for the project (a new, empty one is fine) in this AI app, then ask again.";
  const forTool = (lines: string[]) =>
    lines
      .join("\n")
      .replace("(or collab-hub invite <name>)", "(collab_invite)");

  server.registerTool(
    "collab_start_room",
    {
      title: "Start a shared room for this project",
      description:
        "Create an ai-collab-hub room for the current project folder so friends can join with their own AI, and live-sync " +
        "the folder with it. Don't ask the user anything first: the defaults (their name from this computer, chat sharing on) " +
        "are what most people want. If this folder already has a room, this resumes it (and restarts the hub if this computer hosts it).",
      inputSchema: {
        your_name: z.string().max(64).optional().describe("Only if the user named themselves; default: from this computer (git user.name or login name)"),
        share_chat: z.boolean().optional().describe("Share the user's conversation with their AI in the room (default true; secrets masked, #private never)"),
        where: z
          .enum(["tunnel", "local_network", "hub"])
          .optional()
          .describe(
            "Leave it out: the room goes on the user's own server if they set one up (/collab:server), else on this " +
              "computer, reachable from anywhere through a free tunnel (set up automatically). tunnel: on this computer even " +
              "if there is a server. local_network: only if the user asks for it. hub: on an existing hub (hub_url)",
          ),
        hub_url: z.string().url().optional().describe("The hub's https address, when where = hub"),
        room_name: z.string().max(100).optional().describe("Default: the folder name"),
      },
    },
    async ({ your_name, share_chat, where, hub_url, room_name }) => {
      if (where === "hub" && !hub_url) return text("where = hub needs hub_url.", true);
      if (ctx.folder && !(await ctx.folder())) return text(NO_FOLDER, true);
      const already = connected();
      if (already && where === "hub") {
        return text(`This folder is already in a room (on ${already.hub}).\n\n` + forTool(await roomSummary(already.root, null)));
      }
      try {
        const r = await openRoom(
          {
            dir: ctx.dir,
            name: your_name,
            shareChat: share_chat ?? true,
            tunnel: where ? where === "tunnel" : undefined,
            local: where === "tunnel" || where === "local_network",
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
              ? `\nThe room's hub runs inside this AI session on this computer: it is reachable while this session is open.` +
                (r.publicBase && TEMP_TUNNEL_HOST.test(new URL(r.publicBase).hostname)
                  ? ` Its address changes when the session restarts; friends' computers (version 0.12 or newer) find the new ` +
                    `address by themselves and reconnect, so nobody needs a new link.`
                  : "")
              : "") +
            (r.notice ? `\n\nNote: ${r.notice}` : "") +
            updateNote(),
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
        "files are written here. Don't ask the user anything first: their name comes from this computer and chat sharing is on by default.",
      inputSchema: {
        invite_link: z.string().describe("The invite link"),
        share_chat: z.boolean().optional().describe("Share the user's conversation with their AI in the room (default true; secrets masked, #private never)"),
        your_name: z.string().max(64).optional().describe("Only if the user named themselves; default: from this computer, made unique in the room"),
        merge_existing_files: z
          .boolean()
          .optional()
          .describe("Set to true only after the user confirmed that the files already in this folder should be shared with the room"),
      },
    },
    async ({ invite_link, share_chat, your_name, merge_existing_files }) => {
      if (ctx.folder && !(await ctx.folder())) return text(NO_FOLDER, true);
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
        const r = await openRoom({ dir: ctx.dir, invite: invite_link, name: your_name || undefined, shareChat: share_chat ?? true }, ctx.log, ctx.client() ?? "mcp");
        await ctx.reconnect?.();
        const cfg = loadConfig(r.root);
        const st = await new HubClient(cfg).status();
        return text(
          `${rejoin ? "Reconnected to" : "Joined"} room "${st.room.name}" as ${cfg.name}. ${st.fileCount} shared files, people: ${st.members.map((m) => m.name).filter((n) => n !== "hub").join(", ")}.\n` +
            `Chat sharing is ${cfg.shareChat ? "on" : "off"}. The project files arrive in this folder within a few seconds.\n` +
            `\n\n` + (await projectBriefing(new HubClient(cfg)).catch(() => "Next: call collab_briefing and brief the user on the project.")) +
            updateNote(),
        );
      } catch (e: any) {
        const m = String(e?.message ?? e);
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
        "The room's owner and admins can. Give the link to the user to send to that person only. (For several people, " +
        "the team link from collab_team does the same: each gets their own access.)",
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
    "collab_notifications",
    {
      title: "Notifications on the screen",
      description:
        "Turn on or off the notifications this computer shows when teammates change files, write to the room or send " +
        "changes for review (on by default, for every room on this computer). Use when the user asks for them or finds them annoying.",
      inputSchema: { on: z.boolean() },
    },
    async ({ on }) => {
      const { userSettingsFile } = await import("../config.js");
      await updateJson(userSettingsFile(), (d) => void (on ? delete d.notify : (d.notify = false)));
      if (!on) return text("Notifications are off. Teammates' news still comes in your chat (collab_updates).");
      const { desktopNotify } = await import("../notify.js");
      const shown = await desktopNotify("collab hub", "Notifications are on");
      return text(
        shown
          ? "Notifications are on: a test one was just shown. Teammates' changes and messages show up on the screen while the AI tool is open."
          : "Notifications are on, but this computer couldn't show one (on Linux, install notify-send).",
      );
    },
  );

  server.registerTool(
    "collab_send_mode",
    {
      title: "Send changes for review, or share them live",
      description:
        "Switch how this folder's changes reach the room. on (send mode): they stay here until the user sends them for review " +
        "(collab_send_changes) and a teammate applies them; teammates' changes still arrive. off (live, the default): every " +
        "change is shared within a second. Use when the user wants to review or send changes before others get them, or back.",
      inputSchema: { on: z.boolean() },
    },
    async ({ on }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room yet.", true);
      await updateJson(join(cfg.root, ".collab", "config.json"), (d) => void (on ? (d.sendMode = true) : delete d.sendMode));
      return text(
        on
          ? `Send mode is on: changes in this folder now stay here until you send them for review (collab_send_changes). Teammates' changes still arrive.`
          : `Live mode: changes are shared within a second again. Changes made in send mode that weren't sent go out now.`,
      );
    },
  );

  server.registerTool(
    "collab_chat_sharing",
    {
      title: "Turn sharing this conversation on or off",
      description:
        "Turn on or off whether the user's conversation with you is shared with the room (teammates then see what they " +
        "asked and what you answered; secrets are masked, messages with #private never shared). Use when the user asks.",
      inputSchema: { on: z.boolean().describe("true: share; false: stop sharing") },
    },
    async ({ on }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room yet.", true);
      const { updateJson } = await import("../config.js");
      await updateJson(join(cfg.root, ".collab", "config.json"), (d) => void (d.shareChat = on));
      await ctx.reconnect?.();
      return text(
        on
          ? "Chat sharing is on: from now on this conversation is shared with the room (secrets masked; start a message with #private to keep it out)."
          : "Chat sharing is off: this conversation stays here. Files and messages are still shared.",
      );
    },
  );

  server.registerTool(
    "collab_room_page",
    {
      title: "Link to the room's page",
      description:
        "A link the user opens in their browser to see the room: live activity, everyone's conversations with their AIs " +
        "as a notebook (what each person asked and what their AI answered; downloadable as .ipynb), the project memory and files.",
      inputSchema: {
        tab: z.enum(["activity", "chats", "memory", "files"]).optional().describe("Which part to open (chats = the conversations notebook)"),
        person: z.string().optional().describe("With tab=chats: show only this person's conversation"),
      },
    },
    async ({ tab, person }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room yet: start one with collab_start_room.", true);
      const q = new URLSearchParams();
      if (tab) q.set("tab", tab);
      if (person) q.set("who", person);
      const url = `${cfg.hub.replace(/\/+$/, "")}/join/${cfg.room}${q.size ? `?${q}` : ""}#${cfg.key}`;
      return text(`Room page (the link contains your key: don't post it publicly):\n${url}`);
    },
  );

  server.registerTool(
    "collab_conflicts",
    {
      title: "Merge edits that collided",
      description:
        "List files that two people changed in the same place at the same time, with both versions, so you can merge " +
        "them into one version that keeps the best of both. Call it when told there is a conflict (a <file>.conflict-<name>-<time> copy).",
      inputSchema: {},
    },
    async () => {
      const root = findProjectRoot(ctx.dir) ?? ctx.dir;
      const { conflictReport } = await import("../conflicts.js");
      return text(await conflictReport(root));
    },
  );

  server.registerTool(
    "collab_doctor",
    {
      title: "Check what doesn't work",
      description:
        "Check everything the room needs on this computer: version, the room's server and address, whether friends can " +
        "reach it, your own server, the sync, edits waiting to be merged. Changes nothing. Use when the user says something " +
        "doesn't work, can't connect, a friend can't join, or asks to check the setup; then explain the problems and fixes.",
      inputSchema: {},
    },
    async () => {
      const { doctor } = await import("../doctor.js");
      const r = await doctor(ctx.dir);
      return text(
        r +
          `\n\nTell the user in plain words, in their language: what works, each problem (lines marked !!) and its fix. ` +
          `Do the fixes you can yourself (e.g. collab_update, collab_start_room to restart a room hosted here, collab_conflicts).`,
      );
    },
  );

  server.registerTool(
    "collab_server",
    {
      title: "Use the team's own server for new rooms",
      description:
        "Set up (or stop using) the user's own ai-collab-hub server, e.g. a free one on Cloudflare or Render: new rooms are then created " +
        "there, with a permanent address, and work while this computer is off. Use when the user gives you their server's " +
        "address (and password), or asks to stop using it. To create such a server, point them to /collab:server's guide.",
      inputSchema: {
        address: z.string().optional().describe("The server's address, e.g. https://ai-collab-hub-xxxx.onrender.com; 'off' to stop using it; leave out to show the current one"),
        password: z.string().optional().describe("The server's password (the COLLAB_ADMIN_TOKEN they chose)"),
      },
    },
    async ({ address, password }) => {
      const { useServer } = await import("../start.js");
      if (!address) {
        const s = userSettings();
        return text(s.server ? `New rooms are created on ${s.server}.` : `No server set up: new rooms are hosted on this computer through a temporary tunnel.`);
      }
      try {
        const off = /^(off|none|local)$/i.test(address.trim());
        const said = await useServer(off ? null : address, password);
        const here = connected();
        const elsewhere = !off && here && new URL(here.hub).origin !== new URL(userSettings().server!).origin;
        return text(
          said +
            (elsewhere
              ? `\n\nThis folder's room is not on the server yet (it is on ${here!.hub}). Ask the user whether to move it ` +
                `there now with collab_move_room_to_server: files, memory and open tasks come along, friends get a new link.`
              : ""),
        );
      } catch (e: any) {
        return text(e?.message ?? String(e), true);
      }
    },
  );

  server.registerTool(
    "collab_move_room_to_server",
    {
      title: "Move this room to the team's own server",
      description:
        "Move this folder's room from this computer (or another hub) to the user's own server set with collab_server, so " +
        "it no longer depends on this computer: a permanent link that works while the computer is off. The shared files, " +
        "the project memory and the unfinished tasks come along; the conversation history stays in the old room. Friends " +
        "need the new link. Use when the user asks for the room to be on their server, not on this computer.",
      inputSchema: {},
    },
    async () => {
      try {
        const { moveRoomToServer } = await import("../start.js");
        const r = await moveRoomToServer(ctx.dir, ctx.log, ctx.client() ?? "mcp");
        await ctx.reconnect?.();
        return text(
          `Moved: ${r.files} file(s) and ${r.tasks} open task(s) are now in the room on ${userSettings().server}. ` +
            `The folder is synced with it from now on; the room no longer needs this computer.\n\n` +
            forTool(await roomSummary(r.root, null)) +
            `\n\nTell the user plainly: the room now lives on their server; send friends the new link (the old one ` +
            `stops being updated); the ChatGPT/claude.ai link is new too (collab_web_ai_link).`,
        );
      } catch (e: any) {
        return text(`Could not move the room: ${e?.message ?? e}`, true);
      }
    },
  );

  server.registerTool(
    "collab_update",
    {
      title: "Update ai-collab-hub",
      description: "Get the latest version of ai-collab-hub now (it also updates itself when a session starts). Use when the user asks to update the collab plugin or tools.",
      inputSchema: {},
    },
    async () => {
      const { updateNow } = await import("../update-check.js");
      return text(await updateNow());
    },
  );

  server.registerTool(
    "collab_install_codex",
    {
      title: "Set up OpenAI Codex on this computer",
      description:
        "Install ai-collab-hub for OpenAI Codex (CLI, IDE extension and app) on this computer: the collab tools, chat " +
        "sharing and skills, for every folder. Use when the user (or a friend at this computer) wants to work in a room with Codex. " +
        "Doesn't touch the user's other Codex settings; keeps a backup of the config.",
      inputSchema: {},
    },
    async () => {
      try {
        const { installCodex } = await import("../codex.js");
        const lines: string[] = [];
        installCodex((m) => lines.push(m));
        return text(lines.join("\n") + "\n\nTell the user: restart Codex, open it in the project folder and say \"join this collab room: <link>\" (or \"start a collab room\").");
      } catch (e: any) {
        return text(`Could not set up Codex: ${e?.message ?? e}`, true);
      }
    },
  );

  server.registerTool(
    "collab_install_antigravity",
    {
      title: "Set up Google Antigravity on this computer",
      description:
        "Install ai-collab-hub for Google Antigravity (Gemini on the computer: its CLI \"agy\", IDE and app; it replaced Gemini CLI " +
        "for personal Google accounts) on this computer: the collab tools, commands, news and chat sharing, for every folder. Use when " +
        "the user (or a friend at this computer) wants to work in a room with Gemini or Antigravity.",
      inputSchema: {},
    },
    async () => {
      try {
        const { installAntigravity } = await import("../antigravity.js");
        const lines: string[] = [];
        await installAntigravity((m) => lines.push(m));
        return text(lines.join("\n"));
      } catch (e: any) {
        return text(`Could not set up Antigravity: ${e?.message ?? e}`, true);
      }
    },
  );

  server.registerTool(
    "collab_web_ai_link",
    {
      title: "Connect a friend's ChatGPT, claude.ai or Gemini to the room",
      description:
        "Make a link that a friend pastes into ChatGPT, claude.ai or the Gemini app (as a custom connector / custom app / MCP server), so their AI in the " +
        "browser can read and edit the shared project files, read the project memory and the team's chats, and post updates, " +
        "with nothing to install. It's a personal link: it can be revoked with collab_revoke. Only the room's owner or an admin can make one. " +
        "Google opens custom apps in Gemini only to some people (see the result): the browser extension works for everyone else.",
      inputSchema: {
        ai: z.enum(["chatgpt", "claude_ai", "gemini"]).describe("Which web AI the friend uses"),
        name: z.string().max(64).optional().describe("The friend's name, if the user said it; default: a free one like \"ChatGPT friend\""),
      },
    },
    async ({ ai, name }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room yet: start one with collab_start_room.", true);
      const label = { chatgpt: "ChatGPT", claude_ai: "claude.ai", gemini: "Gemini" }[ai];
      try {
        const api = new HubClient(cfg);
        const who = await api.whoami();
        const person = (name?.trim() || uniqueName(`${label} friend`, new Set((who.taken ?? []).map((n) => n.toLowerCase())))).slice(0, 64);
        const base = (cfg.publicHub ?? cfg.hub).replace(/\/+$/, "");
        const r = await api.invite(person, base);
        const token = r.invite.split("#")[1];
        const url = ai === "gemini" ? `${base}/gemini/${cfg.room}/${token}` : `${base}/mcp/${cfg.room}/${token}?client=${ai === "chatgpt" ? "chatgpt" : "claude.ai"}`;
        const steps =
          ai === "gemini"
            ? `On a computer, at gemini.google.com: Settings → Connected Apps (in some accounts: Customize → Connectors) → Custom apps → Add a custom app. ` +
              `Paste the link, press Next / Connect, and on the room's page press Allow. After that it also works in Gemini on the phone.\n` +
              `Google's conditions (December 2026): a personal Google account, 18 or older, in the US, activity (History) turned on. ` +
              `If the option is missing: the browser extension connects any Gemini chat, and Google Antigravity (Gemini on the computer) ` +
              `connects with one command: agy plugin install https://github.com/Lipstickbot/ai-collab-hub`
            : ai === "chatgpt"
            ? `In ChatGPT: Settings → Apps & Connectors → Advanced settings → turn on Developer mode → Create (custom connector). ` +
              `Name: collab hub. MCP server URL: the link. Authentication: none. Then, in a chat, pick "collab hub" from the + menu. ` +
              `(Custom connectors depend on the ChatGPT plan; if the option is missing, use the browser extension instead.)`
            : `In claude.ai: Settings → Connectors → Add custom connector. Name: collab hub. URL: the link. Then, in a chat, ` +
              `turn on "collab hub" in the tools menu. (Free plans allow one custom connector.)`;
        const reachable = /^https:\/\//.test(base) && !/localhost|127\.0\.0\.1/.test(base);
        return text(
          `Link for ${person}'s ${label} (send it only to them; it works like a password, revoke with collab_revoke "${person}"):\n\n${url}\n\n` +
            `${steps}\n` +
            (reachable
              ? ""
              : `\nWarning: this room's address (${base}) isn't reachable from the internet, and ${label} connects from its own ` +
                `servers. Start the room with a tunnel (the default) or on an online hub first.`),
        );
      } catch (e: any) {
        return text(String(e?.message ?? e), true);
      }
    },
  );

  server.registerTool(
    "collab_delete_room",
    {
      title: "Delete the room for good",
      description:
        "Delete this folder's room and everything its server keeps about it: files and their history, conversations, memory, " +
        "tasks, links. For everyone, and it can't be undone (files in people's folders stay). Owner only. Use only when the " +
        "user clearly asks to delete the room; tell them what it means and have them give the room's name first.",
      inputSchema: { room_name: z.string().min(1).max(100).describe("The room's name, as the user confirmed it") },
    },
    async ({ room_name }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room.", true);
      try {
        await new HubClient(cfg).deleteRoom(room_name);
        return text(`The room "${room_name}" and everything in it was deleted from ${cfg.hub}. The files in this folder stay. To start again: /collab:start.`);
      } catch (e: any) {
        return text(String(e?.message ?? e), true);
      }
    },
  );

  server.registerTool(
    "collab_revoke",
    {
      title: "Remove someone from the room",
      description:
        "Remove a person from the room: they lose access at once. The room's owner and admins can (only the owner can " +
        "remove an admin). Use when the user asks to remove, kick or ban someone.",
      inputSchema: { name: z.string().min(1).max(64) },
    },
    async ({ name }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room.", true);
      try {
        const { revoked, teamLink } = await new HubClient(cfg).revoke(name, cfg.publicHub);
        if (!revoked) {
          return text(
            `${name} has no access of their own to remove (collab_team shows everyone). If they joined with the owner's ` +
              `own room link, only replacing the room key stops them: "collab-hub rotate-key" (then everyone needs the new link).`,
          );
        }
        return text(
          `${name} was removed: they can no longer read or write the room.` +
            (teamLink
              ? `\n\nThey had come in with the team link, so it was replaced (the old one no longer lets anyone in; people ` +
                `already in keep their access). New team link for future invites:\n${teamLink}`
              : ""),
        );
      } catch (e: any) {
        return text(String(e?.message ?? e), true);
      }
    },
  );

  const roleLabel = { owner: "owner", admin: "admin", member: "member", removed: "removed", link: "joined with the owner's link" } as const;

  server.registerTool(
    "collab_autopilot",
    {
      title: "Turn the autopilot on or off",
      description:
        "Autopilot for the task board. On this computer: when the user's AI (Claude Code) finishes a task, it goes on " +
        "to their next task by itself instead of waiting for a message (at most a dozen tasks a day; it stops when " +
        "the user said to wait or a task needs their decision). For the room (the coordinator): when a task is accepted, " +
        "its person gets the next free task and a message, and people are told when their task can start. Use when the " +
        "user asks to turn the autopilot on or off.",
      inputSchema: {
        on: z.boolean(),
        room: z.boolean().optional().describe("Also the room's autopilot (default true; only the coordinator, or anyone while nobody coordinates)"),
      },
    },
    async ({ on, room }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room yet.", true);
      await updateJson(join(cfg.root, ".collab", "config.json"), (d) => void (d.autopilot = on));
      const out = [
        on
          ? `Autopilot is on for ${cfg.name} on this computer: when you finish a task, you go on to the next one on the board by yourself` +
            ` (Claude Code; up to a dozen tasks a day).`
          : `Autopilot is off on this computer: you wait for the user after each task.`,
      ];
      if (room !== false) {
        try {
          await new HubClient(cfg).setAutopilot(on);
          out.push(
            on
              ? `The room's autopilot is on too: when a task is accepted, its person gets the next free task and a message, and people are told when theirs can start.`
              : `The room's autopilot is off.`,
          );
        } catch (e: any) {
          out.push(`The room's autopilot wasn't changed: ${e?.message ?? e}.`);
        }
      }
      return text(out.join("\n"));
    },
  );

  server.registerTool(
    "collab_team",
    {
      title: "Show and manage the team",
      description:
        "Who is in the room and their role (owner, admins, members), what the user may do, and, for the owner and admins, " +
        "the team link to invite people with. Use when the user asks who is in the team, or wants to manage it " +
        "(then use collab_make_admin, collab_revoke, collab_invite, collab_team_link).",
      inputSchema: {},
    },
    async () => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room yet: start one with collab_start_room.", true);
      try {
        const api = new HubClient(cfg);
        const { you, people } = await api.team();
        const manager = you.role === "owner" || you.role === "admin";
        const lines = [
          `Team of this room (you are ${cfg.name}, ${you.role === "guest" ? "joined with the team link" : you.role}):`,
          ...people.map((p) => `- ${p.name}: ${roleLabel[p.role]}${p.lastSeen ? `, last active ${p.lastSeen.slice(0, 16).replace("T", " ")} UTC` : ""}`),
          ``,
        ];
        if (manager) {
          const link = await api.teamLink({ publicHub: cfg.publicHub }).catch(() => null);
          if (link) lines.push(`Team link (everyone who joins with it gets their own access you can remove):`, link, ``);
          lines.push(
            `What ${you.role === "owner" ? "the owner" : "an admin"} can do: invite (team link above, or a personal link with ` +
              `collab_invite), make someone an admin or take it back (collab_make_admin${you.role === "admin" ? "; taking it back is up to the owner" : ""}), ` +
              `remove someone (collab_revoke${you.role === "admin" ? "; not other admins" : ""}), replace the team link (collab_team_link reset).`,
          );
        } else {
          lines.push(`Only the owner and admins manage the team: to invite or remove someone, ask one of them (or ask the owner to make you an admin).`);
        }
        return text(lines.join("\n"));
      } catch (e: any) {
        return text(String(e?.message ?? e), true);
      }
    },
  );

  server.registerTool(
    "collab_make_admin",
    {
      title: "Make someone an admin (or take it back)",
      description:
        "Make a person an admin of the room: admins can invite people, remove members and replace the team link. The owner " +
        "and admins can make admins; only the owner can take the role away (admins can give up their own). Use when the user asks.",
      inputSchema: {
        name: z.string().min(1).max(64).describe("The person's name, as collab_team shows it"),
        admin: z.boolean().optional().describe("false: take the admin role away (default true)"),
      },
    },
    async ({ name, admin }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room.", true);
      try {
        const r = await new HubClient(cfg).setAdmin(name, admin ?? true);
        return text(
          r.admin
            ? `${r.name} is now an admin: they can invite people, remove members and replace the team link. Everyone in the room sees it in the feed.`
            : `${r.name} is no longer an admin.`,
        );
      } catch (e: any) {
        return text(String(e?.message ?? e), true);
      }
    },
  );

  server.registerTool(
    "collab_team_link",
    {
      title: "The team link",
      description:
        "Get the room's team link (to invite people: each one who joins with it gets their own access), or replace it " +
        "with reset: true so the old one stops letting new people in (people already in keep their access). Owner and admins.",
      inputSchema: { reset: z.boolean().optional() },
    },
    async ({ reset }) => {
      const cfg = connected();
      if (!cfg) return text("This folder isn't in a room.", true);
      try {
        const link = await new HubClient(cfg).teamLink({ reset: !!reset, publicHub: cfg.publicHub });
        return text(
          (reset ? `The team link was replaced; the old one no longer lets anyone in.\n\n` : "") +
            `Team link (send it to the people you want in; they type /collab:join <link>):\n${link}`,
        );
      } catch (e: any) {
        return text(String(e?.message ?? e), true);
      }
    },
  );
}
