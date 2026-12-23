import { peekJobSchedules } from '../../../src/modules/jobs/core/jobActions/jobActions'
import { postScheduledRuns, type ScheduleSource } from '../scheduler'

type Peek = Awaited<ReturnType<typeof peekJobSchedules>>

/** Personal Assistant jobs: every schedule lives under the global root. */
export function jobSource(props: {
  globalRoot: () => string
  peek?: (props: { root: string; now: Date }) => Promise<Peek>
}): ScheduleSource {
  const peek = props.peek ?? peekJobSchedules
  return {
    id: 'jobs',
    async peek({ now }) {
      const root = props.globalRoot()
      const current = await peek({ root, now })
      return {
        due: current.due ? [root] : [],
        active: current.active,
        ...(current.next
          ? { next: { at: current.next.at, label: current.next.jobName } }
          : {}),
      }
    },
    async fire({ directory, server, fetch, reportError }) {
      const body = (await postScheduledRuns({
        fetch,
        server,
        path: '/api/jobs/scheduled-runs',
        directory,
      })) as { runs?: { jobId?: string; error?: string }[] } | null
      body?.runs
        ?.filter((run) => Boolean(run.error))
        .forEach((run) =>
          reportError(
            new Error(`Job ${run.jobId ?? 'run'} in ${directory}: ${run.error}`),
          ),
        )
    },
  }
}
