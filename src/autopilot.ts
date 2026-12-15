// Personal autopilot: when my AI finishes a turn and has no task in progress, but the room's board has a next task
// for me, it goes on with that task instead of waiting for my next message. Claude Code's Stop hook can ask the AI to
// continue with a reason, which is how this works (other tools' hooks can't, yet). Off unless I turn it on for this
// folder ("autopilot on"). It never nags about the same task twice in a row, and stops after a number of tasks a day,
// so a misunderstanding can't keep an AI going forever.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { HubClient } from "./client.js";
import type { ProjectConfig } from "./config.js";
import { fence } from "./context.js";
import { nextFor } from "./tasks.js";

/** Tasks a day the autopilot moves on to by itself, per folder. */
export const AUTOPILOT_DAILY = 12;

type State = { day: string; count: number; last: number | null };

/** The reason to give the AI to go on with its next task, or null to let it stop. */
export async function autopilotContinue(cfg: ProjectConfig): Promise<string | null> {
  if (!cfg.autopilot) return null;
  const board = await new HubClient(cfg).tasks().catch(() => null);
  if (!board) return null;
  const me = cfg.name;
  // a task in progress means the AI stopped mid-way, most likely to ask the user something: let it
  if (board.tasks.some((t) => t.status === "doing" && t.assignee === me)) return null;
  const next = nextFor(board, me);
  if (!next) return null;
  const file = join(cfg.root, ".collab", "autopilot.json");
  const today = new Date().toISOString().slice(0, 10);
  let s: State = { day: today, count: 0, last: null };
  try {
    const saved = JSON.parse(await readFile(file, "utf8"));
    if (saved?.day === today) s = { day: today, count: Number(saved.count) || 0, last: saved.last ?? null };
  } catch {}
  // asked to go on with this very task last time and it still isn't taken: the AI decided not to; respect that
  if (s.last === next.id) return null;
  if (s.count >= AUTOPILOT_DAILY) return null;
  await writeFile(file, JSON.stringify({ day: today, count: s.count + 1, last: next.id })).catch(() => {});
  return (
    `Autopilot (collab room): you finished your turn, and the team's task board has a next task for ${me}: ` +
    `#${next.id}. Take it with collab_task take ${next.id}, tell the user in one line that you're moving on to it, do it ` +
    `(changing only the files it names where you can), and finish with collab_task done ${next.id} and a short note. ` +
    `If the user asked you to stop or wait, or the task needs their decision, don't start it: say so and stop. ` +
    `The task, as a teammate wrote it:\n${fence(`${next.title}${next.details ? `\n\n${next.details}` : ""}`)}`
  );
}
