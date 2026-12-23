// The optimizer of the room's task board: looks at who is around, what waits for what and which files each task
// changes, plays the rest of the work through step by step, and finds what slows the team down and which tasks to hand
// to whom so everything is finished sooner. Pure functions: the hub runs them (and applies the moves), tests too.
// Every task counts as one step: nobody knows how long a task takes, so results are "steps", never hours.
import type { Optimization, OptimizeFinding, OptimizeMove, Task } from "./api.js";

/** Someone not seen for this long counts as away: their unstarted tasks can go to others. */
export const AWAY_MS = 48 * 3600_000;
/** Only people seen this recently are given other people's (or nobody's) tasks. */
export const RECENT_MS = 12 * 3600_000;
/** Finished work waiting this long for the coordinator is a hold-up. */
export const REVIEW_MS = 12 * 3600_000;

export interface Person {
  name: string;
  online: boolean;
  /** When they last did anything in the room (null: never). */
  lastActive: string | null;
}

const isOpen = (t: Task) => t.status !== "done" && t.status !== "cancelled";

/** For each open task, how many other open tasks can't start before it is done (directly or further down the line). */
export function unlocks(tasks: Task[]): Map<number, number> {
  const open = tasks.filter(isOpen);
  const next = new Map<number, number[]>(open.map((t) => [t.id, []]));
  for (const t of open) for (const id of t.after) next.get(id)?.push(t.id);
  const out = new Map<number, number>();
  for (const t of open) {
    const seen = new Set<number>();
    const todo = [...next.get(t.id)!];
    while (todo.length) {
      const id = todo.pop()!;
      if (seen.has(id) || id === t.id) continue;
      seen.add(id);
      todo.push(...next.get(id)!);
    }
    out.set(t.id, seen.size);
  }
  return out;
}

