// Reads the official data exports of ChatGPT and claude.ai (conversations.json), so an older chat that
// happened before the room existed can be shared with teammates.
import type { ChatEntry } from "./api.js";
import { isPrivate } from "./redact.js";

export interface ExportedConversation {
  id: string;
  title: string;
  source: "chatgpt" | "claude.ai";
  updated: string;
  entries: ChatEntry[];
}

const iso = (t: unknown) =>
  typeof t === "number" ? new Date(t * 1000).toISOString() : typeof t === "string" ? t : "";

function chatgptConversation(c: any): ExportedConversation {
  const mapping = c.mapping ?? {};
  // follow the branch that was last shown, from the current node back to the root
  const chain: any[] = [];
  let id = c.current_node;
  const seen = new Set<string>();
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id);
    chain.unshift(mapping[id]);
    id = mapping[id].parent;
  }
  const entries: ChatEntry[] = [];
  for (const node of chain) {
    const m = node.message;
    const role = m?.author?.role;
    if (role !== "user" && role !== "assistant") continue;
    if (m.metadata?.is_visually_hidden_from_conversation) continue;
    if (role === "assistant" && m.recipient && m.recipient !== "all") continue; // tool calls
    const ct = m.content?.content_type;
    if (ct !== "text" && ct !== "multimodal_text") continue;
    const text = (m.content.parts ?? []).filter((p: unknown) => typeof p === "string").join("\n").trim();
    if (!text) continue;
    const r = role === "user" ? "user" : "ai";
    const last = entries[entries.length - 1];
    if (last && last.role === r && r === "ai") last.text += "\n\n" + text;
    else entries.push({ role: r, text });
  }
  return {
    id: String(c.conversation_id ?? c.id ?? ""),
    title: String(c.title ?? "untitled"),
    source: "chatgpt",
    updated: iso(c.update_time ?? c.create_time),
    entries,
  };
}

function claudeConversation(c: any): ExportedConversation {
  const entries: ChatEntry[] = [];
  for (const m of c.chat_messages ?? []) {
    const r = m.sender === "human" ? "user" : m.sender === "assistant" ? "ai" : null;
    if (!r) continue;
    const blocks = Array.isArray(m.content) ? m.content.filter((b: any) => b?.type === "text").map((b: any) => b.text) : [];
    const text = (blocks.length ? blocks.join("\n") : String(m.text ?? "")).trim();
    if (text) entries.push({ role: r, text });
  }
  return {
    id: String(c.uuid ?? ""),
    title: String(c.name || "untitled"),
    source: "claude.ai",
    updated: iso(c.updated_at ?? c.created_at),
    entries,
  };
}

/** Parse a conversations.json from either service. Throws if the format isn't recognised. */
export function parseExport(json: unknown): ExportedConversation[] {
  const list = Array.isArray(json) ? json : (json as any)?.conversations;
  if (!Array.isArray(list)) throw new Error("not a ChatGPT or claude.ai conversations.json export");
  return list
    .map((c: any) => (c?.mapping ? chatgptConversation(c) : Array.isArray(c?.chat_messages) ? claudeConversation(c) : null))
    .filter((c): c is ExportedConversation => !!c)
    .sort((a, b) => b.updated.localeCompare(a.updated));
}

/** Drop exchanges marked #private (the prompt and the answer that follows it). */
export function withoutPrivate(entries: ChatEntry[]): ChatEntry[] {
  const out: ChatEntry[] = [];
  let skip = false;
  for (const e of entries) {
    if (e.role === "user") skip = isPrivate(e.text);
    if (!skip) out.push(e);
  }
  return out;
}
