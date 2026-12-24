import { realpath } from 'node:fs/promises'
import {
  activityDirectoryWitness,
  activityKey,
  type ActivityProject,
} from '../../projectActivity/projectActivity'
import { getDatabase } from '../../../database/databaseConnection/databaseConnection'
import {
  assertOutsideRepository,
  resolveDatabasePath,
} from '../../../database/resolveDatabasePath/resolveDatabasePath'
import { resolveFeaturesRoot } from '../../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import type { GitObservation } from '../contract'
import {
  readGitReflog,
  readGitRepository,
  readShallowBoundaries,
  type IndexedGitCommit,
} from '../readGitRepository/readGitRepository'
import { collectGitSeeds } from './utils/collectGitSeeds/collectGitSeeds'
import { loadGitCommits } from './utils/loadGitCommits/loadGitCommits'
import { readGitLogs } from './utils/readGitLogs/readGitLogs'
import { recordRefChanges } from './utils/recordRefChanges/recordRefChanges'
import { walkGitTopology } from './utils/walkGitTopology/walkGitTopology'
import { writeGitSnapshot } from './utils/writeGitSnapshot/writeGitSnapshot'

const processor = 'git-repository-v1'
export type GitSnapshot = {
  refs: Awaited<ReturnType<typeof readGitRepository>>['refs']
  heads: Record<string, { oid?: string; branch?: string }>
  worktrees: string[]
  logs: Record<string, NonNullable<Awaited<ReturnType<typeof readGitReflog>>['cursor']>>
  frontier: string[]
  unavailable: string[]
  shallow: string[]
  reflogGap: boolean
  sequence: number
  featureCursor?: number
}
export type AuthorizedGitRepository = {
  project: ActivityProject
  common: string
  root: string
  checkouts: { root: string; checkoutId: string }[]
  excludedRoots: ReadonlySet<string>
  excludedCheckoutIds?: ReadonlySet<string>
}

export async function reconcileGitActivity(props: {
  repository: AuthorizedGitRepository
  limit?: number
}) {
  const { project, excludedRoots } = props.repository
  const opened = await openGitRepository({ repository: props.repository })
  const { common, root, checkouts, repositoryId, database, key, raw } = opened
  const { previous, metadata, boundaries } = opened
  const shallow = [...boundaries].sort()
  const deepened = JSON.stringify(shallow) !== JSON.stringify(previous?.shallow ?? [])
  const now = new Date().toISOString()
  const sequence = (previous?.sequence ?? 0) + 1
  const observations: { key: string; event: GitObservation }[] = []
  const record = (
    event: Omit<GitObservation, 'occurredAt' | 'source'>,
    source: GitObservation['source'] = 'ref-snapshot',
  ) => {
    observations.push({
      key: activityKey({
        parts: [sequence, event.kind, event.ref ?? '', event.checkoutId ?? ''],
      }),
      event: { ...event, source, occurredAt: now },
    })
  }
  const { observedWorktrees, worktrees, heads } = await observeCheckouts({
    metadata,
    checkouts,
    excludedRoots,
  })
  const reflogs = await readGitLogs({ metadata, common, root, checkouts, previous })
  const { logs, reflogGap } = reflogs
  observations.push(...reflogs.observations)
  recordRefChanges({
    refs: metadata.refs,
    heads,
    worktrees,
    observedWorktrees,
    excludedCheckoutIds: props.repository.excludedCheckoutIds,
    previous,
    observations,
    record,
  })
  const { seeds, featureCursor } = collectGitSeeds({
    database,
    projectId: project.projectId,
    refs: metadata.refs,
    heads,
    observations,
    previous,
    deepened,
  })
  const limit = Math.max(1, Math.min(500, Math.trunc(props.limit ?? 250)))
  const { indexed } = commitIndex({
    database,
    projectId: project.projectId,
    repositoryId,
  })
  const retry = new Set([
    ...(previous?.unavailable ?? []),
    ...(deepened ? (previous?.shallow ?? []) : []),
  ])
  const needsIndex = (oid: string) =>
    !indexed(oid) || (retry.has(oid) && !indexed(oid)?.complete)
  const unknown = seeds.filter(needsIndex)
  const walk = await walkGitTopology({
    root,
    unknown,
    previous,
    deepened,
    indexed,
    limit,
  })
  const { topology } = walk
  const visited = new Set(topology.map((line) => line.split(' ')[0]))
  const revisions = [...visited].filter(needsIndex)
  const { featuresPath } = revisions.length
    ? await resolveFeaturesRoot({ root: project.repositoryRoot }).catch(() => ({
        featuresPath: 'features',
      }))
    : { featuresPath: '' }
  const { loaded, unavailable: unreadable } = await loadGitCommits({
    root,
    revisions,
    featuresPath,
    shallowBoundaries: boundaries,
    indexed,
  })
  const unavailable = [...walk.unavailable, ...unreadable]
  const { frontier } = pendingFrontier({
    topology,
    unknown,
    limit,
    loaded,
    boundaries,
    visited,
    indexed,
    unavailable,
  })
  const snapshot: GitSnapshot = {
    refs: metadata.refs,
    heads,
    worktrees,
    logs: Object.fromEntries(
      Object.entries(logs).sort(([left], [right]) => left.localeCompare(right)),
    ),
    frontier,
    unavailable: [...new Set(unavailable)].slice(0, 1024),
    shallow,
    reflogGap,
    featureCursor,
    sequence: previous?.sequence ?? 0,
  }
  const changed =
    !raw ||
    raw !== JSON.stringify(snapshot) ||
    observations.length > 0 ||
    loaded.length > 0
  if (!changed)
    return {
      repositoryId,
      commits: 0,
      events: 0,
      unchanged: true,
      pending: Boolean(frontier.length || unavailable.length),
      reflogGap,
    }
  snapshot.sequence = sequence
  const result = writeGitSnapshot({
    database,
    key,
    raw,
    projectId: project.projectId,
    repositoryId,
    loaded,
    observations,
    snapshot,
  })
  return {
    repositoryId,
    ...result,
    unchanged: false,
    pending: Boolean(result.deferred || frontier.length || unavailable.length),
    reflogGap,
  }
}

