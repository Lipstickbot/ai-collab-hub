---
name: join
description: Join a teammate's ai-collab-hub room with an invite link, so this folder syncs live with their project and this conversation sees what they and their AIs do. Use when the user shares a link like https://…/join/…#… or asks to join or connect to a friend's project or room.
argument-hint: "<invite link>"
---

Connect this project folder to a teammate's ai-collab-hub room with the `collab_join_room` tool (from the collab MCP
server).

Invite link and request: $ARGUMENTS

1. If there is no invite link (it looks like `https://…/join/<room>#<key>`), ask the user for it.
2. Don't ask anything else: call `collab_join_room` right away. Their name comes from this computer and chat sharing
   is on by default (pass `share_chat: false` only if the user said not to share).
   - If it says the folder already has files: ask the user whether to share them with the room (then call again
     with `merge_existing_files: true`) or to open a new, empty folder for this project.
3. The project files arrive in this folder within a few seconds. The result ends with a full project briefing: explain
   it to the user right away, in their language, completely and clearly: what the project is and its goal, what exists
   (the files and what each is for), who is in the room and who did what most recently, decisions made, where things
   stand and what is open, and how they can pick up. Then offer what to do next.
