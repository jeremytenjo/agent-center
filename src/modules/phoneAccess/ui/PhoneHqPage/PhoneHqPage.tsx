import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { Loader2Icon } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { MarkdownEditor } from '../../../../components/MarkdownEditor/MarkdownEditor'
import { MarkdownView } from '../../../../components/MarkdownView/MarkdownView'
import type { HqPage } from '../../../../schemas/hq.schema'
import { apiGet, apiPost } from '../../../../utils/api'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { phoneHref } from '../phoneRoute/phoneRoute'

/** Charts need the desktop: the phone may not query analytics. */
const fencedBlocks = {
  'hq-chart': (props: { code: string }) => (
    <p className='rounded-lg border p-3 text-xs text-muted-foreground'>
      Chart {props.code}: open HQ on your Mac to see it.
    </p>
  ),
}

/** One HQ page on the phone: read it, or edit and save it. */
export function PhoneHqPage(props: { projectId: string; pageId: string }) {
  const path = `/api/hq/page?${new URLSearchParams({ id: props.pageId })}`
  const page = useSWR([props.projectId, path], ([, url]) =>
    apiGet<{ page: HqPage }>({ path: url }),
  )
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (page.data && !editing) setBody(page.data.page.body)
  }, [page.data, editing])

  const back = phoneHref({ name: 'project', projectId: props.projectId, tab: 'hq' })
  if (page.error)
    return (
      <div className='flex min-h-dvh flex-col'>
        <PhoneHeader title='HQ' backHref={back} />
        <div className='p-3'>
          <ErrorState
            message={
              page.error instanceof Error ? page.error.message : String(page.error)
            }
            onRetry={() => void page.mutate()}
          />
        </div>
      </div>
    )
  if (!page.data)
    return (
      <div className='flex min-h-dvh flex-col'>
        <PhoneHeader title='HQ' backHref={back} />
        <main className='flex flex-1 flex-col gap-3 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
          <Skeleton className='h-6 w-2/3' />
          <div className='flex flex-col gap-2'>
            <Skeleton className='h-3.5 w-full' />
            <Skeleton className='h-3.5 w-11/12' />
            <Skeleton className='h-3.5 w-5/6' />
            <Skeleton className='h-3.5 w-3/4' />
          </div>
          <Skeleton className='mt-2 h-5 w-1/2' />
          <div className='flex flex-col gap-2'>
            <Skeleton className='h-3.5 w-full' />
            <Skeleton className='h-3.5 w-5/6' />
            <Skeleton className='h-3.5 w-2/3' />
          </div>
        </main>
      </div>
    )

  const current = page.data.page
  const dirty = body !== current.body
  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const result = await apiPost<{ page: HqPage }>({
        path,
        body: { title: current.title, body, revision: current.revision },
      })
      await page.mutate(result, { revalidate: false })
      setEditing(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader
        title={current.title}
        subtitle={
          editing ? (dirty ? 'Unsaved changes' : 'Editing') : (current.date ?? 'HQ')
        }
        {...(editing ? {} : { backHref: back })}
        action={
          editing ? (
            <>
              <GlassButton
                size='sm'
                disabled={saving}
                className='min-h-10 touch-manipulation'
                onClick={() => {
                  setBody(current.body)
                  setError(null)
                  setEditing(false)
                }}
              >
                Cancel
              </GlassButton>
              <GlassButton
                size='sm'
                material='tinted'
                icon={
                  saving ? (
                    <Loader2Icon className='motion-safe:animate-spin' />
                  ) : undefined
                }
                iconPosition='start'
                className='min-h-10 touch-manipulation bg-primary text-primary-foreground'
                disabled={saving || !dirty}
                onClick={() => void save()}
              >
                {saving ? 'Saving…' : 'Save'}
              </GlassButton>
            </>
          ) : (
            <GlassButton
              size='sm'
              className='min-h-10 touch-manipulation'
              onClick={() => setEditing(true)}
            >
              Edit
            </GlassButton>
          )
        }
      />
      <main className='flex flex-1 flex-col gap-3 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
        {error ? (
          <p
            role='alert'
            className='rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-pretty text-destructive'
          >
            {error}
          </p>
        ) : null}
        {editing ? (
          <MarkdownEditor
            ariaLabel={`${current.title} content`}
            className='min-h-[60dvh] flex-1'
            value={body}
            onChange={setBody}
            fencedBlocks={fencedBlocks}
          />
        ) : (
          <MarkdownView markdown={current.body} fencedBlocks={fencedBlocks} />
        )}
      </main>
    </div>
  )
}
