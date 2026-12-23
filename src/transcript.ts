// Reads Claude Code session transcripts (JSONL) and turns them into shareable chat entries:
// what the person asked, what the AI answered, and which files it edited.
// Tool output, thinking, sub-agent chatter and system entries are left out.
import { existsSync } from "node:fs";
import { readFile, readdir, stat, writeFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, isAbsolute } from "node:path";
import type { ChatEntry } from "./api.js";
import { isPrivate } from "./redact.js";

const EDIT_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const SYSTEM_PROMPT_PREFIX = /^\s*<(command-|local-command|bash-|user-memory|system-reminder|task-notification)/;

/** Convert transcript lines to chat entries. `root` is used to show edited files relative to the project. */
export function transcriptToEntries(lines: string[], root: string): ChatEntry[] {
  const out: ChatEntry[] = [];
  let ai: { text: string[]; files: string[] } | null = null;
  let privateTurn = false; // the person marked this exchange #private
  const flushAi = () => {
    if (!ai) return;
    let t = ai.text.join("\n\n").trim();
    const files = [...new Set(ai.files)];
    if (files.length) t += `${t ? "\n\n" : ""}[edited: ${files.join(", ")}]`;
    if (t) out.push({ role: "ai", text: t });
    ai = null;
  };

  for (const line of lines) {
    let d: any;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (d.isSidechain || d.isMeta) continue;
    const content = d.message?.content;

    if (d.type === "user") {
      if (d.origin?.kind && d.origin.kind !== "human") continue;
      let text: string | null = null;
      if (typeof content === "string") text = content;
      else if (Array.isArray(content) && !content.some((b: any) => b?.type === "tool_result")) {
        text = content.filter((b: any) => b?.type === "text").map((b: any) => b.text).join("\n");
      }
      if (!text?.trim() || SYSTEM_PROMPT_PREFIX.test(text)) continue;
      flushAi();
      privateTurn = isPrivate(text);
      if (!privateTurn) out.push({ role: "user", text: text.trim() });
    } else if (d.type === "assistant" && Array.isArray(content) && !privateTurn) {
      ai ??= { text: [], files: [] };
      for (const b of content) {
        if (b?.type === "text" && b.text?.trim()) ai.text.push(b.text.trim());
        else if (b?.type === "tool_use" && EDIT_TOOLS.has(b.name)) {
          const p = b.input?.file_path ?? b.input?.notebook_path;
          if (typeof p === "string") {
            const rel = isAbsolute(p) ? relative(root, p) : p;
            ai.files.push(!rel || rel.startsWith("..") ? p : rel.split("\\").join("/")); // outside the project: keep as is
          }
        }
      }
    }
  }
  flushAi();
  return out;
}

/** What the person typed, in Antigravity's transcript: without the notes it adds around it. */
const typed = (s: string) => (/<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/.exec(s)?.[1] ?? s.replace(/<([A-Z_]+)>[\s\S]*?<\/\1>/g, "")).trim();

/** The same for an Antigravity transcript (transcript_full.jsonl: one step per line). */
export function antigravityEntries(lines: string[], root: string): ChatEntry[] {
  const out: ChatEntry[] = [];
  let text: string[] = [];
  let files: string[] = [];
  let hidden = false;
  const flush = () => {
    let t = text.join("\n\n").trim();
    if (files.length) t += `${t ? "\n\n" : ""}[edited: ${[...new Set(files)].join(", ")}]`;
    if (t) out.push({ role: "ai", text: t });
    text = [];
    files = [];
  };
  for (const line of lines) {
    let d: any;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (d?.type === "USER_INPUT" && d.source === "USER_EXPLICIT" && typeof d.content === "string") {
      flush();
      const t = typed(d.content);
      hidden = isPrivate(t);
      if (t && !hidden) out.push({ role: "user", text: t });
    } else if (d?.type === "PLANNER_RESPONSE" && !hidden) {
      if (typeof d.content === "string" && d.content.trim()) text.push(d.content.trim());
      for (const c of Array.isArray(d.tool_calls) ? d.tool_calls : []) {
        if (!/^(write|edit|replace|multi_replace|create)_/.test(String(c?.name ?? ""))) continue;
        const p = Object.entries(c.args ?? {}).find(([k, v]) => typeof v === "string" && /^(target_?file|(absolute_?)?(file_?)?path|file)$/i.test(k))?.[1] as string | undefined;
        if (!p) continue;
        const rel = isAbsolute(p) ? relative(root, p) : p;
        files.push(!rel || rel.startsWith("..") ? p : rel.split("\\").join("/"));
      }
    }
  }
  flush();
  return out;
}

// ---- incremental reading, remembered per transcript file ------------------------------------

interface ChatState {
  [transcriptPath: string]: number; // complete lines already shared
}

const statePath = (root: string) => join(root, ".collab", "chat-state.json");

async function loadState(root: string): Promise<ChatState> {
  try {
    return JSON.parse(await readFile(statePath(root), "utf8"));
  } catch {
    return {};
  }
}

/**
 * Return the entries added to a transcript since the last call, and remember the position.
 * Only complete lines are consumed, so a line still being written is picked up next time.
 */
export async function takeNewEntries(root: string, transcriptPath: string, send?: (entries: ChatEntry[]) => Promise<unknown>, read = transcriptToEntries): Promise<ChatEntry[]> {
  if (!existsSync(transcriptPath)) return [];
  const state = await loadState(root);
  const raw = await readFile(transcriptPath, "utf8");
  const all = raw.split("\n");
  const complete = all.slice(0, -1); // the last piece is "" (file ends with a newline) or a line still being written
  const from = state[transcriptPath] ?? 0;
  if (complete.length <= from) return [];
  const entries = read(complete.slice(from), root);
  // marked as shared only once they are: if the room doesn't answer, they go next time
  if (send && entries.length) await send(entries);
  state[transcriptPath] = complete.length;
  await mkdir(join(root, ".collab"), { recursive: true });
  await writeFile(statePath(root), JSON.stringify(state, null, 1));
  return entries;
}

/** Where Claude Code keeps the transcripts of sessions started in `root`. */
export function claudeProjectDir(root: string): string {
  const base = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
  return join(base, "projects", root.replace(/[^a-zA-Z0-9]/g, "-"));
}

/** Earlier Claude Code sessions of this folder, oldest first. */
export async function listSessions(root: string): Promise<{ path: string; mtime: Date }[]> {
  const dir = claudeProjectDir(root);
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith(".jsonl"));
  } catch {
    return [];
  }
  const files = await Promise.all(names.map(async (n) => ({ path: join(dir, n), mtime: (await stat(join(dir, n))).mtime })));
  return files.sort((a, b) => a.mtime.getTime() - b.mtime.getTime());
}
