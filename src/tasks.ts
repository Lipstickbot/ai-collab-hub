// The room's task board, as text for the AIs: the whole board, what to do next, and the short reminder that goes
// into each AI's context (its own task, files others are working on, and for the coordinator what waits for review).
import type { Contribution, Task, TaskBoard } from "./api.js";

const OPEN = new Set(["todo", "doing", "review", "blocked"]);
const LABEL: Record<string, string> = { todo: "To do", doing: "In progress", review: "Waiting for review", blocked: "Blocked", done: "Done", cancelled: "Cancelled" };

const byId = (b: TaskBoard) => new Map(b.tasks.map((t) => [t.id, t]));

/** Tasks this one waits for that aren't done yet. */
export function waitingFor(b: TaskBoard, t: Task): Task[] {
  const m = byId(b);
  return t.after.map((id) => m.get(id)).filter((x): x is Task => !!x && x.status !== "done" && x.status !== "cancelled");
}

const line = (b: TaskBoard, t: Task, me: string) => {
  const wait = waitingFor(b, t);
  return (
    `#${t.id} ${t.title}` +
    (t.assignee ? ` [${t.assignee === me ? "you" : t.assignee}]` : " [anyone]") +
    (t.files.length ? ` files: ${t.files.join(", ")}` : "") +
    (wait.length && t.status === "todo" ? ` (after ${wait.map((w) => `#${w.id}`).join(", ")})` : "") +
    (t.note && t.status !== "todo" ? `\n    note: ${t.note.replace(/\s+/g, " ").slice(0, 300)}` : "")
  );
};

/** The whole board, open tasks first; done tasks listed briefly. */
export function renderBoard(b: TaskBoard, me: string): string {
  if (!b.tasks.length) return "The room has no tasks yet. Make a plan with collab_plan (it splits the goal into tasks and assigns them).";
  const out = [`Task board${b.coordinator ? ` (coordinator: ${b.coordinator === me ? "you" : b.coordinator})` : ""}${b.autopilot ? ", autopilot on" : ""}:`];
  for (const s of ["doing", "review", "blocked", "todo"]) {
    const ts = b.tasks.filter((t) => t.status === s);
    if (ts.length) out.push("", `${LABEL[s]}:`, ...ts.map((t) => "  " + line(b, t, me)));
  }
  const done = b.tasks.filter((t) => t.status === "done");
  if (done.length) out.push("", `Done (${done.length}): ${done.slice(-15).map((t) => `#${t.id} ${t.title}`).join("; ")}`);
  const n = nextFor(b, me);
  if (n) out.push("", `Next for you: #${n.id} ${n.title} (take it: collab_task take ${n.id}).`);
  return out.join("\n");
}

/** What `me` should do next: their own task in progress, else theirs to do, else an unassigned one that's ready. */
export function nextFor(b: TaskBoard, me: string): Task | null {
  const ready = (t: Task) => t.status === "todo" && !waitingFor(b, t).length;
  return (
    b.tasks.find((t) => t.status === "doing" && t.assignee === me) ??
    b.tasks.find((t) => ready(t) && t.assignee === me) ??
    b.tasks.find((t) => ready(t) && !t.assignee) ??
    null
  );
}

/** Other people's tasks in progress that touch `path` (the file itself or a folder above it). */
export function claimedBy(b: TaskBoard, me: string, path: string): Task[] {
  return b.tasks.filter(
    (t) => t.status === "doing" && t.assignee && t.assignee !== me && t.files.some((f) => path === f || path.startsWith(f.replace(/\/*$/, "/"))),
  );
}

/** The few lines each AI gets with every turn while the room has open tasks; "" when there's nothing to say. */
export function tasksReminder(b: TaskBoard, me: string): string {
  const open = b.tasks.filter((t) => OPEN.has(t.status));
  if (!open.length) return "";
  const out: string[] = [];
  const mine = open.filter((t) => t.status === "doing" && t.assignee === me);
  for (const t of mine) out.push(`You are on task #${t.id}: ${t.title}. When it's finished: collab_task done ${t.id} with a short note of what you did.`);
  if (!mine.length) {
    const n = nextFor(b, me);
    if (n) out.push(`Next task for you: #${n.id} ${n.title}${n.assignee === me ? " (assigned to you)" : ""}. If the user agrees, take it: collab_task take ${n.id}.`);
  }
  const others = open.filter((t) => t.status === "doing" && t.assignee && t.assignee !== me && t.files.length);
  if (others.length) {
    out.push(
      `Being changed by others right now, so leave these alone unless the user insists: ` +
        others.map((t) => `${t.files.join(", ")} (${t.assignee}, #${t.id})`).join("; ") + `.`,
    );
  }
  if (b.coordinator === me) {
    const review = open.filter((t) => t.status === "review");
    const blocked = open.filter((t) => t.status === "blocked");
    if (review.length) out.push(`As coordinator, review: ${review.map((t) => `#${t.id} ${t.title} (by ${t.assignee})`).join("; ")}. Check the work, then collab_task approve, or reopen with what to fix.`);
    if (blocked.length) out.push(`Blocked, needs you: ${blocked.map((t) => `#${t.id} ${t.title} (${t.assignee}: ${t.note.slice(0, 120)})`).join("; ")}.`);
    const unassigned = open.filter((t) => t.status === "todo" && !t.assignee);
    if (unassigned.length >= 3) out.push(`${unassigned.length} tasks have nobody yet: assign them (collab_task assign) if people are free.`);
  }
  if (!out.length) return "";
  return out.join("\n");
}

/** The open part of the board for a project briefing. */
export function briefingTasks(b: TaskBoard, me: string): string {
  const open = b.tasks.filter((t) => OPEN.has(t.status));
  const done = b.tasks.filter((t) => t.status === "done").length;
  if (!b.tasks.length) return "";
  return [
    `TASKS (${open.length} open, ${done} done${b.coordinator ? `; coordinator: ${b.coordinator}` : ""}):`,
    ...open.slice(0, 40).map((t) => `- [${LABEL[t.status]}] ${line(b, t, me)}`),
  ].join("\n");
}

/** Who did how much, as a short table for the AI to show. */
export function renderContributions(list: Contribution[]): string {
  const people = list.filter((c) => c.tasksDone || c.inProgress || c.inReview || c.blocked || c.fileEdits || c.chatTurns || c.messages);
  if (!people.length) return "Nobody has done anything in the room yet.";
  const total = people.reduce((n, c) => n + c.tasksDone, 0);
  return [
    `Contribution (tasks accepted; first time = accepted without being sent back):`,
    ...people.map(
      (c) =>
        `- ${c.name}: ${c.tasksDone} task(s) done${total ? ` (${Math.round((100 * c.tasksDone) / total)}% of all)` : ""}` +
        (c.tasksDone ? `, ${c.firstTime} first time` : "") +
        (c.sentBack ? `, sent back ${c.sentBack}x` : "") +
        (c.inProgress ? `, ${c.inProgress} in progress` : "") +
        (c.inReview ? `, ${c.inReview} in review` : "") +
        (c.blocked ? `, ${c.blocked} blocked` : "") +
        `; ${c.fileEdits} file change(s) in ${c.filesTouched} file(s), ${c.chatTurns} request(s) to their AI, ${c.messages} message(s)` +
        (c.lastActive ? `; last active ${c.lastActive.replace("T", " ").slice(0, 16)} UTC` : ""),
    ),
  ].join("\n");
}