async function observeCheckouts(props: {
  metadata: Awaited<ReturnType<typeof readGitRepository>>
  checkouts: { root: string; checkoutId: string }[]
  excludedRoots: ReadonlySet<string>
}) {
  const observedWorktrees = await Promise.all(
    props.metadata.entries.map(async (entry) => {
      const { fingerprint } = await activityDirectoryWitness({ path: entry.root })
      return { id: fingerprint, excluded: props.excludedRoots.has(entry.root) }
    }),
  )
  const worktrees = observedWorktrees
    .flatMap((entry) => (entry.id && !entry.excluded ? [entry.id] : []))
    .sort()
  const heads: GitSnapshot['heads'] = Object.fromEntries(
    props.checkouts.flatMap((checkout) => {
      const head = props.metadata.entries.find((entry) => entry.root === checkout.root)
      return head ? [[checkout.checkoutId, { oid: head.oid, branch: head.branch }]] : []
    }),
  )
  return { observedWorktrees, worktrees, heads }
}

/** Commits still to index next time: beyond a walk that hit its limit, or parents of partial commits. */
function pendingFrontier(props: {
  topology: string[]
  unknown: string[]
  limit: number
  loaded: IndexedGitCommit[]
  boundaries: Set<string>
  visited: Set<string>
  indexed: (oid: string) => unknown
  unavailable: string[]
}): { frontier: string[] } {
  const loadedIds = new Set(props.loaded.map((commit) => commit.oid))
  return {
    frontier: [
      ...new Set([
        ...(props.topology.length === props.limit
          ? [
              ...props.unknown,
              ...props.topology.flatMap((line) => line.split(' ').slice(1)),
            ]
          : []),
        ...props.loaded
          .filter((commit) => !commit.complete && !props.boundaries.has(commit.oid))
          .flatMap((commit) => commit.parents),
      ]),
    ].filter(
      (oid) =>
        !props.visited.has(oid) &&
        !props.indexed(oid) &&
        !loadedIds.has(oid) &&
        !props.unavailable.includes(oid),
    ),
  }
}

/** Resolves the repository's real paths and identity, and reads its previous snapshot and refs. */
async function openGitRepository(props: { repository: AuthorizedGitRepository }) {
  const { project } = props.repository
  const [common, root, checkouts] = await Promise.all([
    realpath(props.repository.common),
    realpath(props.repository.root),
    Promise.all(
      props.repository.checkouts.map(async (checkout) => ({
        ...checkout,
        root: await realpath(checkout.root),
      })),
    ),
  ])
  const { fingerprint: repositoryId } = await activityDirectoryWitness({ path: common })
  if (!repositoryId) throw new Error('Git repository identity is unavailable.')
  const { databasePath } = resolveDatabasePath({})
  ;[common, ...checkouts.map((checkout) => checkout.root)].forEach((repositoryRoot) =>
    assertOutsideRepository({ target: databasePath, repositoryRoot }),
  )
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  const key = [project.projectId, processor, repositoryId] as const
  const raw = database
    .prepare(
      'SELECT cursor FROM activity_checkpoints WHERE project_id = ? AND processor = ? AND source_key = ?',
    )
    .get(...key)?.cursor as string | undefined
  const previous: GitSnapshot | undefined = raw ? JSON.parse(raw) : undefined
  const metadata = await readGitRepository({ root })
  if ((await realpath(metadata.common)) !== common)
    throw new Error('Git checkout identity changed during collection.')
  const { boundaries } = await readShallowBoundaries({
    common,
    shallow: metadata.shallow,
  })
  return {
    common,
    root,
    checkouts,
    repositoryId,
    database,
    key,
    raw,
    previous,
    metadata,
    boundaries,
  }
}

/** Looks up whether a commit is indexed and complete, remembering each answer. */
function commitIndex(props: {
  database: ReturnType<typeof getDatabase>['database']
  projectId: string
  repositoryId: string
}) {
  const getCommit = props.database.prepare(
    'SELECT complete FROM activity_git_commits WHERE project_id = ? AND repository_id = ? AND oid = ?',
  )
  const cached = new Map<string, { complete: boolean } | undefined>()
  return {
    indexed: (oid: string) => {
      if (!cached.has(oid)) {
        const row = getCommit.get(props.projectId, props.repositoryId, oid)
        cached.set(oid, row ? { complete: Boolean(row.complete) } : undefined)
      }
      return cached.get(oid)
    },
  }
}
