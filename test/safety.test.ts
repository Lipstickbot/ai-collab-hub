// Stability and data safety: nobody passes for someone else, the page can't be made to run foreign code, passwords can't
// be guessed at speed, a lot of damage can be undone at once, and the Cloudflare server copes with Cloudflare's hiccups.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHub } from "../src/hub/server.js";
import { Store } from "../src/hub/store.js";
import { openNodeDb } from "../src/hub/sqlite-node.js";
import { RoomService } from "../src/hub/service.js";
import { HubClient, createRoom } from "../src/client.js";
import { HubError } from "../src/api.js";
import { FolderSync } from "../src/sync.js";
import { joinPage } from "../src/hub/page.js";
import { zipFiles } from "../src/zip.js";
import { hostingError, untilMidnightUtc } from "../src/hub/guard.js";

const tmp = (n: string) => mkdtemp(join(tmpdir(), `collab-${n}-`));
const until = async (what: string, ok: () => Promise<boolean> | boolean, ms = 8000) => {
  for (const end = Date.now() + ms; !(await ok()); ) {
    if (Date.now() > end) throw new Error(`waited too long: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
};
async function room(adminToken?: string) {
  const dir = await tmp("safe");
  const logs: string[] = [];
  const hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(dir, "hub.db"), adminToken, log: (m) => logs.push(m) });
  if (adminToken) return { hub, logs, dir } as any;
  const r = await createRoom(hub.url, "Safe room");
  const anna = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "Anna" });
  await anna.join();
  const link = (await anna.teamLink()).split("#")[1];
  const raw = (key: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(`${hub.url}/api/rooms/${r.id}${path}`, { method, headers: { authorization: `Bearer ${key}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { hub, logs, dir, r, anna, link, raw };
}

test("with the team link nobody can pass for the hub or for a teammate", async () => {
  const { hub, anna, link, raw, logs } = await room();
  try {
    const bob = await anna.invite("Bob");
    for (const wanted of ["hub", "HUB", "h\u200bub", " viewer\n"]) {
      const j = await (await raw(link, "POST", "/join-self", { name: wanted })).json();
      assert.ok(!/^(hub|viewer)$/i.test(j.name), `${JSON.stringify(wanted)} became ${j.name}`);
      assert.ok((await anna.team()).people.some((p) => p.name === j.name), "seen in the team list");
    }
    assert.equal((await raw(link, "POST", "/join-self", { name: "B\u200bob" }).then((r) => r.json())).name, "Bob 2");
    const as = async (name: string) => (await (await raw(link, "POST", "/messages", { text: "hi" }, { "x-collab-name": encodeURIComponent(name) })).json()).author;
    assert.equal(await as("Bob"), "Bob (link)");
    assert.equal(await as("anna"), "anna (link)");
    assert.equal(await as("hub"), "hub (guest)");
    assert.equal(await as("Carol"), "Carol", "a free name is fine");
    assert.equal((await raw(bob.invite.split("#")[1], "GET", "/whoami").then((r) => r.json())).name, "Bob");
    await assert.rejects(anna.invite("hub"), /the room itself uses/);
    // what people write to the log stays out of it: names, room names, keys
    assert.ok(!logs.join("\n").match(/Bob|Safe room|Carol/), logs.join("\n"));
  } finally {
    await hub.close();
  }
});

test("the room page runs only its own script, and answers don't leak", async () => {
  const { hub, r, raw } = await room();
  try {
    const evil = await fetch(`${hub.url}/join/${encodeURIComponent("</script><script>alert(1)</script>")}`);
    assert.equal(evil.status, 404);
    assert.ok(!(await evil.text()).includes("<script>"));
    const page = await fetch(`${hub.url}/join/${r.id}`);
    const csp = page.headers.get("content-security-policy")!;
    const nonce = /'nonce-([^']+)'/.exec(csp)![1];
    const html = await page.text();
    assert.deepEqual([...html.matchAll(/<script([^>]*)>/g)].map((m) => m[1]), [` nonce="${nonce}"`]);
    assert.match(csp, /default-src 'none'.*frame-ancestors 'none'/);
    assert.notEqual(nonce, /'nonce-([^']+)'/.exec((await fetch(`${hub.url}/join/${r.id}`)).headers.get("content-security-policy")!)![1]);
    assert.equal(page.headers.get("referrer-policy"), "no-referrer");
    const st = await raw(r.key, "GET", "/status", undefined, { "x-collab-name": "%E0%A4%A" });
    assert.equal(st.status, 200, "a badly encoded name is not a crash");
    assert.equal(st.headers.get("cache-control"), "no-store");
    assert.equal(st.headers.get("x-content-type-options"), "nosniff");
    assert.equal((await fetch(`${hub.url}/join/%E0%A4%A`)).status, 400);
  } finally {
    await hub.close();
  }
});

