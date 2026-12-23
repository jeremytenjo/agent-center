import { activityKey, ActivityProject } from '../../projectActivity/projectActivity'
import { getDatabase } from '../../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../database/runTransaction/runTransaction'
import type { DevelopmentSession } from '../../../../schemas/activity.schema'
import {
  gitObjectId,
  type GitCorrelationConfidence,
  type GitCorrelationEvidence,
  type GitObservation,
} from '../contract'
import type { AuthorizedGitRepository } from '../reconcileGitActivity/reconcileGitActivity'
import type { StatementSync, SQLOutputValue, DatabaseSync } from 'node:sqlite'

export const visibleGitSession = `NOT EXISTS (
  SELECT 1 FROM activity_conversation_deletions AS deleted
  WHERE deleted.project_id = session.project_id
  AND deleted.conversation_id = json_extract(session.identity_json, '$.conversationId')
  AND (deleted.feature_scope = COALESCE(json_extract(session.identity_json, '$.featureId'), '')
       OR deleted.conversation_id LIKE 'external:%')
)`

type Candidate = {
  id: string
  confidence: GitCorrelationConfidence
  evidence: GitCorrelationEvidence[]
}

export async function correlateGitActivity(props: {
  repository: AuthorizedGitRepository
  repositoryId: string
}) {
  const { project } = props.repository
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  const checkpoint = database.prepare(`
    SELECT cursor FROM activity_checkpoints WHERE project_id = ? AND processor = 'git-correlation-v1' AND source_key = ?
  `)
  const raw = checkpoint.get(project.projectId, props.repositoryId)?.cursor
  const previous = raw
    ? (JSON.parse(String(raw)) as {
        row: number
        sessions: number
        activity: number
        git: number
        feature: number
      })
    : undefined
  const stamp = database
    .prepare(`
    SELECT
    (SELECT COALESCE(MAX(rowid),0) FROM activity_sessions WHERE project_id = ?) AS sessions,
    (SELECT COALESCE(MAX(rowid),0) FROM activity_events WHERE project_id = ? AND event_type = 'file_changes') AS activity,
    (SELECT COALESCE(MAX(rowid),0) FROM activity_git_feature_evidence WHERE project_id = ? AND kind IN ('task-claimed', 'evaluation')) AS feature,
    (SELECT COALESCE(MAX(rowid),0) FROM activity_git_events WHERE project_id = ? AND repository_id = ?) AS git
  `)
    .get(
      project.projectId,
      project.projectId,
      project.projectId,
      project.projectId,
      props.repositoryId,
    )!
  const commits = database
    .prepare(`
    SELECT rowid, oid, paths_json, session_tokens FROM activity_git_commits
    WHERE project_id = ? AND repository_id = ? AND rowid > ? ORDER BY rowid LIMIT 250
  `)
    .all(project.projectId, props.repositoryId, previous?.row ?? 0)
  const changedInputs =
    previous &&
    (previous.sessions !== stamp.sessions ||
      previous.activity !== stamp.activity ||
      previous.git !== stamp.git ||
      previous.feature !== stamp.feature)
  if (!commits.length && !changedInputs) return { correlations: 0 }
  const rows = new Map(commits.map((row) => [String(row.oid), row]))
  if (changedInputs)
    refreshCorrelationInputs({ database, project, props, rows, previous, stamp })
  const byToken = database.prepare(`
    SELECT id FROM activity_sessions AS session WHERE project_id = ? AND ${visibleGitSession}
    AND (session.id = ? OR json_extract(identity_json, '$.conversationId') = ?)
    LIMIT 2
  `)
  const byNative = database.prepare(`
    SELECT id FROM activity_sessions AS session WHERE project_id = ? AND ${visibleGitSession}
    AND json_extract(identity_json, '$.harness') = ? AND json_extract(identity_json, '$.nativeSessionId') = ?
    LIMIT 2
  `)
  const operations = database.prepare(`
    SELECT id, evidence_json FROM activity_git_events
    WHERE project_id = ? AND repository_id = ? AND oid = ? AND kind = 'commit' AND source = 'git-reflog'
    ORDER BY occurred_at LIMIT 64
  `)
  const workspaceCandidates = database.prepare(`
    SELECT session.id, session.identity_json,
    (SELECT evidence.id FROM activity_events AS evidence
      WHERE evidence.project_id = session.project_id AND evidence.session_id = session.id
      AND evidence.event_type = 'file_changes' AND evidence.occurred_at BETWEEN ? AND ?
      AND (
        (json_extract(evidence.event_json, '$.reference.kind') = 'workspace_file'
          AND json_extract(evidence.event_json, '$.reference.id') IN (SELECT value FROM json_each(?)))
        OR (json_extract(evidence.event_json, '$.reference.kind') = 'workspace_file_fingerprint'
          AND json_extract(evidence.event_json, '$.reference.id') IN (SELECT value FROM json_each(?)))
      )
      LIMIT 1) AS file_event
    FROM activity_sessions AS session
    WHERE session.project_id = ? AND ${visibleGitSession}
      AND json_extract(session.identity_json, '$.workspaceId') = ?
      AND session.started_at BETWEEN ? AND ?
    ORDER BY session.started_at DESC LIMIT 200
  `)
  const taskClaim = database.prepare(`
    SELECT source_ref FROM activity_git_feature_evidence
    WHERE project_id = ? AND feature_id = ? AND kind = 'task-claimed' AND occurred_at BETWEEN ? AND ?
    AND json_extract(evidence_json, '$.taskId') = ? AND json_extract(evidence_json, '$.planVersion') = ?
    AND (json_extract(evidence_json, '$.session') IN (?, ?, ?) OR
      (json_extract(evidence_json, '$.actor') = ? AND EXISTS (
        SELECT 1 FROM activity_git_feature_evidence AS ownership
        WHERE ownership.project_id = activity_git_feature_evidence.project_id
          AND ownership.feature_id = activity_git_feature_evidence.feature_id
          AND ownership.kind = 'feature-agent'
          AND json_extract(ownership.evidence_json, '$.agentId') = ?
          AND json_extract(ownership.evidence_json, '$.workspace') = ?
      ))) LIMIT 1
  `)
  const evaluationSessions = database.prepare(`
    SELECT session.id, evaluation.source_ref FROM activity_git_feature_evidence AS evaluation
    JOIN activity_sessions AS session ON session.project_id = evaluation.project_id
      AND json_extract(session.identity_json, '$.featureId') = evaluation.feature_id
      AND session.id = json_extract(evaluation.evidence_json, '$.session')
    WHERE evaluation.project_id = ? AND evaluation.oid = ? AND evaluation.kind = 'evaluation'
      AND ${visibleGitSession} LIMIT 200
  `)
  const batches = new Map<string, Candidate[]>()
  for (const [oid, row] of rows) {
    const candidates = new Map<string, Candidate>()
    const tokens = JSON.parse(String(row.session_tokens)) as string[]
    matchSessionTokens({ tokens, byNative, project, byToken, candidates, oid })
    evaluationSessions.all(project.projectId, oid).forEach((match) => {
      const id = String(match.id)
      const evidence: GitCorrelationEvidence = {
        source: 'feature-state',
        reference: String(match.source_ref),
        detail: 'Evaluation record names this revision and session',
        activity: 'review',
      }
      const prior = candidates.get(id)
      if (prior) prior.evidence.push(evidence)
      else candidates.set(id, { id, confidence: 'observed', evidence: [evidence] })
    })
    matchOperationEvidence({
      operations,
      project,
      props,
      oid,
      row,
      workspaceCandidates,
      taskClaim,
      candidates,
    })
    if (candidates.size) batches.set(oid, [...candidates.values()])
  }

  const { result } = persistCorrelations({
    database,
    checkpoint,
    project,
    props,
    raw,
    batches,
    stamp,
    commits,
    previous,
  })
  return { correlations: result }
}

