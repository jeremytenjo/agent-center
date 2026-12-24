import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { contentApi, type ContentReference, type StudioEntry } from '../studioApi'
import { type StudioConfirmation } from '../StudioControls'
import { useContentRecovery } from '../useContentRecovery/useContentRecovery'
import {
  retainedDrafts,
  type EditFields,
  warnBeforeDiscardingDrafts,
  clearRetainedDraft,
} from '../utils/retainedContentDrafts/retainedContentDrafts'

const autosaveDelay = 800

/**
 * The post being edited, the unsaved draft on top of it, recovery and autosave,
 * and `perform`, which runs one write and settles the draft afterwards.
 */
export function useContentDraft(props: {
  reference: ContentReference
  active: boolean
  refreshes: boolean
  onChanged: () => void
  onBack: () => void
}) {
  const { projectId, id } = props.reference
  const { data, error, mutate, isLoading } = useSWR<{ entry: StudioEntry }>(
    props.active ? ['studio-entry', projectId, id] : null,
    () => contentApi({ body: { operation: 'load', projectId, id } }),
    { refreshInterval: props.refreshes ? 20_000 : 0 },
  )
  const draftKey = JSON.stringify([projectId, id])
  const [restored] = useState(() => retainedDrafts.get(draftKey))
  const [base, setBase] = useState(restored?.base)
  const [body, setBody] = useState(restored?.body)
  const [fields, setFields] = useState<EditFields>(restored?.fields ?? {})
  const [listDrafts, setListDrafts] = useState(restored?.listDrafts ?? {})
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<unknown>()
  const [confirmation, setConfirmation] = useState<StudioConfirmation | null>(null)
  const dirty =
    body !== undefined ||
    [fields, listDrafts].some((item) => Object.keys(item).length > 0)
  const latest = data?.entry
  const entry = base ?? latest
  const recovery = useContentRecovery({
    active: props.active,
    reference: props.reference,
    draft: dirty && entry ? { token: entry.token, body, fields, listDrafts } : undefined,
  })
  const conflict = Boolean(dirty && base && latest && base.token !== latest.token)
  useEffect(() => {
    if (!dirty && latest) setBase(latest)
  }, [dirty, latest])
  useLayoutEffect(() => {
    if (!dirty || !entry) return
    // Keep drafts in this renderer when Projects or Settings replaces the dock.
    retainedDrafts.set(draftKey, {
      reference: { id, projectId },
      base: entry,
      body,
      fields,
      listDrafts,
    })
    window.addEventListener('beforeunload', warnBeforeDiscardingDrafts)
  }, [body, dirty, draftKey, entry, fields, id, listDrafts, projectId])
  // Edits save on their own once typing pauses. The latest save closure is
  // kept in a ref because it is built after the loading early return.
  const autosave = useRef<{ save: () => void; canSave: boolean }>({
    save: () => {},
    canSave: false,
  })
  const draftRef = useRef({ body, fields, listDrafts })
  draftRef.current = { body, fields, listDrafts }
  // The draft whose save failed: autosave waits for the next edit instead of
  // retrying the same rejected write.
  const [failedDraft, setFailedDraft] = useState<typeof draftRef.current>()
  const saveFailed =
    failedDraft !== undefined &&
    failedDraft.body === body &&
    failedDraft.fields === fields &&
    failedDraft.listDrafts === listDrafts
  useEffect(() => {
    if (!dirty || busy || saveFailed) return
    const timer = window.setTimeout(() => {
      if (autosave.current.canSave) autosave.current.save()
    }, autosaveDelay)
    return () => window.clearTimeout(timer)
  }, [body, busy, dirty, fields, listDrafts, saveFailed])
  function reset() {
    clearRetainedDraft({ key: draftKey })
    void recovery.clear()
    setBody(undefined)
    setFields({})
    setListDrafts({})
  }
  async function perform(propsAction: {
    operation: () => Promise<{ entry?: StudioEntry }>
    clearsDraft?: boolean | (() => boolean)
    removed?: boolean
    onDone?: () => void
    onFailure?: () => void
  }) {
    if (busy) return
    setBusy(true)
    setFeedback(undefined)
    try {
      const result = await propsAction.operation()
      if (result.entry) {
        setBase(result.entry)
        await mutate({ entry: result.entry }, false)
      }
      const clears =
        typeof propsAction.clearsDraft === 'function'
          ? propsAction.clearsDraft()
          : propsAction.clearsDraft
      if (clears) reset()
      props.onChanged()
      if (propsAction.removed) props.onBack()
      propsAction.onDone?.()
    } catch (failure) {
      setFeedback(failure)
      propsAction.onFailure?.()
      await mutate().catch(() => undefined)
    } finally {
      setBusy(false)
    }
  }
  return {
    projectId,
    id,
    data,
    error,
    mutate,
    isLoading,
    base,
    setBase,
    body,
    setBody,
    fields,
    setFields,
    listDrafts,
    setListDrafts,
    busy,
    feedback,
    setFeedback,
    confirmation,
    setConfirmation,
    dirty,
    latest,
    entry,
    recovery,
    conflict,
    autosave,
    draftRef,
    setFailedDraft,
    saveFailed,
    reset,
    perform,
  }
}
