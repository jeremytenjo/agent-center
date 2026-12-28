import { activitySourceKey } from '../activitySourceKey/activitySourceKey'
import { projectDataDirectory } from '../../storage/projectDataDirectory/projectDataDirectory'
import {
  discoverContentOpportunities,
  reconcileContent,
} from '../../../modules/content/core/coreHooks'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, realpath, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

import {
  projectGitFeatureEvidence,
  projectGitMergeEvidence,
  type GitFeatureEvidence,
} from '../gitActivity/gitEvidence/gitEvidence'
import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { featureIdSchema } from '../../../schemas/ids'
import { getAgentConversation } from '../../agents/agentConversations/agentConversations'
import { loadFeatureDefinition } from '../../loading/loadFeatureDefinition/loadFeatureDefinition'
import { resolveFeatureDirectory } from '../../repositories/featureRepository/resolveFeatureDirectory/resolveFeatureDirectory'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { readFeatureState } from '../../repositories/stateRepository/stateRepository'
import { featureLocalStatePaths } from '../../repositories/stateRepository/featureStateFiles/featureStateFiles'
import { flushActivityQueue, reportActivityFailure } from '../activityQueue/activityQueue'
import {
  conversationMessageKey,
  projectConversationActivity,
  projectFeatureActivity,
  projectFeatureCreation,
  validateProjectedActivity,
} from '../activityProjection/activityProjection'
import { ingestActivity } from '../activityStorage/activityStorage'
import {
  ActivityProject,
  resolveActivityProject,
} from '../projectActivity/projectActivity'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'
import type { DatabaseSync } from 'node:sqlite'
import type { Dirent } from 'node:fs'

async function sourceStamp(props: {
  root: string
  path: string
}): Promise<{ cursor?: string }> {
  const resolved = await realpath(props.path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (!resolved) return {}
  const path =
    activitySourceKey({ root: props.root, path: resolved }) ??
    activitySourceKey({ root: props.root, path: props.path })
  if (!path) throw new Error('Activity source escapes the project')
  const info = await stat(resolved, { bigint: true })
  return { cursor: [path, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':') }
}

export async function reconcileActivity(props: {
  root: string
  paths?: readonly string[]
}): Promise<{
  imported: number
  processed: number
  skipped: number
  failures: number
  coverage: 'retained-records-only'
  deferred?: boolean
}> {
  await flushActivityQueue({ root: props.root }).flushed
  const { project } = await resolveActivityProject({ root: props.root })
  const processor = 'agent-center-records-v3'
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  const owner = randomUUID()
  const acquired = database
    .prepare(`
    INSERT INTO activity_reconcile_leases VALUES (?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at
    WHERE activity_reconcile_leases.expires_at < ?
  `)
    .run(project.projectId, owner, Date.now() + 30_000, Date.now()).changes
  const result = {
    imported: 0,
    processed: 0,
    skipped: 0,
    failures: 0,
    coverage: 'retained-records-only' as const,
  }
  if (!acquired) return { ...result, deferred: true }
  const checkpoints = new Map(
    database
      .prepare(`
    SELECT source_key, cursor FROM activity_checkpoints WHERE project_id = ? AND processor = ?
  `)
      .all(project.projectId, processor)
      .map((row) => [String(row.source_key), String(row.cursor)]),
  )

  const unavailableSources = new Set(
    database
      .prepare(`
    SELECT DISTINCT source_key FROM activity_coverage
    WHERE project_id = ? AND source_key IS NOT NULL
      AND (source_status = 'missing' OR reason = 'source-unreadable')
  `)
      .all(project.projectId)
      .map((row) => String(row.source_key)),
  )
  const relativePaths = props.paths?.flatMap((path) => {
    const child =
      activitySourceKey({ root: project.repositoryRoot, path }) ??
      activitySourceKey({ root: props.root, path })
    return child ? [child] : []
  })
  const knownSources = new Set<string>()
  let scanComplete = true
  const importSource = createSourceImporter({
    project,
    relativePaths,
    knownSources,
    checkpoints,
    unavailableSources,
    result,
    database,
    owner,
    processor,
  })
  const entries = async (args: { directory: string }) =>
    readdir(args.directory, { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') {
          result.failures++
          scanComplete = false
        }
        return []
      },
    )
  const boundFeature = readBoundFeature().featureId
  try {
    await reconcileConversations({
      boundFeature,
      project,
      relativePaths,
      entries,
      importSource,
      database,
    })
    if (!boundFeature) await reconcileMergeReviews({ project, entries, importSource })
    const features = await resolveFeaturesRoot({ root: project.repositoryRoot }).catch(
      () => {
        scanComplete = false
        result.failures++
        return null
      },
    )
    await reconcileFeatures({
      features,
      project,
      relativePaths,
      entries,
      boundFeature,
      importSource,
    })
    if (scanComplete)
      database
        .prepare(`
      UPDATE activity_coverage SET source_status = 'missing', reason = 'source-missing'
      WHERE project_id = ? AND source_key IS NOT NULL AND source_status != 'missing'
        AND (? IS NULL OR feature_scope = ?)
        AND (? IS NULL OR source_key IN (SELECT value FROM json_each(?)))
        AND source_key NOT IN (SELECT value FROM json_each(?))
    `)
        .run(
          project.projectId,
          boundFeature ?? null,
          boundFeature ?? null,
          relativePaths ? 1 : null,
          JSON.stringify(relativePaths ?? []),
          JSON.stringify([...knownSources]),
        )
    return result
  } finally {
    database
      .prepare('DELETE FROM activity_reconcile_leases WHERE project_id = ? AND owner = ?')
      .run(project.projectId, owner)
  }
}

