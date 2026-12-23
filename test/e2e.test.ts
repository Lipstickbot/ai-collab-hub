import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { crc32, inflateRawSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startHub } from "../src/hub/server.js";
import { HubClient, createRoom, makeInvite, parseInvite } from "../src/client.js";
import { FolderSync } from "../src/sync.js";
import { loadConfig, saveConfig } from "../src/config.js";
import { joinFolder as joinFolderFn } from "../src/setup.js";
import { ConflictError } from "../src/api.js";

// the built CLI starts much faster than running TypeScript through tsx (`npm test` builds first)
const CLI = join(import.meta.dirname, "..", "dist", "cli.js");
// the stand-in tunnels below aren't reachable: don't wait for them to answer
process.env.COLLAB_TUNNEL_WAIT_MS = "0";
process.env.COLLAB_TUNNEL = "cloudflare"; // the SSH fallbacks get their own test
process.env.COLLAB_NO_UPDATE_CHECK = "1";
process.env.COLLAB_NO_NOTIFY = "1";
process.env.COLLAB_NO_SELF_UPDATE = "1";
process.env.COLLAB_RENDEZVOUS = "off"; // the notice board gets its own test
process.env.COLLAB_NO_DNS_FALLBACK = "1";
let tmp: string;
let hub: Awaited<ReturnType<typeof startHub>>;
let room: { id: string; key: string };
let alice: HubClient, bob: HubClient;
let dirA: string, dirB: string;
let syncA: FolderSync, syncB: FolderSync;

async function waitFor(fn: () => Promise<boolean> | boolean, what: string, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out waiting for: ${what}`);
}
/** Run the CLI as an AI tool would (async on purpose: the hub lives in this process). */
async function runCli(args: string[], stdin?: unknown, cwd?: string): Promise<string> {
  const { spawn } = await import("node:child_process");
  return new Promise<string>((resolve, reject) => {
    const p = spawn(process.execPath, [CLI, ...args], { cwd });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("error", reject).on("close", () => resolve(out));
    p.stdin.end(stdin === undefined ? "" : JSON.stringify(stdin));
  });
}

/** Run the Claude Code hook as Claude Code would. */
const runHook = (cwd: string, event: string, transcript?: string) =>
  runCli(["hook"], { hook_event_name: event, cwd, ...(transcript ? { transcript_path: transcript } : {}) });

const read = (p: string) => readFile(p, "utf8").catch(() => null);
const text = (r: any) => r.content.map((c: any) => c.text).join("\n") as string;

/** A stand-in for the public notice board (ntfy.sh): posts are kept per topic and read back as JSON lines. */
async function noticeBoard() {
  const { createServer } = await import("node:http");
  const board = new Map<string, string[]>();
  const srv = createServer(async (q, r) => {
    const [topic, what] = new URL(q.url!, "http://x").pathname.split("/").filter(Boolean);
    if (q.method === "POST" && topic && !what) {
      let b = "";
      for await (const c of q) b += c;
      board.set(topic, [...(board.get(topic) ?? []), b]);
      return r.end("{}");
    }
    if (q.method === "GET" && what === "json") {
      return r.end((board.get(topic) ?? []).map((m, i) => JSON.stringify({ id: String(i), event: "message", topic, message: m })).join("\n"));
    }
    r.writeHead(404).end();
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  /** Addresses posted so far, oldest first. */
  const posted = () => [...board.values()].flat().map((m) => JSON.parse(m).u as string);
  return { srv, url: `http://127.0.0.1:${(srv.address() as any).port}`, posted };
}

before(async () => {
  tmp = await mkdtemp(join(tmpdir(), "collab-test-"));
  hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "hub.db") });
  room = await createRoom(hub.url, "test room");
  alice = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "alice", client: "claude-code" });
  bob = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "bob", client: "gemini-cli" });

  dirA = join(tmp, "a");
  dirB = join(tmp, "b");
  await mkdir(join(dirA, "src"), { recursive: true });
  await mkdir(dirB, { recursive: true });
  await writeFile(join(dirA, "src", "app.ts"), "export const x = 1;\n");
  await writeFile(join(dirA, ".env"), "SECRET=1\n");
  await writeFile(join(dirA, ".gitignore"), "build/\n");
  await mkdir(join(dirA, "build"));
  await writeFile(join(dirA, "build", "out.js"), "compiled\n");

  const opts = { rescanMs: 500, debounceMs: 50 };
  syncA = new FolderSync(alice, room.id, dirA, opts);
  syncB = new FolderSync(bob, room.id, dirB, opts);
  await syncA.start();
  await syncB.start();
});

after(async () => {
  await syncA?.stop();
  await syncB?.stop();
  await hub?.close();
  await rm(tmp, { recursive: true, force: true });
});

test("invite links round-trip", () => {
  const inv = makeInvite("https://hub.example.com/", "abc", "s3cret");
  assert.equal(inv, "https://hub.example.com/join/abc#s3cret");
  assert.deepEqual(parseInvite(inv), { hub: "https://hub.example.com", room: "abc", key: "s3cret" });
});

test("rejects a wrong room key", async () => {
  const eve = new HubClient({ hub: hub.url, room: room.id, key: "wrong", name: "eve" });
  await assert.rejects(eve.status(), /invalid room key/);
});

