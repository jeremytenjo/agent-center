import { getDatabase } from '../../../database/databaseConnection/databaseConnection'
import { activityDirectoryWitness } from '../../projectActivity/projectActivity'
import { listConversationContext } from '../../conversationContext/conversationContext'
import {
  gitObjectId,
  type GitCommit,
  type GitCorrelationConfidence,
  type GitCorrelationEvidence,
  type GitObservation,
} from '../contract'
import { visibleGitSession } from '../gitCorrelation/gitCorrelation'
import type { GitFeatureEvidence } from '../gitEvidence/gitEvidence'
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
  const feature = props.featureId ?? null
  const revision = props.oid ?? null
  const reference = props.ref ?? null
  const branchTip = props.ref ? snapshot?.refs[props.ref]?.commit : undefined
  const branchHistory =
    branchTip && !historicalRepository
      ? await readGit({
          root: props.repository.root,
          args: [
            'rev-list',
            '--max-count=' + (limit + 1),
            '--missing=print',
            branchTip,
            '--',
          ],
        }).then(
          ({ stdout }) => stdout.trim().split('\n'),
          () => [],
        )
      : undefined
  const branchRevisions = JSON.stringify(
    branchHistory?.filter((oid) => gitObjectId.test(oid)).slice(0, limit) ?? [],
  )
  const conversation = props.conversationId ?? null
  const sessionId = props.sessionId ?? null
  const suggestions = props.suggestionsOnly
    ? "AND link.decision IS NULL AND link.confidence = 'suggested'"
    : ''
  const projectRevisionScope = [project.projectId, repositoryId] as const

  const matchedLinks = database
    .prepare(`
    SELECT link.oid, link.session_id, link.confidence, link.decision, link.decided_at, link.evidence_json,
      json_extract(session.identity_json, '$.conversationId') AS conversation_id,
      json_extract(session.identity_json, '$.featureId') AS feature_id
    FROM activity_git_links AS link
    JOIN activity_sessions AS session ON (session.project_id, session.id) = (link.project_id, link.session_id)
    JOIN activity_git_commits AS commit_row ON
      (commit_row.project_id, commit_row.repository_id, commit_row.oid) = (link.project_id, link.repository_id, link.oid)
    WHERE link.project_id = ? AND link.repository_id = ?
      AND (? IS NULL OR link.oid = ?) AND (? IS NULL OR link.session_id = ?)
      AND (? IS NULL OR json_extract(session.identity_json, '$.conversationId') = ?)
      AND (? IS NULL OR json_extract(session.identity_json, '$.featureId') = ?)
      AND commit_row.committed_at >= ? AND commit_row.committed_at < ?
      AND (? IS NULL OR link.oid IN (SELECT value FROM json_each(?)) OR EXISTS (
        SELECT 1 FROM activity_git_events AS event WHERE event.project_id = link.project_id
        AND event.repository_id = link.repository_id AND event.oid = link.oid AND event.ref = ?
      ))
      ${props.implementationOnly ? "AND commit_row.classification IN ('implementation', 'mixed')" : ''}
      AND ${visibleGitSession} ${suggestions}
    ORDER BY commit_row.committed_at DESC, link.oid, link.session_id LIMIT ?
  `)
    .all(
      ...projectRevisionScope,
      revision,
      revision,
      sessionId,
      sessionId,
      conversation,
      conversation,
      feature,
      feature,
      since,
      until,
      reference,
      branchRevisions,
      reference,
      limit,
    )
  const links = matchedLinks.map((row) => {
    const evidence = JSON.parse(String(row.evidence_json)) as GitCorrelationEvidence[]
    if (row.decision)
      evidence.push({
        source: 'user',
        reference: String(row.decided_at),
        detail: String(row.decision),
      })
    return {
      oid: String(row.oid),
      sessionId: String(row.session_id),
      conversationId: row.conversation_id ? String(row.conversation_id) : undefined,
      featureId: row.feature_id ? String(row.feature_id) : undefined,
      confidence: (row.decision ??
        row.confidence ??
        'unresolved') as GitCorrelationConfidence,
      evidence,
      activities: [
        ...new Set(evidence.flatMap((item) => (item.activity ? [item.activity] : []))),
      ],
    }
  })

  const linkFilter =
    conversation || sessionId || props.suggestionsOnly
      ? JSON.stringify([
          ...new Set(
            links
              .filter((link) => link.confidence !== 'rejected')
              .map((link) => link.oid),
          ),
        ])
      : null
  const commits = database
    .prepare(`
    SELECT * FROM activity_git_commits AS commit_row
    WHERE project_id = ? AND repository_id = ?
      AND committed_at >= ? AND committed_at < ?
      AND (? IS NULL OR oid = ?)
      AND (? IS NULL OR oid IN (SELECT value FROM json_each(?)))
      AND (? IS NULL OR oid IN (SELECT value FROM json_each(?)) OR oid IN (SELECT oid FROM activity_git_events WHERE project_id = commit_row.project_id AND repository_id = commit_row.repository_id AND ref = ?))
      AND (? IS NULL OR
        oid IN (SELECT oid FROM activity_git_feature_evidence WHERE project_id = commit_row.project_id AND feature_id = ?)
        OR oid IN (
          SELECT event.oid FROM activity_git_events AS event
          JOIN activity_git_feature_evidence AS association
            ON association.project_id = event.project_id AND association.kind = 'feature-agent'
            AND event.ref = 'refs/heads/' || json_extract(association.evidence_json, '$.workspace')
          WHERE event.project_id = commit_row.project_id AND event.repository_id = commit_row.repository_id
            AND association.feature_id = ? AND event.kind = 'commit'
        )
        OR oid IN (SELECT value FROM json_each(?))
      )
      ${props.implementationOnly ? "AND classification IN ('implementation', 'mixed')" : ''}
    ORDER BY committed_at DESC, oid LIMIT ?
  `)
    .all(
      ...projectRevisionScope,
      since,
      until,
      revision,
      revision,
      linkFilter,
      linkFilter,
      reference,
      branchRevisions,
      reference,
      feature,
      feature,
      feature,
      JSON.stringify(
        links.filter((link) => link.confidence !== 'rejected').map((link) => link.oid),
      ),
      limit,
    )
    .map(
      (
        row,
      ): GitCommit & { source: 'git-object' } & ReturnType<
          typeof readDeclaredGitSources
        > => ({
        oid: String(row.oid),
        source: 'git-object',
        authoredAt: String(row.authored_at),
        committedAt: String(row.committed_at),
        subject: String(row.subject),
        message: String(row.message),
        parents: JSON.parse(String(row.parents_json)),
        paths: JSON.parse(String(row.paths_json)),
        classification: row.classification as GitCommit['classification'],
        complete: Boolean(row.complete),
        ...readDeclaredGitSources({ message: String(row.message) }),
      }),
    )
  const featureEvidence = database
    .prepare(`
    SELECT id, evidence_json FROM activity_git_feature_evidence
    WHERE project_id = ? AND (? IS NULL OR feature_id = ?)
      AND (? IS NULL OR oid IN (SELECT value FROM json_each(?)))
      AND (? IS NULL OR oid = ? OR EXISTS (
      SELECT 1 FROM json_each(evidence_json, '$.revisions') AS revision WHERE json_extract(revision.value, '$.revision') = ?
    ))
      AND occurred_at >= ? AND occurred_at < ? ORDER BY occurred_at DESC, id LIMIT ?
  `)
    .all(
      project.projectId,
      feature,
      feature,
      linkFilter,
      linkFilter,
      revision,
      revision,
      revision,
      since,
      until,
      limit,
    )
    .map((row) => ({
      ...(JSON.parse(String(row.evidence_json)) as GitFeatureEvidence),
      id: String(row.id),
    }))
  const eventFilter =
    feature ||
    conversation ||
    sessionId ||
    props.suggestionsOnly ||
    props.implementationOnly
      ? JSON.stringify(commits.map((commit) => commit.oid))
      : null
  const events = database
    .prepare(`
    SELECT id, evidence_json FROM activity_git_events
    WHERE project_id = ? AND repository_id = ? AND occurred_at >= ? AND occurred_at < ?
      AND (? IS NULL OR ref = ?) AND (? IS NULL OR oid = ? OR previous_oid = ?)
      AND (? IS NULL OR oid IN (SELECT value FROM json_each(?)))
    ORDER BY occurred_at DESC, id LIMIT ?
  `)
    .all(
      ...projectRevisionScope,
      since,
      until,
      reference,
      reference,
      revision,
      revision,
      revision,
      eventFilter,
      eventFilter,
      limit,
    )
    .map((row) => ({
      ...(JSON.parse(String(row.evidence_json)) as GitObservation),
      id: String(row.id),
    }))
  const contextScopes = new Map(
    links
      .filter((link) => link.conversationId && link.confidence !== 'rejected')
      .map((link) => [JSON.stringify([link.featureId, link.conversationId]), link]),
  )
  const contexts = props.includeContext
    ? [...contextScopes.values()].slice(0, 20).map((link) => ({
        conversationId: link.conversationId!,
        featureId: link.featureId,
        ...listConversationContext({
          project,
          conversationId: link.conversationId!,
          featureId: link.featureId,
          limit: Math.min(limit, 100),
        }),
      }))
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

function readDeclaredGitSources(props: { message: string }) {
  const declarations: {
    oid: string
    operation: 'revert' | 'cherry-pick' | 'squash'
    source: 'commit-message'
  }[] = []
  const squashMessage = /^Squashed commit of the following:$/m.test(props.message)
  props.message.split('\n').forEach((line) => {
    if (declarations.length >= 100) return
    const revert = /^This reverts commit ([0-9a-f]+)[.,]?$/.exec(line)
    const picked = /^\(cherry picked from commit ([0-9a-f]+)\)$/.exec(line)
    const squash = squashMessage ? /^commit ([0-9a-f]+)$/.exec(line) : undefined
    const oid = (revert ?? picked ?? squash)?.[1]
    if (oid && gitObjectId.test(oid))
      declarations.push({
        oid,
        operation: revert ? 'revert' : picked ? 'cherry-pick' : 'squash',
        source: 'commit-message',
      })
  })
  return { declarations }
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
