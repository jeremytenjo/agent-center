import type { ActivityProject } from '../../../../../../core/activity/projectActivity/projectActivity'
import type { DatabaseSync } from 'node:sqlite'
import { discoverConversation } from '../conversationOpportunities/conversationOpportunities'
import { readKnowledge } from '../../../../../../core/knowledge/readKnowledge/readKnowledge'
import {
  weight,
  storeOpportunity,
  type OpportunityDetails,
} from '../opportunityStore/opportunityStore'
import { redactActivityText } from '../../../../../../core/activity/conversationContext/conversationContext'
import { discoverGitTheme } from '../gitThemeOpportunity/gitThemeOpportunity'
import { meaningful, shortTitle } from '../opportunitySignals/opportunitySignals'

export function projectOpportunity(props: {
  project: ActivityProject
  database: DatabaseSync
  contextKey: string
}) {
  if (props.contextKey.startsWith('git:')) return discoverGitTheme(props)
  if (props.contextKey.startsWith('conversation:')) return discoverConversation(props)
  const context = props.database
    .prepare(
      'SELECT title, feature_id FROM knowledge_contexts WHERE project_id = ? AND id = ?',
    )
    .get(props.project.projectId, props.contextKey)
  const feature = context?.feature_id
    ? String(context.feature_id)
    : props.contextKey.startsWith('feature:')
      ? props.contextKey.slice(8)
      : undefined
  const milestones = featureMilestones({ feature, props })
  const { records, truncated } = readKnowledge({
    project: props.project,
    query: { contextId: props.contextKey, limit: 30 },
  })
  const ranked = records
    .filter(
      (record) =>
        record.status === 'active' &&
        meaningful.has(record.type) &&
        record.confidence !== 'low' &&
        !(
          record.type === 'milestone' &&
          record.sources.every((source) => source.kind === 'git')
        ) &&
        record.provenance !== 'explicit-request' &&
        record.sources.some(
          (source) => (source.currentCompleteness ?? source.completeness) !== 'missing',
        ),
    )
    .sort(
      (left, right) => weight({ record: right }).weight - weight({ record: left }).weight,
    )
  const evidence = ranked.slice(0, 8)
  const recorded = evidence.some((record) =>
    ['verified', 'approved', 'recorded'].includes(record.provenance),
  )
  const hasFinding = evidence.some((record) =>
    ['discovery', 'lesson', 'experiment'].includes(record.type),
  )
  if (!recorded && !hasFinding && evidence.length < 2 && milestones.length === 0)
    return storeOpportunity({
      project: props.project,
      database: props.database,
      contextKey: props.contextKey,
    })
  const lead = evidence[0]
  const approvedMerge = milestones.some((item) => item.kind === 'merged')
  const verified =
    milestones.some((item) => item.kind === 'task-verified') ||
    evidence.some((record) => record.provenance === 'verified')
  const revision = milestones.find((item) => item.subject)
  const milestone = revision ?? milestones[0]
  const subject = revision ? shortTitle({ text: String(revision.subject) }) : undefined
  const topicOnly = !recorded && !milestone
  const name = String(context?.title ?? feature ?? 'Development milestone')
  const title = lead?.title ?? (name === feature ? name.replace(/[-_]+/g, ' ') : name)
  const reasons = [
    ...(approvedMerge ? ['Recorded merge linked to an explicit approval'] : []),
    ...(milestones.some((item) => item.kind === 'task-verified')
      ? ['Recorded implementation verification']
      : []),
    ...(lead
      ? ['Development knowledge includes a ' + lead.type.replaceAll('-', ' ')]
      : []),
  ]
  const limitations = [
    ...(!approvedMerge ? ['No approved merge is linked to this opportunity.'] : []),
    ...(evidence.some((record) => ['proposed', 'inferred'].includes(record.provenance))
      ? ['Some records describe proposals or interpretations.']
      : []),
    ...(truncated ||
    evidence.some((record) =>
      record.sources.some(
        (source) =>
          !['recorded', 'complete_observed_window'].includes(
            source.currentCompleteness ?? source.completeness,
          ),
      ),
    )
      ? ['Source coverage is partial.']
      : []),
  ]
  const details: OpportunityDetails = {
    title: lead?.title ?? String(context?.title ?? feature ?? 'Development milestone'),
    angle:
      lead?.description ??
      'Explain the implementation and what the verification established.',
    reasons,
    limitations,
    formats: [
      'development-update',
      'article',
      'x-post',
      ...(lead?.type === 'discovery' ? ['technical-discovery'] : []),
    ],
    recordIds: evidence.map((record) => record.id),
    milestones: milestones.map((item) => String(item.id)),
    brief: {
      title: shortTitle({ text: title }),
      summary: lead
        ? redactActivityText({ text: lead.description }).text
        : subject
          ? (revision?.kind === 'merged' ? 'Merged change: ' : 'Verified revision: ') +
            subject
          : milestone?.task_id
            ? 'Verification was recorded for task ' +
              String(milestone.task_id) +
              '. The change summary is missing.'
            : 'A feature milestone is recorded. The change summary is missing.',
      angle:
        lead?.type === 'discovery' || lead?.type === 'experiment'
          ? 'Share the finding and where it applies.'
          : subject
            ? 'Explain what the change improves and how it was checked.'
            : undefined,
      source: lead ? 'Development record' : 'Feature milestone',
      evidenceId: lead
        ? 'knowledge:' + lead.id
        : revision
          ? 'git:' + String(revision.oid)
          : milestone
            ? 'milestone:' + String(milestone.id)
            : undefined,
      verification: verified ? 'recorded' : 'unconfirmed',
      merge: approvedMerge ? 'approved' : 'unconfirmed',
      topicOnly,
    },
  }
  return storeOpportunity({
    project: props.project,
    database: props.database,
    contextKey: props.contextKey,
    featureId: feature,
    details,
    priority: topicOnly ? 0 : 3 + Number(approvedMerge) + Number(verified),
    sourceVersions: evidence.map((record) => record.updatedAt),
  })
}

function featureMilestones({
  feature,
  props,
}: {
  feature: string | undefined
  props: { project: ActivityProject; database: DatabaseSync; contextKey: string }
}) {
  return feature
    ? props.database
        .prepare(`
        SELECT event.id, event.kind, event.oid, json_extract(event.evidence_json, '$.taskId') AS task_id,
          (SELECT git.subject FROM activity_git_commits git
           WHERE git.project_id = event.project_id AND git.oid = event.oid
           AND git.classification IN ('implementation', 'mixed')
           ORDER BY git.complete DESC, git.committed_at DESC, git.subject LIMIT 1) AS subject
        FROM activity_git_feature_evidence event
        WHERE event.project_id = ? AND event.feature_id = ?
        AND (event.kind = 'task-verified' OR (event.kind = 'merged' AND json_extract(event.evidence_json,'$.approvalRef') IS NOT NULL))
        ORDER BY (event.kind = 'merged') DESC, event.occurred_at DESC, event.id LIMIT 12
      `)
        .all(props.project.projectId, feature)
    : []
}
