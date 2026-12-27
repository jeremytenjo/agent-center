import { peekScheduledAgents } from '../../../src/modules/scheduledAgents/core/scheduledAgentActions/scheduledAgentActions'
import { postScheduledRuns, type ScheduleSource } from '../scheduler'

/** Scheduled agents in every registered project: each run is a new Scheduled conversation there. */
export function scheduledAgentSource(props: {
  projects: () => { path: string; available: boolean }[]
  peek?: typeof peekScheduledAgents
}): ScheduleSource {
  const peek = props.peek ?? peekScheduledAgents
  return {
    id: 'scheduled-agents',
    async peek({ now }) {
      const directories = props
        .projects()
        .filter((project) => project.available)
        .map((project) => project.path)
      const current = await peek({ directories, now })
      return {
        due: current.due,
        active: current.active,
        ...(current.next
          ? { next: { at: current.next.at, label: 'Scheduled agent' } }
          : {}),
      }
    },
    async fire({ directory, server, fetch, reportError }) {
      const body = (await postScheduledRuns({
        fetch,
        server,
        path: '/api/scheduled-agents/scheduled-runs',
        directory,
      })) as { runs?: { agentId?: string; error?: string }[] } | null
      body?.runs
        ?.filter((run) => Boolean(run.error))
        .forEach((run) =>
          reportError(
            new Error(
              `Scheduled agent ${run.agentId ?? 'run'} in ${directory}: ${run.error}`,
            ),
          ),
        )
    },
  }
}
