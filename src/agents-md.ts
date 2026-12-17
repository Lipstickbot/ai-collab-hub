// AGENTS.md is the file most AI coding tools read by themselves before working in a folder (Codex, Cursor, GitHub
// Copilot, Windsurf, Gemini, Aider...). A line there sends any of them to the room's project memory, also when it has
// no collab plugin: a friend opening the shared folder with any AI starts from what the team decided.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MEMORY_PATH } from "./memory.js";

const MARK = "<!-- ai-collab-hub -->";

export const AGENTS_SECTION = `${MARK}
## Shared project (ai-collab-hub)

This folder is shared live with teammates, each working with their own AI. Before you start, read
${MEMORY_PATH}: the project's goal, decisions, current state and next steps. Write important decisions and progress
there, briefly. A file named \`<file>.conflict-<name>-<time>\` is a teammate's version of that file: merge the two
into one, then delete the copy.
`;

/** Add the section to the folder's AGENTS.md (made if missing); leaves a file that already points to the memory alone. */
export function pointAgentsToMemory(root: string): boolean {
  const file = join(root, "AGENTS.md");
  try {
    const cur = existsSync(file) ? readFileSync(file, "utf8") : null;
    if (cur !== null && (cur.includes(MARK) || cur.includes(MEMORY_PATH))) return false;
    writeFileSync(file, cur === null ? `# Agent notes\n\n${AGENTS_SECTION}` : `${cur.replace(/\s*$/, "")}\n\n${AGENTS_SECTION}`);
    return true;
  } catch {
    return false; // read-only folder and the like: nothing depends on it
  }
}
