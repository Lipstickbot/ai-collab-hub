---
name: start
description: Start a shared room for this project so friends can join and work on it with their own AI (Claude, ChatGPT, Gemini, Cursor, Codex). Use when the user wants to work on this project together with someone, share it live, or collaborate with a friend.
argument-hint: "[room name]"
---

Set up an ai-collab-hub room for this project folder with the `collab_start_room` tool (from the collab MCP server).

User's request: $ARGUMENTS

1. Call `collab_status`. If it works, this folder is already in a room: tell the user, and offer to invite someone
   (`collab_invite`). Stop here, unless they want to bring a room hosted on this computer back online: then call
   `collab_start_room` again (it resumes the room).
2. Ask the user, in one short message, only what you don't know yet:
   - their name, as teammates will see it;
   - whether to share their conversation with you in the room, so teammates and their AIs can continue where they
     stop (recommended; secrets are masked, and anything marked #private is never shared);
   - where the room should live:
     - **from anywhere** (recommended): hosted on this computer, reachable through a free Cloudflare tunnel;
       needs the `cloudflared` program;
     - **local network only**: hosted on this computer, for people on the same Wi-Fi;
     - **their own hub**: if they host one online (its https address).
3. Call `collab_start_room` (where: tunnel / local_network / hub; room name from the request above, if any).
   If it fails because `cloudflared` is missing, show the install line from the error and offer local network only.
4. Tell the user briefly what the tool returned: the room is live and this folder syncs with it. To invite someone,
   offer to create a personal link (`collab_invite` with their name). If the room is hosted on this computer, mention
   that it is reachable while this session is open, and that a tunnel gets a new address each time.
5. Offer to save what you already know about the project into the shared project memory (`/collab:save`).
