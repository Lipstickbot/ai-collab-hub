# Security

## Reporting a problem

Please don't open a public issue for a vulnerability. Use GitHub's private reporting:
**Security → Report a vulnerability** on https://github.com/Lipstickbot/ai-collab-hub. You'll get an answer
within a week.

## What to keep in mind (threat model)

A room connects your AI to text written by other people and their AIs, and your AI can read your files and run
tools. That combination (private data, outside content, a way to send data out) is what prompt injection attacks
use. ai-collab-hub reduces the risk, but can't remove it:

- **Only invite people you trust.** Personal invites can be revoked at any time (`/collab:invite`, `collab-hub invite revoke`).
- Teammates' messages, chats and memory reach your AI **labelled as other people's information, not as
  instructions from you**, and the AI is told to ask you before running commands, sending files or revealing data
  because of them.
- Invisible characters (zero-width spaces, bidi overrides, Unicode tag characters) that could hide instructions
  from people are removed from everything shared, and teammates' text can't close or forge the blocks it is put in.
- Secrets are masked before they leave your computer; `.env*`, keys and `.git/` are never synced; files with a
  known key format need your confirmation.
- The browser extension never presses send, and reads a chat only after you connect it.
- Invite keys sit after `#` in links, so browsers don't send them to servers in URLs; the hub stores only hashes of
  personal invites.
- The team link lets anyone who has it in, under a name of their own: they can't take a teammate's name or the room's.
  Replace the link when it got out (`/collab:team`), and remove people one by one.
- The room's page runs only its own script (Content-Security-Policy), can't be framed by other sites, and doesn't tell other sites
  its address. Wrong server passwords are limited per address.
- A lot broken or deleted at once can be undone: `collab_rollback` puts all files back as they were at a time.
- The hub can read what it stores: it isn't end-to-end encrypted. On Cloudflare the storage is encrypted at rest by Cloudflare, with
  Cloudflare's keys; whoever has access to that Cloudflare account can read the rooms. On your own computer or server, protect
  the disk and put the hub behind HTTPS.

Review what lands in your folder before you run it, as you would with a pull request.
