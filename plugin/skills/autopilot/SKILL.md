---
name: autopilot
description: Turn the team autopilot on or off - when you finish a task you go on to your next task by yourself, and (for the coordinator) accepted work automatically brings each person their next task and a message. Use when the user asks for autopilot, to keep working through the tasks, or to stop doing that.
argument-hint: "[on | off]"
---

Request: $ARGUMENTS

1. Call `collab_autopilot` with `on: true` for "on" (or no argument), `on: false` for "off".
2. Tell the user, in their language, in a few lines:
   - On this computer: when you finish a task, you go straight on to their next one on the board, telling them in
     one line, instead of waiting for a message (at most a dozen tasks a day). Saying "stop" or "wait" stops it, and
     you don't start a task that needs their decision.
   - For the room (if the result says it changed): when the coordinator accepts a task, its person gets their next
     task and a message, and people are told when the task they waited for is done.
   - Autopilot works through tasks on the board, so if there are none, offer `/collab:plan`.
3. If it's on and there is a task for the user right now, offer to start it (`collab_task take`).
