// Edits that couldn't be merged automatically (two people changed the same lines): the room's version is in the
// file and the other version in "<file>.conflict-<who>-<time>" next to it. The AI of the person whose edit came
// second merges the two into one version (the best of both) and deletes the copy; sync shares the result.
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { isBinary } from "./api.js";

export interface Conflict { path: string; copy: string; who: string; at: string }

const SKIP = new Set([".git", ".collab", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".next"]);

/** Conflict copies in a project folder (not deeper than 8 levels, at most 50). */
export async function findConflicts(root: string): Promise<Conflict[]> {
  const out: Conflict[] = [];
  const walk = async (dir: string, depth: number) => {
    if (depth > 8 || out.length >= 50) return;
    let entries;
    try {
      entries = await readdir(join(root, dir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) await walk(rel, depth + 1);
        continue;
      }
      const m = /^(.*)\.conflict-(.+)-(\d{8}T\d{6,7})$/u.exec(rel);
      if (m && e.isFile()) out.push({ path: m[1], copy: rel, who: m[2].replace(/_/g, " "), at: m[3] });
    }
  };
  await walk("", 0);
  return out;
}

/** A line for the AI's context when edits are waiting to be merged. */
export async function conflictReminder(root: string): Promise<string> {
  const list = await findConflicts(root);
  if (!list.length) return "";
  return (
    `\n[collab] ${list.length === 1 ? "An edit" : `${list.length} edits`} couldn't be merged automatically: ` +
    list.map((c) => `${c.path} (other version: ${c.copy})`).join(", ") +
    `. Before other work, call collab_conflicts and merge them into one version that keeps the best of both.\n`
  );
}

const cut = (s: string, n = 24_000) => (s.length > n ? s.slice(0, n) + `\n… (${s.length - n} more characters: read the file itself)` : s);

/** The conflicts with both versions, and what to do with them. */
export async function conflictReport(root: string): Promise<string> {
  const list = await findConflicts(root);
  if (!list.length) return "No unmerged edits: everything in this folder is merged.";
  const parts: string[] = [
    `${list.length} file${list.length === 1 ? "" : "s"} with two versions that couldn't be merged automatically (two people changed the same lines).`,
    `For each one: write ONE version into the file that does what both people wanted. Keep every change that doesn't ` +
      `contradict the other; where they did the same thing two ways, keep the better one (or combine the best parts of ` +
      `both). Don't add anything new. Then delete the copy. Sync shares the result with the room. Finally tell the user in ` +
      `a line or two what you kept from each version.`,
  ];
  for (const c of list) {
    const roomBytes = await readFile(join(root, c.path)).catch(() => null);
    const otherBytes = await readFile(join(root, c.copy)).catch(() => Buffer.alloc(0));
    const size = otherBytes.length;
    if ((roomBytes && isBinary(roomBytes)) || isBinary(otherBytes)) {
      // a picture, font, PDF...: can't be combined, one of the two is kept
      parts.push(
        `\n=== ${c.path} (binary file: a picture, font, PDF...) ===`,
        roomBytes === null ? `(the room deleted this file)` : `Version in the room: ${c.path}, ${roomBytes.length} bytes.`,
        `Version saved aside: ${c.copy} (${c.who}'s), ${size} bytes.`,
        `Binary files can't be merged. Ask the user which one to keep (they can open both). To keep the room's, delete ` +
          `the copy; to keep ${c.who}'s, move the copy over ${c.path}.`,
      );
      continue;
    }
    const room = roomBytes === null ? null : roomBytes.toString("utf8");
    const other = otherBytes.toString("utf8");
    parts.push(
      `\n=== ${c.path} ===`,
      room === null ? `(the room deleted this file)` : `Version in the room (now in ${c.path}):\n${cut(room)}`,
      `Version saved aside as ${c.copy} (${c.who}'s, ${size} bytes):\n${cut(other)}`,
    );
  }
  return parts.join("\n");
}
