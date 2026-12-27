# Changelog

## 0.30.0 — 2026-12-27

**Easy on a phone.**
- The room's page fits a phone: all nine tabs are in sight. They used to run off the screen, and some couldn't be pressed.
- Someone who opens the room's link sees right away how to connect their AI, on a computer or on a phone.
- The activity reads better: today's news shows only the time, a new file says "added", and Russian readers no longer see
  bits of English in it.
- The site on a phone has a button that sends the link to your computer, and the commands aren't hidden under "copy".

## 0.29.1 — 2026-12-27

- The plugin and the Cloudflare server carry the license texts of the open-source libraries inside them.
- `collab-hub.exe` can be rebuilt from `launcher` byte for byte, and every push is checked for it.
- Sending changes for review at the very moment a teammate's file arrived could include that file as yours. Not any more.
- A code of conduct, a pull request template and clearer rules for contributors.

## 0.29.0 — 2026-12-27

- The room's page is now fully in Russian for Russian browsers: conversations, team, links, files and all messages. So is
  the browser extension: its window, the badge on the chat page and its questions.
- Times on the page are the reader's own, not UTC.
- Checks on GitHub use an Intel Mac: the Apple-chip ones often never started, which marked good versions as failed.

## 0.28.0 — 2026-12-23

**A steadier Cloudflare server.**
- Looking at a room went through all its events every time: one room page left open in a room with 5,000 events read about 31
  million rows a day, while Cloudflare's free plan allows 5 million, and then the server stopped until midnight UTC. Now
  it's about 26 thousand. The page also follows the news instead of asking for everything every 15 seconds.
- When Cloudflare restarts or moves the server, reading is tried again by itself. When the free allowance is used up, or
  a provider's block page answers instead, you're told so in plain words, with when it works again.
- The room's page and the health check are answered without waking the database. Programs of people who were removed no
  longer use up the allowance by asking every 3 seconds. A project's archive is sent file by file, not held in memory.
- A file and its history are saved together or not at all.

**Your data.**
- `collab_rollback` / `collab-hub rollback <time>`: the whole project as it was at some time, when someone's AI broke or
  deleted a lot. It first shows what would change; the owner and admins can do it, and undo it the same way.
- A folder that was emptied, moved or can't be read no longer deletes all the project's files for everyone.
- `collab_delete_room` / `collab-hub delete-room`, also on the page's Team tab: the owner deletes a room and everything the
  server keeps about it.

**Security.** Update your server soon (Cloudflare does it by itself within a day).
- With the team link someone could join under the room's own name `hub`, write notes in its name and not be seen in the team
  list; or write under a teammate's name. Now a borrowed name gets "(link)" or a number added.
- A specially made link to a room's page could run foreign code in it. Such links are refused, and the page now runs only its own script.
- Ten wrong server passwords from one address: no more tries for ten minutes. A Cloudflare server without a password no longer lets
  everybody create rooms. Unencrypted requests are sent on to https. Names stay out of the server's log, and so do details of
  unexpected errors out of its answers.

## 0.27.0 — 2026-12-23

**Gemini connects easily again.** In June 2026 Google replaced Gemini CLI with Antigravity for personal accounts.
- **Antigravity** (CLI, IDE and app): `agy plugin install https://github.com/Lipstickbot/ai-collab-hub`, or
  `/collab:connect gemini` in Claude, then the same `/collab:…` commands. It hears the team's news with each message, shares
  each turn with the room and, with the autopilot on, goes on with its next task. No Node.js needed.
- Installing our Gemini CLI extension in Antigravity looked fine but didn't work: every project was tied to the folder the
  install was run in, and the conversation wasn't shared. If you did that, run the command above and
  `agy plugin uninstall ai-collab-hub`.
- **The Gemini app** (gemini.google.com, then also on the phone): `/collab:connect gemini` makes a link to add as a custom
  app, with the sign-in Gemini asks for. Google opens custom apps only to some people for now (personal account, 18+, in the US).
- New: `collab_install_antigravity`, `collab-hub install antigravity`. The plugin is tested in Google's own Antigravity CLI
  on Linux and Windows on every change.
