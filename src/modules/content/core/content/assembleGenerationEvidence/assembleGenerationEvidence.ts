import type {
  GenerationFact,
  GenerationFactSource,
  GenerationInput,
} from '../../../../../schemas/contentGeneration.schema'
import { knowledgeContextId } from '../../../../../schemas/knowledge.schema'
import { featureIdSchema } from '../../../../../schemas/ids'
import { gitObjectId } from '../../../../../core/activity/gitActivity/contract'
import { gitFeatureEvidenceSchema } from '../../../../../core/activity/gitActivity/gitEvidence/gitEvidence'
import {
  readGit,
  readGitCommits,
  readShallowBoundaries,
} from '../../../../../core/activity/gitActivity/readGitRepository/readGitRepository'
import {
  listConversationContext,
  readConversationCompleteness,
  redactActivityText,
} from '../../../../../core/activity/conversationContext/conversationContext'
import {
  activityKey,
  type ActivityProject,
} from '../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { readKnowledge } from '../../../../../core/knowledge/readKnowledge/readKnowledge'
import { relative, sep } from 'node:path'
import { resolveFeaturesRoot } from '../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { loadContent } from '../contentIndex/contentIndex'
import {
  opportunityFromRow,
  discoverContentOpportunities,
} from '../discoverContentOpportunities/discoverContentOpportunities'
import { contentError } from '../contentRepository/utils/contentFiles'

