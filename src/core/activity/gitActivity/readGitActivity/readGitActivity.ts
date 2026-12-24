import { getDatabase } from '../../../database/databaseConnection/databaseConnection'
import { activityDirectoryWitness } from '../../projectActivity/projectActivity'
import { listConversationContext } from '../../conversationContext/conversationContext'
import { gitObjectId } from '../contract'
import {
  queryGitCommits,
  queryGitEvents,
  queryGitFeatureEvidence,
  queryGitLinks,
  type GitActivityLink,
  type GitActivityScope,
} from './utils/gitActivityQueries/gitActivityQueries'
import type { AuthorizedGitRepository } from '../reconcileGitActivity/reconcileGitActivity'
import { readGit } from '../readGitRepository/readGitRepository'

export async function readGitActivity(props: {
  repository: AuthorizedGitRepository
  repositoryId?: string
  oid?: string
  conversationId?: string
  featureId?: string
  sessionId?: string
  ref?: string
  since?: string
  until?: string
  implementationOnly?: boolean
  suggestionsOnly?: boolean
  includeContext?: boolean
  limit?: number
}) {
  if (props.oid && !gitObjectId.test(props.oid))
    throw new Error('Expected a full Git object ID.')
  const { project, common } = props.repository
  const { fingerprint: currentRepositoryId } = await activityDirectoryWitness({
    path: common,
  })
  if (!currentRepositoryId) throw new Error('Git repository identity is unavailable.')
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  const repositories = database
    .prepare(`
    SELECT source_key FROM activity_checkpoints WHERE project_id = ? AND processor = 'git-repository-v1'
    ORDER BY source_key
  `)
    .all(project.projectId)
    .map((row) => String(row.source_key))
  const repositoryId = props.repositoryId ?? currentRepositoryId
  const historicalRepository = repositoryId !== currentRepositoryId
  if (historicalRepository && !repositories.includes(repositoryId))
    throw new Error('Git repository history is outside this activity project.')
  const limit = Math.max(1, Math.min(500, Math.trunc(props.limit ?? 100)))
  const since = props.since ? new Date(props.since).toISOString() : ''
  const until = props.until ? new Date(props.until).toISOString() : '9999-12-31'
  const checkpoint = database
    .prepare(`
    SELECT cursor FROM activity_checkpoints
    WHERE project_id = ? AND processor = 'git-repository-v1' AND source_key = ?
  `)
    .get(project.projectId, repositoryId)
  const snapshot = checkpoint
    ? (JSON.parse(String(checkpoint.cursor)) as {
        refs: Record<string, { oid: string; commit?: string }>
        logs: Record<string, unknown>
        frontier: string[]
        unavailable: string[]
        shallow: string[]
        reflogGap: boolean
      })
    : undefined
  const branchTip = props.ref ? snapshot?.refs[props.ref]?.commit : undefined
  const { branchHistory } = await readBranchHistory({
    root: props.repository.root,
    tip: historicalRepository ? undefined : branchTip,
    limit,
  })
  const branchRevisions = JSON.stringify(
    branchHistory?.filter((oid) => gitObjectId.test(oid)).slice(0, limit) ?? [],
  )
  const scope: GitActivityScope = {
    database,
    projectId: project.projectId,
    repositoryId,
    since,
    until,
    revision: props.oid ?? null,
    reference: props.ref ?? null,
    branchRevisions,
    feature: props.featureId ?? null,
    conversation: props.conversationId ?? null,
    sessionId: props.sessionId ?? null,
    limit,
    implementationOnly: props.implementationOnly,
    suggestionsOnly: props.suggestionsOnly,
  }
  const { links } = queryGitLinks({ scope })
  const linkedRevisions = links
    .filter((link) => link.confidence !== 'rejected')
    .map((link) => link.oid)
  const linkFilter =
    scope.conversation || scope.sessionId || props.suggestionsOnly
      ? JSON.stringify([...new Set(linkedRevisions)])
      : null
  const { commits } = queryGitCommits({
    scope,
    linkFilter,
    linkedRevisions: JSON.stringify(linkedRevisions),
  })
  const { featureEvidence } = queryGitFeatureEvidence({ scope, linkFilter })
  const eventFilter =
    scope.feature ||
    scope.conversation ||
    scope.sessionId ||
    props.suggestionsOnly ||
    props.implementationOnly
      ? JSON.stringify(commits.map((commit) => commit.oid))
      : null
  const { events } = queryGitEvents({ scope, eventFilter })
  const contexts = props.includeContext
    ? linkedContexts({ project, links, limit }).contexts
    : undefined
  return {
    repositoryId,
    projectId: project.projectId,
    repositories,
    historicalRepository,
    commits,
    links,
    events,
    featureEvidence,
    contexts,
    refs: snapshot?.refs,
    coverage: {
      indexed: Boolean(snapshot),
      pending: Boolean(snapshot?.frontier.length || snapshot?.unavailable.length),
      shallowBoundaries: snapshot?.shallow ?? [],
      unavailable: snapshot?.unavailable ?? [],
      reflogGap: Boolean(snapshot?.reflogGap),
      retainedReflogs: Object.keys(snapshot?.logs ?? {}).length,
      unresolved: Boolean(
        props.oid && !links.some((link) => link.confidence !== 'rejected'),
      ),
      refHistory: branchTip
        ? {
            tip: branchTip,
            complete: Boolean(
              branchHistory?.length &&
              branchHistory.length <= limit &&
              !snapshot?.shallow.length &&
              branchHistory.every((oid) => gitObjectId.test(oid)),
            ),
          }
        : undefined,
      reachability: historicalRepository
        ? ('historical-snapshot' as const)
        : ('query-current-git-refs' as const),
    },
  }
}

