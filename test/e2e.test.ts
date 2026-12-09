import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startHub } from "../src/hub/server.js";
import { HubClient, createRoom, makeInvite, parseInvite } from "../src/client.js";
import { FolderSync } from "../src/sync.js";
import { saveConfig } from "../src/config.js";
import { ConflictError } from "../src/api.js";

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
/** Run the Claude Code hook as Claude Code would (async: the hub lives in this process). */
async function runHook(cwd: string, event: string, transcript?: string): Promise<string> {
  const { spawn } = await import("node:child_process");
  return new Promise<string>((resolve, reject) => {
    const p = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), join(import.meta.dirname, "..", "src", "cli.ts"), "hook"]);
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("error", reject).on("close", () => resolve(out));
    p.stdin.end(JSON.stringify({ hook_event_name: event, cwd, ...(transcript ? { transcript_path: transcript } : {}) }));
  });
}

const read = (p: string) => readFile(p, "utf8").catch(() => null);
const text = (r: any) => r.content.map((c: any) => c.text).join("\n") as string;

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
    "collab_chat_history", "collab_delete_file", "collab_diff", "collab_list_files", "collab_log_chat",
    "collab_memory_read", "collab_memory_update", "collab_read_file", "collab_send", "collab_status",
    "collab_updates", "collab_write_file",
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
  assert.match(syncA.notices.join("\n"), /Conflict on src\/app.ts/);
});

test("the local stdio MCP server works (Claude Code / Gemini CLI / Cursor path)", async () => {
  const dirC = join(tmp, "c");
  await mkdir(dirC, { recursive: true });
  await saveConfig(dirC, { hub: hub.url, room: room.id, key: room.key, name: "dave" });
  const mcp = new Client({ name: "claude-code", version: "1" });
  await mcp.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["--import", import.meta.resolve("tsx"), join(import.meta.dirname, "..", "src", "cli.ts"), "mcp"],
      cwd: dirC,
      stderr: "ignore",
    }),
  );
  assert.match(mcp.getInstructions() ?? "", /live-synced/);
  const st = text(await mcp.callTool({ name: "collab_status", arguments: {} }));
  assert.match(st, /you are "dave"/);
  // the folder is live-synced, so the shared files show up on disk
  await waitFor(async () => (await read(join(dirC, "README.md"))) === "# Project\n", "README synced into dave's folder", 8000);
  await mcp.callTool({ name: "collab_send", arguments: { message: "hi from dave" } });
  const ev = (await alice.updates({ reader: "alice:agent" })).events.find((e) => e.text === "hi from dave");
  assert.equal(ev?.client, "claude-code", "client name is taken from the MCP handshake");
  await mcp.close();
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
