// Does the connection hold on a bad network? Three folders in one room are edited at once through a proxy that keeps
// cutting connections; the internet goes away for 15 seconds and the hub restarts in the middle. In the end every
// folder must hold every last edit.   npm run test:network [-- good|bad [seconds]]
import net from "node:net";
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os"; import { join } from "node:path";
import { startHub } from "../src/hub/server.js";
import { HubClient, createRoom } from "../src/client.js";
import { FolderSync } from "../src/sync.js";
const MODE = process.argv[2] ?? "bad"; const SECS = Number(process.argv[3] ?? 60);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tmp = await mkdtemp(join(tmpdir(), "collab-network-")); const dbFile = join(tmp, "hub.db");
let hub = await startHub({ port: 0, host: "127.0.0.1", dbFile }); const hubPort = Number(new URL(hub.url).port);
const room = await createRoom(hub.url, "soak");
const live = new Set<net.Socket>(); let down = false, cuts = 0;
const proxy = net.createServer((c) => {
  if (down) return void c.destroy();
  const u = net.connect(hubPort, "127.0.0.1"); live.add(c);
  const end = () => { c.destroy(); u.destroy(); live.delete(c); };
  c.on("error", end); u.on("error", end); c.on("close", end); u.on("close", end);
  const lag = MODE === "bad" ? 60 : 0;
  c.on("data", (d) => setTimeout(() => u.writable && u.write(d), lag)); u.on("data", (d) => setTimeout(() => c.writable && c.write(d), lag));
}); await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(proxy.address() as any).port}`;
const names = ["ann", "bob", "cat"]; const dirs: string[] = [], syncs: FolderSync[] = []; let unreachable = 0;
for (const n of names) {
  const d = join(tmp, n); await mkdir(d); dirs.push(d);
  const s = new FolderSync(new HubClient({ hub: url, room: room.id, key: room.key, name: n }) as any, room.id, d, { log: (m) => { if (/unreachable/.test(m)) unreachable++; } });
  await s.start(); syncs.push(s);
}
const read = (p: string) => readFile(p, "utf8").catch(() => "");
await writeFile(join(dirs[0], "shared.txt"), names.map((n) => `== ${n}\n\n\n\n`).join("")); await sleep(3000);
let stop = false; const lat: number[] = [];
const chaos = MODE === "bad" ? (async () => { while (!stop) { await sleep(700 + Math.random() * 2500); for (const s of live) if (Math.random() < 0.6) { s.destroy(); cuts++; } } })() : null;
const outages = MODE === "bad" ? (async () => {
  await sleep(SECS * 250); down = true; for (const s of live) s.destroy(); console.log("internet off 15s"); await sleep(15000); down = false;
  await sleep(SECS * 150); console.log("hub restart"); await hub.close(); await sleep(4000); hub = await startHub({ port: hubPort, host: "127.0.0.1", dbFile });
})() : null;
const edits = [0, 0, 0]; const t0 = Date.now();
await Promise.all(names.map(async (n, i) => {
  while (Date.now() - t0 < SECS * 1000) {
    await sleep(400 + Math.random() * 1200); const k = ++edits[i];
    await writeFile(join(dirs[i], `${n}-${k % 8}.txt`), `${n} edit ${k}\n`);
    if (k % 9 === 4) await writeFile(join(dirs[i], `gone-${n}.txt`), "x\n");
    if (k % 9 === 0) await rm(join(dirs[i], `gone-${n}.txt`), { force: true });
    if (k % 6 === 0) { const f = join(dirs[i], "shared.txt"); const cur = await read(f); if (cur.includes(`== ${n}\n`)) await writeFile(f, cur.replace(new RegExp(`== ${n}\\n.*\\n`), `== ${n}\n${n} line ${k}\n`)); }
    if (k % 10 === 0) { const at = Date.now(), want = `${n} edit ${k}\n`, other = join(dirs[(i + 1) % 3], `${n}-${k % 8}.txt`); while ((await read(other)) !== want && Date.now() - at < 40000) await sleep(20); lat.push(Date.now() - at); }
  }
}));
for (const [i, n] of names.entries()) await rm(join(dirs[i], `gone-${n}.txt`), { force: true });
stop = true; await chaos; await outages; const tEnd = Date.now();
const snap = async (d: string) => { const o: Record<string, string> = {}; for (const f of (await readdir(d)).filter((f) => f.endsWith(".txt"))) o[f] = await read(join(d, f)); return JSON.stringify(Object.fromEntries(Object.entries(o).sort())); };
let same = false; while (Date.now() - tEnd < 90000) { const s = await Promise.all(dirs.map(snap)); if (s[0] === s[1] && s[1] === s[2]) { same = true; await sleep(16000); const z = await Promise.all(dirs.map(snap)); if (z.every((x) => x === s[0])) break; same = false; } await sleep(250); }
let lost = 0; for (let i = 0; i < 3; i++) for (let s = 0; s < 8; s++) { let k = edits[i]; while (k > 0 && k % 8 !== s) k--; if (k > 0) for (const d of dirs) if ((await read(join(d, `${names[i]}-${s}.txt`))) !== `${names[i]} edit ${k}\n`) { lost++; console.log("LOST", names[i], k, "in", d, JSON.stringify(await read(join(d, `${names[i]}-${s}.txt`)))); } }
for (const d of dirs) for (const f of await readdir(d)) if (f.startsWith("gone-") && !f.includes(".conflict-")) { lost++; console.log("CAME BACK", f, "in", d); }
const sh = await read(join(dirs[0], "shared.txt")); names.forEach((n, i) => { const k = edits[i] - (edits[i] % 6); if (k && !sh.includes(`${n} line ${k}\n`)) { lost++; console.log("shared: missing", n, k); } });
const copies = (await Promise.all(dirs.map((d) => readdir(d)))).flat().filter((f) => f.includes(".conflict-"));
lat.sort((a, b) => a - b);
console.log(JSON.stringify({ MODE, edits, cuts, unreachable, same, lost, conflictCopies: copies, medianMs: lat[lat.length >> 1], p90Ms: lat[Math.floor(lat.length * 0.9)], maxMs: lat.at(-1), waits: lat.length }, null, 1)); console.log(sh);
const ok = same && !lost && !copies.length;
console.log(ok ? "OK: every edit reached every folder" : "FAILED: see above");
for (const s of syncs) await s.stop(); await hub.close(); await rm(tmp, { recursive: true, force: true }); process.exit(ok ? 0 : 1);