- The room page's Connect tab has Gemini, and is in Russian for Russian browsers.
- Both READMEs list everything the project can do now.

## 0.26.0 — 2026-12-23

- The optimizer now works by itself, from the first task on: when a plan is made, someone joins, finishes, gets stuck, puts a task back or goes away, it hands out the waiting tasks so that everything is done in fewer steps, and tells the people concerned in the chat. Nothing to press.
- It leaves alone: tasks someone took, tasks given to a person on purpose (`/collab:tasks assign`, handoffs, "only Ann should do this"), and what's planned for a friend who hasn't joined yet (for two days). Whoever puts a task back doesn't get it again.
- *"Don't move tasks by yourself"* turns it off for the room (the coordinator, the owner or an admin), also on the room page's Tasks tab, where **What slows us down** shows reviews, stuck tasks and people with nothing to do.
- A task that can't be finished no longer keeps the optimizer from speeding up the rest.

## 0.25.0 — 2026-12-23

- The orchestrator's optimizer: say *"speed the project up"* (`/collab:optimize`), or press **Speed up** on the room page's Tasks tab. It plays the open tasks through (who is around, what waits for what, which files each task changes), says what holds the team up (reviews, blocked or abandoned tasks, people with nothing to do, one task everyone waits for) and shows a better hand-out. Nothing changes until the coordinator or a room manager agrees.
- People keep their tasks unless moving one gets everything done sooner. Work in progress is only handed on when its person hasn't been seen for two days. Tasks with the same files are never planned side by side.
- The next task is now the one most others wait for, not simply the first on the list, and avoids files someone is changing. Reviews are listed in that order too.
- Autopilot: whoever runs out of work gets a waiting task from somebody who has too many, if that helps.

## 0.24.4 — 2026-12-23

- One file for Claude Desktop: each release carries `ai-collab-hub.mcpb`. Open it with Claude, pick your project folder, done.
- Ready for the MCP catalogs: the official registry (one button in GitHub Actions), Glama and Smithery.

## 0.24.3 — 2026-12-23

**A steadier connection.**
- After a cut connection, what was changed meanwhile goes out as soon as the room answers again. It used to wait for the
  next full check, up to 15 seconds or more.
- A file deleted while the connection was down could come back: the deletion is now sent again until the room has it.
- A change that reached the room though its answer got lost no longer counts as a conflict with your own next change.
- When the connection was cut in the middle of merging two people's edits, a needless `.conflict` copy appeared. Now the merge is
  simply tried again.
- The contribution table on the room's page was empty in 0.24.1 and 0.24.2 (a script error). Every tab is now checked in a real browser.
- `npm run test:network` checks all this on a network that keeps breaking. The README covers everything new, and there
  is a CONTRIBUTING guide.

## 0.24.2 — 2026-12-23

- Notifications on macOS: Cyrillic and other non-English text is passed in a way that keeps it readable.
- A picture or other binary file over 1 MB is refused when changes are sent for review, not halfway through applying them.

## 0.24.1 — 2026-12-23

- The room's page in Russian all the way: the title, "you are", the task board's notes, the contribution table and
  "online" were still in English.

## 0.24.0 — 2026-12-23

**Send changes for review, notifications, and the team's tasks by person.**
- Send instead of sharing live: say "send my changes for review" (`/collab:review`, `collab-hub propose`). Everyone
  in the room is told; a teammate looks at what it changes and applies or rejects it, in their AI chat or in the new
  Proposals tab of the room's page. Applying merges with changes made since when they touch other places, and writes
  nothing when they clash. The author can withdraw it. AIs without a folder (ChatGPT, claude.ai) can send files too.
- Send mode for a folder ("turn on send mode", `collab-hub send-mode on`): its changes wait until they are sent for
  review; teammates' changes still arrive. Turning it off shares what was left.
- Notifications on the screen (macOS, Windows, Linux) when teammates change files, write to the room or send changes
  for review, gathered into one every few seconds and shown once even with several AI windows open. Also when an
  update was installed ("restart the app to use it"). `collab-hub notify off` or "turn off notifications" stops them.
  The room's page has a "Notify me" button for the browser.
