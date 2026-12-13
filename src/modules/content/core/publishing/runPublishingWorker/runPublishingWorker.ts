import { join } from 'node:path'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { resolveActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { readProjects } from '../../../../../core/repositories/readProjects/readProjects'
import { resolveUserDataDirectory } from '../../../../../core/storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { defaultPublishingRegistry } from '../defaultPublishingRegistry/defaultPublishingRegistry'
import { publishingQueue } from '../publishingQueue/publishingQueue'
import { syncEditorialStatus } from '../syncEditorialStatus/syncEditorialStatus'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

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
      while (processed < 8) {
        const result = await queue.process()
        if (!result.processed) break
        if ('job' in result && result.job) touched.add(result.job.contentId)
        processed += 1
      }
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

export function schedulePublishingWorker(props: { root: string }) {
  let busy = false
  if (
    !process.env.AGENT_CENTER_DESKTOP ||
    process.env.AGENT_CENTER_PROVIDER_SCOPE === 'global'
  )
    return { stop: () => undefined }
  const timer = setInterval(() => {
    if (busy) return
    busy = true
    void resolveActivityProject({ root: props.root })
      .then(({ project }) => runPublishingWorker({ project }))
      .catch(() => undefined)
      .finally(() => {
        busy = false
      })
  }, 8_000)
  timer.unref()
  return { stop: () => clearInterval(timer) }
}