export async function readGitRevisionRange(props: {
  repository: AuthorizedGitRepository
  from: string
  to: string
  limit?: number
}) {
  if (![props.from, props.to].every((oid) => gitObjectId.test(oid)))
    throw new Error('Expected full Git object IDs for the revision range.')
  const limit = Math.max(1, Math.min(1000, Math.trunc(props.limit ?? 250)))
  const [history, shallow] = await Promise.all([
    readGit({
      root: props.repository.root,
      args: [
        'rev-list',
        '--topo-order',
        '--missing=print',
        '--max-count=' + (limit + 1),
        props.from + '..' + props.to,
        '--',
      ],
    }),
    readGit({
      root: props.repository.root,
      args: ['rev-parse', '--is-shallow-repository'],
    }),
  ])
  const lines = history.stdout.trim().split('\n')
  const revisions = lines.filter((line) => gitObjectId.test(line))
  const unavailable = lines
    .filter((line) => line.startsWith('?'))
    .map((line) => line.slice(1))
  return {
    revisions: revisions.slice(0, limit),
    unavailable,
    complete:
      revisions.length <= limit &&
      !unavailable.length &&
      shallow.stdout.trim() === 'false',
  }
}

export async function readGitRevisionReachability(props: {
  repository: AuthorizedGitRepository
  oid: string
}) {
  if (!gitObjectId.test(props.oid)) throw new Error('Expected a full Git object ID.')
  const { stdout: object } = await readGit({
    root: props.repository.root,
    args: ['cat-file', '--batch-check=%(objecttype)'],
    input: props.oid + '\n',
  })
  if (object.trim() !== 'commit')
    return { available: false, refs: [] as string[], complete: false }
  const [current, shallow] = await Promise.all([
    readGit({
      root: props.repository.root,
      args: [
        'for-each-ref',
        '--contains=' + props.oid,
        '--format=%(refname)',
        'refs/heads',
        'refs/remotes',
        'refs/tags',
      ],
    }),
    readGit({
      root: props.repository.root,
      args: ['rev-parse', '--is-shallow-repository'],
    }),
  ])
  return {
    available: true,
    refs: current.stdout.trim().split('\n').filter(Boolean),
    complete: shallow.stdout.trim() === 'false',
  }
}

export async function readGitRevisionDiff(props: {
  repository: AuthorizedGitRepository
  from: string
  to: string
}) {
  if (![props.from, props.to].every((oid) => gitObjectId.test(oid)))
    throw new Error('Expected two full Git object IDs.')
  const { stdout } = await readGit({
    root: props.repository.root,
    args: [
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      props.from,
      props.to,
      '--',
    ],
  })
  return { diff: stdout }
}

async function readBranchHistory(props: {
  root: string
  tip?: string
  limit: number
}): Promise<{ branchHistory?: string[] }> {
  if (!props.tip) return {}
  return {
    branchHistory: await readGit({
      root: props.root,
      args: [
        'rev-list',
        '--max-count=' + (props.limit + 1),
        '--missing=print',
        props.tip,
        '--',
      ],
    }).then(
      ({ stdout }) => stdout.trim().split('\n'),
      () => [],
    ),
  }
}

/** Conversation context for up to 20 conversations the links connect to commits. */
function linkedContexts(props: {
  project: AuthorizedGitRepository['project']
  links: GitActivityLink[]
  limit: number
}) {
  const scopes = new Map(
    props.links
      .filter((link) => link.conversationId && link.confidence !== 'rejected')
      .map((link) => [JSON.stringify([link.featureId, link.conversationId]), link]),
  )
  return {
    contexts: [...scopes.values()].slice(0, 20).map((link) => ({
      conversationId: link.conversationId!,
      featureId: link.featureId,
      ...listConversationContext({
        project: props.project,
        conversationId: link.conversationId!,
        featureId: link.featureId,
        limit: Math.min(props.limit, 100),
      }),
    })),
  }
}