- The Tasks tab can show the board by person: what each one does now, what's next, what waits for review.

## 0.23.0 — 2026-12-20

**Rooms from countries that block tunnels, and AI tools that start outside the project.**
- Where this computer's network blocks the free tunnel services (it happens in Russia, for example), the room used to
  give up and offer a link for the local network only, although friends in other countries could have opened the
  tunnel's link. Now, when a tunnel started but this network cuts the connection to it, its link becomes the room's
  link, with a plain warning: friends abroad can most likely open it; if they can't, a VPN or your own server helps.
  A tunnel that answers wrongly (not routed) is still rejected. `/collab:doctor` explains the same instead of an error.
- Claude Desktop, Cursor or the Codex app can start the collab server outside the project (the home folder). If the
  AI tool says which folder it has open (MCP roots), the server now works in that folder.
- `collab-hub start` in a terminal now prints the room's notes (why the link is local only, and so on).

## 0.22.0 — 2026-12-20

**Gemini CLI connects without trouble.**
- `gemini extensions install https://github.com/Lipstickbot/ai-collab-hub` took the only file attached to our releases,
  the browser extension's zip, and failed. Each release now carries the Gemini CLI extension for macOS, Linux and
  Windows, and Gemini CLI takes the one for its system.
- Gemini CLI on Node.js 20 (or 22 before 22.13) couldn't host a room ("No such built-in module: node:sqlite"). The
  room's hub now starts on a newer Node.js by itself, found on the computer or downloaded once from nodejs.org, like
  the Claude Code plugin does. Joining rooms and rooms on your own server worked before and still do.
- The simple guide says what Gemini CLI asks while installing (answer `y`).

## 0.21.0 — 2026-12-19

**Move a room from your computer to your own server.**
- Rooms made before you set up your server stayed on your computer. Now tell your AI "move the room to my server"
  (or `collab-hub server move`): the shared files, pictures, the project memory and the unfinished tasks go to your
  server, and your folder stays synced with it. The room no longer needs your computer; friends get the new link.
- After you set up a server, your AI tells you if the current folder's room is still on your computer.
- `/collab:server` in Gemini CLI now recommends Cloudflare too.

## 0.20.0 — 2026-12-18

**Any AI chat can join, even without connectors, and the room's page speaks Russian.**
- New tab **Any AI chat** on the room's page. One button copies the whole project (memory, tasks, files) with short
  instructions; paste it into any AI chat: free ChatGPT on a phone, DeepSeek, GigaChat, Copilot, anything. Then
  paste the AI's answer back: every file it wrote comes into the project, and the answer itself goes to
  Conversations, so the others see it.
- A **Copy for AI** button on any file in Files: that one file, ready to paste into a chat.
- The room's page is in Russian when the phone or browser is set to Russian.

## 0.19.0 — 2026-12-17

**A whole project in seconds, not minutes.**
- Files now travel in batches instead of one request each. Over a slow link (a tunnel, a far-away server, ~150 ms a
  request), sharing a project of 1,000 files takes about 2.5 s instead of 2.5 minutes, and a friend joining gets it
  in about 2 s instead of 2.5 minutes.
- When someone's AI changes many files at once (a big edit, switching a git branch), they go out together and
  arrive together: 200 files reach a teammate in about 2 s instead of 30 s.
- Each file still ends exactly as it would on its own: a file with a secret is held back, a clash keeps both
  versions. With a server from before 0.19 everything works as before, one file at a time.

## 0.18.0 — 2026-12-17

**Hand work to a friend, undo anything, add files from the room's page.**
- `/collab:handoff`: out of AI limits, done for the day, going away? Your AI writes down everything needed to carry
  on (goal, what's done, where it stopped, what's left, how to check it) and puts it on the room's board for a friend,
  with the task you were in the middle of. Your friend just tells their own AI "continue <your name>'s work".
