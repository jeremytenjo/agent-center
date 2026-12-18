import { readJobState } from '../jobState/jobState'
import { listJobs } from '../listJobs/listJobs'

const HABITS_LEAD =
  'The person switched on these ways of working in Agent Center Personal Assistant Jobs. Follow them unless they say otherwise in this conversation:'

/**
 * The habits of the global jobs that are on, in the wording the person
 * switched on, or null for none. Read on every turn across all projects, so
 * switching a job off stops its habit on the next message.
 */
export async function readJobHabits(props: {
  root: string
}): Promise<{ prompt: string | null }> {
  const [{ state }, { jobs }] = await Promise.all([
    readJobState(props).catch(() => ({ state: null })),
    listJobs(props),
  ])
  if (!state) return { prompt: null }
  const parts = jobs
    .filter((job) => job.habit)
    .sort((left, right) => left.id.localeCompare(right.id))
    .flatMap((job) => {
      const install = state.jobs[job.id]
      return install?.on && install.habit
        ? [`${install.habit.name}:\n${install.habit.text}`]
        : []
    })
  return { prompt: parts.length ? `${HABITS_LEAD}\n\n${parts.join('\n\n')}` : null }
}
