import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { withLocalStoreLock } from '../../../../core/agents/notifications/notifications'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  jobStateFileSchema,
  type JobRunRecord,
  type JobStateFile,
} from '../../../../schemas/job.schema'
import { jobStateFile } from '../jobPaths/jobPaths'

/** Runs older than this drop off the history. */
const MAX_RUNS = 1_000

export const emptyJobState = (): JobStateFile => ({
  schemaVersion: 1,
  jobs: {},
  schedules: {},
  runs: [],
})

/** The global job state; a missing file is an empty state. */
export async function readJobState(props: {
  root: string
}): Promise<{ state: JobStateFile }> {
  const { file } = jobStateFile(props)
  const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (text === null) return { state: emptyJobState() }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `${file} is not valid JSON. Fix or delete it to reset jobs.`,
    })
  }
  const parsed = jobStateFileSchema.safeParse(value)
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `${file} is not a valid job state file. Fix or delete it to reset jobs.`,
    })
  return { state: parsed.data }
}

/**
 * Changes the job state under the local store lock and writes it atomically,
 * so a window and a windowless server can't both fire one schedule.
 */
export async function mutateJobState<T>(props: {
  root: string
  mutate: (state: JobStateFile) => T
}): Promise<{ state: JobStateFile; result: T }> {
  return withLocalStoreLock({
    root: props.root,
    name: 'jobs',
    run: async () => {
      const { state } = await readJobState({ root: props.root })
      const result = props.mutate(state)
      state.runs = state.runs.slice(-MAX_RUNS)
      const valid = jobStateFileSchema.parse(state)
      const { file } = jobStateFile({ root: props.root })
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      const temporary = `${file}.${randomUUID()}.tmp`
      await writeFile(temporary, `${JSON.stringify(valid, null, 2)}\n`, { mode: 0o600 })
      await rename(temporary, file)
      return { state: valid, result }
    },
  })
}

export function recordJobRun(props: { state: JobStateFile; run: JobRunRecord }): void {
  props.state.runs.push(props.run)
}

/** The key a schedule's timing is kept under. */
export function scheduleKey(props: { jobId: string; scheduleId: string }): {
  key: string
} {
  return { key: `${props.jobId}:${props.scheduleId}` }
}
