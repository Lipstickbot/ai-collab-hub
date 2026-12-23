// The task board's optimizer: what it finds, what it hands to whom, and that it never makes things worse.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Task, TaskStatus } from "../src/api.js";
import { optimize, renderOptimization, unlocks, type Person } from "../src/optimize.js";
import { nextFor, tasksReminder } from "../src/tasks.js";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const h = (n: number) => new Date(NOW - n * 3600_000).toISOString();
const task = (id: number, o: Partial<Task> = {}): Task => ({
  id, title: `T${id}`, details: "", status: "todo", assignee: null, createdBy: "Ann", files: [], after: [], note: "", reopens: 0, createdAt: h(1), updatedAt: h(1), ...o,
});
const here = (...names: string[]): Person[] => names.map((name) => ({ name, online: true, lastActive: h(0) }));
const gone = (name: string, hours: number): Person => ({ name, online: false, lastActive: h(hours) });
const run = (t: Task[], p: Person[], c: string | null = null) => optimize(t, p, c, NOW);
const moved = (o: ReturnType<typeof run>) => o.moves.map((m) => `${m.task}:${m.from ?? "-"}>${m.to}`);
const kinds = (o: ReturnType<typeof run>) => o.findings.map((f) => f.kind);

test("one person has everything, others nothing: the work is spread, and as few tasks as possible change hands", () => {
  const o = run([1, 2, 3, 4].map((id) => task(id, { assignee: "Ann" })), here("Ann", "Bob"));
  assert.deepEqual([o.now, o.after, o.moves.length], [4, 2, 2]);
  assert.ok(o.moves.every((m) => m.from === "Ann" && m.to === "Bob" && m.why === "faster"));
  // already even: nobody's tasks are touched
  const even = run([task(1, { assignee: "Ann" }), task(2, { assignee: "Bob" })], here("Ann", "Bob"));
  assert.deepEqual([even.now, even.after, even.moves], [1, 1, []]);
  assert.match(renderOptimization(even, []), /already handed out well/);
});