- `/collab:undo`: every shared file and the project memory keep their history: who changed what, and when. Your AI
  shows it and brings back any earlier version (a file deleted by mistake too, pictures too). Restoring is saved
  as a new version, so it can be undone the same way. New tools `collab_history` and `collab_restore`, also in
  ChatGPT and claude.ai.
- The room's page: "Add files" (or drop them onto the page) shares files with the team without any AI tool, e.g. a
  designer's pictures. Click a file to see its history and bring back an earlier version; the project memory has a
  "History" link too.
- Any AI tool that opens the folder (Cursor, Copilot, Codex, Windsurf... also without the collab plugin) now reads
  the project memory first: starting a room adds a short section to the folder's `AGENTS.md` (made if missing;
  a project's own text stays as it is).

## 0.17.0 — 2026-12-17

**Pictures, fonts, PDFs and other binary files are shared too.**
- A project's pictures, icons, fonts, PDFs, sounds... (up to 1 MiB each) now go from folder to folder byte for byte,
  both ways, deletions too. Before, only text was shared, so a friend's copy of a site or game had no pictures.
- Text that isn't UTF-8 (e.g. saved as Windows-1251) is shared as it is, instead of being left out.
- The room's page shows pictures and lets you save any other file; the project download (.zip) includes them all.
- The AI sees them in the file list and the briefing, marked as binary; reading one says what it is instead of
  printing bytes, and the team's news says "binary file, 34 KB" instead of a diff.
- Binary files can't be merged: when two people change the same picture at once, the room's version wins and the
  other is kept next to it; `collab_conflicts` asks the user which one to keep.
- Older copies of the plugin (before 0.17) aren't shown binary files at all, so they can't save one as text. A
  room on an older server keeps syncing text; pictures wait until the server is updated, and the user is told why.

## 0.16.0 — 2026-12-16

**Updating: nothing to do but restart. And faster.**
- The plugin now also updates the app's own copy of itself (its commands and skills), through the app's claude
  program (`claude plugin update`) or `gemini extensions update`: closing the app and opening it again is all that's
  left. "Update collab" (`collab_update`, `collab-hub update`) does everything at once and says that in one line;
  only if the app's own update doesn't work does it say where to click.
- A server on Cloudflare updates itself once a day (a small job in your copy of the repository, forward only; run it
  now from its Actions tab). `/collab:doctor` says when your server is behind, and how to update it on Render.
- Every message to your AI was held up about 1.5 seconds by a timer in the hook: now about 0.07 s.
- The news, project memory and task board your AI gets are fetched side by side, and so are the diffs of a
  teammate's changes (30 saved files no longer mean 30 round trips in a row).
- The sync's check every 15 seconds re-reads only files whose size or time changed (2,000 files: 0.5 s -> 0.08 s).
- Tests now run on Windows too (GitHub CI), and building works there (file paths in the build scripts).

## 0.15.1 — 2026-12-16

**Fixes for things that could go wrong on real computers**
- A teammate's change that couldn't be written to your disk (on Windows: the file open in another program or held by
  an antivirus) could later look like your own edit, and the old content was then uploaded over theirs, or the file
  deleted for everyone. Now nothing is recorded until the file is really written, and the change is written as soon
  as it can be. A conflict copy is always made before the room's version replaces yours, or nothing is replaced.
- Text files that aren't UTF-8 (e.g. Windows-1251) were shared with their letters turned into "?" for everyone, and
  that broken version could come back to you. They are now left out, with a note to save them as UTF-8.
- A room that stopped answering (a blocked address, a laptop waking from sleep) could hold each request for minutes.
  Every request now gives up after 30 seconds (plus the wait of a live update), and the folder sync carries on.
- While the room is down, your AI is no longer held up on each message: the hooks give up after 3 seconds and don't
  try again for a minute. The conversation from that time is shared once the room is back, instead of being lost.
- A room settings file that was busy or half-written at the wrong moment could be replaced by one that forgot the
  room. Now it is read again, and never overwritten when it can't be read.
- The AI's collab tools no longer stop when a background job fails, the folder watcher's errors no longer stop the
  sync (it falls back to checking every few seconds), and the sync state is saved in one step.
