import { readdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'

import { featureIdSchema } from '../../../schemas/ids'
import { getAgentConversation } from '../../agents/agentConversations/agentConversations'
import { loadFeatureDefinition } from '../../loading/loadFeatureDefinition/loadFeatureDefinition'
import { resolveFeatureDirectory } from '../../repositories/featureRepository/resolveFeatureDirectory/resolveFeatureDirectory'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { readFeatureState } from '../../repositories/stateRepository/stateRepository'
import { flushActivityQueue, reportActivityFailure } from '../activityQueue/activityQueue'
import {
  projectConversationActivity,
  projectFeatureActivity,
  projectFeatureCreation,
  validateProjectedActivity,
} from '../activityProjection/activityProjection'
import {
  ingestActivity,
  readActivityCheckpoint,
} from '../activityStorage/activityStorage'
import { resolveActivityProject } from '../projectActivity/projectActivity'

async function sourceStamp(props: {
  root: string
  path: string
}): Promise<{ cursor?: string }> {
  const resolved = await realpath(props.path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (!resolved) return {}
  const path = relative(props.root, resolved)
  if (!path || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path))
    throw new Error('Activity source escapes the project')
  const info = await stat(resolved, { bigint: true })
  return { cursor: [path, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':') }
}

export async function reconcileActivity(props: { root: string }): Promise<{
  imported: number
  processed: number
  skipped: number
  failures: number
  coverage: 'retained-records-only'
}> {
  const { project } = await resolveActivityProject({ root: props.root })
  await flushActivityQueue({ root: props.root }).flushed
  const processor = 'agent-center-records-v1'
  const result = {
    imported: 0,
    processed: 0,
    skipped: 0,
    failures: 0,
    coverage: 'retained-records-only' as const,
  }
  const importSource = async (args: {
    path: string
    projectEvents: () => Promise<ReturnType<typeof validateProjectedActivity> | undefined>
  }): Promise<void> => {
    try {
      const { cursor } = await sourceStamp({
        root: project.repositoryRoot,
        path: args.path,
      })
      if (!cursor) return
      const sourceKey = relative(project.repositoryRoot, args.path)
      if (readActivityCheckpoint({ project, processor, sourceKey }).cursor === cursor) {
        result.skipped++
        return
      }
      const batch = await args.projectEvents()
      if (!batch) return
      const current = await sourceStamp({ root: project.repositoryRoot, path: args.path })
      result.imported += ingestActivity({
        project,
        origin: 'historical',
        events: batch.events,
        sessions: batch.sessions,
        checkpoint:
          cursor === current.cursor ? { processor, sourceKey, cursor } : undefined,
      }).inserted
      result.processed++
    } catch {
      result.failures++
    }
  }
  const entries = async (args: { directory: string }) =>
    readdir(args.directory, { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') result.failures++
        return []
      },
    )
  const boundFeature = process.env.AC_FEATURE_ID?.trim()
  if (!boundFeature) {
    const directory = join(project.repositoryRoot, '.agent-center', 'conversations')
    const conversations = await entries({ directory })
    for (const entry of conversations.filter(
      (item) => item.isFile() && item.name.endsWith('.json'),
    )) {
      await importSource({
        path: join(directory, entry.name),
        projectEvents: async () =>
          validateProjectedActivity(
            projectConversationActivity({
              conversation: await getAgentConversation({
                root: project.repositoryRoot,
                id: entry.name.slice(0, -5),
              }),
            }),
          ),
      })
    }
  }
  const features = await resolveFeaturesRoot({ root: project.repositoryRoot }).catch(
    () => {
      result.failures++
      return null
    },
  )
  if (features) {
    const candidates = await entries({ directory: features.featuresRoot })
    for (const candidate of candidates.filter(
      (item) => item.isDirectory() && featureIdSchema.safeParse(item.name).success,
    )) {
      if (boundFeature && candidate.name !== boundFeature) continue
      const feature = await resolveFeatureDirectory({
        featuresRoot: features.featuresRoot,
        featureId: candidate.name,
      }).catch(() => null)
      if (!feature) continue
      await importSource({
        path: feature.stateFile,
        projectEvents: async () => {
          const { state, exists } = await readFeatureState(feature)
          return exists
            ? validateProjectedActivity(projectFeatureActivity({ state }))
            : undefined
        },
      })
      const definitionEntries = await entries({ directory: feature.featureDirectory })
      const entry =
        definitionEntries.find((item) => item.name === 'feature.ts') ??
        definitionEntries.find((item) => item.name === 'index.ts')
      if (!entry) continue
      await importSource({
        path: join(feature.featureDirectory, entry.name),
        projectEvents: async () => {
          const loaded = await loadFeatureDefinition({
            featuresRoot: features.featuresRoot,
            featureId: candidate.name,
          })
          if (!loaded.feature) throw new Error('Could not read feature definition')
          return validateProjectedActivity(
            projectFeatureCreation({ feature: loaded.feature }),
          )
        },
      })
    }
  }
  return result
}

export function scheduleActivityReconciliation(props: { root: string }): {
  stop: () => void
} {
  let stopped = false
  let timer: ReturnType<typeof setTimeout>
  const run = async (): Promise<void> => {
    try {
      const { failures } = await reconcileActivity(props)
      if (failures) reportActivityFailure()
    } catch {
      reportActivityFailure()
    } finally {
      if (!stopped) timer = setTimeout(() => void run(), 60_000).unref()
    }
  }
  timer = setTimeout(() => void run(), 0).unref()
  return {
    stop: () => {
      stopped = true
      clearTimeout(timer)
    },
  }
}
