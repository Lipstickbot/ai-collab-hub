// MCP tools exposed to every AI client. Shared by the local (stdio) server and the hub's remote endpoint.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { RoomApi, HubEvent } from "../api.js";
import { ConflictError } from "../api.js";

export interface ToolOptions {
  /** Hub-side cursor name for collab_updates, e.g. "alice:mcp". */
  reader: string;
  /** Set when a local folder is being live-synced with the room. */
  syncedFolder?: string;
  /** Pending local notices (e.g. sync conflicts) to show in collab_updates; drained on read. */
  takeNotices?: () => string[];
}

const MAX_DIFF_CHARS = 24_000;

export function serverInstructions(api: RoomApi, opts: ToolOptions): string {
  return [
    `You are connected to a shared collaboration room as "${api.me}". Other people — each with their own AI`,
    `(Claude, ChatGPT, Gemini, ...) — work on the same project in this room.`,
    `- Call collab_updates at the start of each task and before editing shared files, to see teammates'`,
    `  messages and file changes. Relay anything relevant to your user.`,
    `- After meaningful changes, call collab_send with a short note (what changed, why, what's next).`,
    opts.syncedFolder
      ? `- The local folder ${opts.syncedFolder} is live-synced with the room: edit files there normally and they are shared automatically.`
      : `- Use collab_read_file / collab_write_file to work on the shared project files.`,
    `- When writing a file you read earlier, pass base_version so you never overwrite a teammate's newer edit.`,
  ].join("\n");
}

export function formatEvent(e: HubEvent): string {
  const time = e.ts.slice(11, 16);
  const who = e.client ? `${e.author} (${e.client})` : e.author;
  switch (e.type) {
    case "message":
      return `#${e.seq} [${time}] ${who}: ${e.text}`;
    case "file_put":
      return `#${e.seq} [${time}] ${who} updated ${e.path} -> v${e.version}${e.text ? ` (${e.text})` : ""}`;
    case "file_delete":
      return `#${e.seq} [${time}] ${who} deleted ${e.path}${e.text ? ` (${e.text})` : ""}`;
    case "join":
      return `#${e.seq} [${time}] ${who} joined the room`;
  }
}

/** Render a batch of events, optionally with the diff of each file change. */
export async function renderUpdates(api: RoomApi, events: HubEvent[], withDiffs: boolean, budget = MAX_DIFF_CHARS): Promise<string> {
  const lines: string[] = [];
  for (const e of events) {
    lines.push(formatEvent(e));
    if (withDiffs && e.type === "file_put" && e.path && e.version) {
      if (budget <= 0) continue;
      try {
        let d = await api.diff(e.path, e.version - 1, e.version);
        if (d.length > budget) d = d.slice(0, budget) + "\n... (diff truncated, use collab_read_file)\n";
        budget -= d.length;
        if (d) lines.push("```diff\n" + d.trimEnd() + "\n```");
      } catch {
        /* the file may have been deleted since; ignore */
      }
    }
  }
  return lines.join("\n");
}

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], isError });

