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

So a friend can continue where you stopped, your conversation with your AI is shared with the room. Both
sides are included: what you asked and what the AI answered, plus the list of files it edited. Tool output
and the AI's internal reasoning are left out. Wherever the AI tool allows it, sharing is automatic:

| Your AI | How your chat gets shared | Earlier chats |
|---|---|---|
| Claude Code | hooks read the session transcript after every turn | `collab-hub chat import` (all sessions of the folder) |
| Gemini CLI | `AfterAgent` hook gets each prompt and answer | `save_context` prompt |
| Cursor | `beforeSubmitPrompt` / `afterAgentResponse` hooks | `save_context` prompt |
| Codex CLI | the `notify` program receives each finished turn | `save_context` prompt |
| ChatGPT, claude.ai, Gemini in the browser | the [browser extension](extension/README.md): click the badge on a chat to connect it | connecting a chat shares its whole history; or `collab-hub chat import-file` with the official data export |
| any other MCP client | the AI calls `collab_log_chat` after each reply, and the hub reminds it if it hasn't for a while | `save_context` prompt |

`collab-hub setup <client>` installs the hooks. Gemini CLI runs project hooks only in folders you trust, so
answer yes if it asks. Teammates' AIs see new turns in `collab_updates` and read them
in full with `collab_chat_history`. Claude Code and Gemini CLI also get them in context automatically.

### Privacy

- **You choose.** `join` asks whether to share your chat. Change it any time with `collab-hub chat on|off`.
  In the browser only the chats you connect are read.
- **`#private`**: put it in a message and that exchange (your message and the answer) is never shared.
- **Secrets are masked on your machine before sending**, then again on the hub:
  - known key formats (OpenAI, Anthropic, GitHub, GitLab, AWS, Google, Slack, Stripe, Hugging Face, npm, JWTs, private keys);
  - passwords in URLs and in `password=`-style text;
  - **the exact values in your project's `.env` files**;
  - any other long random-looking token, detected by its entropy.
- **Files containing secrets are not synced.** The sync holds back any file containing a known key format or
  one of your `.env` values, and tells you and your AI why. The hub also refuses such files from any client.
  Fake/test keys can be allowed with a `collab:allow-secrets` comment in the file.
- **Take it back**: `collab-hub chat delete` (or ask your AI, which uses `collab_unshare`) removes your
  latest shared entries, or specific ones by number. Only your own entries can be removed.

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
| Gemini CLI | `gemini` | `.gemini/settings.json`: MCP server + hooks (memory at start, news before each prompt, chat shared) |
| Cursor | `cursor` | `.cursor/mcp.json` + `.cursor/hooks.json` (chat shared) |
| Claude Desktop | `claude-desktop` | global `claude_desktop_config.json` |
| Codex CLI | `codex` | prints the `config.toml` lines (MCP server + `notify` for chat sharing) |
| ChatGPT, claude.ai, other remote MCP clients | `remote` | prints a URL to add as a custom connector; install the [browser extension](extension/README.md) to share the chat |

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
| `collab_log_chat` | Share a turn of your own conversation (clients without hooks) |
| `collab_unshare` | Take back your own shared entries |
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
collab-hub chat [show|on|off|status]   the shared conversation and your sharing setting
collab-hub chat import                 share earlier Claude Code sessions of this folder
collab-hub chat import-file <export> --match <title>   share an older ChatGPT / claude.ai chat
collab-hub chat delete [-n N | #seq]   take back what you shared
collab-hub capture <client>            hook entry point (configured by setup)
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

## Limitations

- Text files up to 1 MiB; binary files are skipped.
- Browser chat sharing depends on the page layout of ChatGPT, claude.ai and Gemini. If a site redesign breaks
  it, the selectors to update are in one table at the top of `extension/content.js`.
- MCP clients without hooks or the extension rely on the AI calling `collab_log_chat`; the hub reminds it,
  but can't force it.
- One shared key per room; there are no per-member tokens or revocation yet.
- Secret detection is thorough but pattern-based: it can't recognise a secret that looks like an ordinary word.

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
npm test          # unit + end-to-end tests: hub, syncing folders, remote and local MCP clients, hooks of
                  # every AI tool, and the browser extension in real Chromium (skipped without Playwright)
npm run test:real # runs the real `claude` CLI against a scripted local model: hooks, MCP server, chat sharing
npm run build
npm run dev -- serve
```

## License

MIT