- A self-update no longer deletes the build another open AI window may still be running.

## 0.15.0 — 2026-12-16

**Your own free server on Cloudflare**
- A Deploy to Cloudflare button: about 3 minutes, free plan, no bank card. The server never falls asleep, and the
  rooms live in a Durable Object with its own SQLite database, so there's nothing to back up. The free plan covers a
  team of about ten people working all day. `/collab:server` walks you through it, and recommends Render instead
  when someone on the team is where Cloudflare is slow or blocked.
- The hub's routes are now one function from a standard Request to a Response (`src/hub/app.ts`), and the store
  works on any SQLite (`SqlDb`): the same code serves rooms from a computer, a server, and Cloudflare.
  `cloudflare/` holds the self-contained worker bundle (built by `npm run build`), and a CI job runs the full
  scenario in Cloudflare's own runtime (`wrangler dev`): rooms, files and conflicts, live updates, invites and
  removal, memory, tasks, the room page and download, the remote MCP endpoint, and the data after a restart.

## 0.14.0 — 2026-12-16

**Who is online, and a check-up when something doesn't work**
- The room knows who is connected right now (anyone whose AI, sync or page talked to the room in the last
  2 minutes, with the AI they use). It is shown in `collab_status`, in the briefing your AI gets, and on the room's
  page (online people first, green). `COLLAB_ONLINE_MS` changes the window.
- `/collab:doctor` (`collab_doctor`, `collab-hub doctor`): one check-up that says, in plain words, what works and
  what doesn't, and the fix for each problem: version, connected AI tools, your server, whether the room answers
  (and why not: removed access, a reset server, an owner who is offline, a local-network address, a blocked
  address), whether friends can reach a room you host, the free address finder, the folder sync and its errors,
  clashing edits. It changes nothing.

## 0.13.0 — 2026-12-15

**Your own free server**
- A Deploy to Render button (free plan, no bank card): the room gets an address that never changes and works while
  your computer is off. Step-by-step guide in the README and in `/collab:server`, which also walks you through it.
- Free servers lose their disk when they fall asleep, so the hub keeps an encrypted copy of its data (AES-256-GCM,
  key from your password) in a private GitHub repository of yours: saved when something changed (at most every
  5 minutes) and before it sleeps, restored when it wakes up. It refuses to start empty when a copy exists but can't
  be read, so a good copy is never overwritten. `COLLAB_BACKUP_REPO`, `COLLAB_BACKUP_TOKEN`, `COLLAB_BACKUP_SECRET`.
- `/collab:server <address> <password>` (`collab_server`, `collab-hub server`): from then on `/collab:start` creates new
  rooms on that server instead of this computer. `off` goes back.
- On Render the hub uses the address Render gives it in its links. `GET /api/server` tells whether a password lets
  you create rooms.

## 0.12.0 — 2026-12-15

**Rooms that work across countries, and friends who reconnect by themselves**
- When the room's temporary address changes (the host restarted their AI, or the tunnel was replaced), friends'
  computers find the room again by themselves and carry on: no new link to send. The host's computer posts the room's
  address, signed with the room's own key, on a public notice board (ntfy.sh) under a topic only people in the room can
  work out; a friend's computer reads it when the old address stops answering, checks the signature and reconnects.
  Nobody else can post an address there that a friend's computer would accept. `COLLAB_RENDEZVOUS=off` turns it off.
