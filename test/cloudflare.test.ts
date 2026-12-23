// The hub on Cloudflare (cloudflare/worker.mjs) in Cloudflare's own runtime, run locally by `wrangler dev`.
// Needs wrangler: `npm install` in cloudflare/ (or COLLAB_WRANGLER=/path/to/wrangler); skipped otherwise.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HubClient } from "../src/client.js";
import { ConflictError, HubError } from "../src/api.js";
import { checkAddress } from "../src/rendezvous.js";

const root = join(import.meta.dirname, "..");
const wrangler = process.env.COLLAB_WRANGLER ?? join(root, "cloudflare", "node_modules", ".bin", "wrangler");
const PASSWORD = "cf-test-password";

async function startWorker(persist: string, port: number): Promise<{ url: string; stop: () => Promise<void> }> {
  const p: ChildProcess = spawn(
    wrangler,
    ["dev", "-c", join(root, "cloudflare", "wrangler.jsonc"), "--port", String(port), "--ip", "127.0.0.1", "--persist-to", persist, "--var", `COLLAB_ADMIN_TOKEN:${PASSWORD}`, "--show-interactive-dev-session=false"],
    { cwd: persist, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let log = "";
  p.stdout!.on("data", (d) => (log += d));
  p.stderr!.on("data", (d) => (log += d));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    if (i > 120 || p.exitCode !== null) throw new Error(`wrangler dev didn't start:\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  return {
    url,
    stop: () =>
      new Promise<void>((resolve) => {
        if (p.exitCode !== null) return resolve();
        p.once("exit", () => resolve());
        p.kill("SIGTERM");
        setTimeout(() => p.kill("SIGKILL"), 5000).unref();
      }),
  };
}

test("the hub on Cloudflare: rooms, files, live updates, people, MCP, and the data stays after a restart", { skip: !existsSync(wrangler) && "wrangler isn't installed (npm install in cloudflare/)", timeout: 180_000 }, async () => {
  const persist = await mkdtemp(join(tmpdir(), "collab-cf-"));
  const port = 18700 + Math.floor(Math.random() * 200);
  let w = await startWorker(persist, port);
  try {
    // creating rooms needs the password
    const info = await (await fetch(`${w.url}/api/server`)).json();
    assert.equal(info.needsPassword, true);
    assert.equal((await fetch(`${w.url}/api/rooms`, { method: "POST", body: "{}" })).status, 401);
    const created = await fetch(`${w.url}/api/rooms`, { method: "POST", headers: { authorization: `Bearer ${PASSWORD}` }, body: JSON.stringify({ name: "cf room" }) });
    assert.equal(created.status, 201);
    const room = await created.json();
    assert.match(room.invite, new RegExp(`^${w.url}/join/${room.id}#`), "invite links use the Worker's own address");
    assert.equal(created.headers.get("access-control-allow-origin"), "*");

    const alice = new HubClient({ hub: w.url, room: room.id, key: room.key, name: "alice", client: "claude-code" });
    await alice.join();
    // files, versions, conflicts, diffs
    const v1 = await alice.writeFile("src/app.js", "console.log(1)\n", { baseVersion: 0 });
    assert.equal(v1.version, 1);
    await assert.rejects(alice.writeFile("src/app.js", "x\n", { baseVersion: 0 }), (e) => e instanceof ConflictError);
    await alice.writeFile("src/app.js", "console.log(2)\n", { baseVersion: 1 });
    assert.equal((await alice.readFile("src/app.js"))!.content, "console.log(2)\n");
    // a picture, byte for byte (its own address on the server, kept as base64 in the Durable Object's database)
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 0xff]);
    await alice.writeFile("img/logo.png", png.toString("base64"), { binary: true });
    const pic = (await alice.readFile("img/logo.png"))!;
    assert.equal(pic.binary, true);
    assert.ok(Buffer.from(pic.content, "base64").equals(png));
    assert.equal(pic.size, png.length);
    // many files in one request (a first sync)
    const many = await alice.writeFiles(Array.from({ length: 50 }, (_, i) => ({ path: `many/f${i}.txt`, content: `${i}\n` })));
    assert.ok(many.every((r) => "ok" in r));
    const back = await alice.readFiles(["many/f0.txt", "many/f49.txt", "img/logo.png"]);
    assert.equal((back[1] as any).content, "49\n");
    assert.equal((back[2] as any).binary, true);
    // history and undo
    const versions = await alice.history("src/app.js");
    assert.deepEqual(versions.map((v) => v.version), [2, 1]);
    assert.equal((await alice.history("img/logo.png"))[0].size, png.length);
    await alice.restore("src/app.js", 1);
    assert.equal((await alice.readFile("src/app.js"))!.content, "console.log(1)\n");
    await alice.restore("src/app.js", 2);
    assert.match(await alice.diff("src/app.js", 1, 2), /-console\.log\(1\)[\s\S]*\+console\.log\(2\)/);
    assert.ok((await alice.listFiles()).some((f) => f.path === "PROJECT_MEMORY.md"), "a new room starts with the project memory");

    // a personal invite; bob waits for news and gets alice's message as it happens
    const inv = await alice.invite("bob");
    const bobKey = decodeURIComponent(inv.invite.split("#")[1]);
    const bob = new HubClient({ hub: w.url, room: room.id, key: bobKey, name: "bob", client: "gemini-cli" });
    const { lastSeq } = await bob.status();
    const waiting = bob.updates({ since: lastSeq, wait: 10 });
    await new Promise((r) => setTimeout(r, 300));
    await alice.send("hello from the cloud");
    const got = await waiting;
    assert.ok(got.events.some((e) => e.type === "message" && e.text === "hello from the cloud"), JSON.stringify(got));
    const st = await bob.status();
    assert.ok(st.online!.some((p) => p.name === "alice"), "who is online");

    // memory, tasks, chat, stats
    await alice.updateMemory({ section: "Decisions", mode: "append", text: "host on Cloudflare" });
    assert.match((await bob.memory()).content, /host on Cloudflare/);
    const [t] = await alice.plan([{ title: "write the README", assignee: "bob" }]);
    await bob.updateTask(t.id, { action: "take" });
    assert.equal((await alice.tasks()).tasks[0].status, "doing");
    await bob.logChat([{ role: "user", text: "make the README" }]);
    assert.ok((await alice.contributions()).some((c) => c.name === "bob" && c.chatTurns === 1));

    // the room's page, the project download, the address-signing key
    const page = await fetch(`${w.url}/join/${room.id}`);
    assert.match(await page.text(), /<html/i);
    const zip = await fetch(`${w.url}/api/rooms/${room.id}/archive.zip`, { headers: { authorization: `Bearer ${room.key}` } });
    assert.equal(zip.headers.get("content-type"), "application/zip");
    assert.equal(Buffer.from(await zip.arrayBuffer()).subarray(0, 2).toString(), "PK");
    const ann = await fetch(`${w.url}/api/rooms/${room.id}/announce`, { method: "POST", headers: { authorization: `Bearer ${room.key}` }, body: JSON.stringify({ url: "https://example.com" }) }).then((r) => r.json());
    assert.ok(checkAddress(room.id, ann.pub, ann.message), "the room's address is signed with its own key");
    assert.equal((await fetch(`${w.url}/extension/sites.json`)).status, 200);

    // the remote MCP endpoint (ChatGPT, claude.ai)
    const mcp = (body: unknown) =>
      fetch(`${w.url}/mcp/${room.id}/${room.key}?name=carol`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify(body),
      });
    const init = await mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
    assert.equal(init.status, 200, await init.clone().text());
    const tools = await (await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
    assert.ok(tools.result.tools.some((x: any) => x.name === "collab_status"));
    const call = await (await mcp({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "collab_send", arguments: { message: "hi from carol's ChatGPT" } } })).json();
    assert.ok(!call.result.isError, JSON.stringify(call));

    // removing someone takes effect at once
    await alice.revoke("bob");
    await assert.rejects(bob.status(), (e) => e instanceof HubError && e.status === 401 && /removed/.test(e.message));

    // Cloudflare restarts the hub when it likes: everything is still there afterwards
    await w.stop();
    w = await startWorker(persist, port);
    const again = new HubClient({ hub: w.url, room: room.id, key: room.key, name: "alice" });
    assert.equal((await again.readFile("src/app.js"))!.version, 4); // two restores above
    assert.ok(Buffer.from((await again.readFile("img/logo.png"))!.content, "base64").equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 0xff])), "the picture survives a restart");
    const hist = await again.updates({ since: 0, limit: 500 });
    assert.ok(hist.events.some((e) => e.text === "hi from carol's ChatGPT"));
    assert.equal((await again.tasks()).tasks.length, 1);

    // the whole project back as it was, and the room deleted for good, in Cloudflare's own database
    const then = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 30));
    await again.deleteFile("src/app.js");
    await again.writeFile("many/f0.txt", "broken\n");
    assert.equal((await again.rollback(then, { apply: true })).changes.length, 2);
    assert.equal((await again.readFile("many/f0.txt"))!.content, "0\n");
    assert.match((await again.readFile("src/app.js"))!.content, /console/);
    await again.deleteRoom("cf room");
    await assert.rejects(again.status(), (e) => e instanceof HubError && e.status === 404);
  } finally {
    await w.stop();
    await rm(persist, { recursive: true, force: true });
  }
});
