import type { opportunityStatus } from '../../../../../../schemas/contentGeneration.schema'
import type { SQLOutputValue, DatabaseSync } from 'node:sqlite'
import type { KnowledgeRecord } from '../../../../../../schemas/knowledge.schema'
import {
  type ActivityProject,
  activityKey,
} from '../../../../../../core/activity/projectActivity/projectActivity'

type OpportunityBrief = {
  title: string
  summary: string
  angle?: string
  source: 'Development record' | 'Feature milestone' | 'Git revision' | 'Conversation'
  evidenceId?: string
  verification: 'recorded' | 'unconfirmed'
  merge: 'approved' | 'unconfirmed'
  topicOnly: boolean
}

export type OpportunityDetails = {
  title: string
  angle: string
  reasons: string[]
  limitations: string[]
  formats: string[]
  recordIds: string[]
  milestones: string[]
  revisions?: string[]
  conversation?: { id: string; featureId?: string; source: string }
  brief?: OpportunityBrief
}

export type Opportunity = OpportunityDetails & {
  id: string
  projectId: string
  contextKey: string
  featureId?: string
  fingerprint: string
  status: typeof opportunityStatus._output
  createdAt: string
  updatedAt: string
}

export function opportunityFromRow(props: {
  row: Record<string, SQLOutputValue>
}): Opportunity {
  return {
    ...(JSON.parse(String(props.row.data)) as OpportunityDetails),
    id: String(props.row.id),
    projectId: String(props.row.project_id),
    contextKey: String(props.row.context_key),
    featureId: props.row.feature_id ? String(props.row.feature_id) : undefined,
    fingerprint: String(props.row.fingerprint),
    status: props.row.status as Opportunity['status'],
    createdAt: String(props.row.created_at),
    updatedAt: String(props.row.updated_at),
  }
}

export function weight(props: { record: KnowledgeRecord }) {
  return {
    weight:
      (props.record.provenance === 'verified' || props.record.provenance === 'approved'
        ? 4
        : 0) +
      (props.record.type === 'discovery' || props.record.type === 'lesson' ? 2 : 0) +
      (props.record.confidence === 'high' ? 2 : 0),
  }
}

export function storeOpportunity(props: {
  database: DatabaseSync
  project: ActivityProject
  contextKey: string
  featureId?: string
  details?: OpportunityDetails
  priority?: number
  sourceVersions?: string[]
}) {
  const previous = props.database
    .prepare(
      "SELECT id, fingerprint, json_type(data, '$.brief') AS brief FROM content_opportunities WHERE project_id = ? AND context_key = ?",
    )
    .get(props.project.projectId, props.contextKey)
  if (!props.details) {
    if (previous?.fingerprint)
      props.database
        .prepare(
          "UPDATE content_opportunities SET fingerprint = '', data = '{}' WHERE project_id = ? AND id = ?",
        )
        .run(props.project.projectId, previous.id)
    return { changed: previous?.fingerprint ? 1 : 0 }
  }
  const fingerprint = activityKey({
    parts: [JSON.stringify(props.details), ...(props.sourceVersions ?? [])],
  })
  if (previous?.fingerprint === fingerprint) return { changed: 0 }
  const now = new Date().toISOString()
  props.database
    .prepare(`
    INSERT INTO content_opportunities (project_id, id, context_key, feature_id, fingerprint, priority, created_at, updated_at, data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id, id) DO UPDATE SET fingerprint = excluded.fingerprint,
      feature_id = excluded.feature_id, priority = excluded.priority,
      updated_at = CASE WHEN ? THEN content_opportunities.updated_at ELSE excluded.updated_at END,
      data = excluded.data
  `)
    .run(
      props.project.projectId,
      previous?.id ?? activityKey({ parts: [props.project.projectId, props.contextKey] }),
      props.contextKey,
      props.featureId ?? null,
      fingerprint,
      props.priority ?? 1,
      now,
      now,
      JSON.stringify(props.details),
      Number(Boolean(previous?.fingerprint && !previous.brief)),
    )
  return { changed: 1 }
}
