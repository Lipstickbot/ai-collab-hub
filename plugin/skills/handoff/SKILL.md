---
name: handoff
description: Hand the current work over to a teammate, who carries on with their own AI exactly where this stopped. Use when the user is out of AI limits or messages, stops for the day, goes away, or says a friend should continue ("передай Васе", "hand this to Ann", "I'm out of tokens"). Also when the user asks to continue a teammate's work: then take the handover task.
---

When the user stops and someone else continues:

1. Call `collab_handoff` with a short `title` and a `note` in the user's language that lets a stranger carry on
   without asking anything: the goal; what is done (which files, what works); where exactly it stopped; what is
   left, in order; how to check that it works; anything tricky (errors seen, decisions and why). Pass `to` if the
   user named who continues, and the `files` the work touches. No secrets.
2. Tell the user in one or two lines that it's handed over, and what to tell their friend: just say to their own AI
   "continue <your name>'s work".

When the user asks to continue a teammate's work ("продолжи за Васей", "pick up Ann's work"):

1. Call `collab_tasks`, find the task "Continue <name>'s work: ..." and take it with `collab_task` (`take`).
2. Read its note, and the teammate's latest conversation with `collab_chat_history` (author: their name) if the note
   leaves something open. Tell the user in a few lines where things stand, then carry on with what's left.
