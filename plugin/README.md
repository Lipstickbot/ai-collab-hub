# ai-collab-hub plugin for Claude Code

Work on one project with friends who each use their own AI (Claude, ChatGPT, Gemini, Cursor, Codex): the project
folder is live-synced without git, everyone's conversation with their AI is shared, and a shared project memory
carries the context.

## Install

```
/plugin marketplace add Lipstickbot/ai-collab-hub
/plugin install collab@ai-collab-hub
```

Nothing else to install: if Node.js 22.13+ isn't on your computer, the plugin downloads the official build from
nodejs.org once (checked against a pinned checksum). Restart Claude Code after installing.

## Use

| Command | What it does |
|---|---|
| `/collab:start` | starts a room for this folder (on this computer, reachable through a tunnel or on your network, or on your hub) |
| `/collab:invite Bob` | a personal invite link for Bob (revocable) |
| `/collab:join <link>` | joins a friend's room from this folder |
| `/collab:catch-up` | what teammates did, where things stand, what's next |
| `/collab:save` | saves this chat's context into the shared project memory |

You can also just ask: *"join my friend's project: <link>"*, *"what did the others do?"*.

In folders connected to a room, the plugin adds the project memory and teammates' news to Claude's context, shares
your conversation with the room (secrets masked; messages marked `#private` never), and keeps the folder in sync
while Claude Code runs. In other folders it does nothing.

More: https://github.com/Lipstickbot/ai-collab-hub
