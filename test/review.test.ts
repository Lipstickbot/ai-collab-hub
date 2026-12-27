// Send mode and proposals: changes sent for review, applied or rejected by a teammate; and notifications.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startHub } from "../src/hub/server.js";
import { HubClient, createRoom } from "../src/client.js";
import { HubError } from "../src/api.js";
import { FolderSync, pendingChanges } from "../src/sync.js";
import { Notifier, summarize } from "../src/notify.js";
import { joinPage } from "../src/hub/page.js";

let tmp: string;
let hub: Awaited<ReturnType<typeof startHub>>;

async function waitFor(what: string, fn: () => Promise<boolean> | boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out waiting for: ${what}`);
}

before(async () => {
  tmp = await mkdtemp(join(tmpdir(), "collab-review-"));
  process.env.COLLAB_HOME = join(tmp, "home");
  hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "hub.db") });
});
after(async () => {
  await hub?.close();
  await rm(tmp, { recursive: true, force: true });
});

async function team() {
  const room = await createRoom(hub.url, "review");
  const as = (name: string) => new HubClient({ hub: hub.url, room: room.id, key: room.key, name });
  return { room, alice: as("alice"), bob: as("bob"), carol: as("carol") };
}

test("changes sent for review reach the files only when a teammate applies them, and everyone is told", async () => {
  const { alice, bob } = await team();
  await alice.writeFile("menu.md", "soup\nbread\n");
  await alice.writeFile("old.txt", "remove me\n");
  const since = (await bob.status()).lastSeq;

  const p = await bob.propose("Add tea, drop old file", [
    { path: "menu.md", content: "soup\nbread\ntea\n", baseVersion: 1 },
    { path: "prices.md", content: "tea: 2\n", baseVersion: 0 },
    { path: "old.txt", content: null, baseVersion: 1 },
  ]);
  assert.equal(p.status, "open");
  assert.deepEqual(p.files.map((f) => [f.path, f.deleted]), [["menu.md", false], ["prices.md", false], ["old.txt", true]]);
  // nothing changed yet
  assert.equal((await alice.readFile("menu.md"))!.content, "soup\nbread\n");
  assert.equal(await alice.readFile("prices.md"), null);
  // everyone hears about it
  const told = (await alice.updates({ since })).events.map((e) => e.text ?? "");
  assert.ok(told.some((t) => /^\[proposal #1\] bob sent 3 files for review: "Add tea, drop old file"/.test(t)), told.join("\n"));

  assert.deepEqual((await alice.proposals()).map((x) => x.id), [p.id]);
  const d = await alice.proposal(p.id);
  assert.match(d.changes[0].diff, /\+tea/);
  assert.match(d.changes[2].diff, /-remove me/);

  // a second pair of eyes: the author can't apply their own
  await assert.rejects(bob.decideProposal(p.id, "apply"), (e) => e instanceof HubError && e.status === 403);
  const done = await alice.decideProposal(p.id, "apply");
  assert.equal(done.status, "applied");
  assert.equal(done.decidedBy, "alice");
  assert.equal((await bob.readFile("menu.md"))!.content, "soup\nbread\ntea\n");
  assert.equal((await bob.readFile("prices.md"))!.content, "tea: 2\n");
  assert.equal(await bob.readFile("old.txt"), null);
  assert.match((await bob.history("menu.md"))[0].summary ?? "", /^proposal #1 by bob: Add tea/);
  const after = (await bob.updates({ since })).events.map((e) => e.text ?? "");
  assert.ok(after.some((t) => /^\[proposal #1\] alice applied bob's "Add tea, drop old file" \(3 files\)/.test(t)));
  // decided once
  await assert.rejects(alice.decideProposal(p.id, "reject"), (e) => e instanceof HubError && e.status === 409);
  assert.deepEqual(await alice.proposals(), []);
  assert.equal((await alice.proposals({ all: true }))[0].status, "applied");
});

test("rejecting says why; only the author withdraws; secrets are refused when sending", async () => {
  const { alice, bob, carol } = await team();
  const a = await bob.propose("Try a new title", [{ path: "README.md", content: "# New\n", baseVersion: 0 }]);
  const r = await carol.decideProposal(a.id, "reject", "keep the old one");
  assert.equal(r.status, "rejected");
  assert.equal(r.note, "keep the old one");
  const told = (await alice.updates({ since: 0 })).events.map((e) => e.text ?? "");
  assert.ok(told.some((t) => t === `[proposal #1] carol rejected bob's "Try a new title": keep the old one`));
  assert.equal(await alice.readFile("README.md"), null);

  const b = await bob.propose("Second go", [{ path: "README.md", content: "# Newer\n", baseVersion: 0 }]);
  await assert.rejects(alice.decideProposal(b.id, "withdraw"), (e) => e instanceof HubError && e.status === 403);
  assert.equal((await bob.decideProposal(b.id, "withdraw")).status, "withdrawn");

  await assert.rejects(
    bob.propose("config", [{ path: "config.js", content: `const key = "sk-ant-api03-${"a".repeat(80)}";\n`, baseVersion: 0 }]),
    (e) => e instanceof HubError && e.status === 422,
  );
  await assert.rejects(
    bob.propose("huge picture", [{ path: "big.png", content: Buffer.alloc(1024 * 1024 + 1).toString("base64"), binary: true, baseVersion: 0 }]),
    (e) => e instanceof HubError && e.status === 413,
  );
});

