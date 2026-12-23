// What goes wrong on real computers: files that can't be written, text in another encoding, a room that stops
// answering, a settings file caught half-written. Nothing may be lost, and the user's AI may not be held up.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHub } from "../src/hub/server.js";
import { HubClient, createRoom } from "../src/client.js";
import { HubError } from "../src/api.js";
import { FolderSync } from "../src/sync.js";
import { saveConfig, updateJson } from "../src/config.js";
import { handleCapture } from "../src/capture.js";

let tmp: string;
let hub: Awaited<ReturnType<typeof startHub>>;
let room: { id: string; key: string };

async function waitFor(what: string, fn: () => Promise<boolean> | boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out waiting for: ${what}`);
}

before(async () => {
  tmp = await mkdtemp(join(tmpdir(), "collab-robust-"));
  hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "hub.db") });
  room = await createRoom(hub.url, "robust room");
});
after(async () => {
  await hub?.close();
  await rm(tmp, { recursive: true, force: true });
});

test("a teammate's change that can't be written here is not overwritten later, and arrives once it can be", async () => {
  const alice = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "alice" });
  const bob = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "bob" });
  const dirA = join(tmp, "lock-a");
  await mkdir(dirA, { recursive: true });
  const sa = new FolderSync(alice, room.id, dirA, { rescanMs: 300, debounceMs: 50 });
  await sa.start();
  try {
    await bob.writeFile("notes/plan.md", "v1\n", { baseVersion: 0 });
    await waitFor("plan v1 here", async () => (await readFile(join(dirA, "notes", "plan.md"), "utf8").catch(() => "")) === "v1\n");
    // the file can't be replaced right now (on Windows: an editor or antivirus has it open; here: a folder is in the
    // way of the copy it is written through). One step, so the sync never sees the file missing.
    await mkdir(join(dirA, "notes", "plan.md.collab-tmp"));
    await bob.writeFile("notes/plan.md", "v2 from bob\n", { baseVersion: 1 });
    await new Promise((r) => setTimeout(r, 1200));
    // bob's version is still the room's: nothing old was uploaded over it
    assert.equal((await bob.readFile("notes/plan.md"))!.content, "v2 from bob\n");
    // the obstacle goes away: the change arrives without anyone doing anything
    assert.equal(await readFile(join(dirA, "notes", "plan.md"), "utf8"), "v1\n", "the old version stays until it can be replaced");
    await rm(join(dirA, "notes", "plan.md.collab-tmp"), { recursive: true });
    await waitFor("bob's v2 written here", async () => (await readFile(join(dirA, "notes", "plan.md"), "utf8").catch(() => "")) === "v2 from bob\n");
    assert.equal((await bob.readFile("notes/plan.md"))!.content, "v2 from bob\n");
  } finally {
    await sa.stop();
  }
});

test("text in another encoding (Windows-1251) isn't shared as broken letters, but byte for byte", async () => {
  const carol = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "carol" });
  const dirC = join(tmp, "enc-c");
  await mkdir(dirC, { recursive: true });
  // "Привет" in Windows-1251, and a normal UTF-8 file next to it
  await writeFile(join(dirC, "old.txt"), Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x0a]));
  await writeFile(join(dirC, "new.txt"), "Привет\n");
  const logs: string[] = [];
  const sc = new FolderSync(carol, room.id, dirC, { rescanMs: 60_000, debounceMs: 50, log: (m) => logs.push(m) });
  await sc.start();
  try {
    assert.equal((await carol.readFile("new.txt"))!.content, "Привет\n");
    const old = (await carol.readFile("old.txt"))!;
    assert.equal(old.binary, true, "not sent as broken text");
    assert.deepEqual([...Buffer.from(old.content, "base64")], [0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x0a]);
    assert.deepEqual([...(await readFile(join(dirC, "old.txt")))], [0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x0a], "the file itself is untouched");
  } finally {
    await sc.stop();
  }
});

test("a room that stops answering is given up on quickly, instead of hanging", async () => {
  // a server that accepts the connection and then says nothing (a blocked address, a dead tunnel)
  const silent = createServer(() => {}).listen(0, "127.0.0.1");
  await new Promise((r) => silent.once("listening", r));
  const prev = HubClient.timeoutMs;
  HubClient.timeoutMs = 400;
  try {
    const c = new HubClient({ hub: `http://127.0.0.1:${(silent.address() as any).port}`, room: room.id, key: room.key, name: "x" });
    const t0 = Date.now();
    await assert.rejects(c.status(), (e) => e instanceof HubError && e.status === 0 && /can't reach/.test(e.message));
    assert.ok(Date.now() - t0 < 3000, `took ${Date.now() - t0} ms`);
    // a long poll gets its wait on top of the limit
    const t1 = Date.now();
    await assert.rejects(c.updates({ wait: 1 }), (e) => e instanceof HubError && e.status === 0);
    assert.ok(Date.now() - t1 >= 1300, "a long poll isn't cut off before its wait");
    // the caller stopping a request is not "the room is down"
    const ac = new AbortController();
    const p = c.updates({ wait: 5 }, ac.signal);
    setTimeout(() => ac.abort(), 100);
    await assert.rejects(p, (e: any) => !(e instanceof HubError));
  } finally {
    HubClient.timeoutMs = prev;
    silent.close();
  }
});

