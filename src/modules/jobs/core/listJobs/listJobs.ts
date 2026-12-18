import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

import { jobIdSchema, type Job } from '../../../../schemas/job.schema'
import { builtinJobFiles } from '../builtinJobs/builtinJobs'
import { jobsDirectory } from '../jobPaths/jobPaths'
import { parseJob } from '../parseJob/parseJob'

export type JobReadError = { file: string; message: string }

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Custom jobs in `.agent-center/jobs/<id>/JOB.md`. A missing folder means none. */
async function readCustomJobs(props: {
  root: string
}): Promise<{ jobs: Job[]; errors: JobReadError[] }> {
  const { directory } = jobsDirectory(props)
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  const results = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        const path = join(directory, entry.name, 'JOB.md')
        const file = relative(props.root, path)
        if (!jobIdSchema.safeParse(entry.name).success)
          return {
            error: {
              file,
              message: 'Name the folder in lowercase letters, digits and dashes.',
            },
          }
        const markdown = await readFile(path, 'utf8').catch(() => null)
        if (markdown === null) return {}
        try {
          return {
            job: parseJob({ id: entry.name, markdown, source: 'custom', file }).job,
          }
        } catch (error) {
          return { error: { file, message: message(error) } }
        }
      }),
  )
  return {
    jobs: results.flatMap((result) => (result.job ? [result.job] : [])),
    errors: results.flatMap((result) => (result.error ? [result.error] : [])),
  }
}

/**
 * The jobs Personal Assistant sees: the built-ins, then custom ones. A custom
 * job with a built-in's id replaces it.
 */
export async function listJobs(props: {
  root: string
}): Promise<{ jobs: Job[]; errors: JobReadError[] }> {
  const builtIns = builtinJobFiles.map(
    (file) => parseJob({ id: file.id, markdown: file.markdown, source: 'built-in' }).job,
  )
  const own = await readCustomJobs(props)
  const ownById = new Map(own.jobs.map((job) => [job.id, job]))
  const builtInIds = new Set(builtIns.map((job) => job.id))
  const jobs = [
    ...builtIns.map((job) => {
      const override = ownById.get(job.id)
      return override ? { ...override, overridesBuiltIn: true } : job
    }),
    ...own.jobs.filter((job) => !builtInIds.has(job.id)),
  ]
  return { jobs, errors: own.errors }
}

/** One job by id, or null when no such job exists. */
export async function findJob(props: {
  root: string
  id: string
}): Promise<{ job: Job | null }> {
  const { jobs } = await listJobs({ root: props.root })
  return { job: jobs.find((job) => job.id === props.id) ?? null }
}
