// Things that make everyday work easier: handing work to a friend when you stop, "undo" for any file and for the
// project memory, adding files from the room's page, and any AI tool finding the project memory by itself.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startHub } from "../src/hub/server.js";
import { HubClient, createRoom } from "../src/client.js";
import { HubError } from "../src/api.js";
import { AGENTS_SECTION, pointAgentsToMemory } from "../src/agents-md.js";

let tmp: string;
let hub: Awaited<ReturnType<typeof startHub>>;
let room: { id: string; key: string };

before(async () => {
  tmp = await mkdtemp(join(tmpdir(), "collab-conv-"));
  hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "hub.db") });
  room = await createRoom(hub.url, "everyday");
});
after(async () => {
  await hub?.close();
  await rm(tmp, { recursive: true, force: true });
});

async function mcp(name: string) {
  const c = new Client({ name: "t", version: "1" });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${hub.url}/mcp/${room.id}/${room.key}?name=${name}&client=chatgpt`)));
  return c;
}
const text = (r: any) => r.content.map((c: any) => c.text).join("\n");

test("undo: a file's history says who changed what, and any earlier version comes back (deleted ones too)", async () => {
  const alice = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "alice" });
  const bob = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "bob" });
  await alice.writeFile("app.js", "one\n", { summary: "first try" });
  await bob.writeFile("app.js", "one\ntwo\n");
  await alice.writeFile("app.js", "broken\n", { summary: "refactor" });
  const h = await bob.history("app.js");
  assert.deepEqual(h.map((v) => [v.version, v.author]), [[3, "alice"], [2, "bob"], [1, "alice"]]);
  assert.match(h[0].summary ?? "", /^refactor \(\+1 -2\)$/);
  assert.match(h[2].summary ?? "", /^first try \(new file, 2 lines\)$/);
  assert.equal(h[1].size, 8);

  const m = await bob.restore("app.js", 2);
  assert.equal(m.version, 4);
  assert.equal((await alice.readFile("app.js"))!.content, "one\ntwo\n");
  assert.match((await bob.history("app.js"))[0].summary ?? "", /^restored v2 \(/);
  // restoring what's already there changes nothing
  assert.equal((await bob.restore("app.js", 2)).version, 4);
  // deleted by mistake: back
  await alice.deleteFile("app.js");
  assert.equal(await bob.readFile("app.js"), null);
  assert.equal((await bob.history("app.js"))[0].deleted, true);
  await assert.rejects(bob.restore("app.js", 5), (e) => e instanceof HubError && e.status === 404 && /deleted/.test(e.message));
  await bob.restore("app.js", 4);
  assert.equal((await alice.readFile("app.js"))!.content, "one\ntwo\n");
  await assert.rejects(bob.restore("app.js", 99), (e) => e instanceof HubError && e.status === 404);
  // pictures too, byte for byte
  const png = Buffer.from([0x89, 0x50, 0, 1, 2]);
  await alice.writeFile("logo.png", png.toString("base64"), { binary: true });
  await alice.writeFile("logo.png", Buffer.from([9, 9, 0]).toString("base64"), { binary: true });
  assert.equal((await bob.history("logo.png"))[1].size, 5);
  await bob.restore("logo.png", 1);
  const back = (await bob.readFile("logo.png"))!;
  assert.equal(back.binary, true);
  assert.ok(Buffer.from(back.content, "base64").equals(png));
});

test("undo for the project memory: who wrote what, and the AI brings an earlier version back", async () => {
  const ai = await mcp("carol");
  try {
    await ai.callTool({ name: "collab_memory_update", arguments: { section: "Decisions", mode: "append", text: "Use Postgres" } });
    await ai.callTool({ name: "collab_memory_update", arguments: { section: "Decisions", mode: "replace", text: "Use a CSV file" } });
    const h = text(await ai.callTool({ name: "collab_history", arguments: {} }));
    assert.match(h, /PROJECT_MEMORY\.md: \d+ version\(s\)/);
    assert.match(h, /carol {2}memory: rewrote "Decisions"/);
    assert.match(h, /carol {2}memory: added to "Decisions"/);
    const v = Number(/v(\d+) [^\n]*carol {2}memory: added to "Decisions"/.exec(h)![1]);
    const r = text(await ai.callTool({ name: "collab_restore", arguments: { version: v } }));
    assert.match(r, new RegExp(`back as it was in v${v}`));
    const mem = text(await ai.callTool({ name: "collab_memory_read", arguments: {} }));
    assert.match(mem, /Use Postgres/);
    assert.doesNotMatch(mem, /Use a CSV file/);
  } finally {
    await ai.close();
  }
});

test("handoff: out of limits, the friend's AI carries on from a full note, and takes over the task in progress", async () => {
  const dan = await mcp("dan");
  const eve = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "eve" });
  try {
    // dan is in the middle of a task
    const [t] = await eve.plan([{ title: "Sign-in page", assignee: "dan" }], { coordinate: false });
    const danApi = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "dan" });
    await danApi.updateTask(t.id, { action: "take" });
    const r = text(
      await dan.callTool({
        name: "collab_handoff",
        arguments: {
          title: "Sign-in page",
          note: "Done: form in login.html. Left: wire the button to /api/login, then test with a wrong password.",
          to: "eve",
          files: ["login.html"],
        },
      }),
    );
    assert.match(r, /Handed over as task #\d+, assigned to eve; task #\d+ now eve's/);
    assert.match(r, /"continue dan's work"/);
    const board = await eve.tasks();
    const h = board.tasks.find((x) => x.title === "Continue dan's work: Sign-in page")!;
    assert.equal(h.assignee, "eve");
    assert.equal(h.status, "todo");
    assert.deepEqual(h.files, ["login.html"]);
    assert.match(h.details, /wire the button[\s\S]*Was working on: #\d+ Sign-in page/);
    assert.equal(board.tasks.find((x) => x.id === t.id)!.assignee, "eve", "the task in progress goes along");
    assert.equal(board.coordinator, null, "handing over doesn't make dan the coordinator");
    const news = (await eve.updates({ since: 0 })).events.map((e) => e.text ?? "");
    assert.ok(news.some((n) => /\[handoff\] dan handed over "Sign-in page" to eve: task #\d+/.test(n)), news.join("\n"));
  } finally {
    await dan.close();
  }
});

test("the room's page can add files and bring back earlier versions", async () => {
  const page = await (await fetch(`${hub.url}/join/${room.id}`)).text();
  const script = page.split(/<script[^>]*>/)[1].split("</script>")[0];
  new Function(script); // parses
  for (const s of ['id="addFiles"', 'id="pick"', "ondrop", '"/blob"', '"/restore"', '"/history?path="', "Bring back"]) assert.ok(page.includes(s), s);
});

test("any AI chat, even without connectors: the page copies the whole project and saves files from the AI's answer", async () => {
  const c = new HubClient({ hub: hub.url, room: room.id, key: room.key, name: "vova" });
  await c.writeFile("menu.html", "<ul><li>Tea</li></ul>\n", { summary: "menu" });
  const auth = { authorization: `Bearer ${room.key}`, "x-collab-name": "vova" };
  const b = (await (await fetch(`${hub.url}/api/rooms/${room.id}/briefing`, { headers: auth })).json()) as { text: string };
  assert.match(b.text, /menu\.html/);
  const bad = await fetch(`${hub.url}/api/rooms/${room.id}/briefing`);
  assert.equal(bad.status, 401);

  const page = await (await fetch(`${hub.url}/join/${room.id}`)).text();
  const script = page.split(/<script[^>]*>/)[1].split("</script>")[0];
  for (const s of ['data-tab="aichat"', 'id="copyAll"', 'id="answer"', 'id="sendAnswer"', 'id="copyFile"', "Любой ИИ-чат", "FILE:"]) assert.ok(page.includes(s), s);
  // the answer reader, taken from the page itself
  const re = new Function("return " + script.match(/const FILE_RE = (\/.*\/gm);/)![1])() as RegExp;
  const fence = "`".repeat(3);
  const answer = `Done.\n\n### FILE: menu.html\n${fence}html\n<ul><li>Coffee</li></ul>\n${fence}\n\n**FILE: x.txt** not a file\n\n## FILE: \`notes/a.md\`\n${fence}\n# A\n\nline\n${fence}\n`;
  const found = [...answer.matchAll(re)].map((m) => [m[1], m[2]]);
  assert.deepEqual(found, [["menu.html", "<ul><li>Coffee</li></ul>"], ["`notes/a.md`", "# A\n\nline"]]);
});

