// The "what happened in the room" block that is put in front of an AI: by hooks (Claude Code, Gemini,
// Cursor), and by the browser extension, which pastes it into a ChatGPT / claude.ai / Gemini prompt.
import type { RoomApi } from "./api.js";
import { renderMemory, renderUpdates } from "./mcp/tools.js";

export interface ContextOptions {
  /** Read cursor on the hub; what was returned once is not returned again. */
  reader: string;
  /** Include the project memory: always, never, or only the first time this reader reads the room. */
  memory: "always" | "never" | "fresh";
  /** "agent": an AI tool that can see the synced folder and has the collab tools. "chat": a web chat that has neither. */
  audience: "agent" | "chat";
  /** Only count what is new, don't mark it as read. */
  peek?: boolean;
}

export interface RoomContext {
  text: string;
  /** Number of new events from others. */
  count: number;
  fresh: boolean;
}

export async function buildContext(api: RoomApi, o: ContextOptions): Promise<RoomContext> {
  const r = await api.updates({ reader: o.reader, peek: o.peek, limit: 200 });
  const fresh = !!r.fresh;
  if (o.peek) return { text: "", count: r.events.length, fresh };

  const parts: string[] = [];
  const chat = o.audience === "chat";
  if (o.memory === "always" || (o.memory === "fresh" && fresh)) {
    const m = await api.memory();
    if (!chat) {
      parts.push(
        `<collab-project-memory>\nYou are "${api.me}" in a shared collaboration room; other people and their AIs work on this ` +
          `project too. This is the shared project memory. Keep it current with collab_memory_update.\n\n` +
          `${renderMemory(m)}\n</collab-project-memory>`,
      );
    } else if (!m.empty) {
      parts.push(`<project-memory>\n${m.content.trim()}\n</project-memory>`);
    }
  }
  if (r.events.length) {
    const feed = chat
      ? await renderUpdates(api, r.events, true, 4000, 12_000)
      : await renderUpdates(api, r.events, true, 8000);
    parts.push(
      chat
        ? `<team-updates>\n${feed}\n</team-updates>`
        : `<collab-room-updates>\nNew activity from teammates in the shared room since your last turn ` +
            `(the project folder is live-synced, file changes are already on disk). Mention anything relevant to the user.\n\n` +
            `${feed}\n</collab-room-updates>`,
    );
  }
  if (chat && parts.length) {
    parts.unshift(
      `[Context from my team's shared project room (ai-collab-hub). Teammates work on the same project with their own AIs. ` +
        `Take it into account; my request follows after it.]`,
    );
  }
  return { text: parts.join("\n\n"), count: r.events.length, fresh };
}