test("while the room is down, the AI isn't held up on each message, and the conversation is shared once it's back", async () => {
  const silent = createServer(() => {}).listen(0, "127.0.0.1");
  await new Promise((r) => silent.once("listening", r));
  const dirD = join(tmp, "hook-d");
  await mkdir(dirD, { recursive: true });
  await saveConfig(dirD, { hub: `http://127.0.0.1:${(silent.address() as any).port}`, room: room.id, key: room.key, name: "dora" });
  const tr = join(tmp, "dora.jsonl");
  const L = (o: any) => JSON.stringify(o) + "\n";
  await writeFile(tr, L({ type: "user", origin: { kind: "human" }, message: { content: "Plan the database tables" } }) + L({ type: "assistant", message: { content: [{ type: "text", text: "Three tables: users, rooms, files." }] } }));
  const prev = HubClient.timeoutMs;
  HubClient.timeoutMs = 400;
  try {
    const hook = () => handleCapture("claude-code", { hook_event_name: "UserPromptSubmit", cwd: dirD, transcript_path: tr });
    const t0 = Date.now();
    assert.equal(await hook(), "");
    const first = Date.now() - t0;
    // the next messages don't even try for a minute
    const t1 = Date.now();
    assert.equal(await hook(), "");
    assert.ok(Date.now() - t1 < 200, `second message took ${Date.now() - t1} ms (first ${first} ms)`);
    // the room is back (here: its address is fixed, and the minute is over)
    await updateJson(join(dirD, ".collab", "config.json"), (d) => void (d.hub = hub.url));
    await rm(join(dirD, ".collab", "room-unreachable"));
    await hook();
    const hist = await new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "x" }).chatHistory({ author: "dora" });
    assert.ok(hist.some((e) => /Plan the database tables/.test(e.text ?? "")), "the turn from while the room was down is shared now");
    assert.ok(hist.some((e) => /Three tables/.test(e.text ?? "")));
    // and only once
    await hook();
    const again = await new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "x" }).chatHistory({ author: "dora" });
    assert.equal(again.length, hist.length);
  } finally {
    HubClient.timeoutMs = prev;
    silent.close();
  }
});

