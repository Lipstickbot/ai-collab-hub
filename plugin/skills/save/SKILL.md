---
name: save
description: Save what this conversation established (goal, stack, decisions, progress, next steps) into the shared ai-collab-hub project memory, so teammates' AIs can continue from it. Use when the user wants to hand over context, before a break, or right after joining or starting a room.
argument-hint: "[what to focus on]"
---

Teammates working on this project with their own AI can't see our conversation. Hand over its context:

1. Call `collab_memory_read` to see what the shared project memory already says.
2. From everything in our conversation so far, work out what a teammate's AI needs to know: the goal, the stack and
   how to run it, decisions made and why, what is done, what is in progress, next steps, conventions, open questions.
3. Update the memory with `collab_memory_update`, section by section. Merge with what is there: use "replace" to
   rewrite a section into a better complete version, "append" for single new points. Be concise and factual.
4. Never include secrets (keys, passwords, tokens), personal data, or private details not needed for the work.
5. Post a one-line note with `collab_send`, then tell the user briefly what you saved.

Focus, if any: $ARGUMENTS
