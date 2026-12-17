// A whole project moves in a few requests, not one per file: what makes a first sync over a slow link (a tunnel, a
// far-away server) take seconds instead of minutes. Every file still ends the way it would have on its own.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHub } from "../src/hub/server.js";
import { HubClient, createRoom } from "../src/client.js";
import { FolderSync } from "../src/sync.js";

let tmp: string;
let hub: Awaited<ReturnType<typeof startHub>>;
let room: { id: string; key: string };

async function waitFor(what: string, fn: () => Promise<boolean> | boolean, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out waiting for: ${what}`);
}

/** Count the requests made to the hub while fn runs (not the long-polls that wait for news). */
async function counting<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const real = globalThis.fetch;
  let n = 0;
  globalThis.fetch = (async (input: any, init?: any) => {
    if (!String(input).includes("/events")) n++;
    return real(input, init);
  }) as typeof fetch;
  try {
    return [await fn(), n];
  } finally {
    globalThis.fetch = real;
  }
}

before(async () => {
  tmp = await mkdtemp(join(tmpdir(), "collab-speed-"));
  hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "hub.db") });
  room = await createRoom(hub.url, "big project");
});
after(async () => {
  await hub?.close();
  await rm(tmp, { recursive: true, force: true });
});

test("a project of 300 files is shared, and arrives at a friend's, in a handful of requests", async () => {
  const a = join(tmp, "a"), b = join(tmp, "b");
  for (let i = 0; i < 300; i++) {
    await mkdir(join(a, "src", String(i % 10)), { recursive: true });
    await writeFile(join(a, "src", String(i % 10), `m${i}.js`), `// модуль ${i}\nexport const v = ${i};\n`);
  }
  await writeFile(join(a, "logo.png"), Buffer.from([0x89, 0x50, 0, 1, 2, 3]));
  // a file near the 1 MiB limit (Cyrillic: two bytes a letter) fills a batch of its own, and still arrives
  await writeFile(join(a, "big.txt"), "x".repeat(700_000) + "\n" + "я".repeat(150_000));
  await mkdir(b);
  const sa = new FolderSync(new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "alice" }), room.id, a, { rescanMs: 600_000 });
  const sb = new FolderSync(new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "bob" }), room.id, b, { rescanMs: 600_000, debounceMs: 50 });
  try {
    const [, up] = await counting(() => sa.start());
    assert.ok(up <= 10, `uploading took ${up} requests`);
    const [, down] = await counting(() => sb.start());
    assert.ok(down <= 10, `downloading took ${down} requests`);
    assert.equal(await readFile(join(b, "src", "7", "m257.js"), "utf8"), "// модуль 257\nexport const v = 257;\n");
    assert.ok((await readFile(join(b, "logo.png"))).equals(Buffer.from([0x89, 0x50, 0, 1, 2, 3])));
    assert.equal((await readFile(join(b, "big.txt"), "utf8")).length, 850_001);

    // bob's AI changes 100 files at once: they go out together, and alice gets them together
    const [, burst] = await counting(async () => {
      for (let i = 0; i < 100; i++) await writeFile(join(b, "src", String(i % 10), `m${i}.js`), `changed ${i}\n`);
      await waitFor("alice has all 100 changes", async () => {
        for (let i = 0; i < 100; i++) if ((await readFile(join(a, "src", String(i % 10), `m${i}.js`), "utf8")) !== `changed ${i}\n`) return false;
        return true;
      });
    });
    assert.ok(burst <= 30, `100 changed files took ${burst} requests`);
  } finally {
    await sa.stop();
    await sb.stop();
  }
});

test("in a batch, each file still ends as it would alone: a secret is held back, a clash keeps both versions", async () => {
  const carol = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "carol" });
  await carol.writeFile("shared/notes.md", "room version\n");
  const c = join(tmp, "c");
  await mkdir(join(c, "shared"), { recursive: true });
  for (let i = 0; i < 20; i++) await writeFile(join(c, "shared", `ok${i}.md`), `fine ${i}\n`);
  await writeFile(join(c, "shared", "keys.js"), `const k = "sk-ant-api03-${"a".repeat(80)}";\n`);
  await writeFile(join(c, "shared", "notes.md"), "my version\n"); // the room has a different one
  const sc = new FolderSync(new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "dave" }), room.id, c, { rescanMs: 600_000 });
  await sc.start();
  try {
    for (let i = 0; i < 20; i++) assert.equal((await carol.readFile(`shared/ok${i}.md`))!.content, `fine ${i}\n`);
    assert.equal(await carol.readFile("shared/keys.js"), null, "the secret isn't shared");
    assert.ok(sc.notices.some((n) => /Not shared: shared\/keys\.js contains what looks like a secret/.test(n)), sc.notices.join("\n"));
    assert.equal((await carol.readFile("shared/notes.md"))!.content, "room version\n");
    assert.equal(await readFile(join(c, "shared", "notes.md"), "utf8"), "room version\n");
    const { readdir } = await import("node:fs/promises");
    const copy = (await readdir(join(c, "shared"))).find((n) => n.startsWith("notes.md.conflict-dave-"));
    assert.ok(copy, "dave's version is kept next to it");
    assert.equal(await readFile(join(c, "shared", copy!), "utf8"), "my version\n");
  } finally {
    await sc.stop();
  }
});

test("batches have limits the hub enforces", async () => {
  const e = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "erin" });
  await assert.rejects(e.readFiles(Array.from({ length: 201 }, (_, i) => `f${i}`)), /at most 200/);
  await assert.rejects(e.writeFiles(Array.from({ length: 201 }, (_, i) => ({ path: `f${i}`, content: "x" }))), /at most 200/);
  const r = await e.writeFiles([
    { path: "lim/a.txt", content: "a\n" },
    { path: "lim/b.bin", content: Buffer.from([0, 1]).toString("base64"), binary: true },
    { path: "lim/c.txt", content: "c\n", baseVersion: 5 },
  ]);
  assert.ok("ok" in r[0] && "ok" in r[1]);
  assert.ok("conflict" in r[2]);
  const got = await e.readFiles(["lim/a.txt", "lim/b.bin", "lim/nothing.txt"]);
  assert.equal((got[0] as any).content, "a\n");
  assert.equal((got[1] as any).binary, true);
  assert.deepEqual(got[2], { path: "lim/nothing.txt", missing: true });
});
