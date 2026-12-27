# Scheduled agents

A Scheduled agent is work that runs in one project on a schedule: a nightly dependency check, a weekday summary of open pull requests, a weekly clean-up. Start one with **New Agent** and the **Scheduled** type (`scheduled`, built in to every project). It asks how often to run and what to do, then Agent Center starts a run each time it comes due.

For recurring work that isn't tied to a project, use a Personal Assistant [job](jobs.md) instead.

## How it works

1. The setup conversation asks two things: how often, and what each run does.
2. It writes its folder, `.agent-center/scheduled-agents/<conversation id>/` in the project:
   - `TASK.md`: what each run does, written for an agent with no memory of the chat.
   - `schedule.json`: `{ "title": "Weekdays at 9:00", "cron": "0 9 * * 1-5" }`. `cron` has five fields in the Mac's local time. An optional `message` replaces each run's first message, which defaults to "Read TASK.md in this folder and do it."
   - `memory.md` (optional): what the next run should know.
3. A strip above the setup conversation (`ScheduledAgentBar`) shows the schedule, the next run and the last one, with a switch to pause it, **Run now** and **Remove**. Until `schedule.json` is valid it says the agent isn't scheduled yet.
4. Each run is a new Scheduled conversation in the project checkout, never an agent worktree, titled with the setup conversation's title and the day. Its subject (`{ kind: 'scheduled', agentId, purpose: 'run' }`) names the setup conversation, and a line above it links back there.

The setup conversation's id names the agent. Routes refuse an id that isn't a built-in Scheduled setup conversation of the project (`readScheduledAgentConversation`).

To change what it does or when, ask the setup conversation; it edits the same files. A schedule counts from its last run, and never from before `schedule.json` was last written or the agent was resumed, so resuming never catches up runs missed while paused. **Remove** deletes `schedule.json` and the pause state and keeps `TASK.md`, `memory.md` and the run history.

## Scheduling

Scheduled agents are a source of the shared desktop scheduler (`desktop/scheduler/scheduledAgentSource`), next to jobs and scheduled posts; see [jobs](jobs.md#the-scheduler) for how it runs in the background, fires through the project's window or a windowless server, and stays off in Agent Center Preview unless `AGENT_CENTER_SCHEDULER=1`.

- Every tick the source reads each available registered project's `scheduled-agents.json` and `schedule.json` files without starting a server.
- `POST /api/scheduled-agents/scheduled-runs` needs the desktop host token, and phones can't call it (`phoneApiAccess`). It claims due runs under the local store lock before starting them, so two callers can't fire the same run twice.
- A run that came due while Agent Center was closed fires once on the next start if it is less than 12 hours late. Otherwise it is recorded as skipped.

## State and code

`.agent-center/scheduled-agents.json` in the project is local and never committed. It holds each agent's pause state and last run, and the run history (the newest 1,000 runs), written atomically through `mutateScheduledAgentState`. The agent owns `schedule.json` and `TASK.md`; Agent Center never writes them.

| Layer   | Where                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------- |
| Schemas | `src/schemas/scheduledAgent.schema.ts`                                                            |
| Core    | `src/modules/scheduledAgents/core` (type and prompt, schedule planning, state, actions)           |
| Server  | `src/modules/scheduledAgents/server` (`/api/scheduled-agents` routes, starting a run)             |
| UI      | `src/modules/scheduledAgents/ui/ScheduledAgentBar`, shown by `PaneScheduleStrip` in the chat pane |
| Desktop | `desktop/scheduler/scheduledAgentSource`                                                          |
