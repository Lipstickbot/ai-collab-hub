import { test } from "node:test";
import assert from "node:assert/strict";
import { unifiedDiff, diffStats } from "../src/diff.js";
import { Ignore } from "../src/ignore.js";
import { normalizePath } from "../src/api.js";
import { redactSecrets } from "../src/redact.js";
import { transcriptToEntries, takeNewEntries } from "../src/transcript.js";
import { mkdtemp, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MEMORY_TEMPLATE, applyMemoryUpdate, memoryIsEmpty } from "../src/memory.js";

test("unifiedDiff shows changed lines with context", () => {
  const a = "one\ntwo\nthree\nfour\n";
  const b = "one\nTWO\nthree\nfour\nfive\n";
  const d = unifiedDiff(a, b, "f.txt");
  assert.match(d, /^--- a\/f.txt\n\+\+\+ b\/f.txt\n@@ /);
  assert.match(d, /-two\n\+TWO/);
  assert.match(d, /\+five/);
  assert.equal(unifiedDiff(a, a), "");
  assert.deepEqual(diffStats(a, b), { added: 2, removed: 1 });
  assert.deepEqual(diffStats("", "x\ny"), { added: 2, removed: 0 });
});

test("Ignore follows gitignore rules and always protects secrets", () => {
  const ig = new Ignore(["build/", "*.log", "/root-only.txt", "docs/**/draft.md", "!keep.log", "!.env"]);
  assert.ok(ig.ignores("node_modules/x/index.js"));
  assert.ok(ig.ignores(".git/HEAD"));
  assert.ok(ig.ignores("build/out.js"));
  assert.ok(ig.ignores("a/build/out.js"));
  assert.ok(!ig.ignores("build.ts"));
  assert.ok(ig.ignores("logs/today.log"));
  assert.ok(!ig.ignores("keep.log"));
  assert.ok(ig.ignores("root-only.txt"));
  assert.ok(!ig.ignores("sub/root-only.txt"));
  assert.ok(ig.ignores("docs/a/b/draft.md"));
  assert.ok(ig.ignores("docs/draft.md"));
  assert.ok(ig.ignores("src/app.ts.conflict-bob-20260101T1200"));
  assert.ok(!ig.ignores("src/app.ts"));
});

test("Ignore.forFolder re-applies default ignores after project files", () => {
  // simulate: project .gitignore tries to un-ignore .env
  const ig = new Ignore(["!.env"]);
  ig.add([".env"]);
  assert.ok(ig.ignores(".env"));
});

test("normalizePath rejects escapes", () => {
  assert.equal(normalizePath("./src//a.ts"), "src/a.ts");
  assert.equal(normalizePath("\\src\\a.ts"), "src/a.ts");
  assert.throws(() => normalizePath("../etc/passwd"));
  assert.throws(() => normalizePath("a/../../b"));
  assert.throws(() => normalizePath("/"));
});

