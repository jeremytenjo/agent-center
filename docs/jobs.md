# Jobs

A job is recurring work or a way of working the Personal Assistant keeps up for you, such as an email brief each morning, a standup draft, a nightly retro or a habit. It is written as a `JOB.md`. Jobs are global: they belong to the Personal Assistant, not to a project, and the Personal Assistant page (opened from the Homepage) lists them in its Jobs panel (`src/modules/jobs/ui/JobsPanel`).

Jobs replaced the per-project recipes. Conversations from that time stay readable: the `recipe-agent` type is migrated to `personal-assistant` on read, and a `recipe` conversation subject is treated as a job subject.

## Where jobs come from

| Source   | Where                                                  | Notes                                                                                    |
| -------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Built-in | `src/modules/jobs/core/builtinJobs`                    | Morning email brief, Daily standup, Nightly retro, Weekly step back, Show a few options. |
| Custom   | `.agent-center/jobs/<id>/JOB.md` under the global root | Local, like custom agent types. A custom job with a built-in's id replaces it.           |

The global root is the Agent Center settings root (`AGENT_CENTER_GLOBAL_SETTINGS_ROOT`). **New job** starts a Personal Assistant conversation that writes one with you. The job then appears in the panel, not yet added.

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

## Setting it up (for the setup conversation)

## Each run (copied into TASK.md)

## Habit (optional; under 800 bytes, given to every conversation while on)
```

The front matter is flat `key: value` lines, not YAML, so a description may contain `: ` and a colour doesn't need quotes. A job needs **Setting it up**, **Habit**, or both. If it has only a Habit, it is habit-only: adding it switches it on without a setup conversation. `parseJob` reads the file; nothing in it is executed.

## Adding and running

1. **Add** on a scheduled job creates its work folder, `.agent-center/job-work/<id>/` under the global root, and starts a Personal Assistant conversation titled "Set up <name>" (`subject: { kind: 'job', jobId, purpose: 'setup' }`). It runs in the global workspace, never in an agent worktree.
2. The assistant asks its questions, writes `TASK.md` from **Each run**, may keep notes for later runs in `memory.md`, and declares the schedule in `schedules.json`:

   ```json
   {
     "schedules": [
       { "id": "morning", "title": "Weekdays at 9:00", "cron": "0 9 * * 1-5" }
     ]
   }
   ```

   `cron` has five fields in the Mac's local time. The optional `message` replaces the first message of each run, which defaults to "Read TASK.md in this folder and do it."

3. The card shows **Setting up** until `schedules.json` is valid, then **On**.
4. Each due run starts a Personal Assistant conversation (`purpose: 'run'`) titled with the job name and the day. **Run now** does the same immediately.

The switch pauses and resumes the job. A schedule counts from its last run and never from before the job was switched on, so switching it back on never catches up runs missed while it was off. **Remove** stops the schedules and the habit, and keeps the work folder and run history.

## Habits

When a job with a habit is on, its text is added to the instructions of every conversation in every project (`conversationInstructions`, through `readJobHabits`). It is read on every turn, so switching the job off takes effect on the next message. Agents get the wording the person switched on. If the file changes later, the job page says so. Add and On refuse a request whose habit text doesn't match the file, so nobody switches on words they didn't see.

## The scheduler

The scheduler is part of Agent Center itself (`desktop/scheduler`), not a separate service. Jobs are one of its sources (`jobSource`); the others are scheduled Content Studio posts and agent publishing plans (`publishingSource`) and project [Scheduled agents](scheduled-agents.md) (`scheduledAgentSource`). It runs in the desktop host, so it keeps firing while every window is closed and Agent Center sits in the menu bar. On macOS, ⌘Q closes the windows instead of quitting. While a schedule is running, the menu bar menu shows **Agent Center, running in the background** and the next run.

- Every 30 seconds each source peeks at its schedules without starting a server. For jobs that means reading the global `jobs.json` and each job's `schedules.json`. When something is due, the scheduler calls the server for that directory: the open window's server, or a windowless one (`desktop/headlessServers`) that stops once it is idle and no agent is running there.
- `POST /api/jobs/scheduled-runs` needs the desktop host token. It claims due runs under the local store lock (`mutateJobState`) before starting them, so two callers can't fire the same run twice. Phones can't call it (`phoneApiAccess`).
- A run that came due while Agent Center was closed fires once on the next start if it is less than 12 hours late. Otherwise it is recorded as skipped.
- Only **Agent Center** fires schedules. Agent Center Preview shows them, and **Run now** works there. Set `AGENT_CENTER_SCHEDULER=1` (the older `AGENT_CENTER_RECIPE_SCHEDULER` still works) to turn the scheduler on in Preview for testing, or `=0` to turn it off in any build.
- Turn on **Open at login** (Project Wheel settings) so schedules survive a restart.

## State

`.agent-center/jobs.json` under the global root is local and never committed. It holds the added jobs (on or off, `onSince`, the approved habit, the setup conversation), each schedule's last run, and the run history (the newest 1,000 runs). It is written atomically under the local store lock, only through `mutateJobState`. Jobs don't use SQLite, so they add no migrations.