/**
 * Merge approvals and merges, from each feature's committed `merge-reviews.json`
 * and from the legacy project file until its first write moves them.
 */
async function reconcileMergeReviews({
  project,
  entries,
  importSource,
}: {
  project: ActivityProject
  entries: (args: { directory: string }) => Promise<Dirent<string>[]>
  importSource: ReturnType<typeof createSourceImporter>
}) {
  // Reviews still in the legacy project file, until the first write moves them.
  await importSource({
    path: join(project.repositoryRoot, '.agent-center', 'merge-reviews.json'),
    projectEvents: async () => {
      const { readMergeReviewStore } =
        await import('../../agents/mergeReview/mergeReviewStore/mergeReviewStore')
      const { reviews } = await readMergeReviewStore({ root: project.repositoryRoot })
      return {
        events: [],
        sessions: [],
        gitEvidence: projectGitMergeEvidence({ reviews, featureId: undefined }).evidence,
      }
    },
  })
  const { featuresRoot } = await resolveFeaturesRoot({ root: project.repositoryRoot })
  const features = await entries({ directory: featuresRoot }).catch(() => [])
  for (const feature of features.filter((item) => item.isDirectory()))
    await importSource({
      path: join(featuresRoot, feature.name, 'merge-reviews.json'),
      projectEvents: async () => {
        const { listMergeReviews } =
          await import('../../agents/mergeReview/mergeReviewStore/mergeReviewStore')
        const reviews = await listMergeReviews({
          root: project.repositoryRoot,
          featureId: feature.name,
        })
        return {
          events: [],
          sessions: [],
          gitEvidence: projectGitMergeEvidence({ reviews, featureId: undefined })
            .evidence,
        }
      },
    })
}

