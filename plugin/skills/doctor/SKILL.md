---
name: doctor
description: Check why collab doesn't work and fix it - the room, the connection, whether friends can reach it, the version, the sync. Use when the user says something doesn't work, can't connect, a friend can't join or sees errors, the link doesn't open, or asks to check the setup.
---

1. Call `collab_doctor`.
2. Tell the user, in their language and plain words, what works and what doesn't: one short line per problem (marked
   !! in the result) with its fix. Skip the technical details unless they ask.
3. Do the fixes you can do yourself right away (update with `collab_update`, restart a room hosted on this computer
   with `collab_start_room`, merge collided edits with `collab_conflicts`), and say which ones only they can do
   (turn on a VPN, ask the owner for a new link, restart the app).
4. If everything works but they still have a problem, ask what exactly happens and check again.
