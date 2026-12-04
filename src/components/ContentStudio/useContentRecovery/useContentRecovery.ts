import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { generationApi, type ContentReference } from '../studioApi'
import type { RecoveryDraft } from '../../../core/content/contentDraftRecovery/contentDraftRecovery'

type Recovery = { draft: RecoveryDraft; version: number; conflict: boolean }
const writes = new Map<string, Promise<{ version: number }>>()

export function useContentRecovery(props: {
  reference: ContentReference
  active: boolean
  draft?: RecoveryDraft
}) {
  const key = JSON.stringify([props.reference.projectId, props.reference.id])
  const [hidden, setHidden] = useState(false)
  const [error, setError] = useState<unknown>()
  const version = useRef<number>(undefined)
  const state = useSWR<{ recovered?: Recovery }>(
    props.active && !props.draft && !hidden ? ['content-recovery', key] : null,
    () => generationApi({ body: { operation: 'recovery.load', ...props.reference } }),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  )
  const json = props.draft ? JSON.stringify(props.draft) : ''
  useEffect(() => {
    if (!json) return
    const reference = JSON.parse(key) as [string, string]
    const write = () => {
      const pending = writes.get(key)
      const next = Promise.resolve(pending)
        .catch(() => undefined)
        .then(() =>
          generationApi<{ version: number }>({
            body: {
              operation: 'recovery.save',
              projectId: reference[0],
              id: reference[1],
              draft: JSON.parse(json),
            },
          }),
        )
      writes.set(key, next)
      void next
        .then((result) => {
          version.current = result.version
          setError(undefined)
        }, setError)
        .finally(() => {
          if (writes.get(key) === next) writes.delete(key)
        })
    }
    const timer = window.setTimeout(write, 450)
    return () => window.clearTimeout(timer)
  }, [key, json])
  const clear = async () => {
    setHidden(true)
    const pending = await writes.get(key)?.catch(() => undefined)
    const expected = pending?.version ?? version.current ?? state.data?.recovered?.version
    if (expected)
      await generationApi({
        body: { operation: 'recovery.discard', ...props.reference, version: expected },
      }).catch(setError)
    await state.mutate({ recovered: undefined }, { revalidate: false })
  }
  return {
    recovered: !props.draft && !hidden ? state.data?.recovered : undefined,
    hideRecovery: () => setHidden(true),
    clear,
    error,
  }
}