test("applying merges with changes made since in other places, and refuses (writing nothing) when they clash", async () => {
  const { alice, bob } = await team();
  await alice.writeFile("a.txt", "1\n2\n3\n4\n5\n");
  await alice.writeFile("b.txt", "x\n");
  const p = await bob.propose("Edit the end", [{ path: "a.txt", content: "1\n2\n3\n4\nfive\n", baseVersion: 1 }]);
  await alice.writeFile("a.txt", "one\n2\n3\n4\n5\n", { baseVersion: 1 }); // the top changed meanwhile
  await alice.decideProposal(p.id, "apply");
  assert.equal((await alice.readFile("a.txt"))!.content, "one\n2\n3\n4\nfive\n");

  const q = await bob.propose("Clash", [
    { path: "b.txt", content: "y\n", baseVersion: 1 },
    { path: "c.txt", content: "new\n", baseVersion: 0 },
  ]);
  await alice.writeFile("b.txt", "z\n", { baseVersion: 1 });
  await assert.rejects(alice.decideProposal(q.id, "apply"), (e) => e instanceof HubError && e.status === 409 && /b\.txt/.test(e.message));
  assert.equal(await alice.readFile("c.txt"), null, "nothing of it was written");
  const still = (await alice.proposals())[0];
  assert.equal(still.status, "open");
  assert.match(still.note, /b\.txt/);
});

test("send mode: a folder's changes wait here, go out as a proposal, and the folder is in step once it's applied", async () => {
  const { room, alice, bob } = await team();
  await bob.writeFile("page.html", "<h1>Hi</h1>\n");
  await bob.writeFile("gone.txt", "bye\n");
  const dir = join(tmp, "send-a");
  await mkdir(dir, { recursive: true });
  let sendMode = false;
  const sa = new FolderSync(alice, room.id, dir, { rescanMs: 200, debounceMs: 50, sendMode: () => sendMode });
  await sa.start();
  try {
    await waitFor("files here", async () => (await readFile(join(dir, "page.html"), "utf8").catch(() => "")) === "<h1>Hi</h1>\n");
    await waitFor("gone.txt here", async () => !!(await readFile(join(dir, "gone.txt"), "utf8").catch(() => "")));
    sendMode = true;
    await writeFile(join(dir, "page.html"), "<h1>Hello</h1>\n");
    await writeFile(join(dir, "new.css"), "h1 { color: red }\n");
    await unlink(join(dir, "gone.txt"));
    await new Promise((r) => setTimeout(r, 800)); // a few rescans
    assert.equal((await bob.readFile("page.html"))!.content, "<h1>Hi</h1>\n", "held back in send mode");
    assert.equal(await bob.readFile("new.css"), null);
    assert.ok(await bob.readFile("gone.txt"));
    // teammates' changes still arrive
    await bob.writeFile("notes.md", "from bob\n");
    await waitFor("bob's note here", async () => (await readFile(join(dir, "notes.md"), "utf8").catch(() => "")) === "from bob\n");

    // caught between a teammate's file reaching the disk and being recorded: still not this person's change
    const record = join(dir, ".collab", "sync-state.json");
    await waitFor("recorded", async () => !!JSON.parse(await readFile(record, "utf8")).files["notes.md"]);
    const state = JSON.parse(await readFile(record, "utf8"));
    delete state.files["notes.md"];
    await writeFile(record, JSON.stringify(state));
    const { files } = await pendingChanges(dir, undefined, alice);
    assert.deepEqual(files.map((f) => [f.path, f.content === null ? null : f.baseVersion]).sort(), [["gone.txt", null], ["new.css", 0], ["page.html", 1]]);
    const p = await alice.propose("Greeting and colours", files);
    await bob.decideProposal(p.id, "apply");
    assert.equal((await bob.readFile("page.html"))!.content, "<h1>Hello</h1>\n");
    assert.equal(await bob.readFile("gone.txt"), null);
    await waitFor("nothing left to send", async () => (await pendingChanges(dir)).files.length === 0);

    // back to live: what was changed meanwhile goes out by itself
    await writeFile(join(dir, "late.txt"), "late\n");
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(await bob.readFile("late.txt"), null);
    sendMode = false;
    await waitFor("late.txt shared once live", async () => (await bob.readFile("late.txt"))?.content === "late\n");
  } finally {
    await sa.stop();
  }
});

