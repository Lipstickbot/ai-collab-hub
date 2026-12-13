---
name: invite
description: Create a personal invite link to this project's ai-collab-hub room for a friend, or remove someone's access. Use when the user wants to invite, add or remove a person from the shared project.
argument-hint: "<their name>"
---

Request: $ARGUMENTS

- To invite: call `collab_invite` with the person's name (ask for it if missing). Give the user the link and the join
  instructions from the result, and remind them to send it only to that person: they always appear under this name.
- To remove someone: call `collab_revoke` with their name.
- `collab_team` shows who is in the room, their roles and the team link (one link for everyone, each person gets
  their own access); `/collab:team` manages admins.
If the folder isn't in a room yet, offer `/collab:start`. If only the owner or an admin can invite, the user needs to
ask one of them (the owner can make them an admin).