test("project memory: append, replace, new sections, empty detection", () => {
  const now = new Date("2026-12-09T10:00:00Z");
  assert.ok(memoryIsEmpty(MEMORY_TEMPLATE));
  let m = applyMemoryUpdate(null, { section: "Decisions", mode: "append", text: "Use SQLite\nbecause it's built in" }, "alice", now);
  assert.ok(!memoryIsEmpty(m));
  assert.match(m, /## Decisions\n\n- Use SQLite\n  because it's built in — alice, 2026-12-09\n/);
  m = applyMemoryUpdate(m, { section: "decisions", mode: "append", text: "- Keep it small" }, "bob", now);
  assert.match(m, /— alice, 2026-12-09\n- Keep it small — bob, 2026-12-09\n/);
  m = applyMemoryUpdate(m, { section: "## Current state", mode: "replace", text: "Sync works." }, "bob", now);
  assert.match(m, /## Current state\n\nSync works\.\n\n_Last updated by bob, 2026-12-09_\n/);
  m = applyMemoryUpdate(m, { section: "Current state", mode: "append", text: "Tests pass." }, "alice", now);
  assert.match(m, /## Current state\n\nSync works\.\n- Tests pass\. — alice/);
  m = applyMemoryUpdate(m, { section: "Glossary", mode: "append", text: "room: a shared project" }, "alice", now);
  assert.match(m, /## Glossary\n\n- room: a shared project — alice, 2026-12-09\n$/);
  // user content in italics is never treated as a placeholder
  m = applyMemoryUpdate(m, { section: "Open questions", mode: "replace", text: "_Is this fast enough?_" }, "bob", now);
  m = applyMemoryUpdate(m, { section: "Open questions", mode: "append", text: "Windows?" }, "bob", now);
  assert.match(m, /_Is this fast enough\?_/);
  assert.throws(() => applyMemoryUpdate(m, { section: " ", mode: "append", text: "x" }, "bob", now));
});

test("redactSecrets masks common secrets but keeps normal text", () => {
  const t = [
    "key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123",
    "gh token ghp_abcdefghijklmnopqrstuvwxyz0123456789",
    "AWS AKIAABCDEFGHIJKLMNOP",
    'DB_PASSWORD="hunter2hunter2"',
    "api_key: 1234567890abcdef",
    "invite https://hub.example.com/join/Ab3dE#ywQyQOa0YBV6c3l43PtDuWDYjjm1kF66",
    "mcp https://hub.example.com/mcp/Ab3dE/ywQyQOa0YBV6c3l43PtDuWDYjjm1kF66?name=x",
    "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----",
    "the password field must be at least 8 chars", // ordinary prose stays
  ].join("\n");
  const r = redactSecrets(t);
  for (const secret of ["sk-ant-api03", "ghp_abc", "AKIAABCD", "hunter2", "1234567890abcdef", "ywQyQOa0", "MIIEow"]) {
    assert.ok(!r.includes(secret), `leaked ${secret}: ${r}`);
  }
  assert.match(r, /join\/Ab3dE#\[REDACTED\]/);
  assert.match(r, /the password field must be at least 8 chars/);
});

const line = (o: any) => JSON.stringify(o);
const sampleTranscript = [
  line({ type: "queue-operation", operation: "enqueue" }),
  line({ type: "user", origin: { kind: "human" }, message: { role: "user", content: "Build a todo app" } }),
  line({ type: "assistant", message: { content: [{ type: "thinking", thinking: "hmm, secret plan" }] } }),
  line({ type: "assistant", message: { content: [{ type: "text", text: "Creating the files." }] } }),
  line({ type: "assistant", message: { content: [{ type: "tool_use", name: "Write", input: { file_path: "/proj/src/app.ts", content: "x" } }] } }),
  line({ type: "user", message: { content: [{ type: "tool_result", content: "File written" }] } }),
  line({ type: "assistant", isSidechain: true, message: { content: [{ type: "text", text: "subagent noise" }] } }),
  line({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: "/proj/src/app.ts" } }, { type: "tool_use", name: "Bash", input: { command: "npm test" } }] } }),
  line({ type: "assistant", message: { content: [{ type: "text", text: "Done: the app has add/remove." }] } }),
  line({ type: "user", message: { content: "<command-name>/clear</command-name>" } }),
  line({ type: "user", origin: { kind: "human" }, message: { content: [{ type: "text", text: "Add dark mode" }] } }),
];

test("transcriptToEntries keeps the human prompts and AI answers, drops tool noise and thinking", () => {
  const entries = transcriptToEntries(sampleTranscript, "/proj");
  assert.deepEqual(entries, [
    { role: "user", text: "Build a todo app" },
    { role: "ai", text: "Creating the files.\n\nDone: the app has add/remove.\n\n[edited: src/app.ts]" },
    { role: "user", text: "Add dark mode" },
  ]);
});

test("takeNewEntries reads a growing transcript incrementally and waits for complete lines", async () => {
  const dir = await mkdtemp(join(tmpdir(), "collab-tr-"));
  const f = join(dir, "s.jsonl");
  await writeFile(f, sampleTranscript.slice(0, 4).join("\n") + "\n" + sampleTranscript[4].slice(0, 20)); // last line incomplete
  assert.deepEqual((await takeNewEntries(dir, f)).map((e) => e.role), ["user", "ai"]);
  await appendFile(f, sampleTranscript[4].slice(20) + "\n" + sampleTranscript.slice(5).join("\n") + "\n");
  const next = await takeNewEntries(dir, f);
  assert.deepEqual(next, [
    { role: "ai", text: "Done: the app has add/remove.\n\n[edited: /proj/src/app.ts]" },
    { role: "user", text: "Add dark mode" },
  ]);
  assert.deepEqual(await takeNewEntries(dir, f), []);
});
