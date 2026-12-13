---
name: chats
description: Show a teammate's full conversation with their AI in this project's ai-collab-hub room - every message they wrote and what their AI answered, in order, like a notebook. Use when the user asks what a teammate (or everyone) wrote to their AI, how the AI answered, or wants to read the room's conversations.
argument-hint: "[name]"
---

Request: $ARGUMENTS

1. Call `collab_chat_history` (with `author` if the user named someone; `limit` 200). If you don't know who is in the
   room, call `collab_status` first. If the name doesn't match anyone, show the names that exist.
2. Show the conversation in full, in order, as a notebook, without shortening or paraphrasing what was written:
   - **In [1]** · *name, time*: what they wrote to their AI (quoted)
   - **Out [1]** · *their AI*: what it answered
   (code stays in code blocks). If it is very long, show the latest 10 exchanges in full and say how many came before.
3. Then call `collab_room_page` with `tab: "chats"` (and `person`) and give the user the link: the same notebook in
   the browser, updated live, with a button to download it as a .ipynb notebook.
