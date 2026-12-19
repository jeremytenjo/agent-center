import { useEffect, useState } from 'react'
import useSWR from 'swr'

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
      <div className='flex flex-col gap-2 p-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)]'>
        <Skeleton className='h-10 rounded-xl' />
        <Skeleton className='h-40 rounded-xl' />
      </div>
    )

  const current = page.data.page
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
        subtitle={current.date ?? 'HQ'}
        backHref={back}
        action={
          editing ? (
            <GlassButton
              size='sm'
              material='tinted'
              className='bg-primary text-primary-foreground'
              disabled={saving}
              onClick={() => void save()}
            >
              Save
            </GlassButton>
          ) : (
            <GlassButton size='sm' onClick={() => setEditing(true)}>
              Edit
            </GlassButton>
          )
        }
      />
      <main className='flex flex-1 flex-col gap-2 p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]'>
        {error && (
          <p role='alert' className='text-sm text-destructive'>
            {error}
          </p>
        )}
        {editing ? (
          <>
            <MarkdownEditor
              ariaLabel={`${current.title} content`}
              className='min-h-[60dvh] flex-1'
              value={body}
              onChange={setBody}
              fencedBlocks={fencedBlocks}
            />
            <GlassButton
              size='sm'
              onClick={() => {
                setBody(current.body)
                setEditing(false)
              }}
            >
              Cancel
            </GlassButton>
          </>
        ) : (
          <MarkdownView markdown={current.body} fencedBlocks={fencedBlocks} />
        )}
      </main>
    </div>
  )
}
