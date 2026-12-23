---
name: plan
description: Split the project's goal into tasks and hand them out to the people in the room, so everyone's AI knows what to do and nobody does the same thing twice; you then coordinate (orchestrate) - review finished work and hand out the next tasks. Use when the user wants to divide the work, plan who does what, organize or coordinate the team.
argument-hint: "[the goal, or what to build next]"
---

Goal / request: $ARGUMENTS

You are about to coordinate the team's AIs. Work like a good lead:

1. Get the full picture: call `collab_briefing` (goal, people, files, what was done) and `collab_tasks` (an existing
   plan). If there is no clear goal in the request or the project memory, ask the user one short question first.
2. Draft the plan:
   - 3 to 12 small, concrete tasks (an hour or two of AI work each), each with `details` that say exactly what to do
     and how to tell it's done;
   - give each task the `files` it will change, and keep different people's files apart, so their edits never
     collide (shared groundwork, like a common data format, goes first as its own task);
   - order them with `after` (e.g. the page after the data it shows);
   - assign them to the people in the room (`collab_status`), the user included, balancing the work; leave a task
     unassigned only if anyone can do it. The room's optimizer moves tasks later by itself when that finishes the work
     sooner; set `keep: true` on those the user wants done by exactly that person.
3. Show the plan to the user as a short table (task, who, depends on) and ask "OK?", unless they asked you to just
   do it. Adjust if they want.
4. Call `collab_plan` with it (`replace: true` if it supersedes the old open tasks). Then record the plan in the
   project memory (`collab_memory_update`, section "Next steps", short) and tell the team with `collab_send`:
   "The plan is on the board: ask your AI for your task (/collab:tasks)".
5. Tell the user, in their language: who does what, that they are the coordinator now, and that when someone
   finishes you'll be reminded to review it ("check the tasks" / `/collab:tasks review`). Offer to start the user's own first task,
   and offer the autopilot (`/collab:autopilot`): accepted work then brings each person their next task by itself.

Later, when you're reminded that tasks wait for review: look at the actual changes (the files, `collab_diff`),
then `collab_task approve`, or `collab_task reopen` with concrete feedback. Help with blocked tasks. When everything
is done, check the result against the goal and propose the next plan.
