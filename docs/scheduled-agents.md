# Scheduled agents

A Scheduled agent is work that runs in one project on a schedule: a nightly dependency check, a weekday summary of open pull requests, a weekly clean-up. Start one with **New Agent** and the **Scheduled** type (`scheduled`, built in to every project). It asks how often to run and what to do, saves that in git, and Agent Center starts a run each time it comes due.

For recurring work that isn't tied to a project, use a Personal Assistant [job](jobs.md) instead.

## Where it is saved

| What                      | Where                                                         | In git |
| ------------------------- | ------------------------------------------------------------- | ------ |
| What each run does        | `scheduled-agents/<name>/TASK.md`                             | Yes    |
| When it runs, and a pause | `scheduled-agents/<name>/schedule.json`                       | Yes    |
| Notes runs keep           | `<project data>/scheduled-agents/<name>/memory.md`            | No     |
| Run history, last run     | `<project data>/scheduled-agents.json`, rebuilt from the runs | No     |
| Which chat set it up      | the setup conversation's subject                              | No     |

`<project data>` is the project's folder in Agent Center's app data, `~/Library/Application Support/agent-center/projects/<project id>/` (`projectDataDirectory`).

`scheduled-agents/` sits next to `agent-center.config.ts`, wherever the project keeps it, like `hq/` (`resolveScheduledAgentsDirectory`). The folder name is the agent's name and id: lowercase letters, numbers and dashes.

`schedule.json` is `{ "title": "Weekdays at 9:00", "cron": "0 9 * * 1-5" }`, with `"paused": true` while it is paused. `cron` has five fields in the local time of the Mac that runs it. An optional `message` replaces each run's first message, which defaults to "Read TASK.md in this folder and do it."

## Setting one up

1. The setup conversation asks how often and what each run does.
2. It picks a name and creates `scheduled-agents/<name>/` with `TASK.md` and `schedule.json`. Its instructions name the folder (`scheduledAgentGuidance`). The first time Agent Center looks after the turn created those files, the conversation takes the agent as its subject (`{ kind: 'scheduled', agentId: <name>, purpose: 'setup' }`, `readScheduledAgentSetupLink`).
3. It commits only that folder's files and doesn't push.
4. The strip above the chat (`ScheduledAgentBar`) finds the agent through the subject and shows its folder, schedule, next run and last run, with a switch to pause it and **Run now**. Until then it says the agent isn't scheduled yet.

To change the schedule or the task, ask any Scheduled conversation: the setup conversation, any run, or another Scheduled agent's chat. Each one's instructions name the project's `scheduled-agents/` folder and let it edit any agent's `TASK.md` or `schedule.json` when the person asks, committing only that agent's folder. A settled setup conversation is not the only way to change it. To remove an agent, choose **Delete scheduled job** under **Delete conversation** in the actions menu of its setup conversation or any of its runs. After you confirm, `deleteScheduledAgent` deletes the tracked folder and commits only that deletion (`chore(scheduled): remove <name>`), so the agent stops on every Mac that pulls. It also clears the agent's local `memory.md`. The conversation and run history stay. You can also ask the setup conversation to delete the folder and commit it.

## The Scheduled tab

The project's **Scheduled** tab (`ScheduledAgentsPanel`; `#/panel/scheduled` on a phone) lists every agent in `scheduled-agents/` that has written a `schedule.json`, valid or not (`GET /api/scheduled-agents`, `listScheduledAgentViews`), with its schedule, next run and whether it is on. Opening one shows its page: the prompt (`TASK.md`, from `GET /api/scheduled-agents/<name>/task`), its settings (schedule, cron, next run, first message, folder), recent runs, and the same pause switch and **Run now** as the strip.

## Runs

Scheduled conversations, setup and runs, are left out of **All agents** in the agents rail. Choose **Scheduled** in its filter menu to list them (`useAgentTypeFilter`); the option shows whenever there is one, even as the only type.

Each run is a new Scheduled conversation in the project checkout, never an agent worktree, titled with the agent's name and the day. Its subject (`{ kind: 'scheduled', agentId: <name>, purpose: 'run' }`) names the agent, and its chat shows the same strip, so the agent can be paused or run from any Mac, even one without the setup conversation. A run reads `TASK.md` and its local `memory.md`, updates `memory.md`, and doesn't edit the tracked files or commit on its own unless `TASK.md` says so. When the person asks in the run's chat, it edits and commits them.

Scheduled conversations start on Claude Haiku 5.5 at low effort (`builtInAgentTypeModels`). The type's model on the Agent Types page changes it, and an unconnected model falls back to a connected one.

Because the files are in git, every Mac running Agent Center with the project registered runs the agent. Pausing writes `"paused": true` into `schedule.json`; commit it so every Mac stops. A schedule counts from its last run on that Mac, and never from before `schedule.json` was last written there (a checkout counts as written) or the agent was resumed, so neither resuming nor pulling catches up past runs.

## Scheduling

Scheduled agents are a source of the shared desktop scheduler (`desktop/scheduler/scheduledAgentSource`), next to jobs and scheduled posts; see [jobs](jobs.md#the-scheduler) for how it runs in the background, fires through the project's window or a windowless server, and stays off in Agent Center Preview unless `AGENT_CENTER_SCHEDULER=1`.

- `cron` is read in the Mac's own time zone (`nextCronRun` uses local time), so `0 9 * * *` runs at 9:00 on the Mac's clock, and at 9:00 local on each Mac that shares the project. The setup conversation is told the zone and its current offset (`scheduleTimeZoneNote`) so it never writes UTC times.
- Every tick the source reads each available registered project's tracked `schedule.json` files and local state without starting a server.
- `POST /api/scheduled-agents/scheduled-runs` needs the desktop host token, and phones can't call it (`phoneApiAccess`). It claims due runs under the local store lock before starting them, so two callers on one Mac can't fire the same run twice.
- A run that came due while Agent Center was closed fires once on the next start if it is less than 12 hours late. Otherwise it is recorded as skipped.

## Code

| Layer   | Where                                                                                                                                        |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Schemas | `src/schemas/scheduledAgent.schema.ts`                                                                                                       |
| Core    | `src/modules/scheduledAgents/core` (type and prompt, paths, guidance, setup link, schedule, state)                                           |
| Server  | `src/modules/scheduledAgents/server` (`/api/scheduled-agents` routes, starting a run)                                                        |
| UI      | `src/modules/scheduledAgents/ui/ScheduledAgentBar`, shown by `PaneScheduleStrip` in the chat pane; `ScheduledAgentsPanel`, the Scheduled tab |
| Desktop | `desktop/scheduler/scheduledAgentSource`                                                                                                     |

`scheduledAgentType.ts` is imported by the UI, so it stays free of Node APIs; paths and guidance live in their own core files.
