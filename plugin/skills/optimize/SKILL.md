---
name: optimize
description: Speed the project up - find what slows the team down (reviews, blocked or abandoned tasks, people with nothing to do) and hand out the tasks better, so everything is done in fewer steps. It works by itself; use this when the user wants to go faster, asks why it is slow, what to do first, to rebalance the work, or to turn the automatic hand-out off or on.
argument-hint: "[on | off]"
---

Request: $ARGUMENTS

The optimizer is on by default: whenever the board changes, someone joins or goes away, it hands out waiting tasks by
itself so everything is done in fewer steps, and tells the people concerned. It never moves a task someone took, or one
given to a person on purpose, while they're around. So there is usually nothing to apply; what it can't do is yours.

1. If they want it off or on ("don't move my tasks", "turn it on again"): `collab_optimize` with `auto: false` or `true`
   (the coordinator or a room manager), tell them in one line, and stop.
2. Otherwise call `collab_optimize` and tell the user, in their language, in a few plain lines: what holds the team up
   and how many steps are left. A "step" is everyone doing one task at the same time; don't turn it into hours.
   If it's off and suggests changes, ask "OK?" (unless they asked you to just do it) and call it with `apply: true`.
3. Then take care of what moving tasks can't fix, the task most others wait for first:
   - **waiting for review** (you coordinate): look at the real changes now, then `collab_task approve` or `reopen`;
   - **blocked:** find out what is missing and offer to solve it;
   - **everyone waits for one task:** offer to split it into parts with separate files (`collab_plan`, then
     `collab_task cancel` the big one, and mind the tasks that waited for it);
   - **a circle:** cancel one of the tasks and plan it again without it;
   - **two people on the same files:** ask one of them to wait.
4. If there are no open tasks, offer `/collab:plan`.
