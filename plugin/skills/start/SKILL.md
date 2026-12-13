---
name: start
description: Start a shared room for this project so friends can join and work on it with their own AI (Claude, ChatGPT, Gemini, Cursor, Codex). Use when the user wants to work on this project together with someone, share it live, or collaborate with a friend.
argument-hint: "[room name]"
---

Set up an ai-collab-hub room for this project folder with the `collab_start_room` tool (from the collab MCP server).

User's request: $ARGUMENTS

1. Call `collab_start_room` right away, also when this folder is already in a room: it then brings the room back
   online and returns its current link (a link hosted on this computer changes when the session restarts, so never
   give the user a link from memory, from `collab_status` or from earlier in the chat).
2. Don't ask the user anything first. Pass only what the request says (a room
   name, a hub address, "local network"...). The defaults are what most people want: their name comes from this
   computer, and their conversation is shared with the room (secrets masked, #private never).
3. Reply in a few lines:
   - the room is live and this folder syncs with it;
   - **the link to send to friends**, and that they type `/collab:join <link>` in Claude Code with the collab plugin
     (install: `/plugin marketplace add Lipstickbot/ai-collab-hub`, then `/plugin install collab@ai-collab-hub`);
     friends with Codex install it once with `/collab:connect codex` in Claude Code, or in a terminal:
     `npx -y github:Lipstickbot/ai-collab-hub install codex`, then ask Codex "join this collab room: <link>";
     for a friend's ChatGPT or claude.ai, offer `/collab:connect chatgpt` (nothing to install for them);
   - share the link only with people they trust; everyone who joins with it appears under their own name, and the
     user can manage the team with `/collab:team` (make someone an admin who can also invite and remove people,
     or remove someone);
   - if the tool says the room runs on this computer, that it's reachable while this session is open.
4. Offer, in one line, to save what you already know about the project into the shared memory (`/collab:save`).
