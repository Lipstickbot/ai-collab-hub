// Pictures, fonts, PDFs...: shared byte for byte between folders, shown on the room's page, kept apart from text
// (no diffs, no merging, no secret scan), and never handed as text to a client from before 0.17.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHub } from "../src/hub/server.js";
import { HubClient, createRoom } from "../src/client.js";
import { HubError, sha256 } from "../src/api.js";
import { FolderSync } from "../src/sync.js";
import { conflictReport } from "../src/conflicts.js";

let tmp: string;
let hub: Awaited<ReturnType<typeof startHub>>;
let room: { id: string; key: string };

// a real PNG header, a zero byte and every other byte value: nothing may be changed on the way
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]), Buffer.from(Array.from({ length: 256 }, (_, i) => i))]);
const PNG2 = Buffer.concat([PNG, Buffer.from([1, 2, 3, 0, 0xff])]);

async function waitFor(what: string, fn: () => Promise<boolean> | boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out waiting for: ${what}`);
}
const bytes = (f: string) => readFile(f).catch(() => null);
const same = async (f: string, b: Buffer) => (await bytes(f))?.equals(b) ?? false;

before(async () => {
  tmp = await mkdtemp(join(tmpdir(), "collab-binary-"));
  hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "hub.db") });
  room = await createRoom(hub.url, "pictures");
});
after(async () => {
  await hub?.close();
  await rm(tmp, { recursive: true, force: true });
});

test("pictures and other binary files go from folder to folder byte for byte, both ways, and deletions too", async () => {
  const alice = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "alice" });
  const bob = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "bob" });
  const dirA = join(tmp, "a"), dirB = join(tmp, "b");
  await mkdir(join(dirA, "img"), { recursive: true });
  await mkdir(dirB, { recursive: true });
  await writeFile(join(dirA, "img", "logo.png"), PNG);
  // "Привет" in Windows-1251: shared as it is, instead of as broken letters
  const cp1251 = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x0a]);
  await writeFile(join(dirA, "old.txt"), cp1251);
  await writeFile(join(dirA, "readme.md"), "# hi\n");
  const sa = new FolderSync(alice, room.id, dirA, { rescanMs: 500, debounceMs: 50 });
  const sb = new FolderSync(bob, room.id, dirB, { rescanMs: 500, debounceMs: 50 });
  await sa.start();
  await sb.start();
  try {
    await waitFor("logo in bob's folder", () => same(join(dirB, "img", "logo.png"), PNG));
    await waitFor("old.txt in bob's folder", () => same(join(dirB, "old.txt"), cp1251));
    assert.equal(await readFile(join(dirB, "readme.md"), "utf8"), "# hi\n");

    const f = (await bob.readFile("img/logo.png"))!;
    assert.equal(f.binary, true);
    assert.ok(Buffer.from(f.content, "base64").equals(PNG));
    assert.equal(f.size, PNG.length);
    assert.equal(f.sha, sha256(PNG));
    const listed = await bob.listFiles({ binary: true });
    assert.equal(listed.find((x) => x.path === "img/logo.png")?.binary, true);
    assert.equal(listed.find((x) => x.path === "readme.md")?.binary, undefined, "text stays text");

    // bob replaces the picture: alice gets it
    await writeFile(join(dirB, "img", "logo.png"), PNG2);
    await waitFor("new logo in alice's folder", () => same(join(dirA, "img", "logo.png"), PNG2));
    assert.equal((await alice.readFile("img/logo.png"))!.version, 2);
    // the team sees what happened, without a text diff of the bytes
    const ev = (await alice.updates({ since: 0, includeOwn: true })).events.filter((e) => e.path === "img/logo.png");
    assert.match(ev[0].text ?? "", /^new binary file, 1 KB$/);
    assert.match(ev[1].text ?? "", /^binary file, 1 KB$/);
    assert.match(await alice.diff("img/logo.png", 1), /is a binary file[\s\S]*v1: 1 KB → v2: 1 KB/);

    // alice deletes it: gone from bob's folder too
    await rm(join(dirA, "img", "logo.png"));
    await waitFor("logo gone from bob's folder", async () => (await bytes(join(dirB, "img", "logo.png"))) === null);
    assert.equal(await bob.readFile("img/logo.png"), null);
  } finally {
    await sa.stop();
    await sb.stop();
  }
});

test("a picture changed on two computers at once: the room's stays, the other is kept next to it", async () => {
  const alice = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "alice" });
  const carol = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "carol" });
  const dirC = join(tmp, "c");
  await mkdir(dirC, { recursive: true });
  await alice.writeFile("photo.jpg", PNG.toString("base64"), { binary: true });
  const sc = new FolderSync(carol, room.id, dirC, { rescanMs: 60_000, debounceMs: 50 });
  await sc.start();
  await waitFor("photo in carol's folder", () => same(join(dirC, "photo.jpg"), PNG));
  await sc.stop();
  // while carol's sync is off, both change it
  const v = (await alice.readFile("photo.jpg"))!.version;
  await alice.writeFile("photo.jpg", PNG2.toString("base64"), { binary: true, baseVersion: v });
  const mine = Buffer.from([0xff, 0xd8, 0xff, 0, 9, 9, 9]);
  await writeFile(join(dirC, "photo.jpg"), mine);
  const sc2 = new FolderSync(carol, room.id, dirC, { rescanMs: 60_000, debounceMs: 50 });
  await sc2.start();
  try {
    assert.ok(await same(join(dirC, "photo.jpg"), PNG2), "the room's version is in the file");
    const copy = (await readdir(dirC)).find((n) => n.startsWith("photo.jpg.conflict-carol-"));
    assert.ok(copy, "carol's version is kept");
    assert.ok(await same(join(dirC, copy!), mine), "byte for byte");
    assert.ok(Buffer.from((await alice.readFile("photo.jpg"))!.content, "base64").equals(PNG2), "nothing merged into the room's");
    const report = await conflictReport(dirC);
    assert.match(report, /photo\.jpg \(binary file[\s\S]*can't be merged[\s\S]*move the copy over photo\.jpg/);
    assert.doesNotMatch(report, /\uFFFD/, "no bytes shown as text");
  } finally {
    await sc2.stop();
  }
});

test("the room's page and download include pictures; clients from before 0.17 don't see them at all", async () => {
  const alice = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "alice" });
  await alice.writeFile("assets/icon.png", PNG.toString("base64"), { binary: true });
  const auth = { authorization: `Bearer ${room.key}`, "x-collab-name": "old" };
  const base = `${hub.url}/api/rooms/${room.id}`;
  // what an older client asks for: text files only, and a picture "isn't there" (it would save the base64 as text)
  const old = (await (await fetch(`${base}/files`, { headers: auth })).json()) as { path: string }[];
  assert.ok(!old.some((f) => f.path === "assets/icon.png"));
  assert.equal((await fetch(`${base}/file?path=assets/icon.png`, { headers: auth })).status, 404);
  const now = (await (await fetch(`${base}/file?binary=1&path=assets/icon.png`, { headers: auth })).json()) as any;
  assert.equal(now.binary, true);
  // the room's page lists them and shows a picture (checked in a real browser when the release is made)
  const page = await (await fetch(`${hub.url}/join/${room.id}`)).text();
  assert.match(page, /api\("\/files\?binary=1"\)/);
  assert.match(page, /"\/file\?binary=1&path="/);
  // the zip has the real bytes
  const zip = Buffer.from(await (await fetch(`${base}/archive.zip`, { headers: auth })).arrayBuffer());
  assert.ok(zip.includes(PNG), "the picture's bytes are in the zip as they are");
  // bad input is refused, and the size limit is the file's, not its base64's
  await assert.rejects(alice.writeFile("x.bin", "not base64!", { binary: true }), (e) => e instanceof HubError && e.status === 400);
  await assert.rejects(alice.writeFile("big.bin", Buffer.alloc(1024 * 1024 + 1).toString("base64"), { binary: true }), (e) => e instanceof HubError && e.status === 413);
  await alice.writeFile("ok.bin", Buffer.alloc(1024 * 1024, 7).toString("base64"), { binary: true });
  // a binary file isn't scanned for secrets as if it were text
  const key = Buffer.from("AKIA" + "IOSFODNN7EXAMPLE".padEnd(16, "Q") + "\0");
  await alice.writeFile("key.bin", key.toString("base64"), { binary: true });
});

test("a room whose server is too old for pictures: the picture waits, everything else syncs, the user is told why", async () => {
  // a hub from before 0.17: answers everything else (here: only what the sync needs), has no /blob
  const files = new Map<string, any>();
  const old = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const u = new URL(req.url!, "http://x");
    const send = (s: number, d: any) => res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(d));
    const r = u.pathname.split("/").slice(4).join("/");
    if (r === "status") return send(200, { lastSeq: 0 });
    if (r === "files") return send(200, [...files.values()]);
    if (r === "events") return setTimeout(() => send(200, { events: [], cursor: 0 }), 200);
    if (r === "file" && req.method === "PUT") {
      const b = JSON.parse(body);
      const meta = { path: b.path, version: 1, sha: sha256(b.content), size: b.content.length, updatedBy: "dan", updatedAt: "" };
      files.set(b.path, meta);
      return send(200, meta);
    }
    send(404, { error: "not found" });
  }).listen(0, "127.0.0.1");
  await new Promise((r) => old.once("listening", r));
  const dan = new HubClient({ hub: `http://127.0.0.1:${(old.address() as any).port}`, room: "r", key: "k", name: "dan" });
  await assert.rejects(dan.writeFile("a.png", PNG.toString("base64"), { binary: true }), (e) => e instanceof HubError && e.status === 426 && /older version/.test(e.message));
  const dir = join(tmp, "d");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "a.png"), PNG);
  await writeFile(join(dir, "notes.md"), "notes\n");
  const sd = new FolderSync(dan, "r", dir, { rescanMs: 60_000, debounceMs: 50 });
  await sd.start();
  try {
    assert.ok(files.has("notes.md"), "text still syncs");
    assert.ok(!files.has("a.png"), "the picture isn't sent as text");
    assert.equal(sd.notices.filter((n) => /binary files .*aren't shared yet.*older version/.test(n)).length, 1);
    assert.ok(await same(join(dir, "a.png"), PNG), "and stays as it is");
  } finally {
    await sd.stop();
    old.close();
  }
});
