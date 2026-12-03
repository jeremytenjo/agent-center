import { realpath } from 'node:fs/promises'
import {
  activityDirectoryWitness,
  activityKey,
  type ActivityProject,
} from '../../projectActivity/projectActivity'
import { getDatabase } from '../../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../database/runTransaction/runTransaction'
import {
  assertOutsideRepository,
  resolveDatabasePath,
} from '../../../database/resolveDatabasePath/resolveDatabasePath'
import { resolveFeaturesRoot } from '../../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { gitObjectId, type GitObservation } from '../contract'
import {
  readGit,
  readGitCommits,
  type IndexedGitCommit,
  readGitCommitWithoutDiff,
  readGitReflog,
  readGitRepository,
  readShallowBoundaries,
} from '../readGitRepository/readGitRepository'

const processor = 'git-repository-v1'
type Snapshot = {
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
  const checkpoint = database.prepare(
    'SELECT cursor FROM activity_checkpoints WHERE project_id = ? AND processor = ? AND source_key = ?',
  )
  const key = [project.projectId, processor, repositoryId] as const
  const raw = checkpoint.get(...key)?.cursor as string | undefined
  const previous: Snapshot | undefined = raw ? JSON.parse(raw) : undefined
  const metadata = await readGitRepository({ root })
  if ((await realpath(metadata.common)) !== common)
    throw new Error('Git checkout identity changed during collection.')
  const { boundaries } = await readShallowBoundaries({
    common,
    shallow: metadata.shallow,
  })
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
  const observedWorktrees = await Promise.all(
    metadata.entries.map(async (entry) => {
      const { fingerprint } = await activityDirectoryWitness({ path: entry.root })
      return { id: fingerprint, excluded: excludedRoots.has(entry.root) }
    }),
  )
  const worktrees = observedWorktrees
    .flatMap((entry) => (entry.id && !entry.excluded ? [entry.id] : []))
    .sort()
  const heads: Snapshot['heads'] = Object.fromEntries(
    checkouts.flatMap((checkout) => {
      const head = metadata.entries.find((entry) => entry.root === checkout.root)
      return head ? [[checkout.checkoutId, { oid: head.oid, branch: head.branch }]] : []
    }),
  )
  const logSources = [
    ...Object.keys(metadata.refs).map((ref) => ({
      source: ref,
      ref,
      directory: common,
      checkoutId: undefined as string | undefined,
    })),
    ...(await Promise.all(
      checkouts.map(async (checkout) => ({
        source: 'HEAD:' + checkout.checkoutId,
        directory:
          checkout.root === root
            ? metadata.gitDir
            : (await readGitRepositoryIdentity({ root: checkout.root, common })).gitDir,
        ref: 'HEAD',
        checkoutId: checkout.checkoutId,
      })),
    )),
  ]
  const logs: Snapshot['logs'] = {}
  let reflogGap = previous?.reflogGap ?? false
  // Bound concurrent file handles even in repositories with many remote refs.
  for (let index = 0; index < logSources.length; index += 32) {
    await Promise.all(
      logSources.slice(index, index + 32).map(async (source) => {
        const log = await readGitReflog({
          directory: source.directory,
          ref: source.ref,
          checkoutId: source.checkoutId,
          previous: previous?.logs[source.source],
        })
        if (log.cursor) logs[source.source] = log.cursor
        observations.push(...log.observations)
        reflogGap ||= Boolean(log.capped)
      }),
    )
  }
  const previouslyObserved = (entry: {
    source: string
    before?: string
    now?: string
  }) => {
    const tip = previous?.logs[entry.source]?.lastOid
    return tip !== undefined && tip === entry.now && tip !== entry.before
  }
  const transitions = new Set(
    observations.map(({ event }) =>
      JSON.stringify([event.ref, event.checkoutId, event.oid]),
    ),
  )
  Object.entries(metadata.refs).forEach(([ref, value]) => {
    const before = previous?.refs[ref]
    if (
      before?.oid === value.oid ||
      (!ref.startsWith('refs/tags/') &&
        (transitions.has(JSON.stringify([ref, undefined, value.oid])) ||
          previouslyObserved({ source: ref, before: before?.oid, now: value.oid })))
    )
      return
    const remote = ref.startsWith('refs/remotes/')
    record({
      kind: !previous
        ? 'ref-discovered'
        : remote
          ? 'remote-ref-updated'
          : ref.startsWith('refs/tags/')
            ? before
              ? 'ref-updated'
              : 'tag-created'
            : before
              ? 'branch-updated'
              : 'branch-created',
      ref,
      oid: value.oid,
      previousOid: before?.oid,
      scope: remote ? 'remote-tracking' : 'local',
    })
  })
  Object.entries(previous?.refs ?? {}).forEach(([ref, before]) => {
    if (!(ref in metadata.refs))
      record({
        kind: ref.startsWith('refs/heads/')
          ? 'branch-deleted'
          : ref.startsWith('refs/remotes/')
            ? 'remote-ref-updated'
            : 'ref-updated',
        ref,
        previousOid: before.oid,
        scope: ref.startsWith('refs/remotes/') ? 'remote-tracking' : 'local',
      })
  })
  Object.entries(heads).forEach(([checkoutId, head]) => {
    const before = previous?.heads[checkoutId]
    if (before?.oid === head.oid && before?.branch === head.branch) return
    if (
      before?.branch !== head.branch ||
      (!transitions.has(JSON.stringify(['HEAD', checkoutId, head.oid])) &&
        !previouslyObserved({
          source: 'HEAD:' + checkoutId,
          before: before?.oid,
          now: head.oid,
        }))
    )
      record({
        kind: before ? 'head-changed' : 'head-observed',
        ref: 'HEAD',
        checkoutId,
        oid: head.oid,
        previousOid: before?.oid,
        sourceRef: head.branch,
        scope: 'local',
      })
  })
  worktrees
    .filter((id) => !previous?.worktrees.includes(id))
    .forEach((checkoutId) =>
      record(
        { kind: previous ? 'worktree-created' : 'worktree-discovered', checkoutId },
        'worktree-snapshot',
      ),
    )
  previous?.worktrees
    .filter(
      (id) =>
        !props.repository.excludedCheckoutIds?.has(id) &&
        !observedWorktrees.some((entry) => entry.id === id),
    )
    .forEach((checkoutId) =>
      record({ kind: 'worktree-removed', checkoutId }, 'worktree-snapshot'),
    )
  const featureRows = database
    .prepare(`
    SELECT rowid, oid FROM activity_git_feature_evidence
    WHERE project_id = ? AND rowid > ? AND oid IS NOT NULL ORDER BY rowid LIMIT 500
  `)
    .all(project.projectId, previous?.featureCursor ?? 0)
  const featureCursor = Number(featureRows.at(-1)?.rowid ?? previous?.featureCursor ?? 0)
  const changedTips = [
    ...featureRows.map((row) => String(row.oid)),
    ...Object.entries(metadata.refs).flatMap(([ref, value]) =>
      value.commit && (deepened || previous?.refs[ref]?.commit !== value.commit)
        ? [value.commit]
        : [],
    ),
    ...Object.entries(heads).flatMap(([id, head]) =>
      head.oid && (deepened || previous?.heads[id]?.oid !== head.oid) ? [head.oid] : [],
    ),
    ...observations.flatMap(({ event }) =>
      [event.oid, event.previousOid].filter((oid): oid is string =>
        Boolean(oid && !event.ref?.startsWith('refs/tags/')),
      ),
    ),
  ]
  const seeds = [
    ...new Set([
      ...changedTips,
      ...(previous?.frontier ?? []),
      ...(previous?.unavailable ?? []),
    ]),
  ]
  const limit = Math.max(1, Math.min(500, Math.trunc(props.limit ?? 250)))
  const getCommit = database.prepare(
    'SELECT complete FROM activity_git_commits WHERE project_id = ? AND repository_id = ? AND oid = ?',
  )
  const cached = new Map<string, { complete: boolean } | undefined>()
  const indexed = (oid: string) => {
    if (!cached.has(oid)) {
      const row = getCommit.get(project.projectId, repositoryId, oid)
      cached.set(oid, row ? { complete: Boolean(row.complete) } : undefined)
    }
    return cached.get(oid)
  }
  const retry = new Set([
    ...(previous?.unavailable ?? []),
    ...(deepened ? (previous?.shallow ?? []) : []),
  ])
  const needsIndex = (oid: string) =>
    !indexed(oid) || (retry.has(oid) && !indexed(oid)?.complete)
  const unknown = seeds.filter(needsIndex)
  let topology: string[] = []
  let unavailable: string[] = []
  if (unknown.length) {
    // batch-check tolerates missing objects and does not attempt a promisor fetch.
    const { present, missing } = await inspectGitObjects({ root, revisions: unknown })
    unavailable = missing
    if (present.length) {
      try {
        const known = deepened
          ? []
          : [
              ...new Set([
                ...Object.values(previous?.refs ?? {}).flatMap((ref) =>
                  ref.commit ? [ref.commit] : [],
                ),
                ...Object.values(previous?.heads ?? {}).flatMap((head) =>
                  head.oid ? [head.oid] : [],
                ),
              ]),
            ]
              .filter(indexed)
              .slice(0, 1024)
        // Finish the already pending frontier independently of a newer baseline.
        const stop =
          previous?.frontier.length || previous?.unavailable.length ? [] : known
        const { stdout } = await readGit({
          root,
          args: [
            'rev-list',
            '--topo-order',
            '--parents',
            '--ignore-missing',
            '--missing=print',
            '--max-count=' + limit,
            '--stdin',
          ],
          input: [...present, ...stop.map((oid) => '^' + oid)].join('\n') + '\n',
        })
        topology = stdout
          .trim()
          .split('\n')
          .filter((line) => gitObjectId.test(line.split(' ')[0]))
        const missingParents = stdout
          .trim()
          .split('\n')
          .filter((line) => line.startsWith('?'))
          .map((line) => line.slice(1))
          .filter((oid) => gitObjectId.test(oid))
        unavailable.push(...missingParents)
      } catch {
        // Missing ancestors can prevent Git from sorting the walk. The
        // individual objects still provide their own metadata and parents.
        topology = present.slice(0, limit)
      }
    }
  }
  const visited = new Set(topology.map((line) => line.split(' ')[0]))
  const revisions = [...visited].filter(needsIndex)
  const loaded: IndexedGitCommit[] = []
  const { featuresPath } = revisions.length
    ? await resolveFeaturesRoot({ root: project.repositoryRoot }).catch(() => ({
        featuresPath: 'features',
      }))
    : { featuresPath: '' }
  for (let index = 0; index < revisions.length; index += 50) {
    const batch = revisions.slice(index, index + 50)
    try {
      loaded.push(
        ...(
          await readGitCommits({
            root,
            revisions: batch,
            featuresPath,
            shallowBoundaries: boundaries,
          })
        ).commits,
      )
    } catch {
      // Isolate a missing or oversized object without dropping its neighbors.
      for (const oid of batch) {
        try {
          loaded.push(
            ...(
              await readGitCommits({
                root,
                revisions: [oid],
                featuresPath,
                shallowBoundaries: boundaries,
              })
            ).commits,
          )
        } catch {
          unavailable.push(oid)
          if (!indexed(oid)) {
            const fallback = await readGitCommitWithoutDiff({ root, oid }).catch(
              () => undefined,
            )
            if (fallback) loaded.push(fallback.commit)
          }
        }
      }
    }
  }
  const loadedIds = new Set(loaded.map((commit) => commit.oid))
  const frontier = [
    ...new Set([
      ...(topology.length === limit
        ? [...unknown, ...topology.flatMap((line) => line.split(' ').slice(1))]
        : []),
      ...loaded
        .filter((commit) => !commit.complete && !boundaries.has(commit.oid))
        .flatMap((commit) => commit.parents),
    ]),
  ].filter(
    (oid) =>
      !visited.has(oid) &&
      !indexed(oid) &&
      !loadedIds.has(oid) &&
      !unavailable.includes(oid),
  )
  const snapshot: Snapshot = {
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
  const { result } = runTransaction({
    database,
    run: () => {
      if (checkpoint.get(...key)?.cursor !== raw)
        return { commits: 0, events: 0, deferred: true }
      const commitStatement = database.prepare(`
      INSERT INTO activity_git_commits VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, repository_id, oid) DO UPDATE SET
        authored_at = excluded.authored_at, committed_at = excluded.committed_at,
        subject = excluded.subject, message = excluded.message, parents_json = excluded.parents_json,
        paths_json = excluded.paths_json, session_tokens = excluded.session_tokens,
        classification = excluded.classification, complete = excluded.complete
      WHERE excluded.complete > activity_git_commits.complete
    `)
      loaded.forEach((commit) =>
        commitStatement.run(
          project.projectId,
          repositoryId,
          commit.oid,
          commit.authoredAt,
          commit.committedAt,
          commit.subject,
          commit.message,
          JSON.stringify(commit.parents),
          JSON.stringify(commit.paths),
          JSON.stringify(commit.sessionTokens),
          commit.classification,
          Number(commit.complete),
        ),
      )
      const eventStatement = database.prepare(
        'INSERT OR IGNORE INTO activity_git_events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      let events = 0
      observations.forEach(({ key, event }) => {
        events += Number(
          eventStatement.run(
            project.projectId,
            repositoryId,
            key,
            event.occurredAt,
            event.kind,
            event.source,
            event.ref ?? null,
            event.checkoutId ?? null,
            event.oid ?? null,
            event.previousOid ?? null,
            JSON.stringify(event),
          ).changes,
        )
      })
      database
        .prepare(`
      INSERT INTO activity_checkpoints VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, processor, source_key) DO UPDATE SET cursor = excluded.cursor
    `)
        .run(...key, JSON.stringify(snapshot))
      return { commits: loaded.length, events, deferred: false }
    },
  })
  return {
    repositoryId,
    ...result,
    unchanged: false,
    pending: Boolean(result.deferred || frontier.length || unavailable.length),
    reflogGap,
  }
}

async function readGitRepositoryIdentity(props: { root: string; common: string }) {
  const { stdout } = await readGit({
    root: props.root,
    args: [
      'rev-parse',
      '--path-format=absolute',
      '--git-common-dir',
      '--absolute-git-dir',
    ],
  })
  const [common, gitDir] = stdout.trimEnd().split('\n')
  if (!gitDir || (await realpath(common)) !== props.common)
    throw new Error('Git worktree identity changed during collection.')
  return { gitDir }
}

async function inspectGitObjects(props: { root: string; revisions: string[] }) {
  // Command arguments are bounded and consist solely of validated full OIDs.
  const present: string[] = []
  const missing: string[] = []
  for (let index = 0; index < props.revisions.length; index += 2048) {
    const batch = props.revisions.slice(index, index + 2048)
    const { stdout } = await readGit({
      root: props.root,
      args: ['cat-file', '--batch-check=%(objectname) %(objecttype)'],
      input: batch.join('\n') + '\n',
    })
    const objects = new Set(
      stdout
        .split('\n')
        .flatMap((line) => (line.endsWith(' commit') ? [line.split(' ')[0]] : [])),
    )
    batch.forEach((oid) => (objects.has(oid) ? present : missing).push(oid))
  }
  return { present, missing }
}
