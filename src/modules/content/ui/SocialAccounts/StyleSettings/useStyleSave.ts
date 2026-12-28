import { useEffect, useState } from 'react'
import { useSWRConfig } from 'swr'

import type { StyleState } from '../../../core/styleSettings/styleSettings'
import { writingApi } from '../../ContentStudio/studioApi'

/** The unsaved edits to one Content Studio style and saving them, for one scope. */
export function useStyleSave(props: {
  operation: string
  noun: string
  scope: 'global' | 'project'
  projectId?: string
}) {
  const { mutate } = useSWRConfig()
  const [draft, setDraft] = useState<string | null>(null)
  const [override, setOverride] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<unknown>()
  const [savedNotice, setSavedNotice] = useState(false)

  useEffect(() => {
    setDraft(null)
    setOverride(null)
    setSaveError(undefined)
    setSavedNotice(false)
  }, [props.projectId, props.scope])

  const persist = async (next: { prompt: string; override?: boolean }) => {
    if (busy) return
    setBusy(true)
    setSaveError(undefined)
    setSavedNotice(false)
    try {
      await writingApi<{ style: StyleState }>({
        projectId: props.projectId,
        body: {
          operation: props.operation,
          scope: props.scope,
          prompt: next.prompt,
          ...(props.scope === 'project' ? { override: next.override } : {}),
        },
      })
      setDraft(null)
      setOverride(null)
      setSavedNotice(true)
      await mutate(
        (key) => Array.isArray(key) && key[0] === 'studio-style' && key[1] === props.noun,
      )
    } catch (failure) {
      setSaveError(failure)
    } finally {
      setBusy(false)
    }
  }

  return {
    draft,
    setDraft,
    override,
    setOverride,
    busy,
    saveError,
    savedNotice,
    setSavedNotice,
    persist,
  }
}