test("tasks of someone who is away go to people who are here; work in progress of people who are here is left alone", () => {
  const t = [task(1, { assignee: "Zoe" }), task(2, { assignee: "Zoe", status: "doing", updatedAt: h(72) }), task(3, { assignee: "Ann", status: "doing", updatedAt: h(100) })];
  const o = run(t, [...here("Ann", "Bob"), gone("Zoe", 72)]);
  assert.equal(o.now, null, "with Zoe away it would never be done");
  assert.ok(o.after !== null);
  assert.deepEqual(o.moves.map((m) => [m.task, m.from, m.why]).sort(), [[1, "Zoe", "away"], [2, "Zoe", "away"]]);
  assert.deepEqual(kinds(o).filter((k) => k !== "idle"), ["stalled", "away"]);
  assert.match(renderOptimization(o, t), /can't be finished as it is[\s\S]*Zoe started it and was last seen 3 days ago/);
  // a weekend off is not a reason to take someone's work: under two days they still count
  assert.deepEqual(run([task(1, { assignee: "Zoe" })], [...here("Ann"), gone("Zoe", 40)]).moves, []);
  // nobody around: nothing to hand out
  assert.deepEqual([run([task(1)], [gone("Zoe", 72)]).moves, kinds(run([task(1)], [gone("Zoe", 72)]))], [[], ["nobody"]]);
});

test("two people never get tasks with the same files at the same time, and who knows the files gets the task", () => {
  const o = run([task(1, { assignee: "Ann", files: ["app.js"] }), task(2, { assignee: "Ann", files: ["app.js"] })], here("Ann", "Bob"));
  assert.deepEqual([o.now, o.after, o.moves], [2, 2, []], "side by side they would collide, so moving one doesn't help");
  const folder = run([task(1, { assignee: "Ann", status: "doing", files: ["css"] }), task(2, { files: ["css/main.css"] })], here("Ann", "Bob"));
  assert.deepEqual(folder.moves, [], "waits until css/ is free");
  const knows = run([task(1, { status: "done", assignee: "Cid", files: ["api.js"] }), task(2, { files: ["api.js"] })], here("Ann", "Bob", "Cid"));
  assert.deepEqual(moved(knows), ["2:->Cid"]);
});

test("it names what moving tasks can't fix: reviews and blocked tasks others wait for, circles, one task everyone waits for", () => {
  const t = [
    task(1, { status: "review", assignee: "Bob" }), task(2, { after: [1] }), task(3, { after: [2] }),
    task(4, { status: "blocked", assignee: "Bob", note: "key?" }), task(5, { after: [6] }), task(6, { after: [5] }),
  ];
  const o = run(t, here("Ann", "Bob"), "Ann");
  assert.deepEqual([...kinds(o)].sort(), ["blocked", "idle", "loop", "review"]);
  assert.equal(o.now, null);
  assert.deepEqual(o.first, [{ task: 1, unlocks: 2 }]);
  assert.match(renderOptimization(o, t), /circle[\s\S]*#5 T5; #6 T6[\s\S]*waiting for review for 1 h: #1 T1; 2 tasks wait for it/);
  const line = run([task(1, { assignee: "Ann", status: "doing" }), task(2, { after: [1] })], here("Ann", "Bob"));
  assert.deepEqual(line.findings, [{ kind: "idle", tasks: [1], who: "Bob" }]);
  assert.deepEqual([...unlocks([task(1), task(2, { after: [1] }), task(3, { after: [2] })])], [[1, 2], [2, 1], [3, 0]]);
});

test("the next task is the one others wait for, and not one whose files someone is changing", () => {
  const b = (tasks: Task[]) => ({ coordinator: null, autopilot: false, tasks });
  assert.equal(nextFor(b([task(1), task(2), task(3, { after: [2] })]), "Bob")!.id, 2);
  assert.equal(nextFor(b([task(1, { files: ["a.js"] }), task(2, { files: ["b.js"] }), task(3, { status: "doing", assignee: "Ann", files: ["a.js"] })]), "Bob")!.id, 2);
  assert.equal(nextFor(b([task(1), task(2, { after: [1] }), task(3, { assignee: "Bob" })]), "Bob")!.id, 3, "their own first");
  const rev = tasksReminder({ ...b([task(1, { status: "review", assignee: "Bob" }), task(2, { status: "review", assignee: "Bob" }), task(3, { after: [2] })]), coordinator: "Ann" }, "Ann");
  assert.match(rev, /review: #2 T2 \(by Bob; 1 waiting for it\); #1 T1/);
});

test("on a thousand random boards it never makes anything slower or takes work out of someone's hands", (tt) => {
  let seed = 7;
  const rnd = (n: number) => { // mulberry32
    let x = (seed = (seed + 0x6d2b79f5) | 0);
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) % n;
  };
  let was = 0, is = 0, faster = 0, finite = 0, slowest = 0;
  for (let i = 0; i < 1000; i++) {
    const people = here(...["Ann", "Bob", "Cid", "Dan"].slice(0, 1 + rnd(4)));
    if (!rnd(3)) people.push(gone("Zoe", 100));
    const tasks = Array.from({ length: 1 + rnd(14) }, (_, k) => {
      const status = (["todo", "todo", "todo", "todo", "doing", "review", "blocked", "done"] as TaskStatus[])[rnd(8)];
      return task(k + 1, {
        status,
        assignee: status !== "todo" || rnd(4) ? people[rnd(rnd(2) ? 1 : people.length)].name : null, // often the first person has most
        after: k && !rnd(3) ? [1 + rnd(k)] : [],
        files: rnd(3) ? [`f${rnd(12)}.js`] : [],
        updatedAt: h(rnd(100)),
      });
    });
    const before = JSON.stringify(tasks);
    const t0 = performance.now();
    const o = run(tasks, people);
    slowest = Math.max(slowest, performance.now() - t0);
    assert.equal(JSON.stringify(tasks), before, "only looks");
    assert.ok((o.after ?? Infinity) <= (o.now ?? Infinity), `board ${i}: ${o.now} -> ${o.after}`);
    assert.notEqual(o.after, null, "somebody is here and there is no circle, so everything can be done");
    const by = new Map(tasks.map((t) => [t.id, t]));
    for (const m of o.moves) {
      const t = by.get(m.task)!;
      assert.ok(t.status === "todo" || (t.status === "doing" && t.assignee === "Zoe"), `board ${i}: #${t.id} is ${t.status}`);
      assert.notEqual(m.to, "Zoe");
      if (m.why === "faster") assert.ok((o.after ?? Infinity) < (o.now ?? Infinity), "a present person's task moves only when it helps");
    }
    // done as suggested, it takes as long as promised
    const next = run(tasks.map((t) => { const m = o.moves.find((x) => x.task === t.id); return m ? { ...t, assignee: m.to, status: "todo" as const } : t; }), people);
    assert.ok((next.now ?? Infinity) <= o.after!, `board ${i}: promised ${o.after}, got ${next.now}`);
    if (o.now !== null) { finite++; was += o.now; is += o.after!; if (o.after! < o.now) faster++; }
  }
  assert.ok(faster > 200 && finite > 500 && finite < 1000, `the boards are varied: ${faster} faster, ${finite} finite`);
  tt.diagnostic(`${finite} boards that could finish: ${was} -> ${is} steps (${Math.round(100 - (100 * is) / was)}% fewer), ${faster} got faster; slowest ${slowest.toFixed(1)} ms`);
  const big = Array.from({ length: 200 }, (_, k) => task(k + 1, { assignee: "Ann", after: k > 5 && k % 3 ? [k - 4] : [], files: [`f${k % 60}.js`] }));
  const t0 = performance.now();
  const o = run(big, here("Ann", "Bob", "Cid", "Dan", "Eve"));
  tt.diagnostic(`200 tasks: ${o.now} -> ${o.after} steps in ${(performance.now() - t0).toFixed(0)} ms`);
  assert.ok(o.after! < o.now! / 2);
});

let tmp: string;
before(async () => { tmp = await mkdtemp(join(tmpdir(), "collab-opt-")); });
after(async () => { await rm(tmp, { recursive: true, force: true }); });

test("in a room: the coordinator is told, only they (or a manager) apply it, people are told, and the autopilot shares out work by itself", async () => {
  const { startHub } = await import("../src/hub/server.js");
  const { HubClient, createRoom, parseInvite } = await import("../src/client.js");
  const hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "hub.db") });
  try {
    const r = await createRoom(hub.url, "fast");
    const owner = new HubClient({ hub: hub.url, room: r.id, key: r.key, name: "Lena" });
    await owner.join();
    const member = async (name: string) => {
      const c = new HubClient({ ...parseInvite((await owner.invite(name)).invite), name });
      await c.join();
      return c;
    };
    const ivan = await member("Ivan");
    const olga = await member("Olga");
    await ivan.plan([1, 2, 3, 4].map((n) => ({ title: `Page ${n}`, assignee: "Ivan", files: [`p${n}.html`] })));
    const board = await ivan.tasks();
    assert.deepEqual(board.speedup, { moves: 2, now: 4, after: 2 });
    assert.match(tasksReminder(board, "Ivan"), /could be faster: the optimizer would hand out 2 task\(s\) differently \(4 step\(s\) now, 2 step\(s\) after\)/);
    assert.equal((await olga.tasks()).speedup, undefined, "only the coordinator is told");
    const look = await olga.optimize();
    assert.deepEqual([look.moves.length, look.applied.length], [2, 0]);
    assert.ok((await ivan.tasks()).tasks.every((t) => t.assignee === "Ivan"), "looking changes nothing");
    await assert.rejects(olga.optimize({ apply: true }), /only the coordinator \(Ivan\)/);
    // as an AI calls it (Ivan's, over remote MCP): it explains, and changes nothing by itself
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
    const ai = new Client({ name: "chatgpt", version: "1" });
    const key = parseInvite((await owner.invite("Ivan")).invite).key;
    await ai.connect(new StreamableHTTPClientTransport(new URL(`${hub.url}/mcp/${r.id}/${key}`)));
    const said = ((await ai.callTool({ name: "collab_optimize", arguments: {} })) as any).content[0].text;
    assert.match(said, /As it is now: 4 steps\. With the changes below: 2 steps[\s\S]*Better hand-out:\n- #\d Page \d: Ivan → \w+[\s\S]*collab_optimize with apply: true/);
    await ai.close();
    assert.ok((await ivan.tasks()).tasks.every((t) => t.assignee === "Ivan"));
    // one of the moves only, by the room's owner
    const one = await owner.optimize({ apply: true, tasks: [look.moves[0].task] });
    assert.deepEqual(one.applied.map((m) => m.task), [look.moves[0].task]);
    const rest = await ivan.optimize({ apply: true });
    assert.equal(rest.after, 2);
    assert.match((await olga.chatHistory()).pop()!.text!, /^\[tasks\] optimized the plan, so that the work is done sooner:\n@\w+: #\d Page \d is yours now \(was Ivan's\)/);
    assert.equal((await ivan.tasks()).speedup, undefined, "nothing left to improve");

    // autopilot: Olga runs out of work while Ivan has several tasks left: she gets one of them
    const r2 = await createRoom(hub.url, "auto");
    const a = new HubClient({ hub: hub.url, room: r2.id, key: r2.key, name: "Ann" });
    const b = new HubClient({ hub: hub.url, room: r2.id, key: r2.key, name: "Bob" });
    await a.join(); await b.join();
    await a.plan([{ title: "Logo", assignee: "Bob" }, ...[1, 2, 3].map((n) => ({ title: `Page ${n}`, assignee: "Ann" }))]);
    await a.setAutopilot(true);
    await a.updateTask(2, { action: "take" });
    await b.updateTask(1, { action: "take" });
    await b.updateTask(1, { action: "done" });
    await a.updateTask(1, { action: "approve" });
    const msg = (await b.chatHistory()).filter((e) => e.text?.startsWith("[autopilot]")).pop()!.text!;
    assert.match(msg, /@Bob: #[34] Page [23] is yours now, so the work is done sooner[\s\S]*@Ann: you don't need to do it/);
    assert.equal((await a.tasks()).tasks.filter((t) => t.assignee === "Bob" && t.status === "todo").length, 1);
  } finally {
    await hub.close();
  }
});