test("a room on this computer moves to the team's own server: files, pictures, memory and open tasks come along", async () => {
  const { openRoom, useServer, moveRoomToServer } = await import("../src/start.js");
  const { loadConfig } = await import("../src/config.js");
  const dir = join(tmp, "cafe");
  await mkdir(dir, { recursive: true });
  await openRoom({ dir, hub: hub.url, roomName: "cafe", name: "vova", shareChat: false }, () => {});
  const before = loadConfig(dir);
  const a = new HubClient(before);
  await a.writeFile("index.html", "<h1>Cafe</h1>\n", { summary: "page" });
  await a.writeFile("logo.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255]).toString("base64"), { binary: true, summary: "logo" });
  await a.updateMemory({ section: "Decisions", mode: "append", text: "Green colours" });
  const [t1, t2] = await a.plan([{ title: "Menu page" }, { title: "Logo" }], { coordinate: false });
  await a.updateTask(t2.id, { action: "cancel" });
  assert.ok(t1);

  const server = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "server.db"), adminToken: "pw-123" });
  const home = process.env.COLLAB_HOME;
  process.env.COLLAB_HOME = join(tmp, "home");
  try {
    await assert.rejects(moveRoomToServer(dir, () => {}), /No server set up/);
    await useServer(server.url, "pw-123");
    const r = await moveRoomToServer(dir, () => {});
    const after = loadConfig(dir);
    assert.equal(new URL(after.hub).origin, new URL(server.url).origin);
    assert.notEqual(after.room, before.room);
    assert.equal(after.name, "vova");
    const b = new HubClient(after);
    const files = (await b.listFiles({ binary: true })).map((f) => f.path).sort();
    assert.deepEqual(files, ["PROJECT_MEMORY.md", "index.html", "logo.png"]);
    assert.equal(r.files, 3);
    const logo = await b.readFile("logo.png");
    assert.equal(Buffer.from(logo.content, "base64").at(-1), 255);
    assert.match((await b.memory()).content, /Green colours/);
    assert.deepEqual((await b.tasks()).tasks.map((t) => t.title), ["Menu page"]);
    await assert.rejects(moveRoomToServer(dir, () => {}), /already on/);
  } finally {
    if (home === undefined) delete process.env.COLLAB_HOME;
    else process.env.COLLAB_HOME = home;
    await server.close();
  }
});

