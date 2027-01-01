import { join } from 'node:path'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { resolveActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { readProjects } from '../../../../../core/repositories/readProjects/readProjects'
import { resolveUserDataDirectory } from '../../../../../core/storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { defaultPublishingRegistry } from '../defaultPublishingRegistry/defaultPublishingRegistry'
import { publishingQueue } from '../publishingQueue/publishingQueue'
import { syncEditorialStatus } from '../syncEditorialStatus/syncEditorialStatus'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

const MAX_JOBS_PER_TICK = 32
const WORKER_CONCURRENCY = 4

export async function runPublishingWorker(props: { project?: ActivityProject } = {}) {
  if (readBoundFeature().featureId) return { processed: 0, unavailable: 0 }
  const { userDataDirectory } = resolveUserDataDirectory({})
  const roots = props.project
    ? []
    : readProjects({
        file: join(userDataDirectory, 'projects.json'),
        legacyFile: join(userDataDirectory, 'project.json'),
        forAuthorization: true,
      }).projects.filter((item) => item.available)
  const projects = props.project
    ? [props.project]
    : (
        await Promise.all(
          roots.map(
            async (item) =>
              (await resolveActivityProject({ root: item.path }).catch(() => undefined))
                ?.project,
          ),
        )
      ).filter((project) => project !== undefined)
  const reports = await Promise.all(
    projects.map(async (project) => {
      const queue = publishingQueue({ project, adapters: defaultPublishingRegistry })
      let processed = 0
      const touched = new Set<string>()
      // Claim and process due API jobs concurrently across lanes; SQLite
      // claiming is atomic so lanes never double-claim the same job.
      const runLane = async (): Promise<void> => {
        while (processed < MAX_JOBS_PER_TICK) {
          const result = await queue.process()
          if (!result.processed) break
          if ('job' in result && result.job) touched.add(result.job.contentId)
          processed += 1
        }
      }
      await Promise.all(Array.from({ length: WORKER_CONCURRENCY }, () => runLane()))
      // A sent or recorded job can change the post's publishing status.
      await Promise.all(
        [...touched].map((contentId) =>
          syncEditorialStatus({ project, contentId }).catch(() => undefined),
        ),
      )
      return processed
    }),
  )
  return {
    processed: reports.reduce((sum, value) => sum + value, 0),
    unavailable: props.project ? 0 : roots.length - projects.length,
  }
}
