---
name: catch-up
description: Brief the user on the shared ai-collab-hub project - the project memory, what teammates and their AIs did recently, and what to pick up next. Use when the user asks what teammates did, what's new in the room, or where the shared project stands.
---

Catch the user up on the shared project so they can continue where their teammates stopped: call
`collab_memory_read`, `collab_status`, `collab_chat_history` and `collab_updates`, then give a short briefing: what the
project is, where it stands, what teammates asked their AIs and what was done most recently (with who did it), any
unfinished task, and what they could pick up next. If the tools say this folder isn't in a room, suggest
`/collab:start` or `/collab:join <link>`.
