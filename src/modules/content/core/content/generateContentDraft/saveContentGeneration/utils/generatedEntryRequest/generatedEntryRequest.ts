import type { loadContent, mutateContent } from '../../../../contentIndex/contentIndex'
import type { GeneratedDraft } from '../../saveContentGeneration'

/**
 * The create or update request that saves a draft. An update merges the
 * draft's sources into the existing entry's, keeping each list bounded.
 */
export function generatedEntryRequest(props: {
  draft: GeneratedDraft
  previous?: Awaited<ReturnType<typeof loadContent>>
  writeId: string
  title: string
  body: string
  applyToExisting: boolean
}) {
  const { draft, previous, writeId } = props
  const fields = {
    title: props.title,
    type: draft.strategy.format,
    status: 'draft' as const,
    contexts: [
      ...new Set([
        ...(previous?.entry.metadata.contexts ?? []),
        ...draft.references.contexts,
      ]),
    ].slice(0, 64),
    knowledgeRecords: [
      ...new Set([
        ...(previous?.entry.metadata.knowledgeRecords ?? []),
        ...draft.references.records,
      ]),
    ].slice(0, 64),
    conversations: [
      ...new Map(
        [
          ...(previous?.entry.metadata.conversations ?? []),
          ...draft.references.conversations,
        ].map((item) => [JSON.stringify([item.featureId, item.id]), item]),
      ).values(),
    ].slice(0, 64),
    revisions: [
      ...new Set([
        ...(previous?.entry.metadata.revisions ?? []),
        ...draft.references.revisions,
      ]),
    ].slice(0, 64),
    features: [
      ...new Set([
        ...(previous?.entry.metadata.features ?? []),
        ...draft.references.features,
      ]),
    ].slice(0, 64),
    writingProfile: draft.profile.id,
    writingProfileVersion: String(draft.profile.version),
    contentStrategy: draft.strategy.id,
    contentStrategyVersion: String(draft.strategy.version),
    generation: {
      id: draft.id,
      opportunities: [
        ...new Set([
          ...draft.references.opportunities,
          ...(previous?.entry.metadata.generation?.opportunities ?? []),
        ]),
      ].slice(0, 8),
    },
  }
  const request: Parameters<typeof mutateContent>[0]['request'] =
    props.applyToExisting && draft.related
      ? {
          action: 'update',
          id: writeId,
          expected: draft.related.token,
          fields,
          body: props.body,
        }
      : {
          action: 'create',
          category: draft.category,
          featureId: draft.featureId,
          fields: {
            ...fields,
            audience: draft.audience.slice(0, 64),
            destinations: draft.strategy.destination ? [draft.strategy.destination] : [],
            relatedPosts: draft.related ? [draft.related.id] : [],
          },
          body: props.body,
          slug: new Date(draft.generatedAt).toISOString().slice(0, 10) + '-' + draft.id,
        }
  return { request }
}