async function reconcileConversations({
  boundFeature,
  project,
  relativePaths,
  entries,
  importSource,
  database,
}: {
  boundFeature: string | undefined
  project: ActivityProject
  relativePaths: string[] | undefined
  entries: (args: { directory: string }) => Promise<Dirent<string>[]>
  importSource: ReturnType<typeof createSourceImporter>
  database: DatabaseSync
}) {
  if (!boundFeature) {
    const directory = join(
      projectDataDirectory({ root: project.repositoryRoot }),
      'conversations',
    )
    const conversations = relativePaths
      ? relativePaths
          .filter((path) => /^\.agent-center\/conversations\/[^/]+\.json$/.test(path))
          .map((path) => path.split('/').at(-1)!)
      : (await entries({ directory }))
          .filter((item) => item.isFile() && item.name.endsWith('.json'))
          .map((item) => item.name)
    for (const entry of conversations) {
      await importSource({
        path: join(directory, entry),
        projectEvents: async (sourceKey) => {
          const conversation = await getAgentConversation({
            root: project.repositoryRoot,
            id: entry.slice(0, -5),
          })
          const retained = JSON.stringify(
            conversation.messages.map((message) =>
              conversationMessageKey({
                conversationId: conversation.id,
                messageId: message.id,
              }),
            ),
          )
          const preservedSourceIds = new Set(
            database
              .prepare(`
              SELECT message.source_id FROM activity_messages AS message
              JOIN activity_events AS event USING (project_id, source, source_id)
              WHERE message.project_id = ? AND message.source = 'standalone-conversation'
                AND message.source_id IN (SELECT value FROM json_each(?))
            `)
              .all(project.projectId, retained)
              .map((row) => String(row.source_id)),
          )
          return validateProjectedActivity(
            projectConversationActivity({
              sourceKey,
              conversation,
              preservedSourceIds,
            }),
          )
        },
      })
    }
  }
}
async function reconcileFeatures({
  features,
  project,
  relativePaths,
  entries,
  boundFeature,
  importSource,
}: {
  features: { root: string; featuresRoot: string; featuresPath: string } | null
  project: ActivityProject
  relativePaths: string[] | undefined
  entries: (args: { directory: string }) => Promise<Dirent<string>[]>
  boundFeature: string | undefined
  importSource: ReturnType<typeof createSourceImporter>
}) {
  if (features) {
    const featurePrefix =
      relative(project.repositoryRoot, features.featuresRoot).split(sep).join('/') + '/'
    const candidates = relativePaths
      ? [
          ...new Set(
            ...relativePaths
              .filter((path) => path.startsWith(featurePrefix))
              .map((path) => path.slice(featurePrefix.length).split('/')[0]!),
            // A feature's local agent records: `.agent-center/features/<id>/agents.json`.
            ...relativePaths
              .map(
                (path) =>
                  /^\.agent-center\/features\/([^/]+)\/agents\.json$/.exec(path)?.[1],
              )
              .filter((id): id is string => Boolean(id)),
          ),
        ]
      : (await entries({ directory: features.featuresRoot }))
          .filter((item) => item.isDirectory())
          .map((item) => item.name)
    for (const candidate of candidates.filter(
      (id) => featureIdSchema.safeParse(id).success,
    )) {
      if (boundFeature && candidate !== boundFeature) continue
      const feature = await resolveFeatureDirectory({
        featuresRoot: features.featuresRoot,
        featureId: candidate,
      }).catch(() => null)
      if (!feature) continue
      const local = featureLocalStatePaths({
        stateFile: feature.stateFile,
        featureId: candidate,
      })
      const keyOf = (path: string): string =>
        activitySourceKey({ root: project.repositoryRoot, path }) ??
        relative(project.repositoryRoot, path).split(sep).join('/')
      await importSource({
        // Feature state moved out of `.agent-center/`; its recorded activity keeps the old key.
        path: existsSync(feature.stateFile) ? feature.stateFile : local.legacyFile,
        extraPaths: [local.localFile],
        sourceKey: keyOf(local.legacyFile),
        watchedKeys: [keyOf(feature.stateFile), keyOf(local.localFile)],
        projectEvents: async (sourceKey) => {
          const { state, exists } = await readFeatureState(feature)
          return exists
            ? {
                ...validateProjectedActivity(
                  projectFeatureActivity({ state, sourceKey }),
                ),
                gitEvidence: projectGitFeatureEvidence({ state, sourceKey }).evidence,
              }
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
            featureId: candidate,
          })
          if (!loaded.feature) throw new Error('Could not read feature definition')
          return validateProjectedActivity(
            projectFeatureCreation({ feature: loaded.feature }),
          )
        },
      })
    }
  }
}
function createSourceImporter({
  project,
  relativePaths,
  knownSources,
  checkpoints,
  unavailableSources,
  result,
  database,
  owner,
  processor,
}: {
  project: ActivityProject
  relativePaths: string[] | undefined
  knownSources: Set<string>
  checkpoints: Map<string, string>
  unavailableSources: Set<string>
  result: {
    imported: number
    processed: number
    skipped: number
    failures: number
    coverage: 'retained-records-only'
  }
  database: DatabaseSync
  owner: string
  processor: string
}) {
  return async (args: {
    path: string
    /** Other files whose changes also change this source. */
    extraPaths?: string[]
    /** A key kept stable when the source's file moved. */
    sourceKey?: string
    /** Changed paths that refresh this source, besides its own key. */
    watchedKeys?: string[]
    projectEvents: (sourceKey: string) => Promise<
      | (ReturnType<typeof validateProjectedActivity> & {
          gitEvidence?: GitFeatureEvidence[]
        })
      | undefined
    >
  }): Promise<void> => {
    const sourceKey =
      args.sourceKey ??
      activitySourceKey({ root: project.repositoryRoot, path: args.path }) ??
      relative(project.repositoryRoot, args.path).split(sep).join('/')
    const watched = [sourceKey, ...(args.watchedKeys ?? [])]
    if (relativePaths && !relativePaths.some((path) => watched.includes(path))) return
    const stamp = async (): Promise<{ cursor?: string }> => {
      const parts = await Promise.all(
        [args.path, ...(args.extraPaths ?? [])].map((path) =>
          sourceStamp({ root: project.repositoryRoot, path }),
        ),
      )
      return parts[0]!.cursor
        ? { cursor: parts.map((part) => part.cursor ?? '-').join('|') }
        : {}
    }
    try {
      const { cursor } = await stamp()
      if (!cursor) return
      knownSources.add(sourceKey)
      if (checkpoints.get(sourceKey) === cursor && !unavailableSources.has(sourceKey)) {
        result.skipped++
        return
      }
      const batch = await args.projectEvents(sourceKey)
      if (!batch) return
      const current = await stamp()
      const time = Date.now()
      if (
        !database
          .prepare(`
        UPDATE activity_reconcile_leases SET expires_at = ? WHERE project_id = ? AND owner = ?
      `)
          .run(time + 30000, project.projectId, owner).changes
      )
        return
      result.imported += ingestActivity({
        project,
        origin: 'historical',
        events: batch.events,
        sessions: batch.sessions,
        messages: batch.messages,
        coverage: batch.coverage,
        gitEvidence: batch.gitEvidence,
        checkpoint:
          cursor === current.cursor ? { processor, sourceKey, cursor } : undefined,
      }).inserted
      result.processed++
      if (batch.coverage && cursor === current.cursor) {
        const ids = JSON.stringify(batch.coverage.map((item) => item.conversationId))
        database
          .prepare(`
          UPDATE activity_coverage SET source_status = 'missing', reason = 'source-missing'
          WHERE project_id = ? AND source_key = ? AND source_status != 'missing'
          AND conversation_id NOT IN (SELECT value FROM json_each(?))
        `)
          .run(project.projectId, sourceKey, ids)
      }
    } catch {
      knownSources.add(sourceKey)
      result.failures++
      database
        .prepare(`
        UPDATE activity_coverage SET reason = 'source-unreadable'
        WHERE project_id = ? AND source_key = ? AND reason IS NOT 'source-unreadable'
      `)
        .run(project.projectId, sourceKey)
    }
  }
}
export function scheduleActivityReconciliation(props: {
  root: string
  initialDelayMs?: number
}): {
  stop: () => void
  changed: (file: string) => void
} {
  let stopped = false
  let busy = false
  let full = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const paths = new Set<string>()
  const schedule = (delay: number): void => {
    if (stopped || timer) return
    timer = setTimeout(() => {
      timer = undefined
      void run()
    }, delay).unref()
  }
  const run = async (): Promise<void> => {
    if (busy || stopped) return
    busy = true
    const changed = full ? undefined : [...paths]
    full = false
    paths.clear()
    try {
      if (
        !changed ||
        changed.some((file) => {
          const path = relative(props.root, file).split(sep).join('/')
          return /(?:^|\/)content(?:\/|$)|(?:^|\/)agent-center\.config\.ts$/.test(path)
        })
      ) {
        try {
          const { project } = await resolveActivityProject({ root: props.root })
          await reconcileContent({ project })
        } catch {
          reportActivityFailure()
        }
      }
      const { failures, deferred } = await reconcileActivity({
        root: props.root,
        paths: changed,
      })
      if (failures) reportActivityFailure()
      if (!deferred && !readBoundFeature().featureId) {
        const { project } = await resolveActivityProject({ root: props.root })
        discoverContentOpportunities({ project })
      }
      if (deferred) {
        if (changed) changed.forEach((file) => paths.add(file))
        else full = true
        schedule(1000)
      }
    } catch {
      reportActivityFailure()
    } finally {
      busy = false
      if (full || paths.size) schedule(250)
    }
  }
  const fallback = setInterval(() => {
    full = true
    schedule(0)
  }, 300_000).unref()
  schedule(props.initialDelayMs ?? 0)
  return {
    stop: () => {
      stopped = true
      clearTimeout(timer)
      clearInterval(fallback)
    },
    changed: (file) => {
      if (stopped) return
      if (paths.size >= 512) {
        paths.clear()
        full = true
      }
      if (!full) paths.add(file)
      schedule(250)
    },
  }
}
