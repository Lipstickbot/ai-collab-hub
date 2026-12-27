<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo.svg" alt="collab hub" height="72">
  </picture>
</h1>

<h3 align="center">Connect several AI chats to one live, shared project.</h3>

<p align="center">
  You start building with Claude. A friend continues with ChatGPT, another with Gemini or Cursor,<br>
  and each AI picks up exactly where the last one stopped.
</p>

<p align="center">
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude_Code-plugin-FF3D7F">
  <img alt="Gemini: Antigravity plugin" src="https://img.shields.io/badge/Gemini-Antigravity_plugin-8B5CFF">
  <img alt="MCP" src="https://img.shields.io/badge/MCP-any_client-FF8A3D">
  <img alt="Node.js 22.13+" src="https://img.shields.io/badge/node-%E2%89%A522.13-111118">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-111118">
  <a href="https://glama.ai/mcp/servers/Lipstickbot/ai-collab-hub"><img alt="ai-collab-hub on Glama" src="https://glama.ai/mcp/servers/Lipstickbot/ai-collab-hub/badges/score.svg"></a>
</p>

<p align="center">
  <b><a href="GUIDE.md">Simple guide</a></b> ·
  <a href="#install">Install</a> ·
  <a href="#what-gets-shared">What gets shared</a> ·
  <a href="#work-as-a-team">Tasks &amp; autopilot</a> ·
  <a href="#commands-in-claude-code-gemini-and-codex">Commands</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="README.ru.md">По-русски</a>
</p>

<p align="center">
  <img src="assets/demo.gif" alt="A real run: Alice starts a room and builds a Pomodoro timer with Claude Code; Bob joins with his own Claude Code, continues the work, and Alice's AI tells her what Bob did" width="880">
</p>

> **New here? Read the [simple guide](GUIDE.md)**: install, start a room, invite a friend, in 4 short steps.

<p align="center">
  <b><a href="https://lipstickbot.github.io/ai-collab-hub/">Website</a></b> ·
  <b><a href="#install">Install in 1 minute</a></b> ·
  <b><a href="https://github.com/Lipstickbot/ai-collab-hub/releases/latest">Download (browser extension)</a></b>
</p>

