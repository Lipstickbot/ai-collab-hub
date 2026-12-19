---
name: server
description: Set up the team's own free server for collab rooms (permanent address, works while this computer is off) and use it for new rooms, or stop using it. Use when the user wants a server, a permanent link, rooms that work while their computer is off, gives a server address, or asks to stop using the server.
argument-hint: "[address password | off]"
---

1. If the user gave a server address (and password), call `collab_server` with them and tell them the result in
   their language. From then on `/collab:start` creates new rooms there. If this folder already has a room on this
   computer and the user wants it on the server ("not locally", "move it"), call `collab_move_room_to_server`: the
   files, the memory and the open tasks move, friends get the new link. "off" stops using the server.
   If the user says they already have a server but you don't know the password, ask them to type it themselves
   (it's the COLLAB_ADMIN_TOKEN they chose when creating it).
2. If they have no server yet and want one, walk them through it one step at a time, in their language, waiting for
   each step to be done. Free, no bank card. Recommend Cloudflare (about 3 minutes, never sleeps); if someone on the
   team is in Russia or another country where Cloudflare is slow or blocked, recommend Render instead (or a VPN).
   **Cloudflare:**
   a. Open https://deploy.workers.cloudflare.com/?url=https://github.com/Lipstickbot/ai-collab-hub/tree/main/cloudflare
      and sign in or sign up (free), connecting GitHub when asked.
   b. In the form: COLLAB_ADMIN_TOKEN = a password they make up (long, letters and digits; they need it in step d).
      Leave everything else as it is. Create and deploy, and wait until it's done (1-2 minutes).
   c. Copy the address it shows (https://ai-collab-hub.<their-name>.workers.dev).
   d. Tell you: "use the server <address> <password>": then call `collab_server`.
   **Render** (about 10 minutes):
   a. GitHub: create a **private** repository for the backups at https://github.com/new (name it `collab-backup`,
      choose Private, Create).
   b. GitHub: create a token at https://github.com/settings/personal-access-tokens/new: any name, expiration as long as
      allowed, Repository access "Only select repositories" -> collab-backup, Permissions -> Repository permissions ->
      Contents: "Read and write". Generate and copy it (it is shown once).
   c. Open https://render.com/deploy?repo=https://github.com/Lipstickbot/ai-collab-hub and sign in with GitHub. Fill in:
      COLLAB_ADMIN_TOKEN = a password they make up (long, no spaces; they need it in step e),
      COLLAB_BACKUP_REPO = their-github-name/collab-backup, COLLAB_BACKUP_TOKEN = the token from step b.
      Click Deploy (Apply) and wait until it says Live (about 5 minutes).
   d. Copy the server address shown at the top of the Render page (https://ai-collab-hub-....onrender.com).
   e. Tell you: "use the server <address> <password>": then call `collab_server`.
   Never ask them to paste the GitHub token into this chat: it goes only into the Render form.
3. Explain the trade-off plainly. Cloudflare: always on, updates itself once a day, the data stays in Cloudflare, free
   for a team of about ten people working all day. Render: the free server falls asleep after 15 minutes without anyone working and then
   takes about a minute to wake up; the data is kept (an encrypted copy in their private repository); in some
   countries onrender.com may need a VPN too.
4. With no argument: call `collab_server` with no address and say which server is in use.
