# collab hub — the simple guide

**What it is.** You and your friends build one project, each with your own AI (Claude, ChatGPT, Gemini, Codex,
Cursor). Everyone has the same files, updated by themselves, and every AI knows what the others did.
Free, no sign-up.

---

## Step 1. Install (once, 1 minute)

Open the **Claude** app (or Claude Code) and send these two lines in the chat, one after the other:

```
/plugin marketplace add Lipstickbot/ai-collab-hub
```
```
/plugin install collab@ai-collab-hub
```

Close the app and open it again. Done.

> Other AIs: **Codex** — type `/collab:connect codex` in Claude.
> **Gemini** (Google Antigravity) — in a terminal: `agy plugin install https://github.com/Lipstickbot/ai-collab-hub`, then restart Antigravity. Or type `/collab:connect gemini` in Claude. Same commands: `/collab:start`, `/collab:join <link>`.

## Step 2. Start a room

Open your project folder in Claude and type:

```
/collab:start
```

Claude answers with a link: the invitation to your room.

## Step 3. Invite a friend

Send your friend the link. What they do depends on where they work:

| Your friend uses… | What they do |
|---|---|
| **Claude** (with the plugin from step 1) | types `/collab:join <link>` |
| **ChatGPT with connectors** (paid plan, on a computer) | you type `/collab:connect chatgpt` in Claude and send them that link; they add it on chatgpt.com: Settings → Apps & Connectors → turn on developer mode → Create |
| **Gemini in the browser** (personal account, 18+, US for now) | you type `/collab:connect gemini` and send them that link; they add it on gemini.google.com: Settings → Connected Apps → Add a custom app → Allow |
| **Any chat, a phone, free ChatGPT** | opens the **room's page** (ask Claude: "give me the room's page link") → tab **Any AI chat** → **Copy the project for your AI** → pastes it into their chat → pastes the AI's answer back and clicks **Save to the room** |

That's it. The files are shared, and the AIs see each other's work.

## Step 4 (optional). Keep the room always on

By default the room lives on your computer: turn it off and your friends wait. For a room that is always on, with a
link that never changes, make your own free server (3 minutes, no card):

1. Open https://deploy.workers.cloudflare.com/?url=https://github.com/Lipstickbot/ai-collab-hub/tree/main/cloudflare
   and sign in or sign up to Cloudflare (free). Connect GitHub when asked.
2. In `COLLAB_ADMIN_TOKEN`, make up a password. Click **Create and deploy**.
3. Copy the server's address and tell Claude: *"use the server https://… password …"*
4. Already have a room on your computer? *"move the room to my server"*.

---

## What to tell your AI (your own words work too)

| You want to | Say |
|---|---|
| know what the others did | "what's new?" or `/collab:catch-up` |
| hand over when you're out of credits | `/collab:handoff` |
| get a file back as it was | "undo that" or `/collab:undo` |
| split the work into tasks | `/collab:plan <goal>` |
| invite one person | `/collab:invite Anna` |
| see the team, remove someone | `/collab:team` |
| fix something that doesn't work | `/collab:doctor` |
| send changes for review instead of to everyone | "send my changes for review" or `/collab:review` |
| always hold my changes until I send them | "turn on send mode" (back: "turn off send mode") |
| see what was sent, apply or reject it | "what was sent?", or the Proposals tab on the room's page |
| stop the notifications | "turn off notifications" |
| update | "update collab" (usually happens by itself, with a notification) |

## If something is wrong

**"The link only works on one network."** Your internet blocks the services that make the room reachable from outside
(it happens in some countries). Fix: your own server (step 4), a VPN, or let a friend in another country start the room.

**No "Apps & Connectors" in ChatGPT.** Connectors are only on paid plans, on chatgpt.com on a computer. Use the
**Any AI chat** tab on the room's page instead: it works everywhere, even on a phone.

**My friend doesn't see my files.** Type `/collab:doctor` in Claude: it checks everything and tells you what to fix.

**Is it safe?** Passwords and keys in files are hidden before anything is sent, `.env` files are never sent, and
messages marked `#private` are never shared. Only invite people you trust.

---

Questions and bugs: https://github.com/Lipstickbot/ai-collab-hub/issues · Full documentation: [README.md](README.md)