test("moving works when the room's hub on this computer isn't running (the AI session that hosted it was closed)", async () => {
  const { openRoom, useServer, moveRoomToServer } = await import("../src/start.js");
  const { loadConfig, updateJson } = await import("../src/config.js");
  const db = join(tmp, "local.db");
  const local = await startHub({ port: 0, host: "127.0.0.1", dbFile: db });
  const port = Number(new URL(local.url).port);
  const dir = join(tmp, "shop");
  await mkdir(dir, { recursive: true });
  await openRoom({ dir, hub: local.url, roomName: "shop", name: "vova", shareChat: false }, () => {});
  await new HubClient(loadConfig(dir)).writeFile("price.txt", "tea 2\n", { summary: "prices" });
  await updateJson(join(dir, ".collab", "config.json"), (d) => void (d.hostedHub = { port, db, tunnel: true }));
  await local.close();

  const server = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "server2.db"), adminToken: "pw-9" });
  const home = process.env.COLLAB_HOME;
  process.env.COLLAB_HOME = join(tmp, "home2");
  try {
    await useServer(server.url, "pw-9");
    const r = await moveRoomToServer(dir, () => {});
    assert.equal(r.files, 2); // price.txt and the memory
    const cfg = JSON.parse(await readFile(join(dir, ".collab", "config.json"), "utf8"));
    assert.equal(cfg.hostedHub, undefined);
    assert.equal((await new HubClient(loadConfig(dir)).readFile("price.txt")).content, "tea 2\n");
    // the hub started for the move is stopped again
    await assert.rejects(fetch(`http://127.0.0.1:${port}/api/server`));
  } finally {
    if (home === undefined) delete process.env.COLLAB_HOME;
    else process.env.COLLAB_HOME = home;
    await server.close();
  }
});