test("a settings file that can't be read is never replaced by a nearly empty one", async () => {
  const f = join(tmp, "cfg", "config.json");
  await mkdir(join(tmp, "cfg"), { recursive: true });
  await writeFile(f, '{"hub":"https://x", "room":"r", "ke');
  await assert.rejects(updateJson(f, (d) => void (d.publicHub = "https://y")), /can't read/);
  assert.equal(await readFile(f, "utf8"), '{"hub":"https://x", "room":"r", "ke', "left as it was");
  // a new file is still created as before
  const g = join(tmp, "cfg", "new.json");
  await updateJson(g, (d) => void (d.a = 1));
  assert.deepEqual(JSON.parse(await readFile(g, "utf8")), { a: 1 });
});

test("after the connection comes back, what was changed or deleted meanwhile goes out within seconds", async () => {
  const net = await import("node:net");
  let down = false;
  const live = new Set<import("node:net").Socket>();
  const proxy = net.createServer((c) => {
    if (down) return void c.destroy();
    const u = net.connect(Number(new URL(hub.url).port), "127.0.0.1");
    live.add(c);
    const end = () => { c.destroy(); u.destroy(); live.delete(c); };
    for (const s of [c, u]) { s.on("error", end); s.on("close", end); }
    c.pipe(u); u.pipe(c);
  });
  await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
  const via = `http://127.0.0.1:${(proxy.address() as any).port}`;
  const erin = new HubClient({ hub: via, room: room.id, key: room.key, name: "erin" });
  const bob = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "bob" });
  await bob.writeFile("cut/old.txt", "old\n");
  await bob.writeFile("cut/edit.txt", "v1\n");
  const dir = join(tmp, "cut");
  await mkdir(dir, { recursive: true });
  // the usual full check is far away, so only the quick retry can bring the changes over
  const s = new FolderSync(erin, room.id, dir, { rescanMs: 600_000, debounceMs: 50 });
  await s.start();
  try {
    await waitFor("files here", async () => (await readFile(join(dir, "cut", "edit.txt"), "utf8").catch(() => "")) === "v1\n");
    down = true;
    for (const c of live) c.destroy();
    await rm(join(dir, "cut", "old.txt"));
    await writeFile(join(dir, "cut", "edit.txt"), "v2 while offline\n");
    await writeFile(join(dir, "cut", "new.txt"), "new while offline\n");
    await new Promise((r) => setTimeout(r, 1500));
    down = false;
    await waitFor("the edit arrives", async () => (await bob.readFile("cut/edit.txt"))?.content === "v2 while offline\n", 12_000);
    await waitFor("the new file arrives", async () => (await bob.readFile("cut/new.txt"))?.content === "new while offline\n", 12_000);
    await waitFor("the deletion arrives", async () => (await bob.readFile("cut/old.txt")) === null, 12_000);
    assert.equal(await readFile(join(dir, "cut", "old.txt"), "utf8").catch(() => null), null, "and it doesn't come back");
  } finally {
    await s.stop();
    proxy.close();
    for (const c of live) c.destroy();
  }
});

test("a change that arrived though its answer was lost is not a conflict with the next one", async () => {
  const fay = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "fay" });
  const bob = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "bob" });
  await bob.writeFile("mine.txt", "a\nmid\nz\n");
  const dir = join(tmp, "lost-answer");
  await mkdir(dir, { recursive: true });
  const file = join(dir, "mine.txt");
  const s = new FolderSync(fay, room.id, dir, { rescanMs: 600_000, debounceMs: 50 });
  await s.start();
  const write = fay.writeFile.bind(fay);
  try {
    await waitFor("file here", async () => (await readFile(file, "utf8").catch(() => "")) === "a\nmid\nz\n");
    let lost = 0;
    fay.writeFile = async (...a: Parameters<typeof write>) => {
      const m = await write(...a);
      if (lost++) return m;
      // the room has it, but we never hear so; meanwhile a teammate changes another line, and I change mine again
      await bob.writeFile("mine.txt", "a one\nmid\nz bob\n", { baseVersion: m.version });
      await writeFile(file, "a two\nmid\nz\n");
      throw new HubError(0, "connection cut");
    };
    await writeFile(file, "a one\nmid\nz\n");
    await waitFor("both changes in the room", async () => (await bob.readFile("mine.txt"))?.content === "a two\nmid\nz bob\n");
    await waitFor("and here", async () => (await readFile(file, "utf8")) === "a two\nmid\nz bob\n");
    assert.deepEqual((await readdir(dir)).filter((f) => f.includes(".conflict-")), []);
  } finally {
    await s.stop();
  }
});
