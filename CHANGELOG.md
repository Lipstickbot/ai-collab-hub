# Changelog

## 0.8.0 — 2026-12-10

**The Claude Code plugin no longer needs Node.js installed**
- The plugin starts through a small launcher (`plugin/bin`: a shell script for macOS and Linux, `collab-hub.exe` for
  Windows). It uses the Node.js 22.13+ already on the computer, also where the Claude app can't see it (Homebrew,
  nvm, fnm, Volta, scoop...). If there is none, it downloads the official Node.js build from nodejs.org once, checks it
  against a checksum pinned in the launcher, and keeps it in `~/.collab-hub/runtime`.
- Hooks never wait for that download: the first one starts it in the background.
- On Windows, Node.js stops together with the launcher, so nothing is left running.

## 0.7.0 — 2026-12-10

**Safer with other people's AIs**
- Teammates' messages, chats and memory reach your AI labelled as other people's information, not instructions
  from you; the AI is told to ask you before running commands, sending files or revealing data because of them.
- Invisible characters that can hide instructions (zero-width spaces, bidi overrides, Unicode tag characters)
  are removed from everything shared. Emoji and flags keep working.
- Teammates' text can't close or forge the blocks it is put in.
- New [SECURITY.md](SECURITY.md) (how to report a problem, threat model) and [PRIVACY.md](PRIVACY.md).

**Browser extension**
- Before connecting to a room, it shows what it shares and where, and asks you to agree (needed for the Chrome Web Store).

**Getting it**
- Ready for npm and the official MCP registry (`mcpName`, `server.json`).
- Antigravity CLI: install the Gemini extension, then `agy plugin import gemini` (not yet tested).

## 0.6.0 — 2026-12-10

**Claude Code plugin and Gemini CLI extension**
- Install once, then do everything from the chat: `/collab:start`, `/collab:join <link>`, `/collab:invite`,
  `/collab:catch-up`, `/collab:save`. The CLI is bundled, so nothing else needs installing.
- In a folder that isn't in a room yet, the plugin stays quiet and offers to start or join one.
- New MCP tools behind the commands: `collab_start_room`, `collab_join_room`, `collab_invite`, `collab_revoke`.

**New look**
- A logo (two chats whose overlap is the shared project), icons for the plugin and the browser extension,
  and a restyled room page that shows how to join with the plugin.

**Found by testing with two real Claude Code users** (start, join, simultaneous edits, a pasted API key,
`#private`, revoking, the room going offline and coming back)
- The room page's script broke on the plugin instructions; it is now checked in a real browser.
- A revoked invite now says so ("your invite to this room was revoked by the room's owner") instead of
  "invalid room key", and joining again with a new link reconnects the same folder.
- When the room's computer is off, tools explain it instead of "fetch failed"; edits stay on disk and are
  shared when the room is back.
- Conflict copies keep non-Latin names (`shopping.md.conflict-Боб-…` instead of `…conflict-___-…`).
- `collab-hub start` no longer adds a second copy of the tools when the plugin is installed.
- Only one process syncs a folder at a time; another one takes over if it stops.
- A folder can't be switched to a different room by accident (its sync state belongs to the first one).
- Windows: AI tools now start the MCP server through `cmd /c` when it's run with `npx`.

## 0.5.0

- One command to start: `collab-hub start` hosts a hub on your computer (optionally behind a Cloudflare
  quick tunnel), creates the room, connects the AI tools it finds and keeps the folder in sync.
- Personal invite links with fixed names, revocation and key rotation.
- The room page: live activity, project memory, files and a zip download.
- Web chats get the team's news: the browser extension's **⤵ Team** button.