- One more free tunnel service, Serveo, after Cloudflare, localhost.run and Pinggy, for networks that block the others.
- Where a computer can't resolve a tunnel's name (some providers can't resolve `*.trycloudflare.com`), the name is looked
  up through public DNS servers, and the request still checks the real certificate.
- When no tunnel works from the host's network, the message says what to do: let a teammate on another network start
  the room, or turn on a VPN, or use a hub on a server.

## 0.11.0 — 2026-12-15

**Autopilot**
- The room's autopilot (`/collab:autopilot`, or "turn on the autopilot"): when the coordinator accepts a task, its
  person gets their next task (the next free one is assigned to them if they have none) and a message that mentions
  them; people whose task waited for it are told it can start; when everything is done, the coordinator is told to
  check the result and plan what's next.
- On your own computer, Claude Code with the autopilot on goes straight on to your next task when it finishes one,
  telling you in one line, instead of waiting for your message. It stops when you said to wait or a task needs your
  decision, never pushes the same task twice, and does at most a dozen tasks a day.

**Who did how much**
- `/collab:stats` (`collab_contributions`) and a table on the room page's "Tasks" tab: tasks done and how many were
  accepted the first time, sent back for fixes, in progress, file changes, requests to the AI, last active.

## 0.10.0 — 2026-12-15

**The orchestrator: one plan, everyone's AI on its own part**
- `/collab:plan <goal>`: your AI splits the goal into small tasks, gives each the files it will change (different
  people's tasks don't share files), orders them, and assigns them to the people in the room. You become the
  coordinator.
- Each person's AI is told its task with every message, takes it (`/collab:tasks next`), works on it and marks it
  done with a note. Nobody can take a task someone else is working on, and files that others' tasks are changing are
  flagged, so two AIs don't edit the same thing at once.
- Finished tasks come back to the coordinator for review: their AI checks the changes, then approves or sends the
  task back with what to fix. Blocked tasks and unassigned work are flagged to the coordinator too.
- The room page has a "Tasks" board (to do, in progress, waiting for review, blocked, done), and a newcomer's project
  briefing includes the open tasks.
- Tools for any MCP client: `collab_tasks`, `collab_plan`, `collab_task`.

## 0.9.9 — 2026-12-14

**Steadier**
- Settings files (`.collab/config.json`) are now replaced in one step, so the sync, the hooks and the tunnel watchdog
  never read one half-written (this could make a command fail with "Unexpected end of JSON input").
- A project website with step-by-step install for each AI: https://lipstickbot.github.io/ai-collab-hub/
- Each version is published as a GitHub release, with the browser extension as a zip to download.

## 0.9.8 — 2026-12-13

**Updates that really arrive**
- When a new version is out, the plugin also refreshes the Claude app's copy of its marketplace (what
  `/plugin marketplace update ai-collab-hub` does), so the app's Update button works and new commands such as
  `/collab:team` arrive; before, only the code behind them updated.
- If GitHub's file server doesn't answer (some networks block it), updates come from the jsDelivr mirror of this
  repository, still checked file by file against the published SHA-256 list.
- "update collab" says plainly what's up to date and what isn't: the code, and the plugin's commands, with the steps
  for the Claude app (and a PowerShell line for when its Update button is greyed out).

## 0.9.7 — 2026-12-13

**Admins: manage the team**
- One team link for everyone: `/collab:start` now gives a team link instead of the owner's own key. Each person who
  joins with it gets their own access under their own name (made unique), so they can be removed one by one. Rejoining
  the same folder with it (after the address changed) keeps the same name and access.
- Roles: the owner (created the room) manages everything; admins invite people, remove members and replace the team
  link; members work on the project. The owner makes admins and takes the role back; an admin can step down.
- Removing someone who came in with the team link also replaces the link, so they can't simply join again (people
  already in keep their access).
- `/collab:team` ("make Masha an admin", "remove Petya", "new link") and the tools `collab_team`, `collab_make_admin`,
  `collab_team_link`; `collab_invite` and `collab_revoke` now work for admins too.
- The room page has a "Team" tab: people and roles, the team link, and buttons to make admins and remove people.

## 0.9.6 — 2026-12-13

**Joining explains the project**
- Joining a room ends with a full briefing that your AI explains to you right away: who is in the room, the shared
  project memory, every file, recent activity and what each person last asked their AI. `collab_briefing` repeats it.

**Read a teammate's conversation as a notebook**
- The room page has a "Conversations" tab: each person's requests and their AI's full answers as notebook cells
  (In [n] / Out [n]), filterable by person, with a Jupyter `.ipynb` download.
- `/collab:chats [name]` shows it in your chat; `collab_room_page` gives a link straight to a tab or a person.
- `collab_chat_sharing` turns sharing this chat on or off ("share my conversation in collab").

