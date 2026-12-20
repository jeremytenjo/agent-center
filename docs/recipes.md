# Recipes

A recipe is a technique worth keeping, such as a standup draft each morning, a nightly retro or a way of working. It is written as a `RECIPE.md` so an agent can set it up for any project. Each project has a **Recipes** tab that lists them.

## Where recipes come from

| Source   | Where                                     | Notes                                                                                              |
| -------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Built-in | `src/modules/recipes/core/builtinRecipes` | Every project gets these: Daily standup, Nightly retro, Weekly step back, Show a few options.      |
| Project  | `.agent-center/recipes/<id>/RECIPE.md`    | Local, like custom agent types. A project recipe with a built-in's id replaces it in that project. |

**New recipe** starts a Recipe Agent conversation that writes one with you. The recipe then appears in the tab, not yet added.

## The file

```markdown
---
name: Daily standup
icon: 🗣️
description: One line for the card.
by: Agent Center
when: Weekdays at 9:00
color: #c9783f
---

## About

## What it sets up (bullets: "- Schedule: Weekdays at 9:00")

## Example (more: "## Example 2"; optional "Title:" first, "Card:" and "Options: A | B" last)

## Setting it up (for the setup agent)

## Each run (copied into TASK.md)

## Habit (optional; under 800 bytes, given to every conversation while on)
```

The front matter is flat `key: value` lines, not YAML, so a description may contain `: ` and a colour doesn't need quotes. A recipe needs **Setting it up**, **Habit**, or both. If it has only a Habit, it is habit-only: adding it switches it on without a setup conversation.

## Adding and running

1. **Add** on a scheduled recipe creates its work folder, `.agent-center/recipe-work/<id>/`, and starts a **Recipe Agent** conversation (`subject: { kind: 'recipe', purpose: 'setup' }`). The conversation runs at the project root, never in an agent worktree.
2. The agent asks its questions, writes `TASK.md` from **Each run**, and declares the schedule in `schedules.json`:

   ```json
   {
     "schedules": [
       { "id": "morning", "title": "Weekdays at 9:00", "cron": "0 9 * * 1-5" }
     ]
   }
   ```

   `cron` has five fields in the Mac's local time. The optional `message` replaces the first message of each run, which defaults to "Read TASK.md in this folder and do it."

3. The card shows **Setting up** until `schedules.json` is valid, then **On**.
4. Each due run starts a Recipe Agent conversation (`purpose: 'run'`) titled with the recipe name and the day. **Run now** does the same immediately.

The switch pauses and resumes the recipe. Switching it back on never catches up runs that were missed while it was off. **Remove** stops the schedules and the habit, and keeps the work folder and run history.

## Habits

When a habit recipe is on, its text is added to the instructions of every conversation in the project (`conversationInstructions`, next to the writing style). It is read on every turn, so switching the recipe off takes effect on the next message. Agents get the wording the person switched on. If the file changes later, the recipe page says so. Add and On refuse a request whose habit text doesn't match the file, so nobody switches on words they didn't see.

## The scheduler

The scheduler is part of Agent Center itself (`desktop/scheduler`, shared with scheduled Content Studio posts). It is not a separate service. It runs in the desktop host, so it keeps firing while every window is closed and Agent Center sits in the menu bar. On macOS, ⌘Q closes the windows instead of quitting. While any recipe has a running schedule, the menu bar menu shows **Agent Center, running in the background** and the next run.

- Every 30 seconds it reads each registered project's `recipes.json` and `schedules.json`. When something is due, it calls the project's server: the open window's server, or a windowless one (`desktop/headlessServers`) that stops once it is idle and no agent is running there.
- `POST /api/recipes/scheduled-runs` needs the desktop host token. It claims due runs under the project's local store lock before starting them, so two callers can't fire the same run twice.
- A run that came due while Agent Center was closed fires once on the next start if it is less than 12 hours late. Otherwise it is recorded as skipped.
- Only **Agent Center** fires schedules. Agent Center Preview shows them, and **Run now** works there. Set `AGENT_CENTER_SCHEDULER=1` (the older `AGENT_CENTER_RECIPE_SCHEDULER` still works) to turn the scheduler on in Preview for testing, or `=0` to turn it off in any build.
- Turn on **Open at login** (Project Wheel settings) so schedules survive a restart.

## State

`.agent-center/recipes.json` is local and never committed. It holds the added recipes (on or off, `onSince`, the approved habit, the setup conversation), each schedule's last run, and the run history (the newest 1,000 runs). It is written atomically under the local store lock. Recipes don't use SQLite, so they add no migrations.