test("the server's password can't be guessed at speed", async () => {
  const { hub } = await room("correct horse battery");
  try {
    const ask = (pw: string) => fetch(`${hub.url}/api/server`, { headers: { authorization: `Bearer ${pw}` } });
    for (let i = 0; i < 10; i++) assert.equal((await (await ask(`wrong${i}`)).json()).canCreate, false);
    const locked = await ask("correct horse battery");
    assert.equal(locked.status, 429);
    assert.ok(Number(locked.headers.get("retry-after")) > 60);
    assert.equal((await fetch(`${hub.url}/api/server`)).status, 200, "looking without a password still works");
    assert.equal((await fetch(`${hub.url}/api/rooms`, { method: "POST", body: "{}" })).status, 401);
    // a caller can't choose another address to go on
    assert.equal((await fetch(`${hub.url}/api/server`, { headers: { authorization: "Bearer x", "x-collab-from": "9.9.9.9" } })).status, 429);
  } finally {
    await hub.close();
  }
});

test("the whole project goes back to how it was at a time, and forward again", async () => {
  const { hub, anna } = await room();
  try {
    const bob = new HubClient({ ...(anna as any).c, name: "Bob", key: (await anna.invite("Bob")).invite.split("#")[1] });
    const pic = Buffer.from([0x89, 0x50, 0, 1, 0xff]).toString("base64");
    await anna.writeFile("a.txt", "one\n");
    await anna.writeFile("b.txt", "keep\n");
    await anna.writeFile("pic.png", pic, { binary: true });
    await anna.updateMemory({ section: "Decisions", mode: "append", text: "before" });
    await new Promise((r) => setTimeout(r, 15));
    const good = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 15));
    // someone's AI makes a mess
    await bob.writeFile("a.txt", "broken\n");
    await bob.deleteFile("b.txt");
    await bob.deleteFile("pic.png");
    await bob.writeFile("junk.txt", "junk\n");
    await anna.updateMemory({ section: "Decisions", mode: "append", text: "after" });
    await new Promise((r) => setTimeout(r, 15));
    const messy = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 15));

    const look = await bob.rollback(good);
    assert.deepEqual(look.changes, [
      { path: "a.txt", change: "earlier version" },
      { path: "b.txt", change: "brought back" },
      { path: "junk.txt", change: "removed" },
      { path: "pic.png", change: "brought back" },
    ]);
    assert.equal((await anna.readFile("a.txt"))!.content, "broken\n", "looking changes nothing");
    await assert.rejects(bob.rollback(good, { apply: true }), (e) => e instanceof HubError && e.status === 403);
    const before = (await anna.status()).lastSeq;
    assert.equal((await anna.rollback(good, { apply: true })).applied, true);
    assert.equal((await anna.readFile("a.txt"))!.content, "one\n");
    assert.equal((await anna.readFile("b.txt"))!.content, "keep\n");
    assert.equal((await anna.readFile("pic.png"))!.content, pic);
    assert.equal(await anna.readFile("junk.txt"), null);
    assert.match((await anna.memory()).content, /after/, "the memory stays");
    assert.equal((await anna.status()).fileCount, 4);
    const told = (await bob.updates({ since: before })).events;
    assert.equal(told.filter((e) => e.path).length, 4, "every folder hears about every file");
    assert.match(told.at(-1)!.text!, /\[rollback\] Anna put the project back/);
    assert.equal((await anna.rollback(good)).changes.length, 0);
    // undone the same way
    await anna.rollback(messy, { apply: true });
    assert.equal((await anna.readFile("a.txt"))!.content, "broken\n");
    assert.equal((await anna.readFile("junk.txt"))!.content, "junk\n");
    assert.equal(await anna.readFile("b.txt"), null);
    await assert.rejects(anna.rollback("yesterday"), /date and time/);
    await assert.rejects(anna.rollback("2001-01-01"), /didn't exist then/);
  } finally {
    await hub.close();
  }
});