**Two people, one version**
- When two people edit the same file at once, edits to different parts are now merged line by line (three-way merge)
  and both are kept, with no copies.
- When they edited the same lines, the AI is told right away and combines the two into one version that keeps the best
  of both (`/collab:merge`, `collab_conflicts`), then deletes the aside copy.

## 0.9.5 — 2026-12-11

**Rooms open to the internet on more networks**
- Some networks block Cloudflare's tunnel connections: the link is issued, but opens only Cloudflare's "Error 1033"
  page. The room now checks that its link really answers from the internet, and if it doesn't, tries free SSH tunnel
  services in turn (localhost.run, then Pinggy over port 443), using the SSH client built into Windows, macOS and
  Linux. Only if none works does it stay on the local network, and it says why.
- `COLLAB_TUNNEL=cloudflare,localhost.run,pinggy` picks and orders the services.

## 0.9.4 — 2026-12-11

**Updates arrive by themselves**
- The plugin (and the Gemini extension and the Codex install) checks for a new version when a session starts, at most
  once an hour. A newer build is downloaded from this repository, every file is checked against the SHA-256 list
  published with it (`plugin/lib/files.json`), it must start and report the right version, and then it runs from the
  next session on. Nothing to click. Skills and commands still update with the plugin.
- "update collab" (the `collab_update` tool) or `collab-hub update` gets it right away.
- `COLLAB_NO_SELF_UPDATE=1`: only tell me about updates; `COLLAB_NO_UPDATE_CHECK=1`: don't check at all.

## 0.9.3 — 2026-12-11

**Links that keep working**
- A new tunnel link is handed out only once it actually opens (Cloudflare answers error 530 for the first seconds).
- A watchdog checks the room's public link every minute. If it stops answering (cloudflared died, the connection
  dropped, or the tunnel never came up), the room opens a new tunnel by itself and saves the new link;
  `/collab:start` shows it.

**Easier setup**
- `/collab:connect codex` in Claude Code sets up OpenAI Codex on this computer: no terminal, no Node.js.
- `/collab:start` tells you how friends with Codex, ChatGPT or claude.ai get in.
- The plugin tells you when a newer version is out, and how to update (one small request a day to GitHub for the
  version number; `COLLAB_NO_UPDATE_CHECK=1` turns it off).

## 0.9.2 — 2026-12-10

- Fixed: after the AI session that hosts a room restarted, `/collab:start` gave the old tunnel link, which no longer
  worked (Cloudflare error 530). The room now opens a new tunnel by itself when the session comes back, saves the new
  link, and `/collab:start` always returns the current one. Asking again in the same session reuses the live tunnel.

## 0.9.1 — 2026-12-10

- Codex: when your config already has its own `notify` program, Codex now logs its turns with the room's tools
  itself, so your conversation still reaches the room.
- README: on Windows, install for Codex from the Claude plugin's copy if `npx` fails.

## 0.9.0 — 2026-12-10

**One link, no questions, reachable from anywhere**
- `/collab:start` (and `collab-hub start`) asks nothing: your name comes from this computer (git user name or login
  name), and the room opens to the internet through a free temporary Cloudflare tunnel by default. cloudflared is
  downloaded automatically if it isn't installed. If the tunnel can't start, the room stays on your network and says so.
  `--local` keeps it on your network on purpose.
- One link to send: friends type `/collab:join <link>` and are in. No name needed: each gets the name from their
  computer, made unique in the room ("Sam 2").

**ChatGPT and claude.ai join with nothing installed**
- `/collab:connect chatgpt` (or `claude`) makes a personal link the friend adds as a custom connector in ChatGPT or
  claude.ai. Their AI then reads and edits the shared files, reads the memory and posts updates. Revocable.

**Codex**
- `npx -y github:Lipstickbot/ai-collab-hub install codex`, once per computer: registers the collab MCP server and the
  `notify` program in `~/.codex/config.toml` (your settings are kept, a backup is saved) and adds the collab skills.
  Then ask Codex in any folder to start or join a room. Works without Node.js afterwards, like the Claude plugin.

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
