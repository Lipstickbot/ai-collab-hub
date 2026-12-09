// Shared project memory: one markdown file in the room, split into "## " sections.
// It carries context between people, between AIs and between chat sessions: what the project is,
// what was decided and why, where things stand, and what comes next.
//
// Updates are made per section on the hub (append a bullet / replace a section), so two AIs updating
// different parts at the same moment never overwrite each other. People can also edit the file directly.

export const MEMORY_PATH = "PROJECT_MEMORY.md";
export const MAX_MEMORY_BYTES = 32 * 1024;

export const MEMORY_SECTIONS: { title: string; hint: string }[] = [
  { title: "Overview", hint: "What the project is, who it's for, the stack, how to run it." },
  { title: "Decisions", hint: "Important decisions and the reasons behind them." },
  { title: "Current state", hint: "What works, what's in progress and who is on it." },
  { title: "Next steps", hint: "What should happen next, in order." },
  { title: "Conventions", hint: "Code style, structure, naming, rules everyone should follow." },
  { title: "Open questions", hint: "Unresolved questions and known problems." },
];

const HEADER =
  "# Project memory\n\n" +
  "> Shared memory for everyone's AI in this room. Read it before you start; update it when something\n" +
  "> important is decided or finished. Keep it short and current: replace outdated text instead of piling up.\n";

export const MEMORY_TEMPLATE =
  HEADER + MEMORY_SECTIONS.map((s) => `\n## ${s.title}\n\n_${s.hint}_\n`).join("");

export interface MemoryUpdate {
  section: string;
  mode: "append" | "replace";
  text: string;
}

interface Doc {
  preamble: string;
  sections: { title: string; body: string }[];
}

const HINT_LINES = new Set(MEMORY_SECTIONS.map((s) => `_${s.hint}_`));
const isPlaceholder = (line: string) => HINT_LINES.has(line.trim()) || /^_Last updated by .*_$/.test(line.trim());

function parse(md: string): Doc {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const doc: Doc = { preamble: "", sections: [] };
  const pre: string[] = [];
  let cur: { title: string; lines: string[] } | null = null;
  const flush = () => cur && doc.sections.push({ title: cur.title, body: cur.lines.join("\n").trim() });
  for (const line of lines) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) {
      flush();
      cur = { title: m[1], lines: [] };
    } else if (cur) cur.lines.push(line);
    else pre.push(line);
  }
  flush();
  doc.preamble = pre.join("\n").trimEnd();
  return doc;
}

function render(doc: Doc): string {
  return doc.preamble + "\n" + doc.sections.map((s) => `\n## ${s.title}\n\n${s.body ? s.body + "\n" : ""}`).join("");
}

/** True when nobody has written anything yet (only headings and hint lines). */
export function memoryIsEmpty(md: string): boolean {
  return parse(md).sections.every((s) => s.body.split("\n").every((l) => !l.trim() || isPlaceholder(l)));
}

export function applyMemoryUpdate(md: string | null, u: MemoryUpdate, author: string, now = new Date()): string {
  const doc = parse(md ?? MEMORY_TEMPLATE);
  const title = u.section.replace(/^#+\s*/, "").trim();
  if (!title) throw new Error("section name is required");
  const text = u.text.trim();
  if (!text && u.mode === "append") throw new Error("nothing to add");
  const date = now.toISOString().slice(0, 10);

  let sec = doc.sections.find((s) => s.title.toLowerCase() === title.toLowerCase());
  if (!sec) {
    sec = { title, body: "" };
    doc.sections.push(sec);
  }
  if (u.mode === "replace") {
    sec.body = text ? `${text}\n\n_Last updated by ${author}, ${date}_` : "";
  } else {
    const kept = sec.body.split("\n").filter((l) => !isPlaceholder(l)).join("\n").trim();
    const [first, ...rest] = text.split("\n");
    const bullet = `- ${first.replace(/^[-*]\s+/, "")}${rest.map((l) => `\n  ${l}`).join("")} — ${author}, ${date}`;
    sec.body = kept ? `${kept}\n${bullet}` : bullet;
  }
  return render(doc);
}