function matchSessionTokens({
  tokens,
  byNative,
  project,
  byToken,
  candidates,
  oid,
}: {
  tokens: string[]
  byNative: StatementSync
  project: ActivityProject
  byToken: StatementSync
  candidates: Map<string, Candidate>
  oid: string
}) {
  tokens.forEach((token) => {
    const native = /^(codex|claude-code):(.+)$/.exec(token)
    const matches = native
      ? byNative.all(project.projectId, native[1], native[2])
      : byToken.all(project.projectId, token, token)
    if (matches.length === 1) {
      const id = String(matches[0].id)
      candidates.set(id, {
        id,
        confidence: 'explicit',
        evidence: [
          {
            source: 'git-commit',
            reference: oid,
            detail: 'Agent-Center-Session trailer',
          },
          { source: 'development-session', reference: id },
        ],
      })
    }
  })
}
function refreshCorrelationInputs({
  database,
  project,
  props,
  rows,
  previous,
  stamp,
}: {
  database: DatabaseSync
  project: ActivityProject
  props: { repository: AuthorizedGitRepository; repositoryId: string }
  rows: Map<string, Record<string, SQLOutputValue>>
  previous: {
    row: number
    sessions: number
    activity: number
    git: number
    feature: number
  }
  stamp: Record<string, SQLOutputValue>
}) {
  // Recent ref and file evidence can arrive after the commit was indexed.
  database
    .prepare(`
      SELECT rowid, oid, paths_json, session_tokens FROM activity_git_commits
      WHERE project_id = ? AND repository_id = ? ORDER BY committed_at DESC LIMIT 250
    `)
    .all(project.projectId, props.repositoryId)
    .forEach((row) => rows.set(String(row.oid), row))
  if (previous.sessions !== stamp.sessions) {
    // Parsed trailers are indexed only once. Revisit older declarations that
    // an incoming session can resolve, regardless of the commit's age.
    database
      .prepare(`
        WITH new_tokens(token) AS (
          SELECT id FROM activity_sessions WHERE project_id = ? AND rowid > ?
          UNION SELECT json_extract(identity_json, '$.conversationId')
            FROM activity_sessions WHERE project_id = ? AND rowid > ?
          UNION SELECT json_extract(identity_json, '$.harness') || ':' || json_extract(identity_json, '$.nativeSessionId')
            FROM activity_sessions WHERE project_id = ? AND rowid > ?
        )
        SELECT commit_row.rowid, oid, paths_json, session_tokens
        FROM activity_git_commits AS commit_row
        WHERE project_id = ? AND repository_id = ? AND session_tokens <> '[]'
          AND EXISTS (SELECT 1 FROM json_each(session_tokens) WHERE value IN (SELECT token FROM new_tokens))
      `)
      .all(
        project.projectId,
        previous.sessions,
        project.projectId,
        previous.sessions,
        project.projectId,
        previous.sessions,
        project.projectId,
        props.repositoryId,
      )
      .forEach((row) => rows.set(String(row.oid), row))
  }
}
function persistCorrelations({
  database,
  checkpoint,
  project,
  props,
  raw,
  batches,
  stamp,
  commits,
  previous,
}: {
  database: DatabaseSync
  checkpoint: StatementSync
  project: ActivityProject
  props: { repository: AuthorizedGitRepository; repositoryId: string }
  raw: SQLOutputValue | undefined
  batches: Map<string, Candidate[]>
  stamp: Record<string, SQLOutputValue>
  commits: Record<string, SQLOutputValue>[]
  previous:
    | { row: number; sessions: number; activity: number; git: number; feature: number }
    | undefined
}) {
  return runTransaction({
    database,
    run: () => {
      if (checkpoint.get(project.projectId, props.repositoryId)?.cursor !== raw) return 0
      const insert = database.prepare(`
      INSERT INTO activity_git_links (project_id, repository_id, oid, session_id, confidence, evidence_json)
      SELECT ?, ?, ?, session.id, ?, ? FROM activity_sessions AS session
      WHERE session.project_id = ? AND session.id = ? AND ${visibleGitSession}
      ON CONFLICT(project_id, repository_id, oid, session_id) DO UPDATE SET
        confidence = excluded.confidence, evidence_json = excluded.evidence_json
      WHERE activity_git_links.decision IS NULL AND (
        activity_git_links.confidence = excluded.confidence OR
        activity_git_links.confidence = 'suggested' OR
        (activity_git_links.confidence = 'strongly-inferred' AND excluded.confidence IN ('observed', 'explicit')) OR
        (activity_git_links.confidence = 'observed' AND excluded.confidence = 'explicit')
      )
      AND activity_git_links.evidence_json <> excluded.evidence_json
    `)
      let changes = 0
      batches.forEach((candidates, oid) =>
        candidates.forEach((candidate) => {
          changes += Number(
            insert.run(
              project.projectId,
              props.repositoryId,
              oid,
              candidate.confidence,
              JSON.stringify(candidate.evidence),
              project.projectId,
              candidate.id,
            ).changes,
          )
        }),
      )
      database
        .prepare(`
      INSERT INTO activity_checkpoints VALUES (?, 'git-correlation-v1', ?, ?)
      ON CONFLICT(project_id, processor, source_key) DO UPDATE SET cursor = excluded.cursor
    `)
        .run(
          project.projectId,
          props.repositoryId,
          JSON.stringify({
            ...stamp,
            row: Number(commits.at(-1)?.rowid ?? previous?.row ?? 0),
          }),
        )
      return changes
    },
  })
}
function matchOperationEvidence({
  operations,
  project,
  props,
  oid,
  row,
  workspaceCandidates,
  taskClaim,
  candidates,
}: {
  operations: StatementSync
  project: ActivityProject
  props: { repository: AuthorizedGitRepository; repositoryId: string }
  oid: string
  row: Record<string, SQLOutputValue>
  workspaceCandidates: StatementSync
  taskClaim: StatementSync
  candidates: Map<string, Candidate>
}) {
  operations.all(project.projectId, props.repositoryId, oid).forEach((operation) => {
    const event = JSON.parse(String(operation.evidence_json)) as GitObservation
    const workspace =
      event.checkoutId ??
      (event.ref?.startsWith('refs/heads/') ? event.ref.slice(11) : undefined)
    if (!workspace) return
    const time = Date.parse(event.occurredAt)
    const recent = new Date(time - 8 * 3600000).toISOString()
    const after = new Date(time + 15 * 60000).toISOString()
    const paths = String(row.paths_json ?? '[]')
    const fingerprints = JSON.stringify(
      (JSON.parse(paths) as string[]).map((path) => activityKey({ parts: [path] })),
    )
    workspaceCandidates
      .all(
        recent,
        after,
        paths,
        fingerprints,
        project.projectId,
        workspace,
        recent,
        event.occurredAt,
      )
      .forEach((match) => {
        const session = JSON.parse(String(match.identity_json)) as DevelopmentSession
        const id = String(match.id)
        const claim =
          session.featureId && session.taskId && session.planVersion
            ? taskClaim.get(
                project.projectId,
                session.featureId,
                recent,
                event.occurredAt,
                session.taskId,
                session.planVersion,
                id,
                session.runId ?? '',
                session.nativeSessionId ?? '',
                session.agentId ?? '',
                session.agentId ?? '',
                workspace,
              )
            : undefined
        if (!match.file_event && !claim) return
        if (candidates.has(id) && candidates.get(id)?.confidence !== 'suggested') return
        const evidence: GitCorrelationEvidence[] = [
          {
            source: 'git-reflog',
            reference: String(operation.id),
            detail: 'Commit operation in the same checkout or branch',
          },
          { source: 'development-session', reference: id },
        ]
        if (match.file_event)
          evidence.push({
            source: 'activity-event',
            reference: String(match.file_event),
            detail: 'Changed file overlap',
            activity: 'implementation',
          })
        if (claim)
          evidence.push({
            source: 'feature-state',
            reference: String(claim.source_ref),
            detail: 'Matching task claim and plan version',
            activity: 'implementation',
          })
        candidates.set(id, {
          id,
          confidence:
            claim || (match.file_event && !event.checkoutId)
              ? 'strongly-inferred'
              : 'suggested',
          evidence,
        })
      })
  })
}
export function decideGitCorrelation(props: {
  repository: AuthorizedGitRepository
  repositoryId: string
  oid: string
  sessionId: string
  decision: 'user-confirmed' | 'rejected'
  replacementSessionId?: string
}) {
  if (!gitObjectId.test(props.oid) || !/^[0-9a-f]{64}$/.test(props.repositoryId))
    throw new Error('Expected a Git repository ID and full revision.')
  if (
    props.replacementSessionId &&
    (props.decision !== 'rejected' || props.replacementSessionId === props.sessionId)
  )
    throw new Error('Correct a link by rejecting it and identifying a different session.')
  const { project } = props.repository
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  if (
    !database
      .prepare(`SELECT 1 FROM activity_checkpoints
    WHERE project_id = ? AND processor = 'git-repository-v1' AND source_key = ?`)
      .get(project.projectId, props.repositoryId)
  )
    throw new Error('Git repository is outside the activity project.')
  const statement = database.prepare(`
    INSERT INTO activity_git_links (project_id, repository_id, oid, session_id, decision, decided_at, evidence_json)
    SELECT ?, ?, ?, session.id, ?, ?, '[]' FROM activity_sessions AS session
    WHERE session.project_id = ? AND session.id = ? AND ${visibleGitSession}
    ON CONFLICT(project_id, repository_id, oid, session_id) DO UPDATE SET decision = excluded.decision, decided_at = excluded.decided_at
  `)
  const occurredAt = new Date().toISOString()
  return runTransaction({
    database,
    run: () => {
      const changed = statement.run(
        project.projectId,
        props.repositoryId,
        props.oid,
        props.decision,
        occurredAt,
        project.projectId,
        props.sessionId,
      ).changes
      if (!changed) throw new Error('The session is unavailable.')
      if (props.replacementSessionId) {
        const replacement = statement.run(
          project.projectId,
          props.repositoryId,
          props.oid,
          'user-confirmed',
          occurredAt,
          project.projectId,
          props.replacementSessionId,
        )
        if (!replacement.changes)
          throw new Error('The replacement session is unavailable.')
      }
      return { occurredAt }
    },
  }).result
}