test("a deleted room leaves nothing behind", async () => {
  const { hub, dir, r, anna } = await room();
  const other = await createRoom(hub.url, "Other");
  await anna.writeFile("secret-plan.txt", "the plan\n");
  await anna.logChat([{ role: "user", text: "about the plan" }]);
  await anna.plan([{ title: "a task" }]);
  const bobKey = (await anna.invite("Bob")).invite.split("#")[1];
  const bob = new HubClient({ hub: hub.url, room: r.id, key: bobKey, name: "Bob" });
  await assert.rejects(bob.deleteRoom("Safe room"), (e) => e instanceof HubError && e.status === 403);
  await assert.rejects(anna.deleteRoom("Safe"), /give its name/);
  await anna.deleteRoom("Safe room");
  await assert.rejects(anna.status(), (e) => e instanceof HubError && e.status === 404);
  await assert.rejects(bob.status(), (e) => e instanceof HubError && e.status === 404);
  await hub.close();
  const db = new DatabaseSync(join(dir, "hub.db"));
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as any[]) {
    const col = name === "rooms" ? "id" : "room";
    assert.equal((db.prepare(`SELECT COUNT(*) AS n FROM ${name} WHERE ${col} = ?`).get(r.id) as any).n, 0, name);
  }
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM rooms WHERE id = ?").get(other.id) as any).n, 1);
  db.close();
});

test("an emptied or unplugged folder doesn't delete the project for everyone", async () => {
  const { hub, r, anna } = await room();
  const root = await tmp("folder");
  const make = () => new FolderSync(anna, r.id, root, { debounceMs: 30, rescanMs: 150 });
  const live = async () => (await anna.listFiles()).map((f) => f.path).filter((p) => p !== "PROJECT_MEMORY.md").sort();
  let sync = make();
  try {
    await mkdir(join(root, "src"));
    for (const f of ["a.txt", "src/b.txt", "src/c.txt"]) await writeFile(join(root, f), f);
    await sync.start();
    await until("all uploaded", async () => (await live()).length === 3);
    // while it runs: everything gone at once
    const aside = await tmp("aside");
    for (const e of await readdir(root)) if (e !== ".collab") await rename(join(root, e), join(aside, e));
    await until("the person is told", () => sync.notices.some((n) => /disappeared from this folder at once/.test(n)));
    await new Promise((ok) => setTimeout(ok, 500));
    assert.deepEqual(await live(), ["a.txt", "src/b.txt", "src/c.txt"]);
    await sync.stop();
    // after a restart the files come back from the room
    sync = make();
    await sync.start();
    await until("the files are back", () => existsSync(join(root, "src", "c.txt")));
    assert.equal(await readFile(join(root, "a.txt"), "utf8"), "a.txt");
    assert.equal((await live()).length, 3);
    // deleting one file, or a folder among others, still works as before
    await rm(join(root, "src"), { recursive: true });
    await until("the folder's files are deleted for everyone", async () => (await live()).join() === "a.txt");
  } finally {
    await sync.stop();
    await hub.close();
  }
});

test("a database from before 0.28 keeps its people, statistics and proposals", async () => {
  const file = join(await tmp("old"), "hub.db");
  const first = new Store(openNodeDb(file));
  const { id } = first.createRoom("old");
  for (const [author, type, path] of [["Ann", "file_put", "x"], ["Ann", "file_put", "x"], ["Bob", "chat_user", null], ["Bob", "message", null], ["hub", "message", null]] as const) {
    first.addEvent({ room: id, type, author, client: author === "Ann" ? "claude-code" : null, text: "t", path, version: null });
  }
  first.addProposal(id, "Ann", "p", [{ path: "x", content: "héllo", binary: false, baseVersion: 0 }]);
  const people = first.members(id), sums = first.activity(id), props = first.proposals(id);
  first.close();
  const raw = new DatabaseSync(file);
  raw.exec("DROP TABLE people; DROP INDEX events_file; ALTER TABLE proposals DROP COLUMN summary");
  raw.close();
  const again = new Store(openNodeDb(file));
  assert.deepEqual(again.members(id), people);
  assert.equal(people.find((p) => p.name === "Ann")!.client, "claude-code");
  assert.deepEqual(again.activity(id), sums);
  assert.deepEqual(sums.map((s) => [s.name, s.fileEdits, s.filesTouched, s.chatTurns, s.messages]), [["Ann", 2, 1, 0, 0], ["Bob", 0, 0, 1, 1]]);
  assert.deepEqual(again.proposals(id), props);
  assert.equal(props[0].files[0].size, 6);
  // counted on, not from the start
  again.addEvent({ room: id, type: "file_put", author: "Ann", client: null, text: "t", path: "y", version: 1 });
  assert.equal(again.activity(id)[0].filesTouched, 2);
  // a write that fails half-way leaves nothing
  const db = (again as any).db;
  db.exec("CREATE TRIGGER no BEFORE INSERT ON file_versions BEGIN SELECT RAISE(ABORT, 'no'); END");
  assert.throws(() => again.putFile(id, "half.txt", "x", "Ann"));
  assert.equal(again.fileMeta(id, "half.txt"), null);
  assert.equal(again.fileCount(id), 0);
  again.close();
});