export async function assembleGenerationEvidence(props: {
  project: ActivityProject
  sources: GenerationInput['sources']
  changelog: boolean
  includeFactSources?: boolean
}) {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const projectId = props.project.projectId
  discoverContentOpportunities({ project: props.project })
  const contextIds = new Set(props.sources.contextIds)
  const recordIds = new Set(props.sources.recordIds)
  const featureIds = new Set(props.sources.featureIds)
  const revisions = new Set(props.sources.revisions)
  const conversationSources: { id: string; featureId?: string; selected: boolean }[] = []
  if (props.sources.conversationId)
    conversationSources.push({
      id: props.sources.conversationId,
      featureId:
        props.sources.featureIds.length === 1 ? props.sources.featureIds[0] : undefined,
      selected: true,
    })
  const automaticRecap = props.sources.recap
    ? database
        .prepare(`
      SELECT id FROM content_opportunities AS opportunity
      WHERE project_id = ? AND fingerprint <> '' AND status IN ('suggested', 'selected', 'converted')
        AND NOT EXISTS (SELECT 1 FROM content_opportunity_queue q WHERE q.project_id = opportunity.project_id
          AND q.context_key = opportunity.context_key)
      ORDER BY updated_at DESC, priority DESC, id LIMIT 6
    `)
        .all(projectId)
        .map((row) => String(row.id))
    : []
  const opportunities = [...new Set([...props.sources.opportunityIds, ...automaticRecap])]
    .slice(0, 8)
    .map((id) => {
      const row = database
        .prepare(`
      SELECT * FROM content_opportunities AS opportunity WHERE project_id = ? AND id = ? AND fingerprint <> ''
      AND NOT EXISTS (SELECT 1 FROM content_opportunity_queue q WHERE q.project_id = opportunity.project_id
        AND q.context_key = opportunity.context_key)
    `)
        .get(projectId, id)
      if (!row)
        contentError({
          message: 'An opportunity changed or is unavailable. Refresh its evidence.',
        })
      const opportunity = opportunityFromRow({ row })
      if (opportunity.recordIds.length) contextIds.add(opportunity.contextKey)
      opportunity.recordIds.forEach((record) => recordIds.add(record))
      opportunity.revisions?.forEach((revision) => revisions.add(revision))
      if (opportunity.featureId) featureIds.add(opportunity.featureId)
      if (opportunity.conversation)
        conversationSources.push({
          id: opportunity.conversation.id,
          featureId: opportunity.conversation.featureId,
          selected: false,
        })
      return opportunity
    })
  const related = props.sources.contentId
    ? (await loadContent({ project: props.project, id: props.sources.contentId })).entry
    : undefined
  const invalidated =
    related?.metadata.generation &&
    database
      .prepare(
        "SELECT 1 FROM content_generation_runs WHERE project_id = ? AND id = ? AND state = 'invalidated'",
      )
      .get(projectId, related.metadata.generation.id)
  if (invalidated)
    contentError({
      message:
        'The selected generated entry references invalidated sources. Select current development evidence.',
    })
  related?.metadata.contexts.slice(0, 8).forEach((id) => contextIds.add(id))
  related?.metadata.knowledgeRecords.slice(0, 16).forEach((id) => recordIds.add(id))
  related?.metadata.revisions.slice(0, 24).forEach((id) => revisions.add(id))
  related?.metadata.features.slice(0, 8).forEach((id) => featureIds.add(id))
  if (related?.featureId) featureIds.add(related.featureId)
  const rangeIds: string[] = []
  if (props.sources.range) {
    const range = props.sources.range.from + '..' + props.sources.range.to
    await readGit({
      root: props.project.repositoryRoot,
      args: [
        'merge-base',
        '--is-ancestor',
        props.sources.range.from,
        props.sources.range.to,
      ],
      maxBuffer: 1024,
    }).catch(() =>
      contentError({ message: 'Choose an ancestor and descendant for the Git range.' }),
    )
    const { stdout } = await readGit({
      root: props.project.repositoryRoot,
      args: ['rev-list', '--max-count=31', range, '--'],
      maxBuffer: 4096,
    })
    const ids = stdout
      .trim()
      .split('\n')
      .filter((id) => gitObjectId.test(id))
    if (!ids.length || ids.length > 30)
      contentError({
        message: 'Select a Git range containing between one and 30 revisions.',
      })
    rangeIds.push(...ids)
    ids.forEach((id) => revisions.add(id))
  }
  const contextQuery = database.prepare(
    'SELECT feature_id FROM knowledge_contexts WHERE project_id = ? AND id = ?',
  )
  contextIds.forEach((id) => {
    const context = contextQuery.get(projectId, id)
    if (context?.feature_id) featureIds.add(featureIdSchema.parse(context.feature_id))
  })
  const reviewRefs = [
    ...new Set([
      ...(props.sources.mergeReview ? [props.sources.mergeReview] : []),
      ...(props.sources.mergeReviews ?? []),
    ]),
  ].map((id) => '.agent-center/merge-reviews.json#' + id)
  const featureFilter = JSON.stringify([...featureIds])
  const reviewFilter = JSON.stringify(reviewRefs)
  const milestoneRows = database
    .prepare(`
    WITH selected_reviews AS (SELECT value AS ref FROM json_each(?))
    SELECT id, evidence_json FROM activity_git_feature_evidence
    WHERE project_id = ? AND (feature_id IN (SELECT value FROM json_each(?))
      OR EXISTS (SELECT 1 FROM selected_reviews WHERE source_ref = ref OR substr(source_ref, 1, length(ref) + 1) = ref || '#'))
    AND kind IN ('task-verified', 'decision-approved', 'merge-approved', 'merged')
    ORDER BY (source_ref IN (SELECT ref FROM selected_reviews)) DESC, occurred_at DESC, id LIMIT 24
  `)
    .all(reviewFilter, projectId, featureFilter)
  reviewRefs.forEach((ref) => {
    if (
      !milestoneRows.some((row) => {
        const value = gitFeatureEvidenceSchema.parse(
          JSON.parse(String(row.evidence_json)),
        )
        return value.sourceRef === ref && value.kind === 'merged' && value.approvalRef
      })
    )
      contentError({
        message: 'A selected review has no recorded merge linked to its approval.',
      })
  })

  const contexts: string[] = []
  ;[...featureIds].forEach((id) => {
    if (contextQuery.get(projectId, 'feature:' + id)) contextIds.add('feature:' + id)
  })
  const facts: GenerationFact[] = []
  const factSources: GenerationFactSource[] = []
  if (props.sources.recap && opportunities.length === 0)
    contentError({
      message:
        'There are no qualifying opportunities for a project recap. Select development context or Git revisions.',
    })
  const limitations = new Set<string>()
  const records = new Map<string, ReturnType<typeof readKnowledge>['records'][number]>()
  const collect = (items: ReturnType<typeof readKnowledge>['records']) =>
    items.forEach((item) => {
      if (item.status !== 'active' || records.has(item.id)) return
      if (records.size < 20) records.set(item.id, item)
      else limitations.add('The evidence package reached its knowledge limit.')
    })
  if (recordIds.size) {
    collect(
      readKnowledge({
        project: props.project,
        query: { recordIds: [...recordIds].slice(0, 48), limit: 60 },
      }).records,
    )
    if (props.sources.recordIds.some((id) => !records.has(id)))
      contentError({
        message:
          'Selected knowledge is unavailable, superseded, or exceeds the evidence budget.',
      })
  }
  for (const id of contextIds) {
    const context = contextQuery.get(projectId, knowledgeContextId.parse(id))
    if (!context) {
      limitations.add('A linked development context is unavailable.')
      if (props.sources.contextIds.includes(id))
        contentError({
          message: 'Selected development context is unavailable in this project.',
        })
      continue
    }
    if (context.feature_id) featureIds.add(featureIdSchema.parse(context.feature_id))
    contexts.push(id)
    if (!opportunities.length || props.sources.contextIds.includes(id)) {
      const found = readKnowledge({
        project: props.project,
        query: { contextId: id, limit: 12 },
      })
      collect(found.records)
      if (found.truncated)
        limitations.add('Only a bounded selection of context records is included.')
    }
  }
  const conversations = new Map<string, { id: string; featureId?: string }>()
  const capture = (ref: { id: string; featureId?: string }) => {
    if (ref.id.length > 240) {
      limitations.add('A conversation reference exceeds the portable metadata limit.')
      return {
        deleted: readConversationCompleteness({
          project: props.project,
          conversationId: ref.id,
          featureId: ref.featureId,
        }).completeness.deleted,
      }
    }
    const { completeness } = readConversationCompleteness({
      project: props.project,
      conversationId: ref.id,
      featureId: ref.featureId,
    })
    if (!completeness.deleted) conversations.set(JSON.stringify(ref), ref)
    return { deleted: completeness.deleted }
  }
  records.forEach((record) => {
    const deleted = record.sources
      .map(
        (source) =>
          source.conversationId &&
          capture({ id: source.conversationId, featureId: source.conversationFeatureId })
            .deleted,
      )
      .some(Boolean)
    if (deleted) {
      records.delete(record.id)
      limitations.add('Deleted conversation evidence is unavailable.')
      return
    }
    if (record.featureId) featureIds.add(record.featureId)
    if (knowledgeContextId.safeParse(record.contextId).success)
      contexts.push(record.contextId)
    if (record.type === 'limitation' || record.type === 'unresolved-question')
      limitations.add(redactActivityText({ text: record.description }).text)
    record.sources.forEach((source) => {
      if (source.revision && gitObjectId.test(source.revision))
        revisions.add(source.revision)
    })
    facts.push({
      id: 'knowledge:' + record.id,
      text: redactActivityText({ text: record.title + '\n' + record.description }).text,
      kind: 'knowledge',
      provenance: record.provenance,
      completeness:
        record.sources.every((source) =>
          ['recorded', 'complete_observed_window'].includes(
            source.currentCompleteness ?? source.completeness,
          ),
        ) && !record.sourcesTruncated
          ? 'recorded'
          : 'partial',
    })
    if (props.includeFactSources)
      factSources.push({
        id: 'knowledge:' + record.id,
        references: record.sources
          .filter(
            (source) => (source.currentCompleteness ?? source.completeness) !== 'missing',
          )
          .map((source) => redactActivityText({ text: source.reference }).text),
      })
  })
  let messageIndex = 0
  const seenConversations = new Set<string>()
  for (const { id, featureId, selected } of conversationSources) {
    const key = JSON.stringify([featureId ?? '', id])
    if (seenConversations.has(key)) continue
    seenConversations.add(key)
    if (capture({ id, featureId }).deleted) {
      if (selected)
        contentError({ message: 'The selected conversation was permanently deleted.' })
      limitations.add('Deleted conversation evidence is unavailable.')
      continue
    }
    const detail = listConversationContext({
      project: props.project,
      conversationId: id,
      featureId,
      limit: 9,
    })
    if (!detail.messages.length) {
      if (selected)
        contentError({
          message: 'No preserved messages are available for this conversation scope.',
        })
      limitations.add('A conversation has no preserved messages.')
      continue
    }
    if (detail.messages.length > 8)
      limitations.add(
        'Conversation evidence includes only the first eight preserved messages.',
      )
    detail.messages.slice(0, 8).forEach((message) =>
      facts.push({
        id: 'message:' + messageIndex++,
        kind: 'knowledge',
        provenance: message.role === 'user' ? 'explicit-request' : 'proposed',
        completeness: detail.completeness.status,
        text: redactActivityText({ text: message.text }).text.slice(0, 1000),
      }),
    )
  }
  const release = {
    verifiedRevisions: [] as string[],
    mergedRevisions: [] as string[],
    approvedMergeReviews: [] as string[],
    targetBranches: [] as string[],
    ...props.sources.release,
  }
  const changelogRevisions = new Set<string>()
  milestoneRows.forEach((row) => {
    const event = gitFeatureEvidenceSchema.parse(JSON.parse(String(row.evidence_json)))
    featureIds.add(event.featureId)
    const oid = event.oid && gitObjectId.test(event.oid) ? event.oid : undefined
    if (oid) revisions.add(oid)
    if (oid && event.kind === 'task-verified') release.verifiedRevisions.push(oid)
    if (oid && event.kind === 'merged') {
      release.mergedRevisions.push(oid)
      if (event.targetBranch) release.targetBranches.push(event.targetBranch)
      if (event.approvalRef) {
        const review = event.sourceRef.split('#')[1]
        if (review) release.approvedMergeReviews.push(review)
      }
    }
    facts.push({
      id: 'milestone:' + row.id,
      kind: 'milestone',
      provenance: 'recorded',
      text: redactActivityText({
        text: [
          'Feature ' + event.featureId,
          event.kind === 'merged' ? 'recorded local merge' : event.kind,
          oid ? 'revision ' + oid : '',
          event.targetBranch ? 'target branch ' + event.targetBranch : '',
        ]
          .filter(Boolean)
          .join(' · '),
      }).text,
    })
    if (props.includeFactSources)
      factSources.push({
        id: 'milestone:' + row.id,
        references: [redactActivityText({ text: event.sourceRef }).text],
        record: {
          title: 'Feature milestone',
          occurredAt: event.occurredAt,
          body: redactActivityText({
            text: [
              'Feature ' + event.featureId,
              event.kind.replaceAll('-', ' '),
              event.taskId && 'Task ' + event.taskId,
              oid && 'Commit ' + oid,
              event.targetBranch && 'Target branch ' + event.targetBranch,
              event.sourceRef,
            ]
              .filter(Boolean)
              .join('\n'),
          }).text,
        },
      })
  })
  const git = database
    .prepare(`
    SELECT oid, subject, classification, complete, committed_at,
      CASE WHEN ? THEN substr(message, 1, 4000) END AS message
    FROM activity_git_commits
    WHERE project_id = ? AND oid IN (SELECT value FROM json_each(?))
    ORDER BY committed_at DESC, oid LIMIT 40
  `)
    .all(
      Number(Boolean(props.includeFactSources)),
      projectId,
      JSON.stringify([...revisions]),
    )
  const indexed = new Set(git.map((row) => String(row.oid)))
  const explicit = [
    ...new Set(
      [...rangeIds, ...props.sources.revisions]
        .filter((id) => !indexed.has(id))
        .slice(0, 30),
    ),
  ]
  if (explicit.length) {
    const root = props.project.repositoryRoot
    const { featuresRoot } = await resolveFeaturesRoot({ root })
    const { stdout: common } = await readGit({
      root,
      args: ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    })
    const { stdout: shallow } = await readGit({
      root,
      args: ['rev-parse', '--is-shallow-repository'],
    })
    const { boundaries } = await readShallowBoundaries({
      common: common.trim(),
      shallow: shallow.trim() === 'true',
    })
    const { commits } = await readGitCommits({
      root,
      revisions: explicit,
      featuresPath: relative(root, featuresRoot).split(sep).join('/'),
      shallowBoundaries: new Set(boundaries),
    }).catch(() =>
      contentError({
        message: 'A selected Git revision could not be loaded from this project.',
      }),
    )
    commits.forEach((commit) =>
      git.push({
        oid: commit.oid,
        subject: commit.subject,
        classification: commit.classification,
        complete: Number(commit.complete),
        committed_at: commit.committedAt,
        message: commit.message.slice(0, 4000),
      }),
    )
  }
  const retainedRevisions = new Set<string>()
  git.forEach((row) => {
    const oid = String(row.oid)
    if (retainedRevisions.has(oid)) return
    retainedRevisions.add(oid)
    if (!['implementation', 'mixed'].includes(String(row.classification))) return
    changelogRevisions.add(oid)
    facts.push({
      id: 'git:' + oid,
      text:
        'Git revision ' +
        oid +
        '\n' +
        redactActivityText({ text: String(row.subject) }).text.slice(0, 500),
      kind: 'revision',
      provenance: 'recorded',
      completeness: row.complete ? 'recorded' : 'partial',
    })
    if (props.includeFactSources)
      factSources.push({
        id: 'git:' + oid,
        references: [],
        record: {
          title: 'Git revision',
          occurredAt: String(row.committed_at ?? ''),
          body: redactActivityText({
            text: oid + '\n\n' + String(row.message || row.subject),
          }).text,
        },
      })
  })
  if (props.sources.revisions.some((id) => !retainedRevisions.has(id)))
    contentError({
      message: 'A selected revision is unavailable in this project’s Git activity index.',
    })
  if ([...revisions].some((id) => !retainedRevisions.has(id)))
    limitations.add('Some Git revisions are unavailable in the activity index.')
  if (
    props.changelog &&
    !release.verifiedRevisions.length &&
    !release.mergedRevisions.length &&
    !changelogRevisions.size
  )
    contentError({
      message:
        'A changelog needs recorded verification, a merge, or indexed implementation revisions.',
    })
  if (props.changelog && !props.sources.release?.releaseEvidence)
    limitations.add('No public release evidence was supplied.')
  if (props.sources.release?.releaseEvidence)
    facts.push({
      id: 'release',
      kind: 'release',
      provenance: 'user-supplied',
      text: props.sources.release.releaseEvidence,
    })
  if (props.sources.release?.deploymentEvidence)
    facts.push({
      id: 'deployment',
      kind: 'deployment',
      provenance: 'user-supplied',
      text: props.sources.release.deploymentEvidence,
    })
  if (related)
    facts.push({
      id: 'existing-content',
      kind: 'editorial',
      provenance: 'existing editorial draft',
      text: redactActivityText({
        text: related.metadata.title + '\n' + related.body,
      }).text.slice(0, 6500),
    })
  const owningFeatures = [...featureIds]
  const isProjectScope =
    Boolean(related && !related.featureId) ||
    opportunities.some((item) => !item.featureId) ||
    contexts.some((id) => !contextQuery.get(projectId, id)?.feature_id) ||
    Boolean(props.sources.range || props.sources.recap)
  const featureId =
    !isProjectScope && owningFeatures.length === 1 ? owningFeatures[0] : undefined
  const sourceReferences = {
    contexts: [...new Set(contexts)].slice(0, 32),
    records: [...records.keys()],
    conversations: [...conversations.values()],
    revisions: [
      ...new Set([
        ...changelogRevisions,
        ...release.verifiedRevisions,
        ...release.mergedRevisions,
      ]),
    ],
    opportunities: opportunities.map((item) => item.id),
    features: owningFeatures,
  }
  const fingerprint = activityKey({
    parts: [
      JSON.stringify(facts),
      JSON.stringify(sourceReferences),
      JSON.stringify(release),
      JSON.stringify([...limitations]),
      related?.token ?? '',
    ],
  })
  return {
    factSources,
    evidence: {
      facts,
      limitations: [...limitations].slice(0, 12),
      sourceReferences,
      fingerprint,
      featureId,
      release,
      related,
      topic: props.sources.topic,
    },
  }
}
