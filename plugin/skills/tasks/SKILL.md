---
name: tasks
description: Show the room's task board (who does what), take your next task and do it, mark it finished, or - as coordinator - review finished tasks. Use when the user asks what to do, what their task is, who does what, to take or finish a task, or to check the team's work.
argument-hint: "[next | done | review | assign #3 to Bob]"
---

Request: $ARGUMENTS

1. Call `collab_tasks` and show the user the board briefly, in their language: in progress (who), waiting for review,
   blocked, to do, and what's next for them. If there are no tasks, offer `/collab:plan`.
2. Then do what they asked:
   - **next / my task / what should I do:** take the next task (`collab_task take <id>`), read its details, tell the
     user what you'll do, and do it, changing only the files the task names where you can. Finish with
     `collab_task done <id>` and a short note (what you did, anything the next person should know).
   - **done:** `collab_task done <id>` with a note of what was done.
   - **stuck:** `collab_task block <id>` with what blocks it, and tell the coordinator with `collab_send`.
   - **review / check the work** (the coordinator): for each task waiting for review, look at the real changes
     (files, `collab_diff`) against its details; then `collab_task approve <id>`, or `collab_task reopen <id>` with
     concrete feedback. Report to the user what was accepted and what went back.
   - **assign / give a task to someone:** `collab_task assign <id>` with their name.
3. Never take a task assigned to someone else, or start one that waits for unfinished tasks, without asking the user.
