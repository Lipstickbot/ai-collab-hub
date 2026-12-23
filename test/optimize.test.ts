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
const run = (t: Task[], p: Person[], c: string | null = null) => optimize(t, p, { coordinator: c }, NOW);
const moved = (o: ReturnType<typeof run>) => o.moves.map((m) => `${m.task}:${m.from ?? "-"}>${m.to}`);
const kinds = (o: ReturnType<typeof run>) => o.findings.map((f) => f.kind);

test("one person has everything, others nothing: the work is spread, and as few tasks as possible change hands", () => {
  const o = run([1, 2, 3, 4].map((id) => task(id, { assignee: "Ann" })), here("Ann", "Bob"));
  assert.deepEqual([o.now, o.after, o.moves.length], [4, 2, 2]);
  assert.ok(o.moves.every((m) => m.from === "Ann" && m.to === "Bob" && m.why === "faster"));
  // Bob has two tasks and Cid none: Cid doesn't sit idle, though the whole takes as long
  const idle = run([task(1, { assignee: "Ann", status: "doing" }), task(2, { assignee: "Ann", after: [1] }), task(3, { assignee: "Bob" }), task(4, { assignee: "Bob" })], here("Ann", "Bob", "Cid"));
  assert.deepEqual([idle.now, idle.after, idle.moves.map((m) => m.to)], [2, 2, ["Cid"]]);
  assert.match(renderOptimization(idle, []), /the same, but tasks start sooner/);
  // already even: nobody's tasks are touched
  const even = run([task(1, { assignee: "Ann" }), task(2, { assignee: "Bob" })], here("Ann", "Bob"));
  assert.deepEqual([even.now, even.after, even.moves], [1, 1, []]);
  assert.match(renderOptimization(even, []), /already handed out well/);
});

