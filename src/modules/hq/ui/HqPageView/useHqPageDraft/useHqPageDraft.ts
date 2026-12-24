import { useEffect, useRef, useState } from 'react'

import { useApiResource } from '../../../../../utils/api/useApiResource/useApiResource'
import {
  HQ_EVENTS,
  hqPagePath,
  saveHqPage,
  type HqPageResponse,
} from '../../utils/hqApi/hqApi'

export type SaveStatus = 'saved' | 'pending' | 'saving' | 'error' | 'conflict'
export type Draft = { title: string; body: string }

const SAVE_DELAY_MS = 600

/**
 * The page's title and body as edited, saved shortly after each change and
 * when the view closes, without overwriting a newer copy saved elsewhere.
 */
export function useHqPageDraft(props: { pageId: string }) {
  const { data, error, refresh } = useApiResource<HqPageResponse>({
    path: hqPagePath(props.pageId),
    events: HQ_EVENTS,
    pollMs: 5 * 60_000,
  })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const revision = useRef<string | undefined>(undefined)
  const latest = useRef<Draft | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saving = useRef<Promise<void> | null>(null)
  // The editor rewrites Markdown it loads (spacing, list markers). Only a
  // change after the person focused the page is an edit worth saving.
  const touched = useRef(false)

  // Adopt a newer server copy when nothing local is waiting to be saved.
  useEffect(() => {
    if (!data || data.page.id !== props.pageId) return
    if (latest.current || saving.current) return
    if (draft && data.page.revision === revision.current) return
    revision.current = data.page.revision
    setDraft({ title: data.page.title, body: data.page.body })
    // draft is read only to tell the first load apart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, props.pageId])

  const flush = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (saving.current || !latest.current) return
    const next = latest.current
    latest.current = null
    setStatus('saving')
    saving.current = saveHqPage({
      id: props.pageId,
      title: next.title.trim() || 'Untitled',
      body: next.body,
      revision: revision.current,
    })
      .then((result) => {
        revision.current = result.page.revision
        setStatus(latest.current ? 'pending' : 'saved')
      })
      .catch((reason: unknown) => {
        const text = reason instanceof Error ? reason.message : String(reason)
        if (/changed since you opened/i.test(text)) {
          setStatus('conflict')
          return
        }
        latest.current ??= next
        setStatus('error')
      })
      .finally(() => {
        saving.current = null
        if (latest.current && !timer.current)
          timer.current = setTimeout(flush, SAVE_DELAY_MS)
      })
  }

  // Save what is pending when the view closes. The panel keys this view by
  // page id, so one view only ever saves its own page.
  useEffect(() => {
    const onUnload = (): void => flush()
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      flush()
    }
    // flush only reads refs and the fixed page id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const edit = (next: Draft): void => {
    if (!touched.current) return
    setDraft(next)
    latest.current = next
    setStatus('pending')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY_MS)
  }

  /** Drops the unsaved edit and loads the copy saved elsewhere. */
  const loadLatest = (): void => {
    latest.current = null
    setStatus('saved')
    setDraft(null)
    refresh()
  }

  return { data, error, draft, status, touched, flush, edit, loadLatest }
}
