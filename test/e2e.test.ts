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
  assert.deepEqual(files, [".gitignore", "src/app.ts"]);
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
    "collab_delete_file", "collab_diff", "collab_list_files", "collab_read_file",
    "collab_send", "collab_status", "collab_updates", "collab_write_file",
  ]);

  const upd = text(await mcp.callTool({ name: "collab_updates", arguments: {} }));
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
