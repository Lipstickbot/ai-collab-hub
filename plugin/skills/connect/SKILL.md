---
name: connect
description: Connect another AI to this project's ai-collab-hub room - a friend's ChatGPT or claude.ai in the browser (nothing to install), or OpenAI Codex on this computer. Use when the user wants to add someone who uses ChatGPT, claude.ai or another web AI, or wants to use Codex with the room.
argument-hint: "[chatgpt|claude|codex] [their name]"
---

Request: $ARGUMENTS

Don't ask questions you can answer yourself. Work out from the request which AI it is; ask only if it isn't clear.

**Codex** (on this computer): call `collab_install_codex`, then tell the user, in their language, to restart Codex, open it
in the project folder (a friend's copy: any empty folder) and ask it "join this collab room: <link>" with the room's link.
Stop there.

**ChatGPT or claude.ai** (in a browser): call `collab_web_ai_link` with `ai` and, if the user said it, `name`.

Give the user the link and the steps from the result, in their language, and remind them:
- send it only to that friend: it works like a password (remove it later with `/collab:invite remove <name>`);
- the friend's AI works on the shared files through the room, and the changes appear in everyone's folder.
If the result warns that the room isn't reachable from the internet, explain that and offer to restart the room
with `/collab:start` (the default opens it to the internet).
Gemini in the browser can't add connectors: for it, point to the browser extension (extension/README.md in the repo).
If the folder isn't in a room yet, offer `/collab:start`.
