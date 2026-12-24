import {
  gitObjectId,
  type GitCommit,
  type GitCorrelationConfidence,
  type GitCorrelationEvidence,
  type GitObservation,
} from '../../../contract'
import { visibleGitSession } from '../../../gitCorrelation/gitCorrelation'
import type { GitFeatureEvidence } from '../../../gitEvidence/gitEvidence'
import type { getDatabase } from '../../../../../database/databaseConnection/databaseConnection'

/** The filters one Git activity read applies to every query. `null` means no filter. */
export type GitActivityScope = {
  database: ReturnType<typeof getDatabase>['database']
  projectId: string
  repositoryId: string
  since: string
  until: string
  revision: string | null
  reference: string | null
  branchRevisions: string
  feature: string | null
  conversation: string | null
  sessionId: string | null
  limit: number
  implementationOnly?: boolean
  suggestionsOnly?: boolean
}

export type GitActivityLink = {
  oid: string
  sessionId: string
  conversationId?: string
  featureId?: string
  confidence: GitCorrelationConfidence
  evidence: GitCorrelationEvidence[]
  activities: string[]
}

/** Commit-to-session links, with a person's decision added as the last piece of evidence. */
export function queryGitLinks(props: { scope: GitActivityScope }): {
  links: GitActivityLink[]
} {
  const { scope } = props
  const suggestions = scope.suggestionsOnly
    ? "AND link.decision IS NULL AND link.confidence = 'suggested'"
    : ''
  const rows = scope.database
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
      ${scope.implementationOnly ? "AND commit_row.classification IN ('implementation', 'mixed')" : ''}
      AND ${visibleGitSession} ${suggestions}
    ORDER BY commit_row.committed_at DESC, link.oid, link.session_id LIMIT ?
  `)
    .all(
      scope.projectId,
      scope.repositoryId,
      scope.revision,
      scope.revision,
      scope.sessionId,
      scope.sessionId,
      scope.conversation,
      scope.conversation,
      scope.feature,
      scope.feature,
      scope.since,
      scope.until,
      scope.reference,
      scope.branchRevisions,
      scope.reference,
      scope.limit,
    )
  return {
    links: rows.map((row) => {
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
    }),
  }
}

export type GitActivityCommit = GitCommit & { source: 'git-object' } & ReturnType<
    typeof readDeclaredGitSources
  >

export function queryGitCommits(props: {
  scope: GitActivityScope
  linkFilter: string | null
  linkedRevisions: string
}): { commits: GitActivityCommit[] } {
  const { scope, linkFilter } = props
  const rows = scope.database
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
      ${scope.implementationOnly ? "AND classification IN ('implementation', 'mixed')" : ''}
    ORDER BY committed_at DESC, oid LIMIT ?
  `)
    .all(
      scope.projectId,
      scope.repositoryId,
      scope.since,
      scope.until,
      scope.revision,
      scope.revision,
      linkFilter,
      linkFilter,
      scope.reference,
      scope.branchRevisions,
      scope.reference,
      scope.feature,
      scope.feature,
      scope.feature,
      props.linkedRevisions,
      scope.limit,
    )
  return {
    commits: rows.map((row): GitActivityCommit => ({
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
    })),
  }
}

export function queryGitFeatureEvidence(props: {
  scope: GitActivityScope
  linkFilter: string | null
}): { featureEvidence: (GitFeatureEvidence & { id: string })[] } {
  const { scope, linkFilter } = props
  const rows = scope.database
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
      scope.projectId,
      scope.feature,
      scope.feature,
      linkFilter,
      linkFilter,
      scope.revision,
      scope.revision,
      scope.revision,
      scope.since,
      scope.until,
      scope.limit,
    )
  return {
    featureEvidence: rows.map((row) => ({
      ...(JSON.parse(String(row.evidence_json)) as GitFeatureEvidence),
      id: String(row.id),
    })),
  }
}

export function queryGitEvents(props: {
  scope: GitActivityScope
  eventFilter: string | null
}): { events: (GitObservation & { id: string })[] } {
  const { scope, eventFilter } = props
  const rows = scope.database
    .prepare(`
    SELECT id, evidence_json FROM activity_git_events
    WHERE project_id = ? AND repository_id = ? AND occurred_at >= ? AND occurred_at < ?
      AND (? IS NULL OR ref = ?) AND (? IS NULL OR oid = ? OR previous_oid = ?)
      AND (? IS NULL OR oid IN (SELECT value FROM json_each(?)))
    ORDER BY occurred_at DESC, id LIMIT ?
  `)
    .all(
      scope.projectId,
      scope.repositoryId,
      scope.since,
      scope.until,
      scope.reference,
      scope.reference,
      scope.revision,
      scope.revision,
      scope.revision,
      eventFilter,
      eventFilter,
      scope.limit,
    )
  return {
    events: rows.map((row) => ({
      ...(JSON.parse(String(row.evidence_json)) as GitObservation),
      id: String(row.id),
    })),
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
