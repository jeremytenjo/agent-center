import type { Job, JobSchedule } from '../../../../schemas/job.schema'
import { DEFAULT_RUN_MESSAGE } from '../jobSchedules/jobSchedules'

const jobSource = (props: { job: Job }): string =>
  props.job.file
    ? `Its file is ${props.job.file}; read it all first.`
    : 'It is built into Agent Center; its full text is below.'

/** The first message of the conversation that sets a job up. */
export function jobSetupBrief(props: { job: Job; workFolder: string }): {
  message: string
} {
  const { job } = props
  return {
    message: [
      `Set up the job "${job.name}" for me. ${jobSource({ job })} Then follow its "Setting it up" section.`,
      `Work in its folder, ${props.workFolder}: it holds the job's TASK.md, memory.md and schedules.json.`,
      'Write TASK.md there from the "Each run" section, adapted to my answers. Then write schedules.json so Agent Center runs it, and make one schedule unless the job says otherwise.',
      'Ask what you need in one short round, and keep anything personal out of the job file itself. Finish by telling me what you set up and when it first runs.',
      job.file ? '' : `---\n\n${job.markdown}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  }
}

/** The first message of one scheduled run. */
export function jobRunMessage(props: {
  job: Job
  schedule?: JobSchedule
  workFolder: string
}): { message: string } {
  const ask = props.schedule?.message ?? DEFAULT_RUN_MESSAGE
  return {
    message: `${props.job.icon} ${props.job.name}: a run of this job. The folder is ${props.workFolder}.\n\n${ask}`,
  }
}

/** A run's conversation title, such as "Daily standup · Tue 17 Dec". */
export function jobRunTitle(props: { job: Job; at: Date }): { title: string } {
  const day = props.at.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
  return { title: `${props.job.name} · ${day}` }
}
