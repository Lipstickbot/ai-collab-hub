# ai-collab-hub

**Connect several AI chats to one live, shared project.**

You start building an app in a chat with Claude. A friend picks it up later with ChatGPT, another one with
Gemini or Cursor, and they continue exactly where you stopped:

- **the files**: every change anyone's AI makes shows up in everyone's project folder within a second,
  without commits or pushes;
- **the conversation**: what you asked your AI and what it answered is shared with the room, so your
  friend's AI can read it and carry on;
- **the project memory**: a shared summary of the goal, decisions, current state and next steps.

```
   You + Claude Code ──┐                       ┌── Friend + ChatGPT (remote MCP URL)
                       │      ┌───────────┐    │
   Folder ⇄ live sync ─┼────▶ │    hub    │ ◀──┼── Friend + Gemini CLI / Cursor
                       │      │  (room)   │    │
   Teammate + Codex ───┘      └───────────┘    └── Anyone in a browser (live feed page)
```

It is built on the **Model Context Protocol (MCP)**, the open standard that Claude, ChatGPT, Gemini CLI,
Cursor, Codex, VS Code and others use to plug in tools. One small server works with all of them.

## What you get

- **Rooms**: one per project. A secret invite link lets people in.
- **Live folder sync** (no git needed): edits by you or your AI are uploaded instantly, and teammates'
  edits are written to your disk. `.gitignore` is respected; `.env`, keys and `node_modules` are never synced.
- **Shared timeline**: messages and file changes with diffs, readable by every AI through the
  `collab_updates` tool. In Claude Code a hook adds them to the context **automatically on every prompt**.
- **No lost work**: every file has a version, and writes say which version they started from. If two
  people edit the same file at once, the room's version wins on disk and yours is kept next to it as
  `file.conflict-<you>-<time>`, and your AI is told to merge.
- **Works without local installs**: ChatGPT, claude.ai or any remote-MCP client connects with a URL.
- **History**: every version of every file is kept, so `collab_diff` can compare any two.
- **Shared conversation**: each person's requests to their AI and the AI's answers (with the files it edited)
  go to the room. From Claude Code this happens automatically through hooks, including the part of the session
  before you joined and, with `collab-hub chat import`, earlier sessions. Other AIs log each turn with a tool.
  Obvious secrets (API keys, tokens, passwords, room keys) are masked. `collab-hub chat off` stops sharing.
- **Shared project memory** (`PROJECT_MEMORY.md`): goal, decisions and the reasons behind them, current
  state, next steps, conventions and open questions. Every AI reads it at the start and records what
  matters, so context carries over between people, between different AIs, and from one chat session to the next.

## Shared conversation

So a friend can continue where you stopped, your conversation with your AI is shared with the room.
Both sides of it are included, what you asked and what the AI answered, along with the list of files it edited.
Tool output and the AI's internal reasoning are left out.

| Your AI | How your chat gets shared |
|---|---|
| Claude Code | Automatically, by hooks reading the session transcript after every turn. The part of the session before you joined is included; `collab-hub chat import` adds earlier sessions of this folder. |
| ChatGPT, Gemini, Cursor, claude.ai, … | The AI is instructed to call `collab_log_chat` after each reply with your request and a summary of its answer. It depends on the AI following the instruction, so it can occasionally skip a turn. |

Teammates' AIs see new turns in `collab_updates` (shortened) and read them in full with `collab_chat_history`.
In Claude Code they show up in context automatically on your next prompt.

Privacy:
- It's on by default when you `join`. Use `collab-hub chat off` (or `join --no-share-chat`) to stop sharing, and `collab-hub chat on` to start again.
- API keys, tokens, passwords, private keys and room keys are masked before anything is stored. This is best effort, so still don't paste secrets into a chat you share.
- Chats from before the room existed in ChatGPT/claude.ai can't be read by the tool. Use the `save_context` prompt there to hand over a summary instead.

## Project memory

The conversation shows *how* you got here; the memory is the short version of *where things stand*.

The memory is a normal markdown file in the room (so it is also in everyone's folder and anyone can
edit it by hand), with sections: **Overview, Decisions, Current state, Next steps, Conventions, Open questions**.

- **Reading**: the AI is told to call `collab_memory_read` at the start of a session; it is also shown on
  the first `collab_updates`. In Claude Code a `SessionStart` hook puts it into context automatically.
- **Writing**: `collab_memory_update` appends a signed bullet to a section or rewrites a section. Edits are
  applied on the hub one section at a time, so several AIs updating it at once never overwrite each other.
  The file is capped at 32 KiB to keep it a summary; when it's full, AIs condense sections with "replace".
- **Carrying over an earlier chat**: run the `save_context` prompt in that chat (Claude Code:
  `/mcp__collab__save_context`; elsewhere just ask *"save our project context to the collab project memory"*).
  Your AI summarises the conversation into the memory, without secrets.
- **Joining late**: the `catch_up` prompt reads the memory and recent activity and briefs you.

## Quick start

Requires Node.js 22.13 or newer.

```bash
# install (until it's on npm, install straight from GitHub)
npm install -g github:Lipstickbot/ai-collab-hub
```

### 1. Run a hub (one per team)

```bash
collab-hub serve --port 8787 --public-url https://hub.example.com
```

The hub must be reachable by everybody: a small VPS, Fly.io, Render, Railway (see the `Dockerfile`),
or `cloudflared tunnel --url http://localhost:8787` / `ngrok http 8787` for a quick session from your laptop.
Use HTTPS for anything beyond local testing.

