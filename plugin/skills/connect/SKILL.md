---
name: connect
description: Connect another AI to this project's ai-collab-hub room - a friend's ChatGPT, claude.ai or Gemini in the browser (nothing to install), or Google Antigravity (Gemini) or OpenAI Codex on this computer. Use when the user wants to add someone who uses ChatGPT, claude.ai, Gemini or another web AI, or wants to use Gemini, Antigravity or Codex with the room.
argument-hint: "[gemini|chatgpt|claude|codex] [their name]"
---

Request: $ARGUMENTS

Don't ask questions you can answer yourself. Work out from the request which AI it is; ask only if it isn't clear.

**Codex** (on this computer): call `collab_install_codex`, then tell the user, in their language, to restart Codex, open it
in the project folder (a friend's copy: any empty folder) and ask it "join this collab room: <link>" with the room's link.
Stop there.

**Gemini**: ask which one only if it isn't clear.
- On this computer (Google Antigravity: its CLI "agy", IDE or app; it replaced Gemini CLI for personal Google accounts):
  call `collab_install_antigravity`, then tell the user to restart Antigravity, open the project folder (a friend's copy:
  any empty folder) and type `/collab:start` or `/collab:join <link>`. A friend on another computer runs
  `agy plugin install https://github.com/Lipstickbot/ai-collab-hub` instead.
- In the browser or on a phone (the Gemini app): call `collab_web_ai_link` with `ai: "gemini"` and pass on the steps and
  Google's conditions from the result, with the other ways if they don't fit.

**ChatGPT or claude.ai** (in a browser): call `collab_web_ai_link` with `ai` and, if the user said it, `name`.

Give the user the link and the steps from the result, in their language, and remind them:
- send it only to that friend: it works like a password (remove it later with `/collab:invite remove <name>`);
- the friend's AI works on the shared files through the room, and the changes appear in everyone's folder.
If the result warns that the room isn't reachable from the internet, explain that and offer to restart the room
with `/collab:start` (the default opens it to the internet).
If the folder isn't in a room yet, offer `/collab:start`.
