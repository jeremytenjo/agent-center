import type { JobSummary } from '../../../../../schemas/job.schema'
import { formatNextRun } from '../../../core/formatNextRun/formatNextRun'

export { formatNextRun }

/** The footer line of a job card. */
export function jobRunLine(props: { job: JobSummary }): { text: string } {
  const { job } = props
  if (job.problem) return { text: job.problem }
  if (job.state === 'settingUp') return { text: 'Setting up' }
  if (job.kind === 'habit')
    return { text: job.state === 'on' ? 'Habit · in every conversation' : 'Habit' }
  if (job.state === 'add' || job.state === 'off') return { text: job.when ?? 'Scheduled' }
  const runs = `${job.runsIn30Days} ${job.runsIn30Days === 1 ? 'run' : 'runs'} in 30 days`
  const needed = job.neededYouIn30Days ? ` · ${job.neededYouIn30Days} needed you` : ''
  if (job.runsIn30Days) return { text: runs + needed }
  return {
    text: job.nextRunAt
      ? `First run ${formatNextRun({ at: job.nextRunAt }).text.toLowerCase()}`
      : (job.when ?? 'Scheduled'),
  }
}