test("a project's archive is the same whole or in pieces", async () => {
  const { hub, r, anna, raw } = await room();
  try {
    await anna.writeFile("x/ы.txt", "text\n".repeat(500));
    await anna.writeFile("p.bin", Buffer.from([0, 1, 2, 255]).toString("base64"), { binary: true });
    const got = Buffer.from(await (await raw(r.key, "GET", "/archive.zip")).arrayBuffer());
    const list = await Promise.all((await anna.listFiles({ binary: true })).map((f) => anna.readFile(f.path)));
    assert.ok(got.equals(zipFiles(list.map((f) => ({ path: f!.path, content: f!.binary ? Buffer.from(f!.content, "base64") : f!.content, mtime: new Date(f!.updatedAt) })))));
  } finally {
    await hub.close();
  }
});

test("the client says in plain words what stopped it, and doesn't mistake a foreign page for the room", async () => {
  let answer: { status: number; type: string; body: string; retry?: string }[] = [];
  let asked = 0;
  const srv = createServer((_q, res) => {
    asked++;
    const a = answer.length > 1 ? answer.shift()! : answer[0];
    res.writeHead(a.status, { "content-type": a.type, ...(a.retry ? { "retry-after": a.retry } : {}) }).end(a.body);
  });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const c = new HubClient({ hub: `http://127.0.0.1:${(srv.address() as any).port}`, room: "r", key: "k", name: "n" });
  try {
    answer = [{ status: 429, type: "text/html", body: "<html>error code: 1027</html>" }];
    await assert.rejects(c.status(), (e) => e instanceof HubError && e.status === 429 && /free requests for today/.test(e.message));
    answer = [{ status: 200, type: "text/html", body: "<html>Access is restricted</html>" }];
    await assert.rejects(c.status(), (e) => e instanceof HubError && /something else answered/.test(e.message));
    asked = 0;
    answer = [{ status: 503, type: "application/json", body: '{"error":"the server is restarting"}', retry: "1" }, { status: 200, type: "application/json", body: '{"lastSeq":7}' }];
    assert.equal((await c.status()).lastSeq, 7);
    assert.equal(asked, 2);
    asked = 0;
    answer = [{ status: 503, type: "application/json", body: '{"error":"the server is restarting"}', retry: "1" }];
    await assert.rejects(c.send("x"), /restarting/);
    assert.equal(asked, 1, "a message isn't sent twice");
  } finally {
    srv.close();
  }
});

