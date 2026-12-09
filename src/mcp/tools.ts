// MCP tools exposed to every AI client. Shared by the local (stdio) server and the hub's remote endpoint.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { RoomApi, HubEvent } from "../api.js";
import { ConflictError, type Memory } from "../api.js";
import { MEMORY_PATH, MEMORY_SECTIONS } from "../memory.js";

export interface ToolOptions {
  /** Hub-side cursor name for collab_updates, e.g. "alice:mcp". */
  reader: string;
  /** Set when a local folder is being live-synced with the room. */
  syncedFolder?: string;
  /** Pending local notices (e.g. sync conflicts) to show in collab_updates; drained on read. */
  takeNotices?: () => string[];
  /** Show the project memory on the first collab_updates call of this server instance (local servers). */
  memoryOnFirstUpdate?: boolean;
}

const MAX_DIFF_CHARS = 24_000;

export function serverInstructions(api: RoomApi, opts: ToolOptions): string {
  return [
    `You are connected to a shared collaboration room as "${api.me}". Other people — each with their own AI`,
    `(Claude, ChatGPT, Gemini, ...) — work on the same project in this room.`,
    `- At the start of a session, call collab_memory_read: it is the shared project memory (goal, decisions,`,
    `  current state, next steps) that carries context between people, AIs and sessions.`,
    `- Call collab_updates at the start of each task and before editing shared files, to see teammates'`,
    `  messages and file changes. Relay anything relevant to your user.`,
    `- When something important is decided, finished or discovered, record it with collab_memory_update`,
    `  (short, factual, no secrets). Keep the memory current: replace outdated sections rather than piling up.`,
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

export function renderMemory(m: Memory): string {
  if (m.empty) {
    return (
      `The project memory (${MEMORY_PATH}) is still empty. If you know context from earlier conversations ` +
      `(goal, stack, decisions, progress, next steps), fill it in with collab_memory_update.`
    );
  }
  return `Project memory (${MEMORY_PATH}, v${m.version}):\n\n${m.content.trim()}`;
}

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], isError });

export function registerCollabTools(server: McpServer, api: RoomApi, opts: ToolOptions) {
  let memoryShown = false;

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
      let head = notices.length ? `Local sync notices:\n${notices.map((n) => `- ${n}`).join("\n")}\n\n` : "";
      if (r.fresh || (opts.memoryOnFirstUpdate && !memoryShown)) {
        memoryShown = true;
        head = renderMemory(await api.memory()) + "\n\n---\n\n" + head;
      }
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

  server.registerTool(
    "collab_memory_read",
    {
      title: "Read the project memory",
      description:
        "Read the shared project memory: the project's goal, key decisions and why, current state, next steps, " +
        "conventions and open questions, kept up to date by everyone's AI. Read it at the start of every session.",
      inputSchema: {},
    },
    async () => {
      const m = await api.memory();
      memoryShown = true;
      return text(renderMemory(m) + (m.empty ? "" : `\n\n(To change it: collab_memory_update.)`));
    },
  );

  const sections = MEMORY_SECTIONS.map((s) => `"${s.title}" (${s.hint.replace(/\.$/, "")})`).join("; ");
  server.registerTool(
    "collab_memory_update",
    {
      title: "Update the project memory",
      description:
        "Record something in the shared project memory, so every teammate's AI (and your own future sessions) knows it. " +
        "Use it when a decision is made, a piece of work is finished, the plan changes, or you learn something others need. " +
        `Standard sections: ${sections}. ` +
        'mode "append" adds one bullet (signed with your name and date); mode "replace" rewrites the whole section: ' +
        "use it to condense or to remove outdated information. Never store secrets.",
      inputSchema: {
        section: z.string().describe('Section name, e.g. "Decisions" or "Current state" (a new section is created if needed)'),
        mode: z.enum(["append", "replace"]).describe('"append" a bullet, or "replace" the whole section'),
        text: z.string().describe("Markdown text; for append, one concise point"),
      },
    },
    async ({ section, mode, text: body }) => {
      const m = await api.updateMemory({ section, mode, text: body });
      return text(`Project memory updated (v${m.version}, ${mode} "${section}"). Teammates will see it.`);
    },
  );

  server.registerPrompt(
    "save_context",
    {
      title: "Save this chat's context to the project memory",
      description: "Summarise what this conversation established and store it in the shared project memory for your teammates.",
      argsSchema: { focus: z.string().optional().describe("Anything in particular to capture") },
    },
    ({ focus }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              "Teammates working on this project with their own AI can't see our conversation. Hand over its context:\n" +
              "1. Call collab_memory_read to see what the shared project memory already says.\n" +
              "2. From everything in our conversation so far, work out what a teammate's AI needs to know: the goal, the stack " +
              "and how to run it, decisions made and why, what is done, what is in progress, next steps, conventions, open questions.\n" +
              "3. Update the memory with collab_memory_update, section by section. Merge with what is there: use \"replace\" to " +
              "rewrite a section into a better complete version, \"append\" for single new points. Be concise and factual.\n" +
              "4. Never include secrets (keys, passwords, tokens), personal data, or private details not needed for the work.\n" +
              "5. Post a one-line note with collab_send, then tell me briefly what you saved." +
              (focus ? `\n\nPay special attention to: ${focus}` : ""),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "catch_up",
    {
      title: "Catch up on the shared project",
      description: "Read the project memory and the latest activity, then brief me.",
      argsSchema: {},
    },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              "Catch me up on the shared project: call collab_memory_read, collab_status and collab_updates, then give me a short " +
              "briefing: what the project is, where it stands, what teammates did recently, and what I could pick up next.",
          },
        },
      ],
    }),
  );
}