test("tasks of someone who is away go to people who are here; work in progress of people who are here is left alone", () => {
  const t = [task(1, { assignee: "Zoe", updatedAt: h(72) }), task(2, { assignee: "Zoe", status: "doing", updatedAt: h(72) }), task(3, { assignee: "Ann", status: "doing", updatedAt: h(100) })];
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
      if (m.why === "faster" && o.now !== null) assert.ok(o.after! < o.now || o.finish[1] < o.finish[0], "a present person's task moves only when it helps");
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

test("in a room, turned off: the coordinator is told, only they (or a manager) apply it or turn it on, and the AI can explain it", async () => {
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
    const pages = [1, 2, 3, 4].map((n) => ({ title: `Page ${n}`, assignee: "Ivan", files: [`p${n}.html`] }));
    const count = async (c: InstanceType<typeof HubClient>) => {
      const n: Record<string, number> = {};
      for (const t of (await c.tasks()).tasks) if (t.status !== "cancelled") n[t.assignee ?? "-"] = (n[t.assignee ?? "-"] ?? 0) + 1;
      return n;
    };

    // off: it only suggests
    await ivan.optimize({ auto: false });
    await ivan.plan(pages);
    const board = await ivan.tasks();
    assert.deepEqual([board.auto, board.speedup], [false, { moves: 2, now: 4, after: 2 }]);
    assert.match(tasksReminder(board, "Ivan"), /could be faster: the optimizer would hand out 2 task\(s\) differently \(4 step\(s\) now, 2 step\(s\) after\)/);
    assert.equal((await olga.tasks()).speedup, undefined, "only the coordinator is told");
    await assert.rejects(olga.optimize({ apply: true }), /only the coordinator \(Ivan\)/);
    await assert.rejects(olga.optimize({ auto: true }), /only the coordinator \(Ivan\)/);
    // as an AI calls it (Ivan's, over remote MCP): it explains, and changes nothing by itself
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
    const ai = new Client({ name: "chatgpt", version: "1" });
    const key = parseInvite((await owner.invite("Ivan")).invite).key;
    await ai.connect(new StreamableHTTPClientTransport(new URL(`${hub.url}/mcp/${r.id}/${key}`)));
    const said = ((await ai.callTool({ name: "collab_optimize", arguments: {} })) as any).content[0].text;
    assert.match(said, /As it is now: 4 steps\. With the changes below: 2 steps[\s\S]*Better hand-out:\n- #\d Page \d: Ivan → \w+[\s\S]*collab_optimize with apply: true/);
    await ai.close();
    assert.deepEqual(await count(ivan), { Ivan: 4 }, "looking changes nothing");
    // one of the moves only, by the room's owner
    const look = await olga.optimize();
    const one = await owner.optimize({ apply: true, tasks: [look.moves[0].task] });
    assert.deepEqual(one.applied.map((m) => m.task), [look.moves[0].task]);
    assert.equal((await count(ivan)).Ivan, 3);

    // on again: it goes to work at once, and tells everyone concerned
    await ivan.optimize({ auto: true });
    assert.equal((await count(ivan)).Ivan, 2);
    const told = (await olga.chatHistory()).pop()!;
    assert.equal(told.author, "hub");
    assert.match(told.text!, /^\[optimizer\] @\w+: #\d Page \d is yours now, so the work is done sooner\. @Ivan: you don't need to do it\.$/);
    assert.equal((await ivan.optimize()).after, 2);
  } finally {
    await hub.close();
  }
});

test("by itself from the start: a plan is spread, whoever joins or runs out of work gets some; personal, begun and refused tasks are respected", async () => {
  const { startHub } = await import("../src/hub/server.js");
  const { HubClient, createRoom } = await import("../src/client.js");
  const hub = await startHub({ port: 0, host: "127.0.0.1", dbFile: join(tmp, "auto.db") });
  try {
    const room = async (...names: string[]) => {
      const r = await createRoom(hub.url, "auto");
      const all = names.map((name) => new HubClient({ hub: hub.url, room: r.id, key: r.key, name }));
      for (const c of all) await c.join();
      return { all, late: async (name: string) => { const c = new HubClient({ hub: hub.url, room: r.id, key: r.key, name }); await c.join(); return c; } };
    };
    const who = async (c: InstanceType<typeof HubClient>) => (await c.tasks()).tasks.map((t) => t.assignee);
    const n = async (c: InstanceType<typeof HubClient>, name: string) => (await who(c)).filter((x) => x === name).length;
    const four = [1, 2, 3, 4].map((i) => ({ title: `Page ${i}`, assignee: "Ann" }));

    // two people, one has it all: shared out the moment the plan is made
    const { all: [a, b], late } = await room("Ann", "Bob");
    const made = await a.plan(four);
    assert.deepEqual([await n(a, "Ann"), await n(a, "Bob")], [2, 2]);
    assert.equal(made.filter((t) => t.assignee === "Bob").length, 2, "the coordinator's AI sees who really has them");
    // two more join: one task each, without anyone asking
    await late("Cid"); await late("Dan");
    assert.deepEqual(new Set(await who(a)), new Set(["Ann", "Bob", "Cid", "Dan"]));

    // Bob puts his task back: he isn't given it again
    const his = (await b.tasks()).tasks.find((t) => t.assignee === "Bob")!;
    const back = await b.updateTask(his.id, { action: "drop" });
    assert.notEqual(back.assignee, "Bob");
    for (let i = 0; i < 3; i++) await a.updateTask(his.id, { action: "assign", assignee: null });
    assert.notEqual((await b.tasks()).tasks.find((t) => t.id === his.id)!.assignee, "Bob");

    // given to someone on purpose, or already begun: stays, however busy they are
    const { all: [c, d] } = await room("Ann", "Bob");
    await c.plan(four.map((t) => ({ ...t, keep: true })));
    assert.equal(await n(c, "Ann"), 4);
    const { all: [e] } = await room("Ann", "Bob");
    await e.plan(four);
    const bobs = (await e.tasks()).tasks.filter((t) => t.assignee === "Bob").map((t) => t.id);
    for (const id of bobs) await e.updateTask(id, { action: "assign", assignee: "Ann" });
    const after = (await e.tasks()).tasks;
    assert.ok(bobs.length === 2 && bobs.every((id) => after.find((t) => t.id === id)!.assignee === "Ann"), "what the coordinator gave to Ann by hand stays hers");
    void d;

    // a friend who hasn't joined yet keeps what's planned for them
    const { all: [f] } = await room("Ann");
    await f.plan([1, 2, 3].map((i) => ({ title: `T${i}`, assignee: "Eve" })));
    assert.deepEqual(await who(f), ["Eve", "Eve", "Eve"]);
    // alone in a room: no messages about tasks nobody has
    const { all: [g] } = await room("Ann");
    await g.plan([{ title: "Solo" }]);
    assert.ok(!(await g.chatHistory()).some((x) => x.text?.startsWith("[optimizer]")));

    // Bob finishes his only task while Ann still has several: he gets one of them
    const { all: [h1, h2] } = await room("Ann", "Bob");
    await h1.plan([{ title: "Logo", assignee: "Bob" }, { title: "Big", assignee: "Ann" }, { title: "Form", assignee: "Ann", after: [-2] }, { title: "Text", assignee: "Ann", after: [-2] }], { coordinate: false });
    await h1.updateTask(2, { action: "take" });
    await h2.updateTask(1, { action: "take" });
    await h2.updateTask(1, { action: "done" });
    const now = (await h2.tasks()).tasks;
    assert.equal(now.filter((t) => t.assignee === "Bob" && t.status === "todo").length, 1);
    assert.deepEqual([now[1].assignee, now[1].status], ["Ann", "doing"], "what Ann is doing stays hers");
  } finally {
    await hub.close();
  }
});
