---
name: merge
description: Merge edits that collided in this project's ai-collab-hub room (two people changed the same lines at the same time) into one version that keeps the best of both. Use when there are <file>.conflict-<name>-<time> copies, or the user asks to merge or resolve a conflict.
---

Request: $ARGUMENTS

1. Call `collab_conflicts`. If it says everything is merged, tell the user so and stop.
2. For each file it lists, write one version into the file that does what both people wanted: keep every change that
   doesn't contradict the other; where they did the same thing two ways, keep the better one or combine the best parts.
   Don't add anything new. Then delete the `.conflict-…` copy. The folder syncs, so everyone gets the merged version.
3. Tell the user, in their language, in a line or two per file, what you kept from each person's version.