test("an AI tool that starts the collab server outside the project (home folder) still works in the folder it has open", async () => {
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const { ListRootsRequestSchema } = await import("@modelcontextprotocol/sdk/types.js");
  const { pathToFileURL } = await import("node:url");
  const { openRoom } = await import("../src/start.js");
  const project = join(tmp, "roots-project");
  const elsewhere = join(tmp, "roots-home");
  await mkdir(project, { recursive: true });
  await mkdir(elsewhere, { recursive: true });
  await openRoom({ dir: project, hub: hub.url, roomName: "roots", name: "rita", shareChat: false }, () => {});
  const { loadConfig } = await import("../src/config.js");
  await new HubClient(loadConfig(project)).writeFile("plan.md", "# Plan\n", { summary: "plan" });

  const c = new Client({ name: "desktop-app", version: "1" }, { capabilities: { roots: { listChanged: true } } });
  c.setRequestHandler(ListRootsRequestSchema, async () => ({ roots: [{ uri: pathToFileURL(project).href, name: "project" }] }));
  const cli = join(import.meta.dirname, "..", "dist", "cli.js");
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [cli, "mcp", "--no-sync"], cwd: elsewhere, stderr: "ignore", env: { ...process.env, COLLAB_NO_UPDATE_CHECK: "1", COLLAB_HOME: join(tmp, "roots-collab-home") } as any }));
  try {
    let out = "";
    for (let i = 0; i < 50 && !/plan\.md/.test(out); i++) {
      out = text(await c.callTool({ name: "collab_list_files", arguments: {} }));
      if (!/plan\.md/.test(out)) await new Promise((r) => setTimeout(r, 200));
    }
    assert.match(out, /plan\.md/);
  } finally {
    await c.close();
  }
});

test("any AI tool opening the folder is sent to the project memory (AGENTS.md), once, without losing what's there", async () => {
  const d = join(tmp, "agents");
  await mkdir(d, { recursive: true });
  assert.equal(pointAgentsToMemory(d), true);
  const made = await readFile(join(d, "AGENTS.md"), "utf8");
  assert.ok(made.includes(AGENTS_SECTION) && made.includes("PROJECT_MEMORY.md"));
  assert.equal(pointAgentsToMemory(d), false, "only once");
  assert.equal(await readFile(join(d, "AGENTS.md"), "utf8"), made);
  // an AGENTS.md of the project's own: kept, the section goes after it
  const e = join(tmp, "agents2");
  await mkdir(e, { recursive: true });
  await writeFile(join(e, "AGENTS.md"), "# Rules\n\nUse tabs.\n\n");
  pointAgentsToMemory(e);
  const both = await readFile(join(e, "AGENTS.md"), "utf8");
  assert.ok(both.startsWith("# Rules\n\nUse tabs.\n\n<!-- ai-collab-hub -->"), both);
  // one that already mentions the memory is left alone
  const f = join(tmp, "agents3");
  await mkdir(f, { recursive: true });
  await writeFile(join(f, "AGENTS.md"), "Read PROJECT_MEMORY.md first.\n");
  assert.equal(pointAgentsToMemory(f), false);
});
