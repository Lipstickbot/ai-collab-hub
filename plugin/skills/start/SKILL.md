---
name: start
description: Start a shared room for this project so friends can join and work on it with their own AI (Claude, ChatGPT, Gemini, Cursor, Codex). Use when the user wants to work on this project together with someone, share it live, or collaborate with a friend.
argument-hint: "[room name]"
---

Set up an ai-collab-hub room for this project folder with the `collab_start_room` tool (from the collab MCP server).

User's request: $ARGUMENTS

1. Call `collab_status`. If it works, this folder is already in a room: give the user the room's link (from
   `collab_status` / the start tool) and stop, unless they want to bring a room hosted on this computer back online:
   then call `collab_start_room` again (it resumes the room).
2. Don't ask the user anything first. Call `collab_start_room` right away with only what the request says (a room
   name, a hub address, "local network"...). The defaults are what most people want: their name comes from this
   computer, and their conversation is shared with the room (secrets masked, #private never).
3. Reply in a few lines:
   - the room is live and this folder syncs with it;
   - **the link to send to friends**, and that they type `/collab:join <link>` in Claude Code with the collab plugin
     (install: `/plugin marketplace add Lipstickbot/ai-collab-hub`, then `/plugin install collab@ai-collab-hub`);
   - anyone with the link can join, so share it only with people they trust;
   - if the tool says the room runs on this computer, that it's reachable while this session is open.
4. Offer, in one line, to save what you already know about the project into the shared memory (`/collab:save`).
