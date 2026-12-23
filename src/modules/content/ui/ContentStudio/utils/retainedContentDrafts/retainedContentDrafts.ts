import type { ContentMutation } from '../../../../core/content/contentRepository/contentRepository'
import type { ContentReference, StudioEntry } from '../../studioApi'

export type EditFields = NonNullable<
  Extract<ContentMutation, { action: 'update' }>['fields']
>

type EditorialDraft = {
  reference: ContentReference
  base: StudioEntry
  body?: string
  fields: EditFields
  listDrafts: Record<string, string>
}

export const retainedDrafts = new Map<string, EditorialDraft>()

export function retainedContentReferences() {
  const references: Partial<Record<StudioEntry['category'], ContentReference>> = {}
  retainedDrafts.forEach((draft) => {
    references[draft.base.category] = draft.reference
  })
  return references
}

export function warnBeforeDiscardingDrafts(event: BeforeUnloadEvent) {
  if (!retainedDrafts.size) return
  event.preventDefault()
  event.returnValue = ''
}

export function clearRetainedDraft(props: { key: string }) {
  retainedDrafts.delete(props.key)
  if (!retainedDrafts.size)
    window.removeEventListener('beforeunload', warnBeforeDiscardingDrafts)
}
