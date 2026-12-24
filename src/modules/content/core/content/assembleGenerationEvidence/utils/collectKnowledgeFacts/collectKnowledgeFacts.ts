import { knowledgeContextId } from '../../../../../../../schemas/knowledge.schema'
import { featureIdSchema } from '../../../../../../../schemas/ids'
import { gitObjectId } from '../../../../../../../core/activity/gitActivity/contract'
import {
  readConversationCompleteness,
  redactActivityText,
} from '../../../../../../../core/activity/conversationContext/conversationContext'
import { readKnowledge } from '../../../../../../../core/knowledge/readKnowledge/readKnowledge'
import { contentError } from '../../../contentRepository/utils/contentFiles'
import type { EvidenceContext } from '../evidenceContext/evidenceContext'

/**
 * Collects active knowledge from the selected records and contexts, at most
 * 20 records. Without opportunities every context contributes; with them only
 * the selected ones do.
 */
export function collectKnowledge(props: {
  context: EvidenceContext
  hasOpportunities: boolean
}) {
  const { context, hasOpportunities } = props
  const {
    project,
    sources,
    projectId,
    contextQuery,
    contextIds,
    recordIds,
    featureIds,
    contexts,
    limitations,
    records,
  } = context
  const collect = (items: ReturnType<typeof readKnowledge>['records']) =>
    items.forEach((item) => {
      if (item.status !== 'active' || records.has(item.id)) return
      if (records.size < 20) records.set(item.id, item)
      else limitations.add('The evidence package reached its knowledge limit.')
    })
  if (recordIds.size) {
    collect(
      readKnowledge({
        project: project,
        query: { recordIds: [...recordIds].slice(0, 48), limit: 60 },
      }).records,
    )
    if (sources.recordIds.some((id) => !records.has(id)))
      contentError({
        message:
          'Selected knowledge is unavailable, superseded, or exceeds the evidence budget.',
      })
  }
  for (const id of contextIds) {
    const context = contextQuery.get(projectId, knowledgeContextId.parse(id))
    if (!context) {
      limitations.add('A linked development context is unavailable.')
      if (sources.contextIds.includes(id))
        contentError({
          message: 'Selected development context is unavailable in this project.',
        })
      continue
    }
    if (context.feature_id) featureIds.add(featureIdSchema.parse(context.feature_id))
    contexts.push(id)
    if (!hasOpportunities || sources.contextIds.includes(id)) {
      const found = readKnowledge({
        project: project,
        query: { contextId: id, limit: 12 },
      })
      collect(found.records)
      if (found.truncated)
        limitations.add('Only a bounded selection of context records is included.')
    }
  }
}

/**
 * Records a conversation the package cites unless it was deleted; a reference
 * too long to keep in metadata is only checked.
 */
export function captureConversation(props: {
  context: EvidenceContext
  ref: { id: string; featureId?: string }
}): { deleted: boolean } {
  const { context, ref } = props
  const { project, limitations, conversations } = context
  if (ref.id.length > 240) {
    limitations.add('A conversation reference exceeds the portable metadata limit.')
    return {
      deleted: readConversationCompleteness({
        project: project,
        conversationId: ref.id,
        featureId: ref.featureId,
      }).completeness.deleted,
    }
  }
  const { completeness } = readConversationCompleteness({
    project: project,
    conversationId: ref.id,
    featureId: ref.featureId,
  })
  if (!completeness.deleted) conversations.set(JSON.stringify(ref), ref)
  return { deleted: completeness.deleted }
}

/** Adds a fact for each knowledge record, dropping records whose conversation was deleted. */
export function addKnowledgeFacts(context: EvidenceContext): void {
  const capture = (ref: { id: string; featureId?: string }) =>
    captureConversation({ context, ref })
  const {
    includeFactSources,
    featureIds,
    revisions,
    contexts,
    facts,
    factSources,
    limitations,
    records,
  } = context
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
    if (includeFactSources)
      factSources.push({
        id: 'knowledge:' + record.id,
        references: record.sources
          .filter(
            (source) => (source.currentCompleteness ?? source.completeness) !== 'missing',
          )
          .map((source) => redactActivityText({ text: source.reference }).text),
      })
  })
}
