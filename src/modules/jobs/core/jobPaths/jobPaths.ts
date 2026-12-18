import { join } from 'node:path'

/** Custom jobs: `.agent-center/jobs/<id>/JOB.md` under Personal Assistant's global root. */
export function jobsDirectory(props: { root: string }): { directory: string } {
  return { directory: join(props.root, '.agent-center', 'jobs') }
}

/** A job's own folder for its TASK.md, memory.md and schedules.json. */
export function jobWorkFolder(props: { root: string; id: string }): {
  folder: string
} {
  return { folder: join(props.root, '.agent-center', 'job-work', props.id) }
}

/** What Agent Center keeps about added jobs, their schedules and runs. */
export function jobStateFile(props: { root: string }): { file: string } {
  return { file: join(props.root, '.agent-center', 'jobs.json') }
}