export function registerCollabTools(server: McpServer, api: RoomApi, opts: ToolOptions) {
  server.registerTool(
    "collab_updates",
    {
      title: "Get teammates' updates",
      description:
        "Get what teammates did since you last checked: their chat messages and file changes (with diffs). " +
        "Call this at the start of every task and before editing shared files.",
      inputSchema: {
        include_diffs: z.boolean().optional().describe("Include a diff for each file change (default true)"),
        wait_seconds: z.number().int().min(0).max(50).optional().describe("Wait up to N seconds for something new (default 0)"),
        since: z.number().int().min(0).optional().describe("Re-read from this event number instead of your saved position"),
      },
    },
    async ({ include_diffs, wait_seconds, since }) => {
      const r = await api.updates({ reader: opts.reader, since, wait: wait_seconds ?? 0 });
      const notices = opts.takeNotices?.() ?? [];
      const head = notices.length ? `Local sync notices:\n${notices.map((n) => `- ${n}`).join("\n")}\n\n` : "";
      if (r.events.length === 0) return text(`${head}No new updates from teammates. (cursor #${r.cursor})`);
      return text(head + (await renderUpdates(api, r.events, include_diffs ?? true)));
    },
  );

  server.registerTool(
    "collab_send",
    {
      title: "Message the room",
      description:
        "Post a message to everyone in the room: what you changed and why, a question, a hand-off, a plan. " +
        "Teammates' AIs see it in their collab_updates.",
      inputSchema: { message: z.string().min(1).describe("The message, markdown allowed") },
    },
    async ({ message }) => {
      const e = await api.send(message);
      return text(`Sent (#${e.seq}).`);
    },
  );

  server.registerTool(
    "collab_status",
    {
      title: "Room status",
      description: "Show the room name, who is in it (and with which AI), and how many shared files there are.",
      inputSchema: {},
    },
    async () => {
      const s = await api.status();
      const members = s.members.map((m) => `- ${m.name}${m.client ? ` (${m.client})` : ""}, last active ${m.lastSeen}`);
      return text(
        [
          `Room "${s.room.name}" (${s.room.id}); you are "${s.me}".`,
          opts.syncedFolder ? `Live-synced local folder: ${opts.syncedFolder}` : "",
          `${s.fileCount} shared files, ${s.lastSeq} events.`,
          `Members:`,
          ...(members.length ? members : ["- (nobody has posted yet)"]),
        ]
          .filter(Boolean)
          .join("\n"),
      );
    },
  );

  server.registerTool(
    "collab_list_files",
    {
      title: "List shared files",
      description: "List all files in the shared project with their current version and who changed them last.",
      inputSchema: { prefix: z.string().optional().describe("Only paths starting with this, e.g. 'src/'") },
    },
    async ({ prefix }) => {
      const files = (await api.listFiles()).filter((f) => !prefix || f.path.startsWith(prefix));
      if (!files.length) return text("No shared files" + (prefix ? ` under ${prefix}` : "") + ".");
      return text(files.map((f) => `${f.path}  v${f.version}  ${f.size}B  by ${f.updatedBy} at ${f.updatedAt}`).join("\n"));
    },
  );

  server.registerTool(
    "collab_read_file",
    {
      title: "Read a shared file",
      description: "Read a file from the shared project. Note the version: pass it as base_version when you write the file back.",
      inputSchema: {
        path: z.string().describe("Path relative to the project root, e.g. src/index.ts"),
        version: z.number().int().min(1).optional().describe("Read an older version"),
      },
    },
    async ({ path, version }) => {
      const f = await api.readFile(path, version);
      if (!f) return text(`File not found: ${path}${version ? ` v${version}` : ""}`, true);
      return text(`${f.path} v${f.version} (last change by ${f.updatedBy})\n\n${f.content}`);
    },
  );

  server.registerTool(
    "collab_write_file",
    {
      title: "Write a shared file",
      description:
        "Create or overwrite a file in the shared project; teammates see it immediately. " +
        "Pass base_version (from collab_read_file) to make sure you don't overwrite a newer teammate edit; use 0 for a new file.",
      inputSchema: {
        path: z.string().describe("Path relative to the project root"),
        content: z.string().describe("The full new file content"),
        base_version: z.number().int().min(0).optional().describe("The version you based your edit on (0 = new file)"),
        summary: z.string().optional().describe("One line describing the change, shown to teammates"),
      },
    },
    async ({ path, content, base_version, summary }) => {
      try {
        const m = await api.writeFile(path, content, { baseVersion: base_version, summary });
        return text(`Saved ${m.path} as v${m.version}.`);
      } catch (e) {
        if (e instanceof ConflictError) {
          return text(
            `Conflict: ${path} is now at v${e.current?.version ?? 0} (changed by ${e.current?.updatedBy ?? "someone"}), ` +
              `not v${base_version}. Read it again with collab_read_file, merge your change into it, and retry with the new base_version.`,
            true,
          );
        }
        throw e;
      }
    },
  );

  server.registerTool(
    "collab_delete_file",
    {
      title: "Delete a shared file",
      description: "Delete a file from the shared project.",
      inputSchema: {
        path: z.string(),
        base_version: z.number().int().min(1).optional(),
        summary: z.string().optional(),
      },
    },
    async ({ path, base_version, summary }) => {
      try {
        const m = await api.deleteFile(path, { baseVersion: base_version, summary });
        return text(m ? `Deleted ${path}.` : `No such file: ${path}`, !m);
      } catch (e) {
        if (e instanceof ConflictError) return text(`Conflict: ${path} changed since v${base_version}; re-read it first.`, true);
        throw e;
      }
    },
  );

  server.registerTool(
    "collab_diff",
    {
      title: "Diff two versions of a shared file",
      description: "Show a unified diff of a shared file between two versions (to_version defaults to the latest).",
      inputSchema: {
        path: z.string(),
        from_version: z.number().int().min(0),
        to_version: z.number().int().min(1).optional(),
      },
    },
    async ({ path, from_version, to_version }) => {
      const d = await api.diff(path, from_version, to_version);
      return text(d ? "```diff\n" + d.trimEnd() + "\n```" : "No differences.");
    },
  );
}