test("the Cloudflare server: no password no rooms, retries what is safe to retry, and explains the free allowance", async () => {
  (globalThis as any).COLLAB_SITES_JSON = '{"version":1}';
  const { default: worker, Hub } = await import("../src/hub/cloudflare.js");
  const db = new DatabaseSync(":memory:");
  let broken: Error | null = null;
  const state: any = {
    storage: {
      sql: {
        exec(q: string, ...a: any[]) {
          if (broken) throw broken;
          const rows = /^\s*(CREATE|ALTER|DROP)/i.test(q) ? (db.exec(q), []) : (db.prepare(q).all(...a) as any[]);
          return { toArray: () => rows, one: () => rows[0] };
        },
      },
      transactionSync: (fn: any) => fn(),
    },
  };
  let env: any = { COLLAB_ADMIN_TOKEN: "pw" };
  let object = new Hub(state, env);
  let fails: any[] = [];
  let calls = 0;
  const HUB = { idFromName: () => 1, get: () => ({ fetch: async (r: Request) => (calls++, fails.length ? Promise.reject(fails.shift()) : object.fetch(r)) }) };
  const ask = (path: string, init: RequestInit = {}) => worker.fetch(new Request(`https://hub.example${path}`, init), { ...env, HUB } as any);
  const pw = { authorization: "Bearer pw" };

  // answered without the rooms' object
  for (const p of ["/", "/join/abc", "/extension/sites.json", "/wp-login.php"]) await ask(p);
  assert.equal(calls, 0);
  assert.equal((await ask("/")).headers.get("strict-transport-security"), "max-age=31536000");
  const plain = await worker.fetch(new Request("http://hub.example/api/server"), { ...env, HUB } as any);
  assert.deepEqual([plain.status, plain.headers.get("location")], [308, "https://hub.example/api/server"]);

  // the free allowance is used up before the database could even be opened; later it just works
  broken = new Error("Exceeded allowed rows read in Durable Objects free tier.");
  let r = await ask("/api/server", { headers: pw });
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /free allowance at Cloudflare: it works again after 00:00 UTC/);
  assert.ok(Math.abs(Number(r.headers.get("retry-after")) - untilMidnightUtc()) < 5);
  broken = null;
  const made = await (await ask("/api/rooms", { method: "POST", headers: pw, body: '{"name":"cf"}' })).json();
  assert.match(made.invite, /^https:\/\/hub\.example\/join\//);

  // Cloudflare restarts the object: reading is tried again, writing isn't (it may have arrived)
  const status = (method = "GET", path = "/status", body?: string) => ask(`/api/rooms/${made.id}${path}`, { method, body, headers: { authorization: `Bearer ${made.key}`, "x-collab-name": "A" } });
  const blip = () => Object.assign(new Error("internal error; reference = abc"), { retryable: true, remote: true });
  fails = [blip(), blip()];
  assert.equal((await status()).status, 200);
  fails = [blip()];
  calls = 0;
  r = await status("POST", "/messages", '{"text":"x"}');
  assert.deepEqual([r.status, calls, r.headers.get("retry-after")], [503, 1, "3"]);
  assert.equal(r.headers.get("access-control-allow-origin"), "*", "the page can read the explanation");
  assert.match((await r.json()).error, /restarting/);
  fails = [Object.assign(new Error("Durable Object is overloaded. Too many requests queued."), { overloaded: true, retryable: true })];
  calls = 0;
  assert.deepEqual([(await status()).status, calls], [503, 1], "an overloaded one isn't asked again at once");

  // unexpected errors don't show their insides
  const err = console.log;
  console.log = () => {};
  broken = new Error("no such column: secret_thing");
  r = await status();
  console.log = err;
  assert.equal(r.status, 500);
  assert.ok(!(await r.text()).includes("secret_thing"));
  broken = null;

  // without a password nobody creates rooms, but those that exist work
  env = {};
  object = new Hub(state, env);
  assert.equal((await ask("/api/rooms", { method: "POST", body: "{}" })).status, 403);
  assert.deepEqual(await (await ask("/api/server")).json().then((j: any) => [j.needsPassword, j.canCreate]), [true, false]);
  assert.equal((await status()).status, 200);
  assert.equal(hostingError(new Error("some bug")), null);
});

test("everything the page and the extension say has a Russian text", () => {
  const page = joinPage("r_test", "http://localhost", "n");
  const script = page.split(/<script[^>]*>/).pop()!;
  const popup = readFileSync(new URL("../extension/popup.js", import.meta.url), "utf8");
  const content = readFileSync(new URL("../extension/content.js", import.meta.url), "utf8");
  for (const [name, code] of [["page", script], ["popup", popup], ["badge", content]] as const) {
    const at = code.indexOf("const RU = {") + "const RU = ".length;
    const end = name === "page" ? code.indexOf("\n", at) : code.indexOf("\n" + (name === "badge" ? "  " : "") + "};", at) + (name === "badge" ? 4 : 2);
    const RU = new Function("return " + code.slice(at, end).replace(/;\s*$/, ""))() as Record<string, string>;
    const said = [...code.matchAll(/\b(?:tr|say)\(\s*("(?:[^"\\]|\\.)*")/g)].map((m) => new Function("return " + m[1])() as string);
    assert.ok(said.length > 3, name);
    assert.deepEqual([...new Set(said.filter((t) => !RU[t]))], [], name);
    for (const [en, ru] of Object.entries(RU)) assert.deepEqual((ru.match(/\{\d\}/g) ?? []).sort(), (en.match(/\{\d\}/g) ?? []).sort(), en);
  }
});

test("the bundles carry the license texts of the libraries inside them", () => {
  const at = (p: string) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const plugin = at("plugin/lib/THIRD_PARTY_LICENSES.txt"), worker = at("cloudflare/worker.mjs");
  for (const text of [plugin, worker]) {
    assert.match(text, /^@modelcontextprotocol\/\S+ \S+ \(MIT\)$/m);
    assert.match(text, /^zod \S+ \(MIT\)$/m);
    assert.match(text, /Permission is hereby granted, free of charge/);
  }
  assert.equal(at("plugin/LICENSE"), at("LICENSE"));
});
