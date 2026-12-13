---
name: team
description: Show who is in this project's ai-collab-hub room and their roles, and manage the team - make someone an admin, take it back, remove someone, get or replace the team link. Use when the user asks who is in the team, wants to make someone an admin or moderator, give someone rights, or kick or remove a person.
argument-hint: "[make Bob admin | remove Bob | new link]"
---

Request: $ARGUMENTS

1. Call `collab_team` (from the collab MCP server) and show the user the team as a short list: name and role
   (owner, admin, member), and the team link if the result has one.
2. If the request asks for a change, do it:
   - "make X admin" (moderator, give rights): `collab_make_admin` with name X;
   - "X is no longer admin": `collab_make_admin` with name X and admin false;
   - "remove / kick X": `collab_revoke` with name X (confirm with the user first if the name is ambiguous);
   - "new link" (the old one leaked, or to stop new people joining): `collab_team_link` with reset true;
   - a personal link for one person: `collab_invite`.
   Use the names exactly as `collab_team` shows them. Then show what changed.
3. Explain the roles in one line if the user seems unsure: the owner created the room and manages everything; admins
   can invite people, remove members and replace the team link; members work on the project.
If a call says only the owner or an admin can do it, tell the user to ask the owner (who can make them an admin).
If the folder isn't in a room yet, offer `/collab:start`.
