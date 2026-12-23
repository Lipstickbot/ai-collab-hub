---
name: optimize
description: Speed the project up - find what slows the team down (reviews, blocked or abandoned tasks, people with nothing to do) and hand out the tasks better, so everything is done in fewer steps. Use when the user wants to go faster, asks why it is slow, what to do first, or to rebalance or optimize the work.
argument-hint: "[just do it]"
---

Request: $ARGUMENTS

1. Call `collab_optimize` (it only looks). It plays the open tasks through: who is around, what waits for what, which
   files each task changes, and counts how many steps are left now and with a better hand-out.
2. Tell the user, in their language, in a few plain lines: what holds the team up, which tasks would go to whom, and
   how many steps that saves. A "step" is everyone doing one task at the same time; don't turn it into hours.
3. If there are changes, ask "OK?" (unless they asked you to just do it), then call `collab_optimize` with
   `apply: true`, or with `tasks` for only some of them. Only the coordinator or a room manager can; otherwise pass the
   suggestion on to them with `collab_send`.
4. Then take care of what moving tasks can't fix, the task most others wait for first:
   - **waiting for review** (you coordinate): look at the real changes now, then `collab_task approve` or `reopen`;
   - **blocked:** find out what is missing and offer to solve it;
   - **everyone waits for one task:** offer to split it into parts with separate files (`collab_plan`, then
     `collab_task cancel` the big one, and mind the tasks that waited for it);
   - **a circle:** cancel one of the tasks and plan it again without it;
   - **two people on the same files:** ask one of them to wait.
5. If there are no open tasks, offer `/collab:plan`. If the autopilot is off, mention once that with
   `/collab:autopilot` people who run out of work get the next task by themselves.
