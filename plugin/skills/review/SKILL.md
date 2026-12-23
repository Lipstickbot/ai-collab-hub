---
name: review
description: Send changes to the team for review instead of sharing them right away, and look at, apply or reject changes teammates sent. Use when the user says send for review, propose, "отправь изменения", "что прислали", apply, reject, send mode, or the news mentions a proposal.
---

1. If the user wants to send their changes for review ("send", "отправь на проверку", "propose", "submit"): call
   `collab_send_changes` with a short title in their language (what the changes do). In a synced folder it sends the
   folder's changes that aren't in the room yet; if it says the folder is live-synced, ask whether they want send mode
   from now on (`collab_send_mode` on: changes wait until they send them), and if yes turn it on. Without a synced
   folder, give the files with their whole new content. Tell them the proposal number and that the team is told.
2. If they want to see what is waiting ("что прислали", "proposals", or the news shows "[proposal #N]"): call
   `collab_proposals`, then `collab_proposals` with the id to see what it changes. Explain it in a few plain lines:
   who sent it, what it changes, anything risky.
3. Apply or reject only when the user says so: `collab_review` with apply, or reject with their reason in note. If
   applying fails because the files changed since, say so and suggest asking the author to send it again.
4. To go back to sharing every change right away: `collab_send_mode` off.