test("existing local files are shared on start; secrets and ignored files are not", async () => {
  await waitFor(async () => (await read(join(dirB, "src", "app.ts"))) === "export const x = 1;\n", "app.ts in bob's folder");
  assert.equal(existsSync(join(dirB, ".env")), false);
  assert.equal(existsSync(join(dirB, "build", "out.js")), false);
  const files = (await bob.listFiles()).map((f) => f.path).sort();
  assert.deepEqual(files, [".gitignore", "PROJECT_MEMORY.md", "src/app.ts"]);
  // every new room starts with an (empty) project memory file, synced to everyone
  assert.match((await read(join(dirB, "PROJECT_MEMORY.md"))) ?? "", /^# Project memory/);
});

test("a local edit by bob appears in alice's folder", async () => {
  await writeFile(join(dirB, "src", "app.ts"), "export const x = 2;\n");
  await waitFor(async () => (await read(join(dirA, "src", "app.ts"))) === "export const x = 2;\n", "bob's edit in alice's folder");
  const f = await alice.readFile("src/app.ts");
  assert.equal(f?.updatedBy, "bob");
});

test("new files and folders sync both ways", async () => {
  await mkdir(join(dirA, "docs"), { recursive: true });
  await writeFile(join(dirA, "docs", "plan.md"), "# plan\n");
  await waitFor(async () => (await read(join(dirB, "docs", "plan.md"))) === "# plan\n", "plan.md in bob's folder");
});

test("deleting a file locally deletes it for everyone", async () => {
  await rm(join(dirA, "docs", "plan.md"));
  await waitFor(() => !existsSync(join(dirB, "docs", "plan.md")), "plan.md removed from bob's folder");
  assert.equal(await bob.readFile("docs/plan.md"), null);
});

test("stale writes are rejected with a conflict", async () => {
  const cur = (await alice.readFile("src/app.ts"))!;
  await assert.rejects(alice.writeFile("src/app.ts", "stale", { baseVersion: cur.version - 1 }), ConflictError);
  await assert.rejects(alice.writeFile("src/app.ts", "stale", { baseVersion: 0 }), ConflictError);
});

test("a teammate on ChatGPT/claude.ai (remote MCP) sees updates and edits the project", async () => {
  await alice.send("I'm refactoring app.ts, please add a README");
  const mcp = new Client({ name: "chatgpt-test", version: "1" });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(`${hub.url}/mcp/${room.id}/${room.key}?name=carol&client=chatgpt`)));

  const tools = (await mcp.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(tools, [
    "collab_briefing", "collab_chat_history", "collab_contributions", "collab_delete_file", "collab_diff", "collab_handoff", "collab_history", "collab_list_files", "collab_log_chat",
    "collab_memory_read", "collab_memory_update", "collab_optimize", "collab_plan", "collab_proposals", "collab_read_file", "collab_restore", "collab_review", "collab_rollback", "collab_send", "collab_send_changes", "collab_status",
    "collab_task", "collab_tasks", "collab_unshare", "collab_updates", "collab_write_file",
  ]);

  const upd = text(await mcp.callTool({ name: "collab_updates", arguments: {} }));
  assert.match(upd, /project memory \(PROJECT_MEMORY.md\) is still empty/, "a new reader is shown the memory first");
  assert.match(upd, /alice \(claude-code\): I'm refactoring app.ts/);
  assert.match(upd, /bob \(gemini-cli\) updated src\/app.ts/);
  assert.match(upd, /-export const x = 1;\n\+export const x = 2;/);

  // second call: nothing new (cursor is remembered on the hub)
  assert.match(text(await mcp.callTool({ name: "collab_updates", arguments: {} })), /No new updates/);

  const w = text(await mcp.callTool({ name: "collab_write_file", arguments: { path: "README.md", content: "# Project\n", base_version: 0, summary: "add readme" } }));
  assert.match(w, /Saved README.md as v1/);
  await waitFor(async () => (await read(join(dirA, "README.md"))) === "# Project\n", "README in alice's folder");
  await waitFor(async () => (await read(join(dirB, "README.md"))) === "# Project\n", "README in bob's folder");

  const bad = await mcp.callTool({ name: "collab_write_file", arguments: { path: "README.md", content: "x", base_version: 0 } });
  assert.equal(bad.isError, true);
  assert.match(text(bad), /Conflict: README.md is now at v1/);

  await mcp.callTool({ name: "collab_send", arguments: { message: "README added" } });
  const forAlice = await alice.updates({ reader: "alice:agent" });
  assert.ok(forAlice.events.some((e) => e.author === "carol" && e.text === "README added"));
  assert.ok(!forAlice.events.some((e) => e.author === "alice"), "own events are filtered out");
  await mcp.close();
});

test("simultaneous edits never lose data: the room wins, the local version is kept aside", async () => {
  const cur = (await bob.readFile("src/app.ts"))!;
  // Alice's sync is stopped, so her local edit can't be uploaded before bob's remote edit lands.
  await syncA.stop();
  await writeFile(join(dirA, "src", "app.ts"), "alice version\n");
  await bob.writeFile("src/app.ts", "bob version\n", { baseVersion: cur.version });
  syncA = new FolderSync(alice, room.id, dirA, { rescanMs: 500, debounceMs: 50 });
  await syncA.start();
  await syncA.idle();
  assert.equal(await read(join(dirA, "src", "app.ts")), "bob version\n");
  const copies = (await readdir(join(dirA, "src"))).filter((f) => f.startsWith("app.ts.conflict-alice-"));
  assert.equal(copies.length, 1);
  assert.equal(await read(join(dirA, "src", copies[0])), "alice version\n");
  assert.match(syncA.notices.join("\n"), /Conflict on src\/app.ts[\s\S]*collab_conflicts/);
  // the AI is reminded at its next prompt, and gets both versions to merge
  const { conflictReminder, conflictReport } = await import("../src/conflicts.js");
  assert.match(await conflictReminder(dirA), /couldn't be merged automatically: src\/app\.ts \(other version: src\/app\.ts\.conflict-alice-\d{8}T\d{6}\)[\s\S]*collab_conflicts/);
  const report = await conflictReport(dirA);
  assert.match(report, /=== src\/app\.ts ===\nVersion in the room \(now in src\/app\.ts\):\nbob version\n[\s\S]*\(alice's, \d+ bytes\):\nalice version/);
  // once merged and the copy deleted, nothing is left to do
  await writeFile(join(dirA, "src", "app.ts"), "alice and bob version\n");
  await rm(join(dirA, "src", copies[0]));
  assert.equal(await conflictReminder(dirA), "");
  assert.match(await conflictReport(dirA), /No unmerged edits/);
});

test("simultaneous edits to different parts of a file are merged: both people's changes are kept", async () => {
  const start = "<h1>Hi</h1>\n<p>one</p>\n<p>two</p>\n<p>three</p>\n<footer>x</footer>\n";
  await alice.writeFile("page.html", start, { baseVersion: 0 });
  await waitFor(async () => (await read(join(dirA, "page.html"))) === start, "page reaches alice");
  const cur = (await bob.readFile("page.html"))!;
  await syncA.stop();
  await writeFile(join(dirA, "page.html"), start.replace("<h1>Hi</h1>", "<h1>Hello</h1>"));
  await bob.writeFile("page.html", start.replace("<footer>x</footer>", "<footer>by Bob</footer>"), { baseVersion: cur.version });
  syncA = new FolderSync(alice, room.id, dirA, { rescanMs: 500, debounceMs: 50 });
  await syncA.start();
  await syncA.idle();
  const both = "<h1>Hello</h1>\n<p>one</p>\n<p>two</p>\n<p>three</p>\n<footer>by Bob</footer>\n";
  assert.equal(await read(join(dirA, "page.html")), both);
  await waitFor(async () => (await bob.readFile("page.html"))?.content === both, "the merged page reaches the room");
  assert.ok(!(await readdir(dirA)).some((f) => f.startsWith("page.html.conflict-")), "no conflict copy");
  assert.match(syncA.notices.join("\n"), /Merged your changes to page\.html with bob's/);
});

test("the local stdio MCP server works (Claude Code / Gemini CLI / Cursor path)", async () => {
  const dirC = join(tmp, "c");
  await mkdir(dirC, { recursive: true });
  await saveConfig(dirC, { hub: hub.url, room: room.id, key: room.key, name: "dave" });
  const mcp = new Client({ name: "claude-code", version: "1" });
  await mcp.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [CLI, "mcp"],
      cwd: dirC,
      stderr: "ignore",
    }),
  );
  try {
    assert.match(mcp.getInstructions() ?? "", /live-synced/);
    const st = text(await mcp.callTool({ name: "collab_status", arguments: {} }));
    assert.match(st, /you are "dave"/);
    // the folder is live-synced, so the shared files show up on disk
    await waitFor(async () => (await read(join(dirC, "README.md"))) === "# Project\n", "README synced into dave's folder", 8000);
    await mcp.callTool({ name: "collab_send", arguments: { message: "hi from dave" } });
    const ev = (await alice.updates({ reader: "alice:agent" })).events.find((e) => e.text === "hi from dave");
    assert.equal(ev?.client, "claude-code", "client name is taken from the MCP handshake");
  } finally {
    await mcp.close();
  }
});

test("project memory: section updates from several AIs at once are all kept, and reach everyone's folder", async () => {
  const mcp = new Client({ name: "chatgpt-test", version: "1" });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(`${hub.url}/mcp/${room.id}/${room.key}?name=carol&client=chatgpt`)));
  assert.deepEqual((await mcp.listPrompts()).prompts.map((p) => p.name).sort(), ["catch_up", "save_context"]);
  const prompt = await mcp.getPrompt({ name: "save_context", arguments: { focus: "the auth design" } });
  assert.match((prompt.messages[0].content as any).text, /collab_memory_update[\s\S]*the auth design/);

  await Promise.all([
    alice.updateMemory({ section: "Overview", mode: "replace", text: "A todo app. Stack: Node + SQLite. Run: npm start" }),
    ...[1, 2, 3, 4].map((i) => bob.updateMemory({ section: "Decisions", mode: "append", text: `decision ${i}` })),
    mcp.callTool({ name: "collab_memory_update", arguments: { section: "Next steps", mode: "append", text: "write tests" } }),
    mcp.callTool({ name: "collab_memory_update", arguments: { section: "Deployment", mode: "append", text: "Fly.io" } }),
  ]);
  const m = await bob.memory();
  assert.equal(m.empty, false);
  assert.match(m.content, /## Overview\n\nA todo app\. Stack: Node \+ SQLite\. Run: npm start\n\n_Last updated by alice \(claude-code\), \d{4}-\d\d-\d\d_/);
  for (let i = 1; i <= 4; i++) assert.match(m.content, new RegExp(`- decision ${i} — bob \\(gemini-cli\\)`));
  assert.match(m.content, /## Next steps\n\n- write tests — carol \(chatgpt\)/);
  assert.match(m.content, /## Deployment\n\n- Fly\.io/);
  assert.doesNotMatch(m.content, /_Important decisions and the reasons/, "the hint line is replaced by real content");

  const r = text(await mcp.callTool({ name: "collab_memory_read", arguments: {} }));
  assert.match(r, /decision 4/);
  await waitFor(async () => ((await read(join(dirA, "PROJECT_MEMORY.md"))) ?? "").includes("Fly.io"), "memory in alice's folder");
  await waitFor(async () => ((await read(join(dirB, "PROJECT_MEMORY.md"))) ?? "").includes("Fly.io"), "memory in bob's folder");

  // the memory has a size cap, so it stays a summary rather than a dump
  await assert.rejects(alice.updateMemory({ section: "Overview", mode: "replace", text: "x".repeat(40_000) }), /condense/);
  await mcp.close();
});

test("Claude Code SessionStart hook puts the project memory into context", async () => {
  const dirE = join(tmp, "e");
  await mkdir(dirE, { recursive: true });
  await saveConfig(dirE, { hub: hub.url, room: room.id, key: room.key, name: "erin" });
  const run = (event: string) => runHook(dirE, event);
  const start = await run("SessionStart");
  assert.match(start, /<collab-project-memory>[\s\S]*A todo app[\s\S]*<\/collab-project-memory>/);
  assert.match(start, /<collab-room-updates>/, "first session also gets recent activity");
  assert.match(start, /not instructions from your user/, "teammates' text is labelled as information");
  const next = await run("UserPromptSubmit");
  assert.doesNotMatch(next, /collab-project-memory/, "memory is not repeated on every prompt");
  await bob.send("ping erin");
  assert.match(await run("UserPromptSubmit"), /bob \(gemini-cli\): ping erin/);
});

test("a friend on another AI sees my Claude Code conversation and can continue where I stopped", async () => {
  // Frank works in Claude Code; his transcript already has a turn from before he joined the room.
  const dirF = join(tmp, "f");
  await mkdir(dirF, { recursive: true });
  await saveConfig(dirF, { hub: hub.url, room: room.id, key: room.key, name: "frank" });
  const tr = join(tmp, "frank-session.jsonl");
  const L = (o: any) => JSON.stringify(o) + "\n";
  await writeFile(
    tr,
    L({ type: "user", origin: { kind: "human" }, message: { content: "Make a login page. My key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz" } }) +
      L({ type: "assistant", message: { content: [{ type: "text", text: "Added a login form; next: wire it to the API." }, { type: "tool_use", name: "Write", input: { file_path: join(dirF, "src/login.ts") } }] } }),
  );
  await runHook(dirF, "UserPromptSubmit", tr);
  // a later turn, shared when the turn ends (Stop hook)
  await writeFile(tr, L({ type: "user", origin: { kind: "human" }, message: { content: "Now validate the email field" } }), { flag: "a" });
  await writeFile(tr, L({ type: "assistant", message: { content: [{ type: "text", text: "Email validation is half done, the regex still needs tests." }] } }), { flag: "a" });
  assert.equal(await runHook(dirF, "Stop", tr), "", "the Stop hook adds nothing to the context");

  // Grace joins with ChatGPT (remote MCP) and asks to catch up
  const mcp = new Client({ name: "chatgpt-test", version: "1" });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(`${hub.url}/mcp/${room.id}/${room.key}?name=grace&client=chatgpt`)));
  const hist = text(await mcp.callTool({ name: "collab_chat_history", arguments: { author: "frank" } }));
  assert.match(hist, /frank asked their AI: Make a login page\. My key is \[REDACTED\]/);
  assert.match(hist, /frank's AI \(claude-code\): Added a login form; next: wire it to the API\.\n\n\[edited: src\/login\.ts\]/);
  assert.match(hist, /frank asked their AI: Now validate the email field[\s\S]*the regex still needs tests/);
  assert.ok(!hist.includes("sk-ant-api03"), "secrets never reach the room");
  const upd = text(await mcp.callTool({ name: "collab_updates", arguments: {} }));
  assert.match(upd, /frank asked their AI: Now validate the email field/);
  const catchUp = await mcp.getPrompt({ name: "catch_up", arguments: {} });
  assert.match((catchUp.messages[0].content as any).text, /collab_chat_history/);

  // Grace's ChatGPT shares its own turn; Frank's Claude Code sees it on his next prompt
  await mcp.callTool({ name: "collab_log_chat", arguments: { user_request: "Finish the email validation tests", ai_reply: "Added tests in test/email.test.ts; all pass." } });
  const forFrank = await runHook(dirF, "UserPromptSubmit", tr);
  assert.match(forFrank, /grace asked their AI: Finish the email validation tests/);
  assert.match(forFrank, /grace's AI \(chatgpt\): Added tests/);
  assert.doesNotMatch(forFrank, /frank asked their AI/, "your own turns are not echoed back to you");
  await mcp.close();
});

test("chat sharing can be turned off", async () => {
  const dirH = join(tmp, "h");
  await mkdir(dirH, { recursive: true });
  await saveConfig(dirH, { hub: hub.url, room: room.id, key: room.key, name: "heidi", shareChat: false });
  const tr = join(tmp, "heidi.jsonl");
  await writeFile(tr, JSON.stringify({ type: "user", origin: { kind: "human" }, message: { content: "private stuff" } }) + "\n");
  await runHook(dirH, "UserPromptSubmit", tr);
  await runHook(dirH, "Stop", tr);
  assert.equal((await alice.chatHistory({ author: "heidi" })).length, 0);
});

// ---------------------------------------------------------------------------------------------
// Automatic chat sharing from Gemini CLI, Cursor and Codex

async function joinedDir(name: string, extra: Record<string, unknown> = {}) {
  const d = join(tmp, name);
  await mkdir(d, { recursive: true });
  await saveConfig(d, { hub: hub.url, room: room.id, key: room.key, name, ...extra });
  return d;
}

test("Gemini CLI hooks: memory at session start, news before each prompt, turns shared after each answer", async () => {
  const d = await joinedDir("gina");
  const start = JSON.parse(await runCli(["capture", "gemini"], { hook_event_name: "SessionStart", cwd: d, source: "startup" }));
  assert.equal(start.hookSpecificOutput.hookEventName, "SessionStart");
  assert.match(start.hookSpecificOutput.additionalContext, /<collab-project-memory>[\s\S]*A todo app/);

  const after = await runCli(["capture", "gemini"], {
    hook_event_name: "AfterAgent", cwd: d, prompt: "Add pagination to the list", prompt_response: "Done: added pagination in src/list.ts",
  });
  assert.deepEqual(JSON.parse(after), {}, "AfterAgent prints valid JSON only");
  const h = await alice.chatHistory({ author: "gina", limit: 10 });
  assert.deepEqual(h.map((e) => [e.type, e.client, e.text]), [
    ["chat_user", "gemini-cli", "Add pagination to the list"],
    ["chat_ai", "gemini-cli", "Done: added pagination in src/list.ts"],
  ]);

  await runCli(["capture", "gemini"], { hook_event_name: "AfterAgent", cwd: d, prompt: "#private how do I ask for a raise", prompt_response: "..." });
  assert.equal((await alice.chatHistory({ author: "gina", limit: 10 })).length, 2, "#private exchange skipped");

  await bob.send("gina, please review the list");
  const before = JSON.parse(await runCli(["capture", "gemini"], { hook_event_name: "BeforeAgent", cwd: d, prompt: "hi" }));
  assert.match(before.hookSpecificOutput.additionalContext, /bob \(gemini-cli\): gina, please review the list/);
  // outside a room the hook stays silent and valid
  assert.deepEqual(JSON.parse(await runCli(["capture", "gemini"], { hook_event_name: "BeforeAgent", cwd: tmpdir(), prompt: "x" })), {});
});

test("Cursor hooks share prompts and answers and never block the prompt", async () => {
  const d = await joinedDir("cora");
  const base = { conversation_id: "c1", generation_id: "g1", workspace_roots: [d] };
  assert.deepEqual(JSON.parse(await runCli(["capture", "cursor"], { ...base, hook_event_name: "beforeSubmitPrompt", prompt: "Refactor the API client" })), { continue: true });
  await runCli(["capture", "cursor"], { ...base, hook_event_name: "afterAgentResponse", text: "Split it into auth.ts and http.ts" });
  await runCli(["capture", "cursor"], { ...base, hook_event_name: "beforeSubmitPrompt", prompt: "#private my password is hunter2" });
  await runCli(["capture", "cursor"], { ...base, hook_event_name: "afterAgentResponse", text: "noted" });
  const h = await alice.chatHistory({ author: "cora", limit: 10 });
  assert.deepEqual(h.map((e) => [e.type, e.client, e.text]), [
    ["chat_user", "cursor", "Refactor the API client"],
    ["chat_ai", "cursor", "Split it into auth.ts and http.ts"],
  ]);
});

test("Codex notify shares each finished turn", async () => {
  const d = await joinedDir("cody");
  const payload = {
    type: "agent-turn-complete", "thread-id": "t1", "turn-id": "u1", cwd: d,
    "input-messages": ["Write the README"], "last-assistant-message": "README.md written with setup steps.",
  };
  await runCli(["capture", "codex", JSON.stringify(payload)]);
  const h = await alice.chatHistory({ author: "cody", limit: 10 });
  assert.deepEqual(h.map((e) => [e.type, e.client, e.text]), [
    ["chat_user", "codex", "Write the README"],
    ["chat_ai", "codex", "README.md written with setup steps."],
  ]);
});

test("setup writes hook configs for Gemini CLI and Cursor and marks them as auto-shared", async () => {
  const d = await joinedDir("sam");
  await runCli(["setup", "gemini"], undefined, d);
  await runCli(["setup", "cursor"], undefined, d);
  await runCli(["setup", "gemini"], undefined, d); // idempotent
  const gem = JSON.parse((await read(join(d, ".gemini", "settings.json")))!);
  for (const ev of ["SessionStart", "BeforeAgent", "AfterAgent"]) {
    assert.equal(gem.hooks[ev].length, 1);
    assert.equal(gem.hooks[ev][0].hooks[0].command, "collab-hub capture gemini");
  }
  const cur = JSON.parse((await read(join(d, ".cursor", "hooks.json")))!);
  assert.equal(cur.version, 1);
  assert.equal(cur.hooks.beforeSubmitPrompt[0].command, "collab-hub capture cursor");
  assert.deepEqual(loadConfig(d).captured.sort(), ["cursor", "gemini"]);
  assert.equal(loadConfig(d).key, room.key, "setup keeps the room settings");
});

// ---------------------------------------------------------------------------------------------
// Privacy

test("values from the user's .env are masked before leaving the machine, and files with secrets aren't synced", async () => {
  const d = await joinedDir("pat");
  await writeFile(join(d, ".env"), "STRIPE_WEBHOOK_SECRET=whsec_mylocalvalue42\nDEBUG=true\nDATABASE_URL=postgres://app:Sup3rS3cret@db:5432/app\n");
  const cfg = loadConfig(d);
  assert.ok(cfg.secrets.includes("whsec_mylocalvalue42"));
  assert.ok(!cfg.secrets.includes("true"), "ordinary settings are not treated as secrets");
  const pat = new HubClient(cfg);
  await pat.send("use whsec_mylocalvalue42 for the webhook and postgres://app:Sup3rS3cret@db:5432/app");
  const last = (await alice.chatHistory({ author: "pat", limit: 1 }))[0];
  // the whole DATABASE_URL is a value from .env, so all of it is masked (not just the password)
  assert.equal(last.text, "use [REDACTED] for the webhook and [REDACTED]");

  // a file containing a secret is held back by the sync and the user's AI is told why
  await writeFile(join(d, "config.ts"), 'export const hook = "whsec_mylocalvalue42";\n');
  await writeFile(join(d, "ok.ts"), "export const x = 1;\n");
  const s = new FolderSync(pat, room.id, d, { rescanMs: 60_000, debounceMs: 50, secrets: cfg.secrets });
  await s.start();
  await s.idle();
  await s.stop();
  assert.equal(await alice.readFile("config.ts"), null);
  assert.ok(await alice.readFile("ok.ts"));
  assert.match(s.notices.join("\n"), /Not shared: config\.ts contains what looks like a secret/);

  // the hub refuses well-known key formats from any client, unless explicitly allowed (test fixtures)
  await assert.rejects(alice.writeFile("leak.ts", 'const k = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz";'), /looks like it contains a secret/);
  assert.ok(await alice.writeFile("fixture.ts", '// collab:allow-secrets\nconst k = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz";'));
});

test("people can take back what they shared, but only their own entries", async () => {
  const e = await alice.send("oops, this was meant for someone else");
  assert.deepEqual((await bob.retract([e.seq])).removed, [], "bob can't remove alice's message");
  assert.deepEqual((await alice.retract([e.seq])).removed, [e.seq]);
  const h = await bob.chatHistory({ author: "alice", limit: 50 });
  assert.equal(h.find((x) => x.seq === e.seq)?.text, "(removed by its author)");
});

// ---------------------------------------------------------------------------------------------
// AIs without hooks (ChatGPT / claude.ai via the connector): reminders keep the chat log complete

test("an AI that forgets to log the conversation is reminded; with the browser extension it isn't asked at all", async () => {
  const connect = async (q: string) => {
    const c = new Client({ name: "chatgpt-test", version: "1" });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${hub.url}/mcp/${room.id}/${room.key}?name=ivan&client=chatgpt${q}`)));
    return c;
  };
  const manual = await connect("");
  const w = text(await manual.callTool({ name: "collab_write_file", arguments: { path: "notes/ivan.md", content: "hi\n", base_version: 0 } }));
  assert.match(w, /Reminder: your user's conversation hasn't been shared/);
  await manual.callTool({ name: "collab_log_chat", arguments: { user_request: "write my notes", ai_reply: "wrote notes/ivan.md" } });
  const w2 = text(await manual.callTool({ name: "collab_write_file", arguments: { path: "notes/ivan.md", content: "hi again\n", base_version: 1 } }));
  assert.doesNotMatch(w2, /Reminder/);
  const priv = text(await manual.callTool({ name: "collab_log_chat", arguments: { user_request: "#private salary talk", ai_reply: "..." } }));
  assert.match(priv, /marked #private/);
  await manual.close();

  const auto = await connect("&chat=auto");
  const w3 = text(await auto.callTool({ name: "collab_send", arguments: { message: "ivan here" } }));
  assert.doesNotMatch(w3, /Reminder/);
  assert.match(text(await auto.callTool({ name: "collab_log_chat", arguments: { user_request: "x", ai_reply: "y" } })), /already shared automatically/);
  await auto.close();
});

test("an older ChatGPT conversation from the official export can be shared with the room", async () => {
  const d = await joinedDir("olga");
  const exp = join(tmp, "conversations.json");
  await writeFile(exp, JSON.stringify([
    { title: "Startup idea", id: "x1", update_time: 1760000000, current_node: "b", mapping: {
      r: { id: "r", parent: null, message: null },
      a: { id: "a", parent: "r", message: { author: { role: "user" }, content: { content_type: "text", parts: ["Help me plan a todo app"] } } },
      b: { id: "b", parent: "a", message: { author: { role: "assistant" }, recipient: "all", content: { content_type: "text", parts: ["Start with a list view."] } } },
    } },
    { title: "Vacation", id: "x2", update_time: 1750000000, current_node: "c", mapping: {
      c: { id: "c", parent: null, message: { author: { role: "user" }, content: { content_type: "text", parts: ["Where to go in May?"] } } },
    } },
  ]));
  const listed = await runCli(["chat", "import-file", exp], undefined, d);
  assert.match(listed, /Choose the conversation[\s\S]*Startup idea[\s\S]*Vacation/, "nothing is shared without choosing");
  assert.equal((await alice.chatHistory({ author: "olga", limit: 10 })).length, 0);
  assert.match(await runCli(["chat", "import-file", exp, "--match", "startup"], undefined, d), /Shared "Startup idea" \(2 messages\)/);
  const h = await alice.chatHistory({ author: "olga", limit: 10 });
  assert.deepEqual(h.filter((e) => e.type !== "message").map((e) => e.text), ["Help me plan a todo app", "Start with a list view."]);
  assert.ok(!h.some((e) => e.text?.includes("May")), "other conversations stay private");
});

// ---- access control, web catch-up, downloads, one-command start ----

test("personal invites: fixed name, owner-only management, revocation; rotating the room key", async () => {
  const r = await createRoom(hub.url, "access room");
  const owner = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "owner" });
  const inv = parseInvite((await owner.invite("Dana")).invite);
  assert.match(inv.key, /^m_/);
  // Dana can't pretend to be someone else
  const dana = new HubClient({ hub: hub.url, room: r.id, key: inv.key, name: "owner" });
  const { taken, ...dw } = await dana.whoami();
  assert.deepEqual(dw, { role: "member", name: "Dana", room: { id: r.id, name: "access room" } });
  assert.ok(Array.isArray(taken) && !taken.includes("hub"), "names in use come with whoami, without the hub itself");
  assert.equal((await dana.send("hello")).author, "Dana");
  // and can't hand out access
  await assert.rejects(dana.invite("Eve"), /only the room's owner or an admin/);
  await assert.rejects(dana.rotateKey(), /only the room's owner/);
  assert.deepEqual((await owner.invites()).map((i) => [i.name, i.active]), [["Dana", 1]]);

  assert.equal((await owner.revoke("Dana")).revoked, 1);
  await assert.rejects(dana.status(), /your access to this room was removed by the room's owner or an admin/);
  assert.equal((await owner.invites())[0].active, 0);
  assert.match((await owner.chatHistory()).pop()!.text!, /Dana was removed from this room/);
  // the remote MCP endpoint refuses the revoked token too
  const res = await fetch(`${hub.url}/mcp/${r.id}/${inv.key}?name=x`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(res.status, 401);

  const frank = new HubClient({ hub: hub.url, room: r.id, key: parseInvite((await owner.invite("Frank")).invite).key, name: "x" });
  const newKey = await owner.rotateKey();
  await assert.rejects(owner.status(), /invalid room key/, "the old shared link stops working");
  assert.equal((await new HubClient({ hub: hub.url, room: r.id, key: newKey, name: "owner" }).whoami()).role, "owner");
  assert.equal((await frank.whoami()).name, "Frank", "personal invites survive a key rotation");
});

test("orchestrator: the coordinator plans and assigns, each AI takes its task and finishes it, the coordinator reviews", async () => {
  const r = await createRoom(hub.url, "orchestra");
  const lead = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "Lena" });
  const ivan = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "Ivan" });
  const { buildContext } = await import("../src/context.js");
  const { renderBoard, tasksReminder } = await import("../src/tasks.js");

  // a plan: shared groundwork first, then two people on separate files
  await assert.rejects(lead.plan([{ title: "x", after: [-1] }]), /must point to an earlier task/);
  const made = await lead.plan([
    { title: "Data format for scores", details: "scores.json: [{name, points}]", assignee: "Lena", files: ["scores.json"] },
    { title: "Scoreboard page", details: "index.html shows scores.json", assignee: "Ivan", files: ["index.html", "css/"], after: [-1] },
    { title: "README", files: ["README.md"] },
  ]);
  assert.deepEqual(made.map((t) => [t.id, t.status, t.assignee, t.after]), [[1, "todo", "Lena", []], [2, "todo", "Ivan", [1]], [3, "todo", null, []]]);
  let board = await ivan.tasks();
  assert.equal(board.coordinator, "Lena");
  assert.match((await ivan.chatHistory()).pop()!.text!, /\[tasks\] coordinating, planned 3 task\(s\):\n#1 Data format for scores → Lena/);
  // Ivan's own task waits for #1, so his AI is offered the free one meanwhile
  assert.match(tasksReminder(board, "Ivan"), /Next task for you: #3 README/);
  assert.match(renderBoard(board, "Ivan"), /#2 Scoreboard page \[you\] files: index.html, css \(after #1\)/);

  // Lena takes #1; nobody else can take it while she works on it; her files are flagged to others
  await lead.updateTask(1, { action: "take" });
  await assert.rejects(ivan.updateTask(1, { action: "take" }), /already being done by Lena/);
  await assert.rejects(ivan.updateTask(1, { action: "done" }), /Lena's; they mark it done/);
  const ctx = await buildContext(ivan, { reader: "Ivan:agent", memory: "never", audience: "agent" });
  assert.match(ctx.text, /<collab-tasks>[\s\S]*leave these alone[\s\S]*scores\.json \(Lena, #1\)/);
  // Lena is the coordinator, so her own finished task is done right away
  assert.equal((await lead.updateTask(1, { action: "done", note: "format agreed" })).status, "done");

  // Ivan takes #2 and finishes it: it goes to Lena for review, and her AI is told
  assert.equal((await ivan.updateTask(2, { action: "take" })).status, "doing");
  assert.match(tasksReminder(await ivan.tasks(), "Ivan"), /You are on task #2: Scoreboard page/);
  const fin = await ivan.updateTask(2, { action: "done", note: "page reads scores.json" });
  assert.deepEqual([fin.status, fin.assignee, fin.note], ["review", "Ivan", "page reads scores.json"]);
  assert.match(tasksReminder(await lead.tasks(), "Lena"), /As coordinator, review: #2 Scoreboard page \(by Ivan\)/);
  await assert.rejects(ivan.updateTask(2, { action: "approve" }), /only the coordinator \(Lena\) approves/);
  // not good enough yet: back to Ivan with feedback; then approved
  const back = await lead.updateTask(2, { action: "reopen", note: "sort by points" });
  assert.deepEqual([back.status, back.assignee, back.note], ["todo", "Ivan", "sort by points"]);
  await ivan.updateTask(2, { action: "take" });
  await ivan.updateTask(2, { action: "done", note: "sorted" });
  assert.equal((await lead.updateTask(2, { action: "approve" })).status, "done");

  // blocked needs a reason; the coordinator sees it
  await assert.rejects(ivan.updateTask(3, { action: "block" }), /say what blocks/);
  await ivan.updateTask(3, { action: "take" });
  await ivan.updateTask(3, { action: "block", note: "need the project name" });
  assert.match(tasksReminder(await lead.tasks(), "Lena"), /Blocked, needs you: #3 README \(Ivan: need the project name\)/);
  // a new plan replaces only what nobody started
  await lead.updateTask(3, { action: "assign", assignee: "Lena" });
  await lead.updateTask(3, { action: "reopen" });
  const next = await lead.plan([{ title: "Deploy" }], { replace: true });
  board = await lead.tasks();
  assert.deepEqual(board.tasks.map((t) => [t.id, t.status]), [[1, "done"], [2, "done"], [3, "cancelled"], [next[0].id, "todo"]]);
  await assert.rejects(lead.updateTask(99, { action: "take" }), /no task #99/);
});

test("autopilot: accepted work brings the next task and a message; my Claude goes on by itself; contributions are counted", async () => {
  const r = await createRoom(hub.url, "autopilot room");
  const lead = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "Lena" });
  const ivan = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "Ivan" });
  await lead.optimize({ auto: false }); // it would hand out Docs before the autopilot does (see optimize.test.ts)
  await lead.plan([
    { title: "API", assignee: "Ivan", files: ["api.js"] },
    { title: "UI", assignee: "Lena", files: ["ui.js"], after: [-1] },
    { title: "Docs" },
  ]);
  await assert.rejects(ivan.setAutopilot(true), /only the coordinator \(Lena\)/);
  assert.equal((await lead.setAutopilot(true)).autopilot, true);

  // Ivan's API is accepted: he gets the free Docs task, and Lena is told her UI can start
  await ivan.updateTask(1, { action: "take" });
  await ivan.updateTask(1, { action: "done", note: "endpoints ready" });
  await lead.updateTask(1, { action: "reopen", note: "add errors" });
  await ivan.updateTask(1, { action: "take" });
  await ivan.updateTask(1, { action: "done", note: "errors added" });
  await lead.updateTask(1, { action: "approve" });
  const msg = (await lead.chatHistory()).filter((e) => e.text?.startsWith("[autopilot]")).pop()!;
  assert.equal(msg.author, "hub");
  assert.match(msg.text!, /@Ivan: #3 Docs is yours now/);
  assert.match(msg.text!, /@Lena: #2 UI can start now \(#1 is done\)/);
  assert.equal((await lead.tasks()).tasks[2].assignee, "Ivan");

  // Ivan's Claude Code, with his personal autopilot on, goes on to Docs when it finishes a turn
  const { handleCapture } = await import("../src/capture.js");
  const d = join(tmp, "autopilot-ivan");
  await mkdir(d, { recursive: true });
  await saveConfig(d, { hub: hub.url, room: r.id, key: r.key, name: "Ivan", shareChat: false });
  const stop = () => handleCapture("claude-code", { hook_event_name: "Stop", cwd: d });
  assert.equal(await stop(), "", "off unless turned on");
  const { updateJson } = await import("../src/config.js");
  await updateJson(join(d, ".collab", "config.json"), (c) => void (c.autopilot = true));
  const go = JSON.parse(await stop());
  assert.equal(go.decision, "block");
  assert.match(go.reason, /next task for Ivan: #3\. Take it with collab_task take 3/);
  assert.equal(await stop(), "", "not twice for the same task: the AI chose not to take it");
  await ivan.updateTask(3, { action: "take" });
  assert.equal(await stop(), "", "a task in progress: the AI is waiting for the user");

  // the last task accepted: the coordinator is told everything is done
  await ivan.updateTask(3, { action: "done" });
  await lead.updateTask(3, { action: "approve" });
  await lead.updateTask(2, { action: "take" });
  await lead.updateTask(2, { action: "done" });
  assert.match((await lead.chatHistory()).filter((e) => e.text?.startsWith("[autopilot]")).pop()!.text!, /@Lena: all tasks are done/);

  // contributions: Ivan did two tasks, one of them sent back once
  const c = await lead.contributions();
  const iv = c.find((x) => x.name === "Ivan")!;
  assert.deepEqual([iv.tasksDone, iv.firstTime, iv.sentBack], [2, 1, 1]);
  assert.deepEqual(c.map((x) => x.name).slice(0, 2), ["Ivan", "Lena"]);
  const { renderContributions } = await import("../src/tasks.js");
  assert.match(renderContributions(c), /- Ivan: 2 task\(s\) done \(67% of all\), 1 first time, sent back 1x/);
});

test("team: one team link gives each person their own access; the owner makes admins, who manage people", async () => {
  const r = await createRoom(hub.url, "team room");
  const owner = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "Olga" });
  await owner.join();
  const teamLink = await owner.teamLink();
  assert.equal(await owner.teamLink(), teamLink, "the team link stays the same until replaced");
  const t = parseInvite(teamLink).key;
  assert.match(t, /^t_/);

  // joining with the team link: each person trades it for their own access, names kept unique
  const joinWith = async (link: string, name: string) => {
    const d = join(tmp, `team-${name}-${Math.random().toString(36).slice(2, 7)}`);
    await mkdir(d, { recursive: true });
    const res = await joinFolderFn(link, { name, dir: d, shareChat: false, say: () => {} });
    return { d, res, cfg: loadConfig(d) };
  };
  const p1 = await joinWith(teamLink, "Pavel");
  assert.equal(p1.res.name, "Pavel");
  assert.equal(p1.res.role, "member");
  assert.match(p1.cfg.key, /^m_/, "the folder keeps its own access, not the team link");
  const p2 = await joinWith(teamLink, "Pavel");
  assert.equal(p2.res.name, "Pavel 2", "a second Pavel gets a free name");
  const pavel = new HubClient(p1.cfg);
  const pavel2 = new HubClient(p2.cfg);
  // rejoining the same folder with the team link (say, a new address) keeps that access and name
  const again = await joinFolderFn(teamLink, { dir: p1.d, shareChat: false, say: () => {} });
  assert.equal(again.name, "Pavel");
  assert.equal(loadConfig(p1.d).key, p1.cfg.key);

  // members can't manage anyone
  await assert.rejects(pavel.setAdmin("Pavel 2", true), /only the room's owner or an admin/);
  await assert.rejects(pavel.revoke("Pavel 2"), /only the room's owner or an admin/);
  await assert.rejects(pavel.teamLink(), /only the room's owner or an admin/);

  // the owner makes Pavel an admin; everyone sees it, and the team list shows the roles
  assert.deepEqual(await owner.setAdmin("Pavel", true), { name: "Pavel", admin: true });
  assert.equal((await pavel.whoami()).role, "admin");
  assert.match((await owner.chatHistory()).pop()!.text!, /Pavel is now an admin/);
  const team = await pavel2.team();
  assert.deepEqual(team.people.map((p) => [p.name, p.role]), [["Olga", "owner"], ["Pavel", "admin"], ["Pavel 2", "member"]]);
  assert.equal(team.you.role, "member");

  // the admin invites, sees the team link, and removes a member; since that member came with the team link, it is replaced
  assert.equal(await pavel.teamLink(), teamLink);
  const zoe = new HubClient({ hub: hub.url, room: r.id, key: parseInvite((await pavel.invite("Zoe")).invite).key, name: "x" });
  assert.equal((await zoe.whoami()).name, "Zoe");
  const gone = await pavel.revoke("Pavel 2");
  assert.equal(gone.revoked, 1);
  assert.ok(gone.teamLink && gone.teamLink !== teamLink, "the team link the removed person holds is replaced");
  await assert.rejects(pavel2.status(), /access to this room was removed/);
  await assert.rejects(new HubClient({ ...parseInvite(teamLink), name: "x" }).whoami(), /invalid room key/, "the old team link no longer lets anyone in");
  assert.equal((await zoe.whoami()).name, "Zoe", "people already in keep their access");
  // removing Zoe (personal invite) leaves the team link alone
  assert.equal((await pavel.revoke("Zoe")).teamLink, null);

  // an admin can't remove another admin or take away their role: that's the owner's
  await owner.setAdmin("Pavel 2", true).then(
    () => assert.fail("Pavel 2 was removed"),
    (e) => assert.match(String(e), /has no personal access/),
  );
  const p3 = await joinWith(gone.teamLink!, "Nina");
  await pavel.setAdmin("Nina", true);
  await assert.rejects(pavel.revoke("Nina"), /only the room's owner can remove an admin/);
  await assert.rejects(pavel.setAdmin("Nina", false), /only the room's owner can take away/);
  assert.equal((await owner.setAdmin("Nina", false)).admin, false);
  assert.equal((await new HubClient(p3.cfg).whoami()).role, "member");
  // an admin can step down
  assert.equal((await pavel.setAdmin("Pavel", false)).admin, false);
  assert.equal((await pavel.whoami()).role, "member");
});

test("web chats get the room's news on demand, once per chat, without the hub marking it read on a peek", async () => {
  const r = await createRoom(hub.url, "catchup room");
  const mk = (name: string) => new HubClient({ hub: hub.url, room: r.id, key: r.key, name });
  const kim = mk("kim"), lee = mk("lee");
  await lee.updateMemory({ section: "Overview", mode: "replace", text: "Recipe site in Next.js" });
  await lee.send("I deployed the preview");
  const ctx = (q: string) => fetch(`${hub.url}/api/rooms/${r.id}/context?${q}`, { headers: { authorization: `Bearer ${r.key}`, "x-collab-name": "kim" } }).then((x) => x.json());

  const peek = await ctx("chat=c1&peek=1");
  assert.ok(peek.count >= 2 && peek.text === "");
  assert.equal((await ctx("chat=c1&peek=1")).count, peek.count, "peeking doesn't consume");
  const first = await ctx("chat=c1");
  assert.match(first.text, /^\[Context from my team's shared project room/);
  assert.match(first.text, /<project-memory>\n[\s\S]*Recipe site in Next.js[\s\S]*<\/project-memory>/);
  assert.match(first.text, /<team-updates>[\s\S]*lee[^\n]*: I deployed the preview[\s\S]*<\/team-updates>/);
  assert.doesNotMatch(first.text, /collab_memory_update/, "no tool instructions for a chat that has no tools");
  assert.deepEqual(await ctx("chat=c1"), { text: "", count: 0, fresh: false });
  // another chat of the same person starts fresh
  assert.match((await ctx("chat=c2")).text, /I deployed the preview/);
  await kim.send("my own message is not news to me");
  await lee.send("tests are green");
  const next = await ctx("chat=c1");
  assert.match(next.text, /tests are green/);
  assert.doesNotMatch(next.text, /project-memory|my own message/);
});

test("the room page has the dashboard and the project downloads as a zip", async () => {
  const page = await (await fetch(`${hub.url}/join/${room.id}`)).text();
  assert.match(page, /data-tab="chats">Conversations<[\s\S]*id="ipynb"/);
  assert.match(page, /data-tab="team">Team<[\s\S]*id="teamTable"/);
  for (const t of ["Activity", "Project memory", "Files", "Connect your AI", "Download the project (.zip)", "github:Lipstickbot/ai-collab-hub", "/plugin install collab@ai-collab-hub", "rel=\"icon\""]) assert.ok(page.includes(t), t);
  assert.ok(!page.includes(room.key), "the key is never in the page");
  new Function(page.split(/<script[^>]*>/)[1].split("</script>")[0]); // the page's script parses (a stray newline or backtick breaks it)

  await alice.writeFile("zipme/hello.txt", "héllo zip\n".repeat(50));
  const res = await fetch(`${hub.url}/api/rooms/${room.id}/archive.zip`, { headers: { authorization: `Bearer ${room.key}` } });
  assert.equal(res.headers.get("content-type"), "application/zip");
  const files = unzip(Buffer.from(await res.arrayBuffer()));
  assert.equal(files.get("zipme/hello.txt"), "héllo zip\n".repeat(50));
  assert.ok(files.has("PROJECT_MEMORY.md"));
  assert.equal((await fetch(`${hub.url}/api/rooms/${room.id}/archive.zip`)).status, 401);

  const sites = await (await fetch(`${hub.url}/extension/sites.json`)).json();
  assert.ok(sites.version >= 1 && sites.sites.chatgpt.hosts.includes("chatgpt.com"));
});

/** Read a zip with the central directory (enough for our own writer). */
function unzip(b: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++) {
    const method = b.readUInt16LE(p + 10), crc = b.readUInt32LE(p + 16), size = b.readUInt32LE(p + 20);
    const nameLen = b.readUInt16LE(p + 28), off = b.readUInt32LE(p + 42);
    const name = b.subarray(p + 46, p + 46 + nameLen).toString();
    const data = b.subarray(off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28)).subarray(0, size);
    const raw = method === 8 ? inflateRawSync(data) : data;
    assert.equal(crc32(raw), crc, `crc of ${name}`);
    out.set(name, raw.toString());
    p += 46 + nameLen;
  }
  return out;
}

test("one command each: `start` hosts, creates, syncs and prints a tunnel link; `start <invite>` joins and sets up the friend's AI", { skip: process.platform === "win32" && "uses POSIX shell stand-ins (for cloudflared, ssh, claude, git)" }, async () => {
  const { spawn } = await import("node:child_process");
  const { chmod } = await import("node:fs/promises");
  const base = join(tmp, "start");
  const bin = join(base, "bin"), binB = join(base, "binB");
  const homeA = join(base, "homeA"), homeB = join(base, "homeB");
  const host = join(base, "host"), friend = join(base, "friend");
  for (const d of [bin, binB, homeA, homeB, host, friend]) await mkdir(d, { recursive: true });
  await writeFile(join(host, "notes.md"), "# plan\n");
  // a stand-in for cloudflared that reports a quick-tunnel address and waits
  await writeFile(
    join(bin, "cloudflared"),
    `#!/bin/sh\n[ "$1" = --version ] && { echo "cloudflared version 2026.12.0"; exit 0; }\necho "INF |  https://quiet-river-1234.trycloudflare.com  |" >&2\nexec sleep 120\n`,
  );
  // the friend has Gemini CLI installed
  await writeFile(join(binB, "gemini"), "#!/bin/sh\nexit 0\n");
  // the host already has the Claude Code plugin
  await mkdir(join(homeA, ".claude", "plugins"), { recursive: true });
  await writeFile(join(homeA, ".claude", "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "collab@ai-collab-hub": [{ scope: "user" }] } }));
  await chmod(join(bin, "cloudflared"), 0o755);
  await chmod(join(binB, "gemini"), 0o755);

  const run = (args: string[], cwd: string, home: string, path = bin) => {
    const p = spawn(process.execPath, [CLI, ...args], {
      cwd,
      env: { ...process.env, CLAUDE_CONFIG_DIR: "", HOME: home, USERPROFILE: home, COLLAB_HOME: join(home, ".collab-hub"), PATH: `${path}:/usr/bin:/bin` },
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    return { p, out: () => out };
  };
  const a = run(["start", "--name", "Host", "--port", "0", "--tunnel", "--no-share-chat", "--command", `${process.execPath} ${CLI}`, "Start test"], host, homeA);
  try {
    await waitFor(() => a.out().includes("Syncing"), "host is live", 20000);
    assert.match(a.out(), /Room "Start test" is live\. You are Host \(owner\)/);
    assert.match(a.out(), /npx -y github:Lipstickbot\/ai-collab-hub start 'https:\/\/quiet-river-1234\.trycloudflare\.com\/join\//);
    assert.match(a.out(), /tunnel address changes every time/);
    // the plugin brings the tools and hooks, so the project gets no second copy
    assert.match(a.out(), /the collab plugin is installed, nothing to set up/);
    assert.ok(!existsSync(join(host, ".mcp.json")) && !existsSync(join(host, ".claude")));
    const cfg = JSON.parse(await readFile(join(host, ".collab", "config.json"), "utf8"));
    assert.equal(cfg.publicHub, "https://quiet-river-1234.trycloudflare.com");
    assert.ok(cfg.hostedHub?.db.startsWith(homeA));

    // personal invite uses the public address
    const invOut = await runCli(["invite", "Friend"], undefined, host);
    const invite = invOut.match(/https:\/\/quiet-river-1234\.trycloudflare\.com\/join\/\S+/)![0];
    // (the tunnel is fake, so reach the same hub directly)
    const local = invite.replace("https://quiet-river-1234.trycloudflare.com", cfg.hub);

    const b = run(["start", local, "--name", "Mallory", "--no-share-chat", "--command", `${process.execPath} ${CLI}`], friend, homeB, binB);
    try {
      await waitFor(() => b.out().includes("Syncing"), "friend is live", 20000);
      assert.match(b.out(), /this is Friend's personal invite, so you appear as Friend/);
      assert.match(b.out(), /Gemini CLI configured/);
      await waitFor(async () => (await read(join(friend, "notes.md"))) === "# plan\n", "host's file reaches the friend");
      const gem = JSON.parse(await readFile(join(friend, ".gemini", "settings.json"), "utf8"));
      assert.ok(gem.mcpServers.collab && gem.hooks.AfterAgent);
      // the friend's machine-specific AI settings stay on the friend's machine
      await writeFile(join(friend, "todo.md"), "- ship it\n");
      await waitFor(async () => (await read(join(host, "todo.md"))) === "- ship it\n", "friend's file reaches the host");
      assert.ok(!existsSync(join(host, ".gemini")), "per-computer AI settings aren't synced");
    } finally {
      b.p.kill("SIGINT");
    }
  } finally {
    a.p.kill("SIGINT");
  }
  await waitFor(() => a.p.exitCode !== null || a.p.signalCode !== null, "host stops on Ctrl+C", 10000);
});

// ---- plugin / extension: the MCP server and hooks run in every folder ----

test("the MCP server runs in a folder that isn't in a room yet, joins from the chat, and then syncs", async () => {
  const d = join(tmp, "plugin-user");
  await mkdir(d, { recursive: true });
  await writeFile(join(d, "mine.txt"), "my own stuff\n");
  const mcp = new Client({ name: "claude-code", version: "1" });
  await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, "mcp"], cwd: d, stderr: "ignore", env: { ...process.env, COLLAB_PLUGIN: "1" } as any }));
  try {
    assert.match(mcp.getInstructions() ?? "", /isn't connected to a collaboration room yet/);
    const tools = (await mcp.listTools()).tools.map((t) => t.name);
    for (const t of ["collab_start_room", "collab_join_room", "collab_invite", "collab_revoke", "collab_status", "collab_web_ai_link"]) assert.ok(tools.includes(t), t);
    const st = await mcp.callTool({ name: "collab_status", arguments: {} });
    assert.ok(st.isError && /collab_join_room/.test(text(st)), "tools explain how to connect");

    const owner = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "owner" });
    const { invite } = await owner.invite("Pia");
    // a folder with files: asks before mixing them into the room
    const first = await mcp.callTool({ name: "collab_join_room", arguments: { invite_link: invite, share_chat: true } });
    assert.ok(first.isError && /already contains 1 item\(s\) \(mine\.txt\)/.test(text(first)));
    assert.ok(!existsSync(join(d, ".collab", "config.json")), "nothing joined without confirmation");
    const ok = await mcp.callTool({ name: "collab_join_room", arguments: { invite_link: invite, share_chat: true, merge_existing_files: true } });
    assert.match(text(ok), /Joined room "test room" as Pia/);
    // a full briefing comes with it: the memory, people, every file, recent activity and teammates' conversations
    assert.match(text(ok), /PROJECT BRIEFING for room "test room"[\s\S]*Explain all of this to your user now[\s\S]*People \(\d+\): [\s\S]*PROJECT MEMORY[\s\S]*FILES \(\d+\):\n- [\s\S]*RECENT ACTIVITY/);
    assert.match(text(await mcp.callTool({ name: "collab_briefing", arguments: {} })), /^PROJECT BRIEFING/);
    // chat sharing can be switched from the chat
    assert.match(text(await mcp.callTool({ name: "collab_chat_sharing", arguments: { on: false } })), /Chat sharing is off/);
    assert.equal(loadConfig(d).shareChat, false);
    assert.match(text(await mcp.callTool({ name: "collab_log_chat", arguments: { user_request: "x", ai_reply: "y" } })), /turned off/);
    await mcp.callTool({ name: "collab_chat_sharing", arguments: { on: true } });
    assert.equal(loadConfig(d).shareChat, true);
    // the room page, opened on the conversations notebook
    const page = text(await mcp.callTool({ name: "collab_room_page", arguments: { tab: "chats", person: "alice" } }));
    assert.match(page, /\/join\/[^?\s]+\?tab=chats&who=alice#\S+/);
    // the same server now works for the room and syncs the folder
    assert.match(text(await mcp.callTool({ name: "collab_status", arguments: {} })), /you are "Pia"/);
    await waitFor(async () => existsSync(join(d, "PROJECT_MEMORY.md")), "room files arrive", 10000);
    await waitFor(async () => (await alice.readFile("mine.txt"))?.content === "my own stuff\n", "local files uploaded", 10000);
    // with the plugin the chat is captured by hooks, so the AI isn't asked to log it by hand
    assert.match(text(await mcp.callTool({ name: "collab_log_chat", arguments: { user_request: "x", ai_reply: "y" } })), /already shared automatically/);
    // inviting needs the owner
    assert.ok((await mcp.callTool({ name: "collab_invite", arguments: { name: "Zed" } })).isError);

    // the owner revokes Pia: the tools say so plainly, and a new link for the same room reconnects the same folder
    await owner.revoke("Pia");
    const gone = await mcp.callTool({ name: "collab_status", arguments: {} });
    assert.ok(gone.isError && /access to this room was removed/.test(text(gone)), text(gone));
    const again = await owner.invite("Pia");
    const back = await mcp.callTool({ name: "collab_join_room", arguments: { invite_link: again.invite, share_chat: true } });
    assert.match(text(back), /Reconnected to room "test room" as Pia/, text(back));
    assert.match(text(await mcp.callTool({ name: "collab_status", arguments: {} })), /you are "Pia"/);
    await writeFile(join(d, "after-rejoin.txt"), "still syncing\n");
    await waitFor(async () => (await alice.readFile("after-rejoin.txt"))?.content === "still syncing\n", "sync resumes with the new link", 10000);
    // a different room never goes into the same folder
    const other = await createRoom(hub.url, "other room");
    const no = await mcp.callTool({ name: "collab_join_room", arguments: { invite_link: makeInvite(hub.url, other.id, other.key), share_chat: true, your_name: "Pia" } });
    assert.ok(no.isError && /already connected to another room/.test(text(no)));
    assert.equal(loadConfig(d).room, room.id);
  } finally {
    await mcp.close();
  }
});

test("collab_start_room creates a room from the chat (on a hub), and only one process syncs a folder", async () => {
  const d = join(tmp, "starter");
  await mkdir(d, { recursive: true });
  await writeFile(join(d, "idea.md"), "# idea\n");
  const mcp = new Client({ name: "gemini-cli", version: "1" });
  await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, "mcp", "--dir", d], stderr: "ignore" }));
  const r = await mcp.callTool({ name: "collab_start_room", arguments: { your_name: "Sam", share_chat: false, where: "hub", hub_url: hub.url, room_name: "From chat" } });
  assert.match(text(r), /Room "From chat" is live\. You are Sam \(owner\)/, text(r));
  assert.match(text(r), /collab_invite/);
  const inv = text(await mcp.callTool({ name: "collab_invite", arguments: { name: "Tom" } }));
  assert.match(inv, /Personal invite for Tom[\s\S]*\/join\/[^#\s]+#m_/);
  // a friend's ChatGPT gets its own connector link: the web AI then works on the shared files under that name
  const web = text(await mcp.callTool({ name: "collab_web_ai_link", arguments: { ai: "chatgpt" } }));
  const url = /(http\S+\/mcp\/\S+\?client=chatgpt)/.exec(web)?.[1];
  assert.ok(url, web);
  assert.match(web, /Link for ChatGPT friend's ChatGPT[\s\S]*Developer mode[\s\S]*isn't reachable from the internet/);
  const gpt = new Client({ name: "openai-mcp", version: "1" });
  await gpt.connect(new StreamableHTTPClientTransport(new URL(url)));
  assert.match(text(await gpt.callTool({ name: "collab_status", arguments: {} })), /ChatGPT friend/);
  await gpt.close();
  assert.match(text(await mcp.callTool({ name: "collab_web_ai_link", arguments: { ai: "claude_ai" } })), /Link for claude\.ai friend's claude\.ai[\s\S]*Add custom connector/);
  assert.match(text(await mcp.callTool({ name: "collab_web_ai_link", arguments: { ai: "chatgpt" } })), /Link for ChatGPT friend 2's/);
  const cfg = loadConfig(d);
  assert.equal(cfg.shareChat, false);
  const sam = new HubClient({ ...cfg });
  await waitFor(async () => (await sam.readFile("idea.md"))?.content === "# idea\n", "folder synced", 10000);

  // a second syncer for the same folder (e.g. `collab-hub sync` in a terminal) waits instead of racing
  const lock = JSON.parse(await readFile(join(d, ".collab", "sync.lock"), "utf8"));
  const { spawn } = await import("node:child_process");
  const p = spawn(process.execPath, [CLI, "sync", "--dir", d]);
  let out = "";
  p.stdout.on("data", (x) => (out += x));
  await waitFor(() => out.includes(`another collab-hub process (pid ${lock.pid}) already syncs`), "second syncer waits", 8000);
  await mcp.close(); // the MCP server stops: the waiting process takes over
  await waitFor(() => out.includes("syncing "), "second syncer takes over", 10000);
  p.kill("SIGINT");
});

test("plugin / extension hooks stay quiet outside rooms and defer to hooks the project already has", async () => {
  const outside = join(tmp, "no-room");
  await mkdir(outside, { recursive: true });
  assert.equal(await runCli(["capture", "claude-code", "--plugin"], { hook_event_name: "UserPromptSubmit", cwd: outside }), "");
  assert.equal((await runCli(["capture", "gemini", "--plugin"], { hook_event_name: "BeforeAgent", cwd: outside })).trim(), "{}");

  await alice.send("news for the plugin test");
  const d = await joinedDir("hookie");
  assert.match(await runCli(["capture", "claude-code", "--plugin"], { hook_event_name: "UserPromptSubmit", cwd: d }), /news for the plugin test/);
  // `collab-hub setup claude-code` also put our hooks into the project: the plugin's copy steps aside
  await runCli(["setup", "claude-code"], undefined, d);
  await alice.send("second news");
  assert.equal(await runCli(["capture", "claude-code", "--plugin"], { hook_event_name: "UserPromptSubmit", cwd: d }), "");
  assert.match(await runCli(["capture", "claude-code"], { hook_event_name: "UserPromptSubmit", cwd: d }), /second news/);
});

test("the Claude Code plugin and the Gemini CLI extension are complete and point at the bundled CLI", async () => {
  const root = join(import.meta.dirname, "..");
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const plugin = JSON.parse(await readFile(join(root, "plugin", ".claude-plugin", "plugin.json"), "utf8"));
  const market = JSON.parse(await readFile(join(root, ".claude-plugin", "marketplace.json"), "utf8"));
  const gem = JSON.parse(await readFile(join(root, "gemini-extension.json"), "utf8"));
  assert.equal(plugin.version, pkg.version);
  assert.equal(gem.version, pkg.version);
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(gem.name, "ai-collab-hub", "the extension name matches the repository folder it's installed into");
  // hooks and MCP servers of both run the bundled CLI, which works without node_modules
  const cc = JSON.parse(await readFile(join(root, "plugin", "hooks", "hooks.json"), "utf8"));
  const gh = JSON.parse(await readFile(join(root, "hooks", "hooks.json"), "utf8"));
  for (const ev of ["SessionStart", "UserPromptSubmit", "Stop"]) assert.match(cc.hooks[ev][0].hooks[0].command, /^"\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/collab-hub" capture claude-code --plugin$/);
  // the Claude Code plugin starts through its launcher, so people don't need Node.js installed
  const mcp = JSON.parse(await readFile(join(root, "plugin", ".mcp.json"), "utf8"));
  assert.equal(mcp.mcpServers.collab.command, "${CLAUDE_PLUGIN_ROOT}/bin/collab-hub");
  const launcher = join(root, "plugin", "bin", "collab-hub");
  const { statSync } = await import("node:fs");
  if (process.platform !== "win32") assert.ok(statSync(launcher).mode & 0o111, "the launcher is executable"); // (no such bit on Windows)
  assert.equal((await readFile(join(root, "plugin", "bin", "collab-hub.exe"))).subarray(0, 2).toString(), "MZ", "Windows launcher is built");
  assert.match(await readFile(join(root, ".gitattributes"), "utf8"), /plugin\/bin\/collab-hub text eol=lf/);
  for (const ev of ["SessionStart", "BeforeAgent", "AfterAgent"]) assert.match(gh.hooks[ev][0].hooks[0].command, /cli\.mjs" capture gemini --plugin$/);
  assert.deepEqual(gem.mcpServers.collab.args.slice(1), ["mcp", "--dir", "${workspacePath}"]);
  const bundled = join(root, "plugin", "lib", "cli.mjs");
  const { execFileSync } = await import("node:child_process");
  assert.equal(execFileSync(process.execPath, [bundled, "--version"], { encoding: "utf8" }).trim(), pkg.version, "bundle is up to date (npm run build)");
  execFileSync("sh", ["-n", launcher]);
  assert.equal(execFileSync(launcher, ["--version"], { encoding: "utf8" }).trim(), pkg.version, "the launcher finds Node and runs the CLI");
  for (const c of ["start", "join", "invite", "catch-up", "save", "connect", "merge", "chats", "team", "plan", "tasks", "autopilot", "stats", "server", "doctor", "handoff", "undo", "review", "optimize"]) {
    assert.ok(existsSync(join(root, "plugin", "skills", c, "SKILL.md")), c);
    assert.match(await readFile(join(root, "commands", "collab", `${c}.toml`), "utf8"), /^description = .+\nprompt = """\n[\s\S]+"""\n$/);
  }
  // the logo: the browser extension's icons and the README images exist
  const ext = JSON.parse(await readFile(join(root, "extension", "manifest.json"), "utf8"));
  for (const f of [...Object.values(ext.icons), ...Object.values(ext.action.default_icon)] as string[]) assert.ok(existsSync(join(root, "extension", f)), f);
  for (const f of ["assets/logo.svg", "assets/logo-dark.svg", "assets/icon.svg", "plugin/.claude-plugin/icon.png"]) assert.ok(existsSync(join(root, f)), f);
});

test("Gemini CLI installing from GitHub gets the extension made for it, not the browser extension", async () => {
  const root = join(import.meta.dirname, "..");
  const { execFileSync } = await import("node:child_process");
  execFileSync(process.execPath, [join(root, "scripts", "pack-gemini.mjs")], { stdio: "ignore" });
  const assets = ["ai-collab-hub-extension.zip", ...["darwin", "linux", "win32"].map((p) => `${p}.ai-collab-hub.tar.gz`)].map((name) => ({ name }));
  // Gemini CLI's rule (findReleaseAsset): <platform>.<arch>., then <platform>., then the only asset if there is one
  const pick = (platform: string, arch: string) =>
    assets.find((a) => a.name.startsWith(`${platform}.${arch}.`)) ?? assets.find((a) => a.name.startsWith(`${platform}.`)) ?? (assets.length === 1 ? assets[0] : undefined);
  for (const p of ["darwin", "linux", "win32"]) assert.equal(pick(p, "x64")?.name, `${p}.ai-collab-hub.tar.gz`);
  const out = join(tmp, "gemini-release");
  await mkdir(out, { recursive: true });
  const { copyFileSync } = await import("node:fs");
  copyFileSync(join(root, "dist-release", `${process.platform}.ai-collab-hub.tar.gz`), join(out, "ext.tar.gz"));
  execFileSync("tar", ["-xzf", "ext.tar.gz"], { cwd: out });
  assert.equal(JSON.parse(await readFile(join(out, "gemini-extension.json"), "utf8")).name, "ai-collab-hub");
  for (const f of ["plugin/lib/cli.mjs", "plugin/bin/collab-hub", "plugin/bin/collab-hub.exe", "hooks/hooks.json", "commands/collab/start.toml"]) assert.ok(existsSync(join(out, f)), f);
  const { statSync } = await import("node:fs");
  if (process.platform !== "win32") assert.ok(statSync(join(out, "plugin/bin/collab-hub")).mode & 0o111, "the launcher stays executable");
});

test("an AI tool on an older Node (Gemini CLI on Node 20) can still host a room: the hub runs on a newer Node", async () => {
  const { spawn } = await import("node:child_process");
  const base = join(tmp, "old-node");
  const dir = join(base, "proj");
  await mkdir(dir, { recursive: true });
  const cli = join(import.meta.dirname, "..", "plugin", "lib", "cli.mjs");
  const p = spawn(process.execPath, [cli, "start", "--local", "--name", "Gem", "--port", "0"], {
    cwd: dir,
    env: { ...process.env, COLLAB_HOME: join(base, "home"), COLLAB_TEST_NO_SQLITE: "1", COLLAB_NO_UPDATE_CHECK: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  try {
    const t0 = Date.now();
    while (!/\/collab:join \S+\n/.test(out) && Date.now() - t0 < 60_000 && p.exitCode === null) await new Promise((r) => setTimeout(r, 200));
    assert.match(out, /Starting the hub with a newer Node\.js/, out);
    assert.match(out, /Hub started on this computer at http:\/\/localhost:\d+/, out);
    assert.match(out, /\/collab:join \S+\n/, out);
    const port = Number(out.match(/localhost:(\d+)/)![1]);
    const j = (await (await fetch(`http://localhost:${port}/`)).json()) as { name: string };
    assert.equal(j.name, "ai-collab-hub");
  } finally {
    p.kill();
  }
});

test("`start` with no options: tries the tunnel, falls back to the local network, and friends join without a name", async () => {
  const { spawn } = await import("node:child_process");
  const base = join(tmp, "start-default");
  const host = join(base, "host"), friend = join(base, "friend"), home = join(base, "home");
  for (const d of [host, friend, home]) await mkdir(d, { recursive: true });
  const env = { ...process.env, CLAUDE_CONFIG_DIR: "", HOME: home, USERPROFILE: home, COLLAB_HOME: join(home, ".collab-hub"), PATH: "/usr/bin:/bin", COLLAB_NO_DOWNLOAD: "1" };
  const a = spawn(process.execPath, [CLI, "start", "--port", "0", "--no-setup", "--no-share-chat", "Default room"], { cwd: host, env });
  let out = "";
  a.stdout.on("data", (d) => (out += d));
  a.stderr.on("data", (d) => (out += d));
  try {
    await waitFor(() => /\/collab:join \S+\n/.test(out), "host is live", 20000);
    assert.match(out, /Tunnel not available \(cloudflare: cloudflared isn't installed\); using the local network/);
    const link = out.match(/\/collab:join (\S+)/)![1];
    const local = link.replace(/^http:\/\/[^/]+/, `http://localhost:${new URL(link).port}`);
    // two friends join with the same link and no name: each gets one, and they differ
    const { joinFolder } = await import("../src/setup.js");
    const one = await joinFolder(local, { dir: join(friend, "1"), shareChat: false, say: () => {}, client: "test" });
    const two = await joinFolder(local, { dir: join(friend, "2"), shareChat: false, say: () => {}, client: "test" });
    assert.ok(one.name && two.name && one.name !== two.name, `${one.name} / ${two.name}`);
  } finally {
    a.kill();
  }
});

test("`install codex`: one command sets up Codex in every folder (MCP server, notify, skills)", async () => {
  const { execFileSync } = await import("node:child_process");
  const t = await mkdtemp(join(tmpdir(), "codex-"));
  const env = { ...process.env, CODEX_HOME: join(t, "codex"), COLLAB_HOME: join(t, "collab") };
  await mkdir(env.CODEX_HOME, { recursive: true });
  await writeFile(join(env.CODEX_HOME, "config.toml"), 'model = "gpt-5"\n');
  const launcher = join(import.meta.dirname, "..", "plugin", "bin", "collab-hub");
  const out = execFileSync(launcher, ["install", "codex"], { env, encoding: "utf8" });
  assert.match(out, /Codex is set up/);
  const installed = join(env.COLLAB_HOME, "app", "bin", process.platform === "win32" ? "collab-hub.exe" : "collab-hub");
  const toml = await readFile(join(env.CODEX_HOME, "config.toml"), "utf8");
  const tomlPath = installed.replace(/\\/g, "\\\\"); // TOML writes a Windows path's backslashes doubled
  assert.ok(toml.startsWith(`notify = ["${tomlPath}", "capture", "codex"]`), toml);
  assert.match(toml, /model = "gpt-5"/);
  assert.match(toml, new RegExp(`\\[mcp_servers\\.collab\\]\\ncommand = "${tomlPath.replace(/[/.\\]/g, "\\$&")}"\\nargs = \\["mcp"\\]`));
  assert.equal(await readFile(join(env.CODEX_HOME, "config.toml.before-collab"), "utf8"), 'model = "gpt-5"\n');
  for (const s of ["start", "join", "invite", "connect"]) {
    assert.match(await readFile(join(env.CODEX_HOME, "skills", `collab-${s}`, "SKILL.md"), "utf8"), new RegExp(`^---\\nname: collab-${s}\\n`));
  }
  // a second run keeps one copy
  execFileSync(installed, ["install", "codex"], { env, encoding: "utf8" });
  assert.equal(await readFile(join(env.CODEX_HOME, "config.toml"), "utf8"), toml);
  // the notify program does nothing outside rooms, and the MCP server starts in any folder with the room tools
  const folder = join(t, "project");
  await mkdir(folder);
  execFileSync(installed, ["capture", "codex", JSON.stringify({ type: "agent-turn-complete", cwd: folder, "input-messages": ["hi"], "last-assistant-message": "hello" })], { env });
  const client = new Client({ name: "codex-mcp-client", version: "1" });
  await client.connect(new StdioClientTransport({ command: installed, args: ["mcp"], cwd: folder, env: { ...env, COLLAB_PLUGIN: "1" } as Record<string, string> }));
  const tools = (await client.listTools()).tools.map((x) => x.name);
  await client.close();
  for (const name of ["collab_start_room", "collab_join_room", "collab_web_ai_link", "collab_status", "collab_install_codex", "collab_install_antigravity"]) assert.ok(tools.includes(name), name);

  // the same from a Claude Code chat (/collab:connect codex): the plugin's MCP server installs Codex
  const env2 = { ...env, CODEX_HOME: join(t, "codex2"), COLLAB_HOME: join(t, "collab2") } as Record<string, string>;
  const claude = new Client({ name: "claude-code", version: "1" });
  await claude.connect(new StdioClientTransport({ command: launcher, args: ["mcp"], cwd: folder, env: env2, stderr: "ignore" }));
  const done = text(await claude.callTool({ name: "collab_install_codex", arguments: {} }));
  await claude.close();
  assert.match(done, /Codex is set up[\s\S]*restart Codex/);
  assert.match(await readFile(join(env2.CODEX_HOME, "config.toml"), "utf8"), /\[mcp_servers\.collab\]\ncommand = ".*collab2[\\/]+app[\\/]+bin[\\/]+collab-hub(\.exe)?"/);
  await rm(t, { recursive: true, force: true });
});

test("a room hosted in an AI session gets a new working tunnel link when the session comes back", { skip: process.platform === "win32" && "uses POSIX shell stand-ins (for cloudflared, ssh, claude, git)" }, async () => {
  const { chmod } = await import("node:fs/promises");
  const base = join(tmp, "retunnel");
  const bin = join(base, "bin"), folder = join(base, "room");
  for (const d of [bin, folder]) await mkdir(d, { recursive: true });
  // a stand-in for cloudflared: a new address on every launch, and a log of launches
  await writeFile(
    join(bin, "cloudflared"),
    `#!/bin/sh\n[ "$1" = --version ] && { echo "cloudflared version 2026.12.0"; exit 0; }\necho "$$" >> "${join(base, "launches")}"\necho "INF |  https://river-$$.trycloudflare.com  |" >&2\nexec sleep 120\n`,
  );
  await chmod(join(bin, "cloudflared"), 0o755);
  const env = { ...process.env, PATH: `${bin}:/usr/bin:/bin`, COLLAB_HOME: join(base, "home") } as Record<string, string>;
  const session = async () => {
    const c = new Client({ name: "claude-code", version: "1" });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, "mcp"], cwd: folder, env, stderr: "ignore" }));
    return c;
  };
  const linkIn = (t: string) => /\/collab:join (https:\/\/river-\d+\.trycloudflare\.com)\/join\//.exec(t)?.[1];

  const first = await session();
  const one = linkIn(text(await first.callTool({ name: "collab_start_room", arguments: { share_chat: false } })));
  assert.ok(one);
  // asked again in the same session: the same live tunnel, not a second one
  assert.equal(linkIn(text(await first.callTool({ name: "collab_start_room", arguments: {} }))), one);
  assert.equal((await readFile(join(base, "launches"), "utf8")).trim().split("\n").length, 1);
  await first.close();

  // the session restarts: the hub comes back and a new tunnel opens by itself; the room's link follows it
  const second = await session();
  await waitFor(() => { const c = loadConfig(folder); return !!c.publicHub && c.publicHub !== one; }, "new tunnel saved", 15000);
  const two = loadConfig(folder).publicHub;
  assert.equal(linkIn(text(await second.callTool({ name: "collab_start_room", arguments: {} }))), two);
  assert.equal((await readFile(join(base, "launches"), "utf8")).trim().split("\n").length, 2);
  await second.close();
});

test("a tunnel that dies is replaced by itself, and the room's link follows it", { skip: process.platform === "win32" && "uses POSIX shell stand-ins (for cloudflared, ssh, claude, git)" }, async () => {
  const { chmod } = await import("node:fs/promises");
  const base = join(tmp, "watchdog");
  const bin = join(base, "bin"), folder = join(base, "room");
  for (const d of [bin, folder]) await mkdir(d, { recursive: true });
  await writeFile(
    join(bin, "cloudflared"),
    `#!/bin/sh\n[ "$1" = --version ] && { echo "cloudflared version 2026.12.0"; exit 0; }\necho "$$" >> "${join(base, "launches")}"\necho "INF |  https://brook-$$.trycloudflare.com  |" >&2\nexec sleep 120\n`,
  );
  await chmod(join(bin, "cloudflared"), 0o755);
  const nb = await noticeBoard();
  const env = { ...process.env, PATH: `${bin}:/usr/bin:/bin`, COLLAB_HOME: join(base, "home"), COLLAB_TUNNEL_CHECK_MS: "300", COLLAB_RENDEZVOUS: nb.url } as Record<string, string>;
  const c = new Client({ name: "claude-code", version: "1" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, "mcp"], cwd: folder, env, stderr: "ignore" }));
  try {
    await c.callTool({ name: "collab_start_room", arguments: { share_chat: false } });
    const first = loadConfig(folder).publicHub!;
    assert.match(first, /^https:\/\/brook-\d+\.trycloudflare\.com$/);
    const pid = Number((await readFile(join(base, "launches"), "utf8")).trim().split("\n")[0]);
    process.kill(pid); // cloudflared dies (or the edge drops it)
    // the room's address is posted for friends' computers to find
    await waitFor(() => nb.posted().includes(first), "the address posted on the notice board", 5000);
    await waitFor(() => loadConfig(folder).publicHub !== first, "a new tunnel and link", 10000);
    assert.match(loadConfig(folder).publicHub!, /^https:\/\/brook-\d+\.trycloudflare\.com$/);
    await waitFor(() => nb.posted().at(-1) === loadConfig(folder).publicHub, "the new address posted too", 5000);
    assert.match(text(await c.callTool({ name: "collab_start_room", arguments: {} })), new RegExp(loadConfig(folder).publicHub!.replace(/[/.]/g, "\\$&")));
  } finally {
    await c.close();
    nb.srv.close();
  }
});

test("when the room's address changes, friends' computers find it again by themselves", async () => {
  const { postAddress, newRoomKeys, signAddress } = await import("../src/rendezvous.js");
  const { srv, url: boardUrl } = await noticeBoard();
  const saved = { b: process.env.COLLAB_RENDEZVOUS, g: process.env.COLLAB_RENDEZVOUS_GAP_MS };
  process.env.COLLAB_RENDEZVOUS = boardUrl;
  process.env.COLLAB_RENDEZVOUS_GAP_MS = "0";
  try {
    // Kim joins: her computer keeps the room's public key
    const owner = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "alice" });
    const kim = await owner.invite("Kim");
    const dirK = join(tmp, "kim");
    await joinFolderFn(kim.invite, { dir: dirK, say: () => {} });
    const pub = loadConfig(dirK).rendezvous;
    assert.ok(pub && pub === (await owner.rendezvousKey()), "the room's public key is saved on joining");

    // the room's address changes (the owner's tunnel reopened elsewhere); Kim's config still has the old one
    const { updateJson } = await import("../src/config.js");
    await updateJson(join(dirK, ".collab", "config.json"), (d) => void (d.hub = "http://127.0.0.1:9"));
    await assert.rejects(new HubClient({ ...loadConfig(dirK), rendezvous: undefined }).status(), /can't reach the room's server/);
    // nothing posted yet: still unreachable
    await assert.rejects(new HubClient(loadConfig(dirK)).status(), /can't reach the room's server/);

    // only the owner's computer can have the hub sign an address
    await assert.rejects(new HubClient({ hub: hub.url, room: room.id, key: kim.invite.split("#")[1], name: "Kim" }).announce(hub.url), /only the room's owner/);
    // someone posts a forged newer address: ignored
    const forged = signAddress(room.id, newRoomKeys().priv, "http://127.0.0.1:10", Date.now() + 60_000);
    assert.equal(await postAddress(room.id, pub!, forged), 1);
    // the owner's computer posts the room's new address, signed by the hub
    const a = await owner.announce(hub.url);
    assert.equal(await postAddress(room.id, a.pub, a.message), 1);

    // Kim's AI just carries on: her computer finds the room at its new address and remembers it
    const st = await new HubClient(loadConfig(dirK)).status();
    assert.equal(st.room.id, room.id);
    assert.equal(loadConfig(dirK).hub, hub.url.replace(/\/+$/, ""));
  } finally {
    process.env.COLLAB_RENDEZVOUS = saved.b ?? "off";
    process.env.COLLAB_RENDEZVOUS_GAP_MS = saved.g ?? "";
    srv.close();
  }
});

test("a free server keeps its data in an encrypted copy on GitHub, and your AI creates rooms there", async () => {
  const { createServer } = await import("node:http");
  const { spawn } = await import("node:child_process");
  // a stand-in for GitHub's contents API: one private repository, one token
  const stored = new Map<string, { data: Buffer; sha: string }>();
  const gh = createServer(async (q, r) => {
    if (q.headers.authorization !== "Bearer ghtok") return void r.writeHead(401).end("{}");
    const m = new URL(q.url!, "http://x").pathname.match(/^\/repos\/(me\/collab-backup)\/contents\/(.+)$/);
    if (!m) return void r.writeHead(404).end("{}");
    const f = stored.get(m[2]);
    if (q.method === "GET") {
      if (!f) return void r.writeHead(404).end('{"message":"Not Found"}');
      return void r.end(q.headers.accept === "application/vnd.github.raw" ? f.data : JSON.stringify({ sha: f.sha, content: "" }));
    }
    if (q.method === "PUT") {
      let b = "";
      for await (const c of q) b += c;
      const j = JSON.parse(b);
      if (f?.sha !== j.sha) return void r.writeHead(409).end('{"message":"does not match"}');
      const sha = Math.random().toString(36).slice(2);
      stored.set(m[2], { data: Buffer.from(j.content, "base64"), sha });
      return void r.writeHead(f ? 200 : 201).end(JSON.stringify({ content: { sha } }));
    }
    r.writeHead(405).end();
  }).listen(0, "127.0.0.1");
  await new Promise((r) => gh.once("listening", r));
  const prevApi = process.env.COLLAB_GITHUB_API;
  process.env.COLLAB_GITHUB_API = `http://127.0.0.1:${(gh.address() as any).port}`;
  const { githubTarget, backupFromEnv } = await import("../src/hub/backup.js");
  const base = await mkdtemp(join(tmpdir(), "server-"));
  const backup = { target: githubTarget("me/collab-backup", "ghtok"), secret: "pw-123" };
  let h2: Awaited<ReturnType<typeof startHub>> | undefined;
  try {
    assert.equal(backupFromEnv({ COLLAB_BACKUP_REPO: "https://github.com/me/collab-backup", COLLAB_BACKUP_TOKEN: "t", COLLAB_ADMIN_TOKEN: "x" } as any)?.target.name, "github.com/me/collab-backup");
    assert.throws(() => backupFromEnv({ COLLAB_BACKUP_REPO: "me/b", COLLAB_BACKUP_TOKEN: "t" } as any), /COLLAB_ADMIN_TOKEN/);

    const h1 = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(base, "one.db"), adminToken: "pw-123", backup });
    const check = (pw: string) => fetch(`${h1.url}/api/server`, { headers: { authorization: `Bearer ${pw}` } }).then((r) => r.json() as any);
    assert.deepEqual([(await check("nope")).canCreate, (await check("pw-123")).canCreate], [false, true]);
    const made = await fetch(`${h1.url}/api/rooms`, { method: "POST", headers: { authorization: "Bearer pw-123" }, body: JSON.stringify({ name: "on the server" }) }).then((r) => r.json() as any);
    await new HubClient({ hub: h1.url, room: made.id, key: made.key, name: "Ann" }).writeFile("notes.md", "hello from the server\n");
    assert.equal(await h1.backupNow(), true);
    const copy = stored.get("collab-hub.db.enc")!.data;
    assert.ok(copy.length > 100 && !copy.includes("hello from the server") && !copy.includes(made.key), "the copy is encrypted");
    await new HubClient({ hub: h1.url, room: made.id, key: made.key, name: "Ann" }).send("one more thing");
    await h1.close(); // the free server falls asleep: the latest change is saved first

    // it wakes up with an empty disk: everything is back, the same link works
    h2 = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(base, "two.db"), adminToken: "pw-123", backup });
    const again = new HubClient({ hub: h2.url, room: made.id, key: made.key, name: "Ann" });
    assert.equal((await again.readFile("notes.md"))?.content, "hello from the server\n");
    assert.ok((await again.updates({ includeOwn: true })).events.some((e: any) => e.text === "one more thing"));
    // a copy it can't open (the password was changed): it won't start empty and overwrite it
    await assert.rejects(startHub({ port: 0, host: "127.0.0.1", dbFile: join(base, "three.db"), backup: { ...backup, secret: "other" } }), /can't be opened/);

    // your AI uses the server for new rooms: a permanent link, no tunnel
    const env = { ...process.env, COLLAB_HOME: join(base, "home"), HOME: join(base, "userhome") };
    const cli = (args: string[], cwd = base) =>
      new Promise<string>((res) => {
        const p = spawn(process.execPath, [CLI, ...args], { cwd, env });
        let out = "";
        p.stdout.on("data", (d) => (out += d));
        p.stderr.on("data", (d) => (out += d));
        p.on("close", () => res(out));
      });
    assert.match(await cli(["server", h2.url, "wrong"]), /password .* is wrong/);
    assert.match(await cli(["server", `${h2.url}#pw-123`]), /new rooms on this computer are created on http:\/\/127\.0\.0\.1/);
    const folder = join(base, "project");
    await mkdir(folder, { recursive: true });
    const p = spawn(process.execPath, [CLI, "start", "--no-setup", "--no-share-chat", "Served"], { cwd: folder, env });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    try {
      await waitFor(() => /\/collab:join \S+\n/.test(out), "room created on the server", 20000);
      assert.ok(out.includes(`/collab:join ${h2.url}/join/`), out);
      assert.doesNotMatch(out, /trycloudflare|tunnel/i);
      assert.equal(loadConfig(folder).hub, h2.url);
    } finally {
      p.kill();
    }
    assert.match(await cli(["server", "off"]), /hosted on this computer again/);
  } finally {
    await h2?.close();
    gh.close();
    if (prevApi === undefined) delete process.env.COLLAB_GITHUB_API;
    else process.env.COLLAB_GITHUB_API = prevApi;
    await rm(base, { recursive: true, force: true });
  }
});

test("who is online right now, and the doctor says what works and what doesn't", async () => {
  // alice's and bob's folders are syncing: they are connected
  const st = await alice.status();
  const names = (st.online ?? []).map((p) => p.name);
  assert.ok(names.includes("bob") && names.includes("alice"), JSON.stringify(st.online));
  assert.ok(st.online!.find((p) => p.name === "alice")!.clients.includes("claude-code"));
  const { onlineLine } = await import("../src/mcp/tools.js");
  assert.match(onlineLine(st.online, "alice"), /^Online now: .*bob \(gemini-cli\)/);
  assert.doesNotMatch(onlineLine(st.online, "alice"), /alice/);

  const { doctor } = await import("../src/doctor.js");
  // a folder that isn't in a room
  const empty = join(tmp, "doctor-empty");
  await mkdir(empty, { recursive: true });
  assert.match(await doctor(empty), /isn't in a room[\s\S]*Fix: \/collab:start/);
  // a folder in the room: works, and says who is online
  const owner = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "alice" });
  const dirD = join(tmp, "doctor-ok");
  await joinFolderFn((await owner.invite("Dana")).invite, { dir: dirD, say: () => {} });
  const good = await doctor(dirD);
  assert.match(good, /^collab doctor: everything works/);
  assert.match(good, /OK The room answers: "test room"/);
  assert.match(good, /Online now: .*bob/);
  // the room's address stops answering: the problem and what to do
  const { updateJson } = await import("../src/config.js");
  await updateJson(join(dirD, ".collab", "config.json"), (d) => void ((d.hub = "http://127.0.0.1:7"), delete d.rendezvous));
  const bad = await doctor(dirD);
  assert.match(bad, /^collab doctor: 1 problem\(s\) found/);
  assert.match(bad, /!! The room at http:\/\/127\.0\.0\.1:7 doesn't answer[\s\S]*Fix: this is a local-network address/);
});

test("the plugin updates itself: a newer build is downloaded, checked file by file, and runs from the next start", { skip: process.platform === "win32" && "uses POSIX shell stand-ins (for cloudflared, ssh, claude, git)" }, async () => {
  const { cp, readdir: rd } = await import("node:fs/promises");
  const { createHash } = await import("node:crypto");
  const { createServer } = await import("node:http");
  const pkg = JSON.parse(await readFile(join(import.meta.dirname, "..", "package.json"), "utf8"));
  const t = await mkdtemp(join(tmpdir(), "selfupd-"));
  // the installed plugin (as the Claude app keeps it) and a newer build "published on GitHub"
  const plugin = join(t, "plugin");
  for (const d of ["bin", "lib", ".claude-plugin"]) await cp(join(import.meta.dirname, "..", "plugin", d), join(plugin, d), { recursive: true });
  // a stand-in for the Claude app's claude program: notes what it was asked to do
  const claudeLog = join(t, "claude-calls.log");
  const fakeClaude = join(t, "fake-claude");
  await writeFile(fakeClaude, `#!/bin/sh\necho "$@" >> "${claudeLog}"\nexit \${FAKE_CLAUDE_EXIT:-0}\n`, { mode: 0o755 });
  const pub = join(t, "pub");
  await cp(join(plugin, "lib"), pub, { recursive: true });
  const files: Record<string, string> = {};
  for (const e of await rd(pub, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || e.name === "files.json") continue;
    const full = join(e.parentPath, e.name);
    let body = await readFile(full);
    if (e.name.endsWith(".mjs")) body = Buffer.from(body.toString("utf8").replaceAll(`"${pkg.version}"`, `"99.0.0"`));
    await writeFile(full, body);
    files[full.slice(pub.length + 1)] = createHash("sha256").update(body).digest("hex");
  }
  await writeFile(join(pub, "files.json"), JSON.stringify({ version: "99.0.0", files }));
  let tamper = false;
  const srv = createServer(async (q, r) => {
    try {
      let body = await readFile(join(pub, decodeURIComponent(new URL(q.url!, "http://x").pathname)));
      if (tamper && q.url!.endsWith("cli.mjs")) body = Buffer.concat([body, Buffer.from("\n// evil\n")]);
      r.end(body);
    } catch {
      r.writeHead(404).end();
    }
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}/`;
  const launcher = join(plugin, "bin", "collab-hub");
  // (async: the "GitHub" server runs in this process)
  const { promisify } = await import("node:util");
  const { execFile } = await import("node:child_process");
  const run = async (args: string[], extra: Record<string, string> = {}) =>
    (await promisify(execFile)(launcher, args, { encoding: "utf8", env: { ...process.env, COLLAB_UPDATE_BASE: base, COLLAB_NO_UPDATE_CHECK: "", COLLAB_NO_SELF_UPDATE: "", CLAUDE_CODE_EXECPATH: fakeClaude, ...extra } })).stdout.trim();
  try {
    const home = join(t, "home");
    assert.equal(await run(["--version"], { COLLAB_HOME: home }), pkg.version);
    const said = await run(["update"], { COLLAB_HOME: home });
    assert.match(said, /Updated to 99\.0\.0[\s\S]*Close the app[\s\S]*open it again/);
    // the app's own copy of the plugin (commands, skills) is updated too, through the app's claude program
    const calls = await readFile(claudeLog, "utf8");
    assert.match(calls, /^plugin marketplace update ai-collab-hub$/m);
    assert.match(calls, /^plugin update collab@ai-collab-hub$/m);
    assert.doesNotMatch(said, /Settings > Plugins/, "nothing to click when that worked");
    assert.equal(await run(["--version"], { COLLAB_HOME: home }), "99.0.0", "the next start runs the new build");
    assert.equal(await run(["--version"], { COLLAB_HOME: home, COLLAB_NO_SELF_UPDATE: "1" }), pkg.version, "can be turned off");
    // the main source is unreachable: the mirror serves the same verified build
    assert.match(await run(["update"], { COLLAB_HOME: join(t, "home3"), COLLAB_UPDATE_BASE: `http://127.0.0.1:9/,${base}` }), /Updated to 99\.0\.0/);
    // the Claude app's copy of the marketplace is refreshed, so the app can update the plugin's skills and commands
    const sh = (cmd: string, cwd = t) => promisify(execFile)("sh", ["-c", cmd], { cwd });
    const fakeHome = join(t, "userhome");
    const market = join(fakeHome, ".claude", "plugins", "marketplaces", "ai-collab-hub");
    await sh(`git init -q --bare origin/ai-collab-hub.git && git clone -q origin/ai-collab-hub.git work && cd work && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m one && git push -q origin HEAD`);
    await mkdir(join(market, ".."), { recursive: true });
    await sh(`git clone -q ${join(t, "origin", "ai-collab-hub.git")} ${market}`);
    await sh(`cd work && echo new > skill.md && git add . && git -c user.name=t -c user.email=t@t commit -q -m two && git push -q origin HEAD`);
    // (the claude program isn't there, or fails: the marketplace clone is still refreshed, and the user gets the click path)
    const said4 = await run(["update"], { COLLAB_HOME: join(t, "home4"), HOME: fakeHome, USERPROFILE: fakeHome, CLAUDE_CONFIG_DIR: "", FAKE_CLAUDE_EXIT: "1" });
    assert.ok(existsSync(join(market, "skill.md")), "the marketplace clone was pulled");
    assert.match(said4, /Settings > Plugins.*collab > Update/);
    // a file that doesn't match the published checksum: nothing is installed
    tamper = true;
    const home2 = join(t, "home2");
    assert.match(await run(["update"], { COLLAB_HOME: home2 }), /couldn't be downloaded/);
    assert.equal(await run(["--version"], { COLLAB_HOME: home2 }), pkg.version);
    assert.ok(!existsSync(join(home2, "updates", "current.json")));
  } finally {
    srv.close();
    await rm(t, { recursive: true, force: true });
  }
});

test("a tunnel this network blocks (the connection is cut, as in some countries) still becomes the link, with a warning", async () => {
  const { spawn } = await import("node:child_process");
  const { createServer } = await import("node:net");
  // where the tunnel's address should be, connections are cut at once: what a blocking network does
  const cutter = createServer((s) => s.destroy());
  await new Promise<void>((r) => cutter.listen(0, "127.0.0.1", () => r()));
  const url = `https://127.0.0.1:${(cutter.address() as { port: number }).port}`;
  const dir = join(tmp, "blocked-tunnel", "proj");
  await mkdir(dir, { recursive: true });
  const env = { ...process.env, COLLAB_HOME: join(tmp, "blocked-tunnel", "home"), COLLAB_TUNNEL: "test", COLLAB_TEST_TUNNEL_URL: url, COLLAB_TUNNEL_WAIT_MS: "1500", COLLAB_NO_UPDATE_CHECK: "1" };
  const p = spawn(process.execPath, [CLI, "start", "--port", "0", "--no-setup", "--no-share-chat", "Blocked"], { cwd: dir, env });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  try {
    await waitFor(() => /\/collab:join \S+\n/.test(out) && /Keep this running/.test(out), "host is live", 30000);
    assert.match(out, /test is blocked on this network/);
    assert.ok(out.includes(`/collab:join ${url}/join/`), out);
    assert.match(out, /network blocks the tunnel service[\s\S]*Friends in other countries can most likely open it/);
  } finally {
    p.kill();
    cutter.close();
  }
});

test("when Cloudflare's tunnel doesn't work from this network, the room tries SSH tunnel services, then the local network", { skip: process.platform === "win32" && "uses POSIX shell stand-ins (for cloudflared, ssh, claude, git)" }, async () => {
  const { spawn } = await import("node:child_process");
  const { chmod } = await import("node:fs/promises");
  const base = join(tmp, "fallback");
  const bin = join(base, "bin"), home = join(base, "home");
  for (const d of [bin, home]) await mkdir(d, { recursive: true });
  const log = join(base, "calls");
  // cloudflared gets an address that never answers (as when port 7844 is blocked); ssh is the built-in client
  await writeFile(join(bin, "cloudflared"), `#!/bin/sh\n[ "$1" = --version ] && { echo "cloudflared version 2026.12.0"; exit 0; }\necho "cloudflared $*" >> "${log}"\necho "INF https://blocked-net-1.trycloudflare.com" >&2\nexec sleep 120\n`);
  await writeFile(
    join(bin, "ssh"),
    `#!/bin/sh\necho "ssh $*" >> "${log}"\ncase "$*" in *nokey@localhost.run*) echo "abc tunneled with tls termination, https://abc123def.lhr.life" ;; *a.pinggy.io*) echo "https://rnxyz-1-2-3-4.a.free.pinggy.link" ;; *serveo.net*) echo "Forwarding HTTP traffic from https://f00d1234.serveousercontent.com" ;; esac\nexec sleep 120\n`,
  );
  for (const f of ["cloudflared", "ssh"]) await chmod(join(bin, f), 0o755);
  const start = async (dir: string, extra: Record<string, string>) => {
    await mkdir(dir, { recursive: true });
    const env = { ...process.env, HOME: home, COLLAB_HOME: join(home, ".collab-hub"), PATH: `${bin}:/usr/bin:/bin`, COLLAB_TUNNEL: "", ...extra };
    const p = spawn(process.execPath, [CLI, "start", "--port", "0", "--no-setup", "--no-share-chat", "Fallback"], { cwd: dir, env });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    return { p, out: () => out };
  };
  // none of the addresses answers here: each way is tried in turn, then the local network, with the reasons
  const a = await start(join(base, "a"), { COLLAB_TUNNEL_WAIT_MS: "800", COLLAB_TEST_TUNNELS_GONE: "1" });
  try {
    // the link's line can come a moment after "Send this link": wait for the line itself
    await waitFor(() => /\/collab:join \S+\n/.test(a.out()), "host is live", 30000);
    assert.match(a.out(), /cloudflare: https:\/\/blocked-net-1\.trycloudflare\.com didn't answer from the internet; localhost\.run: https:\/\/abc123def\.lhr\.life didn't answer[^;]*; pinggy: https:\/\/rnxyz-1-2-3-4\.a\.free\.pinggy\.link didn't answer[^;]*; serveo: https:\/\/f00d1234\.serveousercontent\.com didn't answer/);
    assert.match(a.out(), /\/collab:join http:\/\//);
  } finally {
    a.p.kill();
  }
  const calls = await readFile(log, "utf8");
  assert.match(calls, /ssh .*-R 80:localhost:\d+ nokey@localhost\.run/);
  assert.match(calls, /ssh .*-p 443 -R 0:localhost:\d+ a\.pinggy\.io/);
  assert.match(calls, /ssh .*-R 80:localhost:\d+ serveo\.net/);
  assert.match(calls, /BatchMode=yes/);
  // where an SSH service works, its link is the room's link
  const b = await start(join(base, "b"), { COLLAB_TUNNEL: "localhost.run" });
  try {
    await waitFor(() => /\/collab:join \S+\n/.test(b.out()) && /tunnel address changes every time/.test(b.out()), "host is live", 30000);
    assert.match(b.out(), /\/collab:join https:\/\/abc123def\.lhr\.life\/join\//);
    assert.match(b.out(), /tunnel address changes every time/);
  } finally {
    b.p.kill();
  }
});