### 2. Create a room and invite people

```bash
collab-hub create "My project" --hub https://hub.example.com
# → Invite link: https://hub.example.com/join/Ab3dE#k3y...   (treat it like a password)
```

Opening the invite link in a browser shows connection instructions and a live feed of the room.

### 3. Everyone joins from their project folder and connects their AI

```bash
cd my-project
collab-hub join 'https://hub.example.com/join/Ab3dE#k3y...' --name Alice
collab-hub setup claude-code      # or: gemini | cursor | claude-desktop | codex | remote
```

| Client | `setup` target | What it configures |
|---|---|---|
| Claude Code | `claude-code` | `.mcp.json` server + hooks: project memory at session start, teammates' news on every prompt, your chat shared after every turn |
| Gemini CLI | `gemini` | `.gemini/settings.json` |
| Cursor | `cursor` | `.cursor/mcp.json` |
| Claude Desktop | `claude-desktop` | global `claude_desktop_config.json` |
| Codex CLI | `codex` | prints a `config.toml` snippet |
| ChatGPT, claude.ai, other remote MCP clients | `remote` | prints a URL to add as a custom connector |

Restart your AI client and you're in. Ask it something like *"check what my teammates did"* or just
work normally: it is told to check the room before editing and to post a note after changes.

> **ChatGPT / claude.ai** can't see your disk, so they read and write the shared files through the hub.
> If you want those edits in a local folder too, run `collab-hub sync` there.

## Tools your AI gets

| Tool | Purpose |
|---|---|
| `collab_updates` | Teammates' messages and file changes since you last looked, with diffs |
| `collab_send` | Post a message: what changed, a question, a hand-off |
| `collab_status` | Room, members (and which AI each uses), file count |
| `collab_list_files` / `collab_read_file` | Browse and read the shared project, including old versions |
| `collab_write_file` / `collab_delete_file` | Change shared files, with optimistic locking via `base_version` |
| `collab_diff` | Diff any two versions of a file |
| `collab_chat_history` | Read teammates' conversations with their AIs in full |
| `collab_log_chat` | Share a turn of your own conversation (non-Claude-Code clients) |
| `collab_memory_read` / `collab_memory_update` | Read and update the shared project memory |

Prompts (slash commands in Claude Code, Gemini CLI and others): `save_context` hands this chat's context over
to the project memory; `catch_up` gives you a briefing on the project.

## CLI

```
collab-hub serve        run a hub
collab-hub create       create a room, print the invite link
collab-hub join         connect this folder to a room
collab-hub setup        configure an AI client
collab-hub status       who's in the room
collab-hub log [-f]     recent activity, -f to follow live
collab-hub send <msg>   post a message as yourself
collab-hub memory       show the shared project memory
collab-hub chat [show|on|off|status|import]   the shared conversation and your sharing setting
collab-hub sync         live-sync this folder without an AI attached (e.g. for your editor)
collab-hub mcp          the stdio MCP server (started by your AI client)
collab-hub hook         Claude Code hook (started by Claude Code)
```

Environment variables: `COLLAB_INVITE`, `COLLAB_NAME`, `COLLAB_DIR` (client); `PORT`, `COLLAB_DB`,
`COLLAB_PUBLIC_URL`, `COLLAB_ADMIN_TOKEN` (hub). With `--admin-token`, only people who have it can create rooms.

## How it works

- **Hub**: a single Node.js process with SQLite (built into Node, so there are no native dependencies). It stores
  rooms, an append-only event log, the current files and every past version. Clients long-poll for events.
- **Local MCP server** (`collab-hub mcp`): your AI client starts it. It exposes the tools above and runs
  the folder sync in the background. It reports your client's name (e.g. `claude-code`) to the room.
- **Remote MCP endpoint** (`/mcp/<room>/<key>?name=You`): stateless Streamable HTTP, for clients that only take a URL.
- **Sync**: `fs.watch` plus a periodic rescan as a safety net. The last-synced version and hash of each
  file are kept in `.collab/sync-state.json`, so changes made while offline reconcile correctly on the next start.

## Security notes

- The invite link and the remote MCP URL contain the room key. Anyone who has them can read and write the room.
- `.collab/` (with the key) is git-ignored automatically.
- `.env*`, `*.pem`, `*.key`, `.git/` and `node_modules/` are never synced, even if `.gitignore` says otherwise.
- The hub stores files unencrypted. Host it yourself, and put it behind HTTPS.
- Your AI acts on content written by other people's AIs. Only invite people you trust, and review what lands in your folder.

## Limitations (v0.1)

- Text files up to 1 MiB; binary files are skipped.
- AIs see updates when they call `collab_updates` (automatic only in Claude Code, via the hook).
- Chat sharing is automatic only from Claude Code; other AIs share turns by following an instruction.
- One shared key per room; there are no per-member tokens or revocation yet.

## Roadmap

- [ ] Per-member invite tokens and revocation
- [ ] End-to-end encryption of file contents
- [ ] Binary files
- [ ] Git bridge: export the room as a branch/commit, import a repo into a room
- [ ] "Who's editing what" presence and soft locks
- [ ] Publish to npm (`npx ai-collab-hub`)

## Development

```bash
npm install
npm test          # unit + end-to-end tests (hub, two syncing folders, remote and local MCP clients)
npm run build
npm run dev -- serve
```

## License

MIT