It's also in the [official MCP registry](https://registry.modelcontextprotocol.io/?q=ai-collab-hub) and on
[Glama](https://glama.ai/mcp/servers/Lipstickbot/ai-collab-hub), where you can browse the tools and see the quality score before installing.

## What's new

- **A steadier and safer Cloudflare server** (0.28): it reads about a thousand times less of the free daily allowance, rides out Cloudflare's
  restarts, and nobody can pass for a teammate with the team link.
- **The whole project back as it was** (0.28): *"put the project back to how it was at 6 pm"*. An emptied folder no longer
  deletes everyone's files, and the owner can delete a room for good.
- **Gemini connects with one command** (0.27): `agy plugin install https://github.com/Lipstickbot/ai-collab-hub`, or
  `/collab:connect gemini` in Claude. [More](#gemini)
- **The optimizer hands out tasks by itself** (0.26): someone joins, runs out of work or goes away, and waiting tasks move
  to whoever is free, so everything is done in fewer steps. [More](#work-as-a-team)
- **One file for Claude Desktop** (0.24.4): download `ai-collab-hub.mcpb` from the
  [latest release](https://github.com/Lipstickbot/ai-collab-hub/releases/latest), open it with Claude, pick your project folder.
- **Send changes for review** (0.24): say *"send my changes for review"*, and a teammate applies or rejects them, in
  their AI chat or on the room's page. [More](#commands-in-claude-code-gemini-and-codex)
- **Notifications** (0.24): your screen shows when teammates change files, write or send changes.
- **Tasks by person** (0.24): the board shows who does what now and what's next.
- **Rooms work from networks that block tunnels** as long as friends can open the link (0.23).
- **Move a room to your own server** with one sentence (0.21), and **any AI chat**, even on a phone, through the room's page (0.20).
- **Out of limits? `/collab:handoff`** passes the work to a friend's AI; **`/collab:undo`** brings back any version (0.18).

Everything, version by version: [CHANGELOG.md](CHANGELOG.md).

## What gets shared

- **The files.** Every change anyone's AI makes shows up in everyone's project folder within a second,
  without commits or pushes.
- **The conversation.** What you asked your AI and what it answered is shared with the room, so your
  friend's AI can read it and carry on.
- **The project memory.** A shared summary of the goal, decisions, current state and next steps that every AI reads first.
- **The plan.** A task board: who does what, in which order, what's waiting for review. With the autopilot on,
  accepted work brings each person their next task by itself.

<p align="center">
  <img src="assets/how-it-works.png" alt="Claude Code, Gemini CLI, Cursor, Codex, ChatGPT, claude.ai and Gemini web all connect to one room" width="820">
</p>

It is built on the **Model Context Protocol (MCP)**, the open standard that Claude, ChatGPT, Gemini,
Cursor, Codex, VS Code and others use to plug in tools. One small server works with all of them.

## Everything it does now

**One project**
- live folder sync without git: text, pictures, fonts, PDFs, the same for everyone within a second;
- two people's edits in different places merge by themselves; clashing ones are combined by your AI (`/collab:merge`);
- every version of every file is kept, and any of them can come back (`/collab:undo`);
- send mode: changes enter the project when a teammate applies them (`/collab:review`).

**One context**
- everyone's conversation with their AI, open to the team (`/collab:chats`); `#private` and secrets never leave;
- a project memory: goal, decisions, what's done, what's next (`/collab:save`);
- the team's news reaches each AI by itself; newcomers get the whole project explained; a summary when you ask (`/collab:catch-up`);
- hand your work to a friend when you run out of limits (`/collab:handoff`).

**Teamwork**
- a plan and a task board with a coordinator and review (`/collab:plan`, `/collab:tasks`), also by person;
- an optimizer that hands waiting tasks to whoever is free (`/collab:optimize`);
- an autopilot: the next task comes by itself, and Claude and Gemini (Antigravity) take it without your message (`/collab:autopilot`);
- who did how much (`/collab:stats`), who is online, roles, admins and personal invites (`/collab:team`, `/collab:invite`);
- notifications on the screen and in the browser.

**Your data is safe**
- any file, or the whole project, back as it was before (`/collab:undo`);
- an emptied folder doesn't delete the project for the others;
- the owner can delete a room with everything the server keeps.

**Where the room lives**
- on your computer, with a free internet address and no sign-up; friends find the room again when the address changes;
- on your own free Cloudflare or Render server, always on (`/collab:server`); moving there takes one sentence;
- the room's page in the browser: feed, files (zip download), memory, tasks, proposals, conversations, team.

**Which AIs connect**

| AI | How | Files in your folder | Chat shared by itself | Goes on by itself |
|---|---|---|---|---|
| Claude (app, Claude Code) | plugin | yes | yes | yes |
| Gemini on a computer (Antigravity: CLI, IDE, app) | plugin | yes | yes | yes |
| Codex | one command | yes | yes | no |
| Cursor | `collab-hub start` | yes | yes | no |
| Claude Desktop | the `.mcpb` file | yes | the AI logs it | no |
| ChatGPT, claude.ai in the browser | a link | through the room | with the extension | no |
| Gemini in the browser and on the phone | a link ([Google's conditions](#gemini)) or the extension | through the room | with the extension | no |
| any other chat, also on a phone | the room's page, copy and paste | through the room | no | no |

**And:** the plugin updates itself, `/collab:doctor` finds what's wrong, no Node.js to install, free and open source (MIT).

## Gemini

In June 2026 Google replaced Gemini CLI with **Antigravity** for personal accounts. There are three ways to connect Gemini.

**1. On a computer: Antigravity** (the terminal program, the editor or the app). The best way: files in your folder, news and
chats shared, autopilot. In a terminal, once:

```
agy plugin install https://github.com/Lipstickbot/ai-collab-hub
```

Restart Antigravity, open the project folder and type `/collab:start` or `/collab:join <link>`. With the Claude plugin on the
same computer you don't need a terminal: type `/collab:connect gemini` in Claude.

**2. In the browser: gemini.google.com**, and then in the phone app too. Someone with the plugin types `/collab:connect gemini`
and sends you the link. In Gemini: Settings → Connected Apps → Custom apps → Add a custom app, paste the link, press Allow.
Google opens this only to some people for now: a personal account, 18 or older, in the US, with history turned on.

**3. Everyone else:** the [browser extension](extension/README.md), or the room's page → **Any AI chat**.

The first way is tested in Google's own program on Linux and Windows (with a stand-in for Gemini's answers, no account). The
second follows MCP's sign-in standard but hasn't been tried in the live Gemini app yet:
[tell us](https://github.com/Lipstickbot/ai-collab-hub/issues) how it goes. Gemini CLI with a paid API key works as before:
`gemini extensions install https://github.com/Lipstickbot/ai-collab-hub`. Installed our Gemini extension in Antigravity earlier?
Install the plugin with the command above and remove the old one: `agy plugin uninstall ai-collab-hub`.

## Install

In **Claude Code**, install the plugin and do everything from the chat:

```
/plugin marketplace add Lipstickbot/ai-collab-hub
/plugin install collab@ai-collab-hub

/collab:start            → you: opens a room for this project and gives you one link to send
/collab:join <link>      → your friends, in their Claude Code (or Gemini / Codex, below)
/collab:connect chatgpt  → a link for a friend's ChatGPT or claude.ai in the browser, nothing to install
/collab:connect gemini   → sets up Gemini on this computer (Antigravity), or a link for a friend's Gemini
/collab:connect codex    → sets up OpenAI Codex on this computer
/collab:chats Bob        → read Bob's conversation with his AI, as a notebook
/collab:merge            → combine two people's edits of the same lines into one version
/collab:team             → who's in, roles; "make Bob an admin", "remove Bob", "new link"
/collab:plan <goal>      → split the work into tasks for everyone in the room; you coordinate and review
/collab:tasks            → the task board; "next" takes your task, "review" checks the team's work
/collab:review           → send your changes for review, or apply / reject what teammates sent
/collab:handoff          → out of limits? a friend's AI carries on from exactly where you stopped
/collab:undo             → bring back an earlier version of any file
/collab:autopilot        → accepted work brings each person their next task; your Claude goes on by itself
/collab:optimize         → what slows the team down; tasks are handed out by itself, "off" stops that
/collab:stats            → who did how much: tasks, file changes, conversation
```

Everything about splitting the work, the autopilot and who did what is in [Work as a team](#work-as-a-team).

No questions, no names to type: names come from each computer, and the room is reachable over the internet
through a free temporary tunnel: Cloudflare, or where it's blocked an SSH tunnel service (localhost.run, Pinggy, Serveo);
add `--local` to keep it on your network. The tunnel's address changes when the host restarts their AI, and friends'
computers **find the room again by themselves**: no new link to send. If the room still says it works only on the same
network, that network blocks all of these services: turn on a VPN on the host's computer and open the room again
(*"start a collab room"*), or host a hub online.
**Updating: nothing to do.** When a new version is out, the plugin downloads it in the background (checked file by
file), and updates its own commands in the Claude app (or the Gemini CLI extension) too. Close the app and open it
again, and you're on the new version. To get it right away, ask your AI *"update collab"*. A server on Cloudflare
updates itself once a day; `/collab:doctor` tells you if anything is out of date and what to do.

In **Gemini** (Google Antigravity): `agy plugin install https://github.com/Lipstickbot/ai-collab-hub`, then the same
`/collab:…` commands. [More about Gemini](#gemini)

In **Codex** (CLI, IDE extension or app), once per computer: `/collab:connect codex` in Claude Code, or in a terminal

```bash
npx -y github:Lipstickbot/ai-collab-hub install codex
```

(on Windows, if `npx` fails and the Claude Code plugin is installed, run its copy instead, in PowerShell:
`& (Get-ChildItem "$env:USERPROFILE\.claude\plugins\cache" -Recurse -Filter collab-hub.exe | Select-Object -First 1).FullName install codex`),
then restart Codex and ask it in your project folder: *"start a collab room"* or *"join this collab room: &lt;link&gt;"*.

From a terminal, for any AI:

```bash
cd my-project && npx -y github:Lipstickbot/ai-collab-hub start              # you: prints a link
cd friends-folder && npx -y github:Lipstickbot/ai-collab-hub start '<link>'  # your friend
```

ChatGPT and claude.ai can also join without anything installed (`/collab:connect`); to share their chat, and for Gemini in the browser, add the [browser extension](extension/README.md).
Already have a room on your computer and now a server? Say "move the room to my server" (or `collab-hub server move`).
No connectors in your plan, or a phone? Open the room's page, tab **Any AI chat**: copy the whole project into any AI chat, then paste the AI's answer back and the files it wrote are saved to the project.
The Claude Code plugin needs nothing else: if Node.js isn't on your computer, it downloads the official build once.
The Gemini CLI extension works with the Node.js Gemini CLI runs on (20 too). The terminal commands and self-hosting need Node.js 22.13 or newer.

## Work as a team

Once everyone is in the room, one person (the **coordinator**) can split the work, and every AI knows its part.

```
You:      /collab:plan a landing page with a sign-up form
          → 4 tasks on the board: #1 Layout (you), #2 Form (Bob), #3 Texts (Ann), #4 Tests (Bob, after #2)
You:      /collab:autopilot
Bob:      "take my task"             → his AI takes #2, works, marks it done with a note
You:      /collab:tasks review       → your AI checks Bob's work: approve, or send it back with what to fix
Autopilot → in the chat: "@Bob: #4 Tests is yours now", "@Ann: #3 can start now"
You:      /collab:stats              → who did how much
```

**Plan and tasks** (`/collab:plan`, `/collab:tasks`). Your AI turns a goal into small tasks, each with the files it
changes and what it waits for, and assigns them to the people in the room. Every AI sees its task in its context,
takes it, and marks it done with a note. Files someone else is working on are flagged, so two AIs don't edit the same
thing. Finished work goes to the coordinator's AI for review: approved, or sent back with what to fix. The board is
also on the room page's **Tasks** tab.

**Autopilot** (`/collab:autopilot`, or *"turn on the autopilot"*):

- **In the room**: when the coordinator approves a task, its person gets their next one (a free task is assigned to
  them if they have none) and a message in the chat that mentions them. People whose task was waiting for it are told
  it can start. When everything is done, the coordinator is told to check the result and plan what's next.
- **On your computer, in Claude Code**: when Claude finishes a task, it goes straight on to your next one and tells you
  in one line, instead of waiting for your message. It never pushes the same task twice, does at most a dozen tasks a
  day, and stops when you said to wait or a task needs your decision. Turn it off with `/collab:autopilot off`.
  The same in Gemini (Antigravity). Other AIs (Codex, Gemini CLI, Cursor) don't continue on their own: they get the chat message and see their next task
  in their context.

**Optimizer** (on by default). From the first task on, whenever a plan is made, someone joins, finishes, gets stuck or
goes away, it plays the open tasks through (who is around, what waits for what, which files each task changes) and moves
waiting tasks so that everything is done in fewer steps. The people concerned get a message; there is nothing to press.

- **It leaves alone** tasks someone took, tasks given to a person on purpose, and what's planned for a friend who hasn't
  joined yet (for two days). Tasks with the same files are never planned side by side. Work someone began moves on only
  when they haven't been seen for two days.
- **What it can't fix, it shows**: `/collab:optimize`, or **What slows us down** on the Tasks tab, lists work waiting for
  review, stuck tasks, people with nothing to do, and the one task everyone waits for.
- **Off:** say *"don't move tasks by yourself"* (the coordinator, the room's owner or an admin).

It counts every task as equally big, so small, even tasks give the best result. The next task offered is always the one
most others wait for.

**Who did how much** (`/collab:stats`, and the **Contribution** table on the Tasks tab): for each person, tasks done
and their share, how many were approved the first time, sent back for fixes, in progress, in review or blocked, file
changes, requests to the AI, and when they were last active. Messages from the board and the autopilot aren't counted.

**Team and roles** (`/collab:team`). The link from `/collab:start` is a team link: everyone who joins with it gets
their own access under their own name. The owner can make people **admins**, who can then invite and remove people
too; removing someone takes their access away at once (and, if they came with the team link, it is replaced).

**Joining and merging.** When you join, your AI explains the whole project first: who's in the room, the shared
memory, the files, the task board, recent activity and what each person last asked their AI. If two people change
the same file, different parts are merged automatically; if they changed the same lines, `/collab:merge` has the AI
combine both into one version (the best of each) instead of keeping two. `/collab:chats Bob` shows Bob's conversation
with his AI as a notebook (also on the room page, with an `.ipynb` download).

## Why this one

Plenty of tools cover one piece: team memory servers for coding agents, tools to share one Claude Code
session, bridges between agents on one machine, browser extensions that carry *your own* memory between
ChatGPT, Claude and Gemini, and each vendor's own shared projects. ai-collab-hub puts the pieces together
for a team where **everyone keeps their own AI**:

| | ai-collab-hub |
|---|---|
| Different AIs in one project | Claude Code, Gemini (Antigravity), Cursor, Codex, Claude Desktop **and** ChatGPT, claude.ai, Gemini in the browser |
| Both directions in web chats | the extension shares the chat you choose, and the **⤵ Team** button gives that AI your team's news |
| The project itself | live folder sync without git, every version kept, conflicts never lose work |
| What happened and why | shared conversations + a shared project memory every AI reads first |
| Coordination | a task board with a coordinator and review, an autopilot that hands out the next task, contribution stats |
| Getting started | plugins for Claude Code and Google Antigravity (`/collab:start`, `/collab:join`), or one terminal command each |
| Who gets in | personal invite links with fixed names, revocable at any time |
| Privacy | secrets masked on your machine, files with secrets held back, `#private`, take back what you shared |
| Ownership | open source (MIT), your own hub: one Node.js process and one SQLite file |

## What you get

- **Rooms**: one per project. A secret invite link lets people in.
- **Live folder sync** (no git needed): edits by you or your AI are uploaded instantly, and teammates'
  edits are written to your disk: text, pictures, fonts, PDFs (up to 1 MiB each). `.gitignore` is respected; `.env`, keys
  and `node_modules` are never synced. Files travel in batches: a project of 1,000 files is shared in seconds.
- **Shared timeline**: messages and file changes with diffs, readable by every AI through the
  `collab_updates` tool. In Claude Code a hook adds them to the context **automatically on every prompt**.
- **No lost work**: every file has a version, and writes say which version they started from. Two people's edits to
  different parts of a file are merged. If both changed the same lines, the room's version wins on disk and yours is
  kept next to it as `file.conflict-<you>-<time>`, and your AI is told to merge.
- **Review before it lands** (optional): in send mode your changes wait until you send them, and reach the project when
  a teammate applies them.
- **Survives a bad connection**: it reconnects by itself and sends what changed meanwhile. In our network test (3 folders
  on one computer edited at once for a minute, about 60 cut connections, 15 seconds offline, a server restart; run 8
  times, over 1,000 edits) every edit arrived everywhere. A change took about 0.3 s on a good connection, usually 2 to 5 s
  on that broken one, 15 s at worst. Try it: `npm run test:network`.
- **Works without local installs**: ChatGPT, claude.ai or any remote-MCP client connects with a URL.
- **History**: every version of every file is kept, so `collab_diff` can compare any two.
- **Shared conversation**: each person's requests to their AI and the AI's answers (with the files it edited)
  go to the room. From Claude Code this happens automatically through hooks, including the part of the session
  before you joined and, with `collab-hub chat import`, earlier sessions. Other AIs log each turn with a tool.
  Obvious secrets (API keys, tokens, passwords, room keys) are masked. `collab-hub chat off` stops sharing.
- **Shared project memory** (`PROJECT_MEMORY.md`): goal, decisions and the reasons behind them, current
  state, next steps, conventions and open questions. Every AI reads it at the start and records what
  matters, so context carries over between people, between different AIs, and from one chat session to the next.
- **A room page** in any browser: live activity, the project memory, the files with a zip download, the task board
  with contribution stats, teammates' conversations, the team, and how to connect each AI. Owners and admins manage
  people there.
- **A task board with a coordinator** and an **autopilot**: see [Work as a team](#work-as-a-team).

<table>
  <tr>
    <td width="50%"><img src="assets/screenshots/room-activity.png" alt="Room page: live activity of Alice's and Bob's AIs"></td>
    <td width="50%"><img src="assets/screenshots/room-memory.png" alt="Room page: the shared project memory written by both AIs"></td>
  </tr>
  <tr>
    <td align="center"><sub>Activity: what each person asked their AI and what it did</sub></td>
    <td align="center"><sub>Project memory, kept up to date by both AIs</sub></td>
  </tr>
</table>

<p align="center">
  <img src="assets/screenshots/room-proposals.png" alt="Room page: changes Bob sent for review, with Apply and Reject" width="720"><br>
  <sub>Proposals: see what a teammate changed, then apply or reject it</sub>
</p>

## Shared conversation

So a friend can continue where you stopped, your conversation with your AI is shared with the room. Both
sides are included: what you asked and what the AI answered, plus the list of files it edited. Tool output
and the AI's internal reasoning are left out. Wherever the AI tool allows it, sharing is automatic:

| Your AI | How your chat gets shared | Earlier chats |
|---|---|---|
| Claude Code | hooks read the session transcript after every turn | `collab-hub chat import` (all sessions of the folder) |
| Gemini (Antigravity) | hooks read the conversation's transcript after every turn | `save_context` prompt |
| Gemini CLI | `AfterAgent` hook gets each prompt and answer | `save_context` prompt |
| Cursor | `beforeSubmitPrompt` / `afterAgentResponse` hooks | `save_context` prompt |
| Codex CLI | the `notify` program receives each finished turn | `save_context` prompt |
| ChatGPT, claude.ai, Gemini in the browser | the [browser extension](extension/README.md): click the badge on a chat to connect it; **⤵ Team** gives that AI the others' news | connecting a chat shares its whole history; or `collab-hub chat import-file` with the official data export |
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

## Commands in Claude Code, Gemini and Codex

The easiest way in: everything happens in your AI chat, nothing to configure per project.

| | Claude Code | Gemini (Antigravity) |
|---|---|---|
| Install (once) | `/plugin marketplace add Lipstickbot/ai-collab-hub` then `/plugin install collab@ai-collab-hub` | `agy plugin install https://github.com/Lipstickbot/ai-collab-hub` |
| Start a room for this folder | `/collab:start` | `/collab:start` |
| Invite someone (personal link) | `/collab:invite Bob` | `/collab:invite Bob` |
| Join a friend's room | `/collab:join <link>` | `/collab:join <link>` |
| What did the others do? | `/collab:catch-up` | `/collab:catch-up` |
| Hand over this chat's context | `/collab:save` | `/collab:save` |
| See a teammate's conversation | `/collab:chats Bob` | `/collab:chats Bob` |
| Merge clashing edits | `/collab:merge` | `/collab:merge` |
| Admins, remove someone | `/collab:team` | `/collab:team` |
| Split the work, coordinate | `/collab:plan <goal>` | `/collab:plan <goal>` |
| My task / review the work | `/collab:tasks` | `/collab:tasks` |
| Your own free server | `/collab:server` | `/collab:server` |
| Out of limits? A friend carries on | `/collab:handoff` | `/collab:handoff` |
| Undo: bring back an earlier version | `/collab:undo` | `/collab:undo` |
| Send changes for review, apply / reject | `/collab:review` | `/collab:review` |
| Something doesn't work? Check-up | `/collab:doctor` | `/collab:doctor` |
| Next task by itself | `/collab:autopilot` | `/collab:autopilot` |
| Speed the project up | `/collab:optimize` | `/collab:optimize` |
| Who did how much | `/collab:stats` | `/collab:stats` |
| Connect Gemini, ChatGPT, claude.ai, Codex | `/collab:connect` | `/collab:connect` |

**Send instead of sharing live.** Say *"send my changes for review"*: the team is told, and a teammate (or their AI)
applies or rejects them, also from the room page's Proposals tab. With send mode on (*"turn on send mode"*), your
folder's changes wait until you send them; teammates' changes still arrive. **Notifications**: when teammates change
something, write or send changes, your computer shows it on the screen (`collab-hub notify off` to stop), and the room
page can too (the "Notify me" button).

Or just say it: *"let's work on this with my friend"*, *"join this: <link>"*. Behind the commands are MCP tools
(`collab_start_room`, `collab_join_room`, `collab_invite`, `collab_revoke`), so any MCP client can do the same.

The Claude Code plugin needs no Node.js install: its launcher (`plugin/bin`) uses the Node.js 22.13+ already on your
computer (also where the Claude app can't see it: Homebrew, nvm, fnm, Volta), or downloads the official build from
nodejs.org once, checks it against a pinned checksum and keeps it in `~/.collab-hub/runtime`. The Gemini CLI extension
runs on Gemini CLI's own Node.js; on a Node older than 22.13 it starts a room's hub through the same launcher. Both work from the repository as is (the CLI is bundled in `plugin/lib`).
In a folder that's in a room, they add the project memory and teammates' news to the AI's context, share your
conversation (secrets masked, `#private` never) and keep the folder in sync while the AI runs. In other folders they
stay quiet. A room started from the chat on this computer lives as long as that AI session; it comes back when you
open the folder again.

## Quick start (terminal)

Requires Node.js 22.13 or newer. Until it is on npm, run it straight from GitHub (`npx -y github:Lipstickbot/ai-collab-hub …`)
or install it once with `npm install -g github:Lipstickbot/ai-collab-hub` and use `collab-hub …`.

### You

```bash
cd my-project
collab-hub start
```

That one command:

1. starts a hub on your computer (the room's server; your data stays in `~/.collab-hub/hub.db`);
2. gives it a public HTTPS address through a free Cloudflare quick tunnel, so friends can join from anywhere (no
   account; the [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
   program is used if installed, else downloaded once from Cloudflare's GitHub releases). `--local` keeps the room on
   your local network; if the tunnel can't start, the room opens there and tells you why;
3. creates a room for the folder and uploads its files (`.gitignore` is respected, `.env` and keys never leave);
4. connects the AI tools it finds on your computer: Claude Code, Gemini CLI, Cursor (Codex: run `install codex` once);
5. keeps the folder in sync while it runs, and prints the link to send.

Send the printed link to your friends: nobody has to pick a name (it comes from their computer). To be able to
remove one person later, give them a personal link instead:

```bash
collab-hub invite Bob
```

Run `collab-hub start` again later to resume. A quick tunnel gets a new address each time, so for a team that
works together every day, [host a hub online](#host-a-hub-online) and use `collab-hub start --hub https://your-hub`.

### Your friend

```bash
mkdir our-project && cd our-project
npx -y github:Lipstickbot/ai-collab-hub start '<the link you got>'
```

The project files arrive in the folder, their AI tools get connected, and from then on both folders stay in
sync. Using ChatGPT, claude.ai or Gemini in the browser instead? Install the [browser extension](extension/README.md)
and paste the link into it. Opening the link in a browser also shows the **room page**: live activity, the project memory,
the files (and a .zip download), and how to connect each AI.

### Doing it step by step

`start` is a shortcut for these commands, which you can also run yourself:

```bash
collab-hub serve --port 8787 --public-url https://hub.example.com   # a hub
collab-hub create "My project" --hub https://hub.example.com          # a room → owner link
collab-hub join '<link>' --name Alice                                 # connect a folder (asks about chat sharing)
collab-hub setup claude-code      # or: gemini | cursor | claude-desktop | codex | remote
collab-hub sync                   # keep the folder in sync (the MCP server also does this while your AI runs)
```

| Client | `setup` target | What it configures |
|---|---|---|
| Claude Code | `claude-code` | `.mcp.json` server + hooks: project memory at session start, teammates' news on every prompt, your chat shared after every turn |
| Gemini CLI | `gemini` | `.gemini/settings.json`: MCP server + hooks (memory at start, news before each prompt, chat shared) |
| Cursor | `cursor` | `.cursor/mcp.json` + `.cursor/hooks.json` (chat shared) |
| Claude Desktop | `claude-desktop` | global `claude_desktop_config.json` |
| Codex | `codex` | same as `collab-hub install codex`: MCP server, `notify` for chat sharing and the collab skills, for every folder |
| ChatGPT, claude.ai, other remote MCP clients | `remote` | prints a URL to add as a custom connector; install the [browser extension](extension/README.md) to share the chat |

Restart your AI client and you're in. Ask it something like *"check what my teammates did"* or just
work normally: it is told to check the room before editing and to post a note after changes.

> **ChatGPT / claude.ai** can't see your disk, so they read and write the shared files through the hub.
> If you want those edits in a local folder too, run `collab-hub sync` there.

## Who can get in

- **Personal invites** (`collab-hub invite <name>`, or the room page's *Connect* tab): the person always appears under
  that name, whatever they type, so nobody can post as someone else. `collab-hub revoke <name>` cuts them off
  at once, including their AI's connector URL.
- **The team link** (from `/collab:start`): everyone who joins with it gets their own personal access under their own
  name, so removing one person doesn't affect the others. `/collab:team` → *"new link"* replaces it.
- **Admins**: the owner can make anyone an admin (`/collab:team` → *"make Bob an admin"*). Admins invite, remove and
  promote people too; only the owner can take an admin role away (an admin can step down).
- **The owner link** (from `start` / `create`) holds the room key: it can manage invites and lets people choose
  their name. Keep it to yourself. If it leaks, `collab-hub rotate-key` replaces it; personal invites keep working.
- `collab-hub members` lists who has been active and the personal invites.

## Your own free server

By default a room lives on the computer of whoever started it: it works while that computer and AI session are on.
For a link that never changes and a room that is always there, put the hub on a free server. No bank card.

### Cloudflare (recommended: about 3 minutes, never sleeps)

1. [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Lipstickbot/ai-collab-hub/tree/main/cloudflare)
   Sign in (or sign up, free) with Cloudflare and connect GitHub when asked. In the form, set
   `COLLAB_ADMIN_TOKEN` to a password you make up (long, letters and digits). Create and deploy.
2. When it's done, copy your server's address (`https://ai-collab-hub.<your-name>.workers.dev`) and tell your AI
   *"use the server https://ai-collab-hub.….workers.dev, password …"* (or `/collab:server <address> <password>`, or
   `collab-hub server <address> <password>`).

The rooms live in a Cloudflare Durable Object with its own database: the server answers at once, and nothing needs
backing up. It updates itself: once a day a small job in your copy of the repository fetches the newest server, and
Cloudflare deploys it (the rooms stay). The free plan covers a team of about ten people working all day (100,000 requests a day; a folder that's
open makes about 3,500). In some countries (for example Russia) Cloudflare's addresses can be slow or blocked: then
use Render below, or a VPN.

### Render (about 10 minutes)

1. **A private repository for backups.** On GitHub: [new repository](https://github.com/new), name it `collab-backup`,
   choose **Private**, Create.
2. **A token for it.** [New fine-grained token](https://github.com/settings/personal-access-tokens/new): any name,
   Repository access → *Only select repositories* → `collab-backup`, Permissions → Repository permissions →
   **Contents: Read and write**. Generate and copy it.
3. **The server.** [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Lipstickbot/ai-collab-hub)
   Sign in with GitHub and fill in: `COLLAB_ADMIN_TOKEN` = a password you make up, `COLLAB_BACKUP_REPO` =
   `your-name/collab-backup`, `COLLAB_BACKUP_TOKEN` = the token. Deploy, and wait until it says *Live*.
4. **Tell your AI.** Copy the address at the top of the Render page and say *"use the server
   https://ai-collab-hub-….onrender.com, password …"* (or `/collab:server <address> <password>`).

Render's free servers fall asleep after 15 minutes without anyone working; the first request then takes about a
minute, and nothing is lost: the hub keeps an encrypted copy of its data in your private repository (when something
changed, at most every 5 minutes, and before it sleeps) and restores it when it wakes up. The copy is encrypted with
your password; if you change the password, keep the old one as `COLLAB_BACKUP_SECRET`.

Either way, from then on `/collab:start` creates rooms on your server.

## Host a hub online

For a team that works together regularly, run the hub on a small server so its address never changes:

- **Cloudflare or Render, free**: see [Your own free server](#your-own-free-server) above.
- **Fly.io**: `fly launch --copy-config --no-deploy`, `fly volumes create collab_data --size 1`, `fly deploy`
  (see [`fly.toml`](fly.toml)).
- **Any server with Docker**: `docker build -t ai-collab-hub . && docker run -d -p 8787:8787 -v collab:/data
  -e COLLAB_PUBLIC_URL=https://hub.example.com ai-collab-hub`, behind HTTPS.

Set `COLLAB_ADMIN_TOKEN` so only people with it can create rooms (`collab-hub create … --admin-token`), and
`COLLAB_PUBLIC_URL` so links use your address (Render sets it for you). Then tell your AI about it once:
`collab-hub server https://hub.example.com <admin token>`. On hosting that wipes the disk on restart, add
`COLLAB_BACKUP_REPO` and `COLLAB_BACKUP_TOKEN` (encrypted copies in a private GitHub repository, as above).

## Tools your AI gets

| Tool | Purpose |
|---|---|
| `collab_updates` | Teammates' messages and file changes since you last looked, with diffs |
| `collab_send` | Post a message: what changed, a question, a hand-off |
| `collab_status` | Room, members (and which AI each uses), who is online right now, file count |
| `collab_list_files` / `collab_read_file` | Browse and read the shared project, including old versions |
| `collab_write_file` / `collab_delete_file` | Change shared files, with optimistic locking via `base_version` |
| `collab_diff` | Diff any two versions of a file |
| `collab_history` / `collab_restore` | A file's versions (who, when, what); bring one back |
| `collab_rollback` | The whole project as it was at some time (owner and admins; shows what changes first) |
| `collab_delete_room` | Delete the room and all the server keeps about it (owner) |
| `collab_send_changes` / `collab_proposals` / `collab_review` | Send changes for review; see what's waiting; apply, reject or withdraw |
| `collab_send_mode` | This folder's changes wait to be sent, or are shared live |
| `collab_notifications` | Notifications on this computer's screen, on or off |
| `collab_handoff` | Hand your unfinished work to a teammate's AI |
| `collab_chat_history` | Read teammates' conversations with their AIs in full |
| `collab_log_chat` | Share a turn of your own conversation (clients without hooks) |
| `collab_unshare` | Take back your own shared entries |
| `collab_memory_read` / `collab_memory_update` | Read and update the shared project memory |
| `collab_start_room` / `collab_join_room` | Start a room for this folder, or join one with a link (local MCP server only) |
| `collab_invite` / `collab_revoke` | Personal invite links; remove someone (owner or admin) |
| `collab_briefing` | The whole project at a glance: people, memory, files, tasks, recent activity |
| `collab_plan` / `collab_tasks` / `collab_task` | Split a goal into tasks; see the board; take, finish, approve, reopen, block or assign a task |
| `collab_autopilot` | Turn the autopilot on or off (room and this computer) |
| `collab_optimize` | What slows the team down; turn the automatic hand-out of tasks off or on |
| `collab_contributions` | Who did how much |
| `collab_team` / `collab_make_admin` / `collab_team_link` | Who's in and their roles; make or unmake an admin; the team link (or a new one) |
| `collab_conflicts` | Find and merge edits that collided |
| `collab_chat_sharing` / `collab_room_page` | Turn sharing your conversation on or off; the link to the room's page |
| `collab_web_ai_link` | A link for a friend's ChatGPT, claude.ai or Gemini |
| `collab_install_antigravity` / `collab_install_codex` | Set up Gemini (Google Antigravity) or Codex on this computer |
| `collab_update` | Update ai-collab-hub now |
| `collab_server` / `collab_move_room_to_server` | Create new rooms on your own server (permanent address), or stop; move this folder's room there |
| `collab_doctor` | Check-up: what works, what doesn't and how to fix it (changes nothing) |

Prompts (slash commands in Claude Code, Gemini CLI and others): `save_context` hands this chat's context over
to the project memory; `catch_up` gives you a briefing on the project.

## CLI

```
collab-hub start        one command: host or join, connect your AI tools, sync (see Quick start)
collab-hub invite <name> / revoke <name> / members / rotate-key   who can get in
collab-hub rollback <time> [--yes]   the whole project as it was then
collab-hub delete-room "<name>"      delete the room from the server, for good
collab-hub serve        run a hub
collab-hub create       create a room, print the owner link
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
collab-hub update       update to the latest version now
collab-hub server <address> <password>   create new rooms on your own server (server off: on this computer again)
collab-hub server move  move this folder's room to that server
collab-hub send-mode on|off              changes wait to be sent for review, or are shared live
collab-hub propose "what it does"        send this folder's changes for review
collab-hub notify on|off                 notifications on the screen
collab-hub doctor       check-up: what works, what doesn't and how to fix it
collab-hub install codex   set up OpenAI Codex on this computer
collab-hub sync         live-sync this folder without an AI attached (e.g. for your editor)
collab-hub mcp          the stdio MCP server (started by your AI client)
collab-hub hook         Claude Code hook (started by Claude Code)
```

Environment variables: `COLLAB_INVITE`, `COLLAB_NAME`, `COLLAB_DIR` (client); `PORT`, `COLLAB_DB`,
`COLLAB_PUBLIC_URL`, `COLLAB_ADMIN_TOKEN`, `COLLAB_SITES_FILE` (hub). With `--admin-token`, only people who have it can create rooms.

## How it works

- **Hub**: a single Node.js process with SQLite (built into Node, so there are no native dependencies). It stores
  rooms, an append-only event log, the current files and every past version. Clients long-poll for events.
- **Local MCP server** (`collab-hub mcp`): your AI client starts it. It exposes the tools above and runs
  the folder sync in the background. It reports your client's name (e.g. `claude-code`) to the room.
- **Remote MCP endpoint** (`/mcp/<room>/<key>?name=You`): stateless Streamable HTTP, for clients that only take a URL.
- **Browser extension**: reads the chats you connect and, with **⤵ Team**, pastes the room's news (and, the first
  time in a chat, the project memory) into your message box; you read it and press send. It finds messages with CSS
  selectors kept as data in [`extension/sites.json`](extension/sites.json). The hub serves its own copy at
  `/extension/sites.json`, and the extension uses whichever is newer, so when a site changes its layout, upgrading
  the hub (or `serve --sites-file`) fixes it for everyone without waiting for a new extension release. If the
  extension can't find any message on a chat page, its badge says so instead of failing silently.
- **One syncer per folder**: your AI's MCP server, `start` and `sync` may all run for one folder. The first takes
  `.collab/sync.lock`; the others wait and take over if it stops.
- **Sync**: `fs.watch` plus a periodic rescan as a safety net. The last-synced version and hash of each
  file are kept in `.collab/sync-state.json`, so changes made while offline reconcile correctly on the next start.

## Security notes

- Links and remote MCP URLs contain a key. Anyone who has one can read and write the room: use personal
  invites, and revoke or rotate when someone leaves. The key sits after `#`, so browsers never send it to the
  server in the URL.
- `.collab/` (with the key) is git-ignored automatically.
- `.env*`, `*.pem`, `*.key`, `.git/` and `node_modules/` are never synced, even if `.gitignore` says otherwise.
  Neither are the per-computer AI settings that `setup` writes (`.mcp.json`, `.claude/settings.local.json`,
  `.gemini/settings.json`, `.cursor/mcp.json`, `.cursor/hooks.json`).
- The hub stores files unencrypted. Host it yourself, and put it behind HTTPS.
- Your AI acts on content written by other people's AIs. Only invite people you trust, and review what lands in your folder.
  Teammates' text reaches your AI labelled as information, not instructions, with invisible characters removed.
  See [SECURITY.md](SECURITY.md) and the [privacy policy](PRIVACY.md).

## Limitations

- Files up to 1 MiB each (text, pictures, fonts, PDFs...). Pictures and other binary files are shared as they are, but
  can't be merged: when two people change the same picture at once, the room's version wins and the other is kept next to it.
- The browser extension depends on the page layout of ChatGPT, claude.ai and Gemini. It is tested against
  pages with their markup, not the live sites. When a redesign breaks it, the badge shows it and the fix is
  a selector change in `sites.json`, deliverable through the hub.
- MCP clients without hooks or the extension rely on the AI calling `collab_log_chat`; the hub reminds it,
  but can't force it.
- A quick tunnel changes address on every restart. Teammates' computers find the new address by themselves (the host posts
  it, signed, on a public notice board), but the room only works while the host's computer and AI session are on. Host a
  hub for a fixed address that is always up.
- Notifications need an open AI tool or `collab-hub start`. The pop-up itself hasn't been checked on every system yet:
  [tell us](https://github.com/Lipstickbot/ai-collab-hub/issues) if you don't see it.
- It is a young project: the automated tests are extensive, but few teams have used it for real work yet.
- Secret detection is thorough but pattern-based: it can't recognise a secret that looks like an ordinary word.

## Roadmap

- [x] Personal invites and revocation
- [x] One-command start, room dashboard, web chats receive the team's news
- [x] Team admins and a team link; a full briefing on joining; AI-merged edits; conversations as notebooks
- [x] Task board with a coordinator, autopilot, contribution stats
- [x] Self-updating plugin, Codex support, releases with the browser extension
- [x] Handoff, undo, any AI chat through the room's page, moving a room to your server
- [x] Changes sent for review, notifications, tasks by person
- [ ] End-to-end encryption of file contents
- [x] Pictures, fonts, PDFs and other binary files
- [ ] Git bridge: export the room as a branch/commit, import a repo into a room
- [x] Optimizer: finds bottlenecks and hands the tasks out better
- [x] Gemini: a plugin for Google Antigravity with autopilot, and a link for the Gemini app
- [ ] Autopilot for Codex and Cursor (continue on their own, like Claude Code)
- [x] Your own free server: Cloudflare, or Render with encrypted backups on GitHub
- [ ] A shared public server, so nobody needs to set one up
- [ ] Publish to npm (`npx ai-collab-hub`) and the extension to the Chrome Web Store

## Development

```bash
npm install
npm test          # unit + end-to-end tests: hub, syncing folders, remote and local MCP clients, hooks of
                  # every AI tool, one-command start, invites, and the browser extension in real Chromium
                  # (skipped without Playwright)
npm run test:real # the real `claude` CLI against a scripted local model: hooks, MCP server, chat sharing, and the
                  # plugin installed from this repository (/collab:start, /collab:join)
npm run test:network # three folders editing at once on a network that keeps breaking
npm run build
npm run dev -- serve
```

When releasing, raise the version in `package.json` and `src/version.ts` (`npm run build` copies it into the
plugin, the Gemini extension and the browser extension): Claude Code only updates an installed plugin when its
version changes. What changed is in [CHANGELOG.md](CHANGELOG.md).

## Author

Created by [@Lipstickbot](https://github.com/Lipstickbot). Ideas, bugs, questions: [open an issue](https://github.com/Lipstickbot/ai-collab-hub/issues).
Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE): use it, change it, build on it, also commercially. The libraries inside the plugin and their licenses:
[THIRD_PARTY_LICENSES.txt](plugin/lib/THIRD_PARTY_LICENSES.txt).