test("a web AI sends files for review through MCP, and a teammate's AI applies them", async () => {
  const { room, alice } = await team();
  await alice.writeFile("index.html", "<p>old</p>\n");
  const connect = async (name: string) => {
    const c = new Client({ name: "t", version: "1" });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${hub.url}/mcp/${room.id}/${room.key}?name=${name}&client=chatgpt`)));
    return c;
  };
  const gpt = await connect("dana");
  const claude = await connect("alice");
  try {
    const text = (r: any) => r.content.map((c: any) => c.text).join("\n");
    const sent = text(await gpt.callTool({ name: "collab_send_changes", arguments: { title: "New text", files: [{ path: "index.html", content: "<p>new</p>\n" }] } }));
    assert.match(sent, /proposal #1/);
    assert.equal((await alice.readFile("index.html"))!.content, "<p>old</p>\n");
    const list = text(await claude.callTool({ name: "collab_proposals", arguments: {} }));
    assert.match(list, /#1 \[open\] "New text" by dana, [\d-]+ [\d:]+: index\.html/);
    const shown = text(await claude.callTool({ name: "collab_proposals", arguments: { id: 1 } }));
    assert.match(shown, /\+<p>new<\/p>/);
    const r = text(await claude.callTool({ name: "collab_review", arguments: { id: 1, action: "apply" } }));
    assert.match(r, /is applied/);
    assert.equal((await alice.readFile("index.html"))!.content, "<p>new</p>\n");
    // the news tells every AI to bring it up with its user
    const news = text(await gpt.callTool({ name: "collab_updates", arguments: {} }));
    assert.match(news, /\[proposal #1\] alice applied dana's "New text"/);
  } finally {
    await gpt.close();
    await claude.close();
  }
});

test("notifications: teammates' news gathered into one, own changes left out, shown once per room", async () => {
  const log = join(tmp, "notes.log");
  process.env.COLLAB_NOTIFY_LOG = log;
  delete process.env.COLLAB_NO_NOTIFY;
  try {
    const ev = (seq: number, author: string, type: any, extra: any = {}) => ({ seq, room: "r", author, client: null, ts: new Date().toISOString(), type, text: null, path: null, version: null, ...extra });
    const n1 = new Notifier("room-x", "alice", "shop", 30);
    const n2 = new Notifier("room-x", "alice", "shop", 30); // a second AI window of the same person
    const events = [
      ev(1, "bob", "file_put", { path: "a.js", version: 2 }),
      ev(2, "bob", "file_put", { path: "b.js", version: 1 }),
      ev(3, "alice", "file_put", { path: "mine.js", version: 1 }),
      ev(4, "carol", "message", { text: "lunch?" }),
      ev(5, "bob", "chat_ai", { text: "thinking" }),
    ];
    for (const e of events) {
      n1.push(e as any);
      n2.push(e as any);
    }
    await waitFor("shown", async () => !!(await readFile(log, "utf8").catch(() => "")));
    await new Promise((r) => setTimeout(r, 200));
    const shown = (await readFile(log, "utf8")).trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(shown.length, 1, "once, though two windows saw it");
    assert.equal(shown[0].title, "bob, carol · shop");
    assert.equal(shown[0].body, "carol: lunch?\n2 files changed: a.js, b.js");

    const p = summarize([ev(9, "bob", "message", { text: `[proposal #2] bob sent 1 file for review: "Fix" (x.js). Apply it or reject it: collab_review, or the Proposals tab on the room's page.` }) as any], "shop")!;
    assert.equal(p.title, "Changes to review · shop");
    assert.equal(p.body, `[proposal #2] bob sent 1 file for review: "Fix" (x.js).`);
    // old history (joining a room) isn't put on the screen
    const n3 = new Notifier("room-y", "alice", "shop", 30);
    n3.push(ev(1, "bob", "message", { text: "a year ago", ts: "2025-01-01T00:00:00.000Z" }) as any);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal((await readFile(log, "utf8")).trim().split("\n").length, 1);
  } finally {
    delete process.env.COLLAB_NOTIFY_LOG;
  }
});

test("the room page has the proposals tab, browser notifications and tasks by person", () => {
  const html = joinPage("r1", "http://x");
  assert.match(html, /data-tab="proposals"/);
  assert.match(html, /id="notifyBtn"/);
  assert.match(html, /id="byPerson"/);
  assert.match(html, /"Proposals": "Предложения"/);
});
