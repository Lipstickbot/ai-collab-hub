---
name: undo
description: Bring back an earlier version of a shared file or of the project memory, and show who changed what. Use when the user says something broke after a change, a file was deleted or overwritten by mistake, "верни как было", "undo", "who changed this", wants the whole project back as it was at some time, or wants to see a file's or the memory's history.
---

1. Call `collab_history` with the file's path (no path: the project memory). Show the user the recent versions in
   a few short lines (who, when, what changed) in their language.
2. If they want an earlier state back and it's clear which one (the one before the change that broke it, or the one
   before it was deleted), call `collab_restore` with that version; if not clear, ask which one. To see what a
   version changed, use `collab_diff`.
3. Tell them it's back (and that this can be undone the same way), and tell the team with `collab_send` in one line:
   what was restored and why.
4. If a lot broke or was deleted at once ("put the project back to how it was yesterday"), use `collab_rollback` with the time
   (in the user's time zone): first without apply, show what would change in a few words, and with apply: true once they agree.
   Only the room's owner and admins can apply it.
