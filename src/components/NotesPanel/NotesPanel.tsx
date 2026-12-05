import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'

import { Skeleton } from '../ui/skeleton'
import { MarkdownEditor } from '../MarkdownEditor/MarkdownEditor'
import { apiGet, apiPost, apiUrl } from '../../utils/api'

type NotesResponse = { notes: { file: string; content: string } }
type SaveStatus = 'saved' | 'pending' | 'saving' | 'error'

const NOTES_PATH = '/api/project/notes'
const SAVE_DELAY_MS = 600

/** The folder that holds the notes file: it follows agent-center.config.ts. */
const notesDirectory = (file: string): string =>
  file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : ''

async function uploadNotesImage(props: { file: File }): Promise<{ src: string }> {
  const response = await fetch(
    apiUrl('/api/project/notes/image?' + new URLSearchParams({ name: props.file.name })),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: props.file,
    },
  )
  const data = (await response.json().catch(() => ({}))) as {
    image?: { src: string }
    error?: { message?: string }
  }
  if (!response.ok || !data.image)
    throw new Error(data.error?.message ?? 'Could not save the image.')
  return { src: data.image.src }
}

/** Project notes, saved as the user types to the notes file beside agent-center.config.ts. */
export function NotesPanel() {
  const { data, error, mutate } = useSWR<NotesResponse>(
    NOTES_PATH,
    (path: string) => apiGet<NotesResponse>({ path }),
    { revalidateOnFocus: false, revalidateIfStale: false },
  )
  const [content, setContent] = useState<string | null>(null)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const [uploadError, setUploadError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef<string | null>(null)
  const saving = useRef<Promise<void> | null>(null)

  useEffect(() => {
    if (data && content === null) setContent(data.notes.content)
  }, [data, content])

  // Saves run one at a time; a save requested mid-flight writes the newest text after it.
  const flush = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (saving.current || latest.current === null) return
    const next = latest.current
    latest.current = null
    setStatus('saving')
    saving.current = apiPost<NotesResponse>({ path: NOTES_PATH, body: { content: next } })
      .then((result) => {
        void mutate(result, { revalidate: false })
        setStatus(latest.current === null ? 'saved' : 'pending')
      })
      .catch(() => {
        latest.current ??= next
        setStatus('error')
      })
      .finally(() => {
        saving.current = null
        if (latest.current !== null && !timer.current)
          timer.current = setTimeout(flush, SAVE_DELAY_MS)
      })
  }

  useEffect(() => {
    const onUnload = (): void => flush()
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      flush()
    }
    // flush only reads refs, so the first one stays valid.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (error && content === null)
    return (
      <div className='p-4 text-sm text-destructive' role='alert'>
        Could not load notes.{' '}
        <button type='button' className='underline' onClick={() => void mutate()}>
          Retry
        </button>
      </div>
    )
  if (content === null || !data)
    return <Skeleton className='m-3 h-24' aria-label='Loading notes' />

  return (
    <div className='flex h-full flex-col gap-2 p-3'>
      <div className='flex items-center justify-between gap-2 text-xs text-muted-foreground'>
        <span className='truncate font-mono'>{data.notes.file}</span>
        <span
          aria-live='polite'
          className={status === 'error' ? 'text-destructive' : undefined}
        >
          {status === 'error'
            ? 'Could not save; retrying on next edit'
            : status === 'saved'
              ? 'Saved'
              : 'Saving…'}
        </span>
      </div>
      {uploadError && (
        <p role='alert' className='text-xs text-destructive'>
          {uploadError}
        </p>
      )}
      <MarkdownEditor
        ariaLabel='Project notes'
        placeholder='Write notes for this project…'
        className='min-h-0 flex-1'
        value={content}
        onChange={(markdown) => {
          setContent(markdown)
          latest.current = markdown
          setStatus('pending')
          if (timer.current) clearTimeout(timer.current)
          timer.current = setTimeout(flush, SAVE_DELAY_MS)
        }}
        onBlur={flush}
        resolveImageUrl={(src) => {
          // Only images stored beside the notes are served; others show their alt text.
          if (!src.startsWith('./') || src.includes('..')) return undefined
          const directory = notesDirectory(data.notes.file)
          const path = (directory ? directory + '/' : '') + decodeURI(src.slice(2))
          return apiUrl(
            '/api/project/media?' + new URLSearchParams({ workspace: 'main', path }),
          )
        }}
        uploadImage={async (uploadProps) => {
          setUploadError(null)
          return uploadNotesImage({ file: uploadProps.file })
        }}
        onUploadError={setUploadError}
      />
    </div>
  )
}