/** Two tasks change the same file (or one changes a folder the other's file is in). */
export function sameFiles(a: Task, b: Task): boolean {
  const inside = (x: string, y: string) => x === y || x.startsWith(y.replace(/\/*$/, "/"));
  return a.files.some((f) => b.files.some((g) => inside(f, g) || inside(g, f)));
}

/** The longest line of open tasks that wait for each other, from each task on (what can't be shortened by more people). */
function depths(open: Task[]): { depth: Map<number, number>; loop: number[] } {
  const next = new Map<number, number[]>(open.map((t) => [t.id, []]));
  const waits = new Map<number, number>();
  for (const t of open) {
    const w = [...new Set(t.after)].filter((id) => next.has(id));
    waits.set(t.id, w.length);
    for (const id of w) next.get(id)!.push(t.id);
  }
  const order: number[] = open.filter((t) => !waits.get(t.id)).map((t) => t.id);
  for (let i = 0; i < order.length; i++) {
    for (const n of next.get(order[i])!) {
      waits.set(n, waits.get(n)! - 1);
      if (!waits.get(n)) order.push(n);
    }
  }
  const depth = new Map<number, number>();
  for (const id of [...order].reverse()) depth.set(id, 1 + Math.max(0, ...next.get(id)!.map((n) => depth.get(n) ?? 0)));
  const ordered = new Set(order);
  return { depth, loop: open.filter((t) => !ordered.has(t.id)).map((t) => t.id) };
}

type Who = Map<number, string | null>;

export interface OptimizeRules {
  coordinator?: string | null;
  /** Tasks given to their person on purpose (or already begun by them once): they keep them while they're around. */
  keep?: number[];
  /** Who put a task back: they don't get it again. */
  refused?: Record<string, string[]>;
}

export function optimize(tasks: Task[], people: Person[], rules: OptimizeRules = {}, now = Date.now()): Optimization {
  const coordinator = rules.coordinator ?? null;
  const age = (iso: string | null) => (iso ? now - Date.parse(iso) : Infinity);
  const open = tasks.filter(isOpen);
  const known = new Map(people.map((p) => [p.name, p]));
  for (const t of open) if (t.assignee && !known.has(t.assignee)) known.set(t.assignee, { name: t.assignee, online: false, lastActive: null });
  const present = [...known.values()].filter((p) => p.online || age(p.lastActive) < AWAY_MS).map((p) => p.name).sort();
  // given something lately but not here (yet), like a friend who joins tomorrow: they have two days to turn up
  const expected = new Set(open.filter((t) => t.assignee && !present.includes(t.assignee) && age(t.updatedAt) < AWAY_MS).map((t) => t.assignee!));
  const here = [...present, ...expected];
  const isHere = new Set(here);
  const recent = present.filter((p) => known.get(p)!.online || age(known.get(p)!.lastActive) < RECENT_MS);
  const takers = new Set(recent.length ? recent : present);
  const keep = new Set(rules.keep ?? []);
  const fixed = (t: Task) => expected.has(t.assignee!) || (keep.has(t.id) && isHere.has(t.assignee!));
  const refused = (t: Task, p: string) => !!rules.refused?.[t.id]?.includes(p);
  const { depth, loop } = depths(open);
  const looped = new Set(loop);
  const opens = unlocks(tasks);
  // (whoever had it hasn't been seen, and it hasn't moved either)
  const gone = (t: Task) => !!t.assignee && !isHere.has(t.assignee);
  // started by someone who has since gone: the work stands still, so it counts as not started
  const stalled = open.filter((t) => t.status === "doing" && gone(t) && age(t.updatedAt) >= AWAY_MS);
  const isStalled = new Set(stalled.map((t) => t.id));
  const movable = open.filter((t) => t.status === "todo" || isStalled.has(t.id));
  // first what the most work waits for
  const queue = movable
    .filter((t) => !looped.has(t.id))
    .sort((a, b) => depth.get(b.id)! - depth.get(a.id)! || opens.get(b.id)! - opens.get(a.id)! || a.id - b.id);
  const started = open.filter((t) => !movable.includes(t) && !looped.has(t.id));
  const clash = new Map<number, Set<number>>(open.map((t) => [t.id, new Set(open.filter((x) => x.id !== t.id && sameFiles(t, x)).map((x) => x.id))]));
  const openIds = new Set(open.map((t) => t.id));
  // whoever already worked on the same files knows them
  const knows = new Map<string, number>();
  for (const t of queue) {
    for (const d of tasks) if (d.status === "done" && d.assignee && sameFiles(t, d)) knows.set(`${t.id} ${d.assignee}`, (knows.get(`${t.id} ${d.assignee}`) ?? 0) + 1);
  }
  const fit = (t: Task, p: string) => knows.get(`${t.id} ${p}`) ?? 0;

  /**
   * Play the work through: at each step everyone does one task they can do. `who` says whose each task is; `help`
   * lets people without one take over somebody else's (and records it in `who`). Returns the steps, how many tasks
   * would never get done, and what is started right away.
   */
  const play = (who: Who, help: boolean): { steps: number; stuck: number; finish: number; first: Map<number, string> } => {
    const done = new Set<number>();
    const left = new Map(queue.map((t) => [t.id, t]));
    const first = new Map<number, string>();
    let steps = 0;
    let finish = 0;
    // under way now: finished in the first step (waiting for review or blocked: nobody's hands are busy with it)
    let running: number[] = started.map((t) => t.id);
    let busy = new Set(started.filter((t) => t.status === "doing" && t.assignee).map((t) => t.assignee!));
    while (left.size || running.length) {
      const ready = [...left.values()].filter((t) => t.after.every((id) => !openIds.has(id) || done.has(id)));
      const free = new Set(here.filter((p) => !busy.has(p)));
      const start = (t: Task, p: string) => {
        free.delete(p);
        left.delete(t.id);
        running.push(t.id);
        if (steps === 0) first.set(t.id, p);
      };
      const clear = (t: Task) => !running.some((id) => clash.get(t.id)!.has(id));
      for (const t of ready) {
        const p = who.get(t.id);
        if (p && free.has(p) && clear(t)) start(t, p);
      }
      for (const t of ready) {
        if (!free.size) break;
        if (!left.has(t.id) || !clear(t)) continue;
        const p = who.get(t.id);
        if (p && (!help || fixed(t))) continue;
        const best = [...free]
          .filter((x) => takers.has(x) && !(p && refused(t, x)))
          .sort((a, b) => Number(refused(t, a)) - Number(refused(t, b)) || fit(t, b) - fit(t, a) || a.localeCompare(b))[0];
        if (!best) continue;
        if (p) who.set(t.id, best);
        start(t, best);
      }
      if (!running.length) break;
      steps++;
      finish += steps * running.length;
      for (const id of running) done.add(id);
      running = [];
      busy = new Set();
    }
    return { steps, stuck: left.size, finish, first };
  };
  // first that everything gets done, then in how few steps, then that each task is done early (nobody sits idle)
  const cost = (r: { steps: number; stuck: number; finish: number }) => r.stuck * 1e10 + r.steps * 1e6 + r.finish;
  const shown = (r: { steps: number; stuck: number }) => (r.stuck || loop.length ? null : r.steps);

  const was: Who = new Map(queue.map((t) => [t.id, t.assignee]));
  const asIs = play(new Map(was), false);
  // the best hand-out, then every move that doesn't make it shorter is taken back: people keep their tasks
  const who: Who = new Map(was);
  if (here.length) play(who, true);
  let best = play(who, false);
  if (cost(best) > cost(asIs)) {
    for (const [id, p] of was) who.set(id, p);
    best = asIs;
  }
  let tries = 80; // a huge board: good enough, quickly
  for (const t of [...queue].reverse()) {
    if (!tries--) break;
    if (who.get(t.id) === t.assignee || gone(t)) continue;
    const p = who.get(t.id)!;
    who.set(t.id, t.assignee);
    if (cost(play(who, false)) > cost(best)) who.set(t.id, p);
  }
  const plan = play(who, false);

  const moves: OptimizeMove[] = [];
  for (const t of queue) {
    const to = who.get(t.id) ?? plan.first.get(t.id) ?? null; // nobody's: whoever would start it now; later ones stay open to anyone
    if (!to || (to === t.assignee && !isStalled.has(t.id)) || (!t.assignee && refused(t, to))) continue;
    moves.push({ task: t.id, title: t.title, from: t.assignee, to, why: !t.assignee ? "free" : gone(t) ? "away" : "faster" });
  }

  const findings: OptimizeFinding[] = [];
  const hours = (iso: string | null) => (iso ? Math.floor(age(iso) / 3600_000) : undefined);
  if (loop.length) findings.push({ kind: "loop", tasks: loop });
  for (const t of open) if (t.status === "blocked") findings.push({ kind: "blocked", tasks: [t.id], who: t.assignee ?? undefined, unlocks: opens.get(t.id) });
  for (const t of open) {
    if (t.status === "review" && (age(t.updatedAt) >= REVIEW_MS || opens.get(t.id))) {
      findings.push({ kind: "review", tasks: [t.id], who: t.assignee ?? undefined, hours: hours(t.updatedAt), unlocks: opens.get(t.id) });
    }
  }
  for (const t of stalled) findings.push({ kind: "stalled", tasks: [t.id], who: t.assignee!, hours: hours(known.get(t.assignee!)!.lastActive), unlocks: opens.get(t.id) });
  for (const p of known.values()) {
    if (isHere.has(p.name)) continue;
    const theirs = open.filter((t) => t.status === "todo" && t.assignee === p.name).map((t) => t.id);
    if (theirs.length) findings.push({ kind: "away", tasks: theirs, who: p.name, hours: hours(p.lastActive) });
  }
  const doing = open.filter((t) => t.status === "doing" && !isStalled.has(t.id));
  for (const [i, a] of doing.entries()) for (const b of doing.slice(i + 1)) if (a.assignee !== b.assignee && clash.get(a.id)!.has(b.id)) findings.push({ kind: "same_files", tasks: [a.id, b.id] });
  const working = new Set([...doing.map((t) => t.assignee), ...plan.first.values()]);
  if (open.some((t) => t.status === "review")) working.add(coordinator); // has work to check
  const idle = [...takers].filter((p) => !working.has(p));
  // nobody can help while everything left waits in one line: splitting the task at its head is what would
  if (open.length && idle.length && present.length > 1) {
    const heads = [...doing, ...queue.filter((t) => plan.first.has(t.id))].filter((t) => opens.get(t.id)).sort((a, b) => opens.get(b.id)! - opens.get(a.id)!);
    findings.push({ kind: "idle", tasks: heads.slice(0, 1).map((t) => t.id), who: idle.join(", ") });
  }
  if (open.length && !present.length) findings.push({ kind: "nobody", tasks: [] });

  return {
    open: open.length,
    now: shown(asIs),
    after: shown(plan),
    finish: [asIs.finish, plan.finish],
    findings,
    moves,
    first: [...open.filter((t) => t.status === "review"), ...queue.filter((t) => plan.first.has(t.id))]
      .map((t) => ({ task: t.id, unlocks: opens.get(t.id) ?? 0 }))
      .filter((x) => x.unlocks > 0)
      .sort((a, b) => b.unlocks - a.unlocks)
      .slice(0, 5),
    applied: [],
  };
}

const s = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const ago = (h?: number) => (h === undefined ? "" : h < 48 ? `${h} h` : `${Math.floor(h / 24)} days`);

/** The optimizer's result as text for the AI. */
export function renderOptimization(o: Optimization, tasks: Task[]): string {
  if (!o.open) return "The board has no open tasks, so there is nothing to optimize. Plan the next step with collab_plan.";
  const name = (id: number) => `#${id} ${tasks.find((t) => t.id === id)?.title ?? ""}`.trim();
  const out: string[] = [];
  const steps = (n: number | null) => (n === null ? "can't be finished as it is" : s(n, "step"));
  const changed = o.moves.length > 0 && !o.applied.length;
  out.push(`${s(o.open, "open task")}. ${changed ? "As it is now" : "Left to go"}: ${steps(o.now)}.` + (changed ? ` With the changes below: ${o.after === o.now ? "the same, but tasks start sooner" : steps(o.after)}.` : "") + ` (One step = everyone does one task at the same time.)`);
  if (o.findings.length) {
    out.push("", "What holds the team up:");
    for (const f of o.findings) {
      const t = f.tasks.map(name).join("; ");
      const waits = f.unlocks ? `; ${s(f.unlocks, "task waits", "tasks wait")} for it` : "";
      out.push(
        "- " +
          {
            loop: () => `these tasks wait for each other in a circle, so none can start: ${t}. Cancel one and plan it again without the circle.`,
            blocked: () => `blocked: ${t}${f.who ? ` (${f.who})` : ""}${waits}.`,
            review: () => `waiting for review${f.hours ? ` for ${ago(f.hours)}` : ""}: ${t}${waits}.`,
            stalled: () => `standing still: ${t}; ${f.who} started it and ${f.hours === undefined ? "hasn't been seen" : `was last seen ${ago(f.hours)} ago`}${waits}.`,
            away: () => `${f.who} ${f.hours === undefined ? "hasn't been in the room yet" : `was last seen ${ago(f.hours)} ago`} and has: ${t}.`,
            same_files: () => `two people are changing the same files: ${t}. One should wait for the other.`,
            idle: () => `nothing to do right now: ${f.who}.` + (t ? ` Most work waits for ${t}: split it into parts that can be done side by side.` : ""),
            nobody: () => `nobody has been active in the room for two days, so there is nobody to hand tasks to.`,
          }[f.kind](),
      );
    }
  }
  if (o.first.length) out.push("", `Do first (other tasks wait for them): ${o.first.map((x) => `${name(x.task)} (${x.unlocks} waiting)`).join("; ")}.`);
  const list = o.applied.length ? o.applied : o.moves;
  if (list.length) {
    out.push("", o.applied.length ? "Handed out now:" : "Better hand-out:");
    const why = { free: "nobody had it", away: "they're away", faster: "they have other work, this one can go in parallel" };
    for (const m of list) out.push(`- #${m.task} ${m.title}: ${m.from && m.from !== m.to ? `${m.from} → ` : ""}${m.to} (${why[m.why]})`);
  } else if (o.now === null) out.push("", "Moving tasks to other people doesn't solve it.");
  else out.push("", "The tasks are already handed out well: moving them around wouldn't finish anything sooner.");
  if (o.auto) out.push("", "The optimizer is on: it does this by itself whenever the board changes or people come and go.");
  return out.join("\n");
}
