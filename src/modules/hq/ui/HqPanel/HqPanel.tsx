import { useEffect, useMemo, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../components/ui/alert-dialog'
import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Input } from '../../../../components/ui/input'
import { Skeleton } from '../../../../components/ui/skeleton'
import { useApiResource } from '../../../../hooks/useApiResource'
import type { HqPageSummary } from '../../../../schemas/hq.schema'
import { HqAnalytics } from '../HqAnalytics/HqAnalytics'
import { HqJournal } from '../HqJournal/HqJournal'
import { HqPageView } from '../HqPageView/HqPageView'
import { HqSidebar, type HqView } from '../HqSidebar/HqSidebar'
import { askPersonalAssistant } from '../utils/askPersonalAssistant/askPersonalAssistant'
import {
  createHqPage,
  deleteHqPage,
  HQ_EVENTS,
  orderHqPages,
  type HqAnalyticsResponse,
  type HqPagesResponse,
} from '../utils/hqApi/hqApi'

const flatten = (
  pages: HqPageSummary[],
  trail = '',
): { id: string; label: string; hint?: string }[] =>
  pages.flatMap((page) => [
    { id: page.id, label: page.title, ...(trail ? { hint: trail } : {}) },
    ...flatten(page.children, trail ? `${trail} / ${page.title}` : page.title),
  ])

const findPage = (pages: HqPageSummary[], id: string): HqPageSummary | undefined =>
  pages.reduce<HqPageSummary | undefined>(
    (found, page) => found ?? (page.id === id ? page : findPage(page.children, id)),
    undefined,
  )

/**
 * A project's HQ: Notion-like pages, the Personal Assistant's journal and the
 * PostHog dashboard, all stored in the project's `hq/` folder.
 */
export function HqPanel() {
  const { data, error, refresh } = useApiResource<HqPagesResponse>({
    path: '/api/hq/pages',
    events: HQ_EVENTS,
  })
  const analytics = useApiResource<HqAnalyticsResponse>({
    path: '/api/hq/analytics',
    events: HQ_EVENTS,
  })
  const [view, setView] = useState<HqView | null>(null)
  const [creating, setCreating] = useState<{ parentId?: string } | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const pages = data?.pages ?? []
  const pickerPages = useMemo(() => flatten(pages), [pages])

  // Open the first page, or the journal when there are no pages yet.
  useEffect(() => {
    if (view || !data) return
    setView(data.pages[0] ? { kind: 'page', id: data.pages[0].id } : { kind: 'journal' })
  }, [data, view])

  const act = async (action: () => Promise<void>) => {
    setMessage(null)
    try {
      await action()
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const ask = (props: { pageId?: string; pageTitle?: string } = {}) =>
    void act(async () => {
      await askPersonalAssistant(props)
    })

  if (error && !data)
    return (
      <div role='alert' className='p-4 text-sm text-destructive'>
        Could not load HQ: {error}{' '}
        <button type='button' className='underline' onClick={refresh}>
          Retry
        </button>
      </div>
    )
  if (!data) return <Skeleton className='m-3 h-24' aria-label='Loading HQ' />

  const deletingPage = deleting ? findPage(pages, deleting) : undefined

  return (
    <div className='flex h-full min-h-0'>
      <aside className='w-56 shrink-0 border-r'>
        <HqSidebar
          pages={pages}
          view={view}
          onSelect={setView}
          onCreate={(parentId) => {
            setNewTitle('')
            setCreating(parentId ? { parentId } : {})
          }}
          onReorder={(order) =>
            void act(async () => {
              await orderHqPages({ order })
              refresh()
            })
          }
          onAsk={() => ask()}
        />
      </aside>
      <main className='flex min-w-0 flex-1 flex-col'>
        {message && (
          <p role='alert' className='border-b px-4 py-2 text-xs text-destructive'>
            {message}
          </p>
        )}
        <div className='min-h-0 flex-1'>
          {view?.kind === 'page' ? (
            <HqPageView
              key={view.id}
              pageId={view.id}
              directory={data.directory}
              pages={pickerPages}
              charts={analytics.data?.analytics.charts ?? []}
              onOpenPage={(id) => setView({ kind: 'page', id })}
              onAddSubpage={(parentId) => {
                setNewTitle('')
                setCreating({ parentId })
              }}
              onDelete={setDeleting}
              onAsk={ask}
            />
          ) : view?.kind === 'analytics' ? (
            <HqAnalytics onAsk={() => ask()} />
          ) : (
            <HqJournal
              onOpen={(id) => setView({ kind: 'page', id })}
              onAsk={() => ask()}
            />
          )}
        </div>
      </main>
      <Dialog
        open={creating !== null}
        onOpenChange={(open) => {
          if (!open) setCreating(null)
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>{creating?.parentId ? 'New sub-page' : 'New page'}</DialogTitle>
            <DialogDescription>
              The title also names its file in {data.directory}/.
            </DialogDescription>
          </DialogHeader>
          <form
            className='flex flex-col gap-3'
            onSubmit={(event) => {
              event.preventDefault()
              const title = newTitle.trim()
              if (!title || !creating) return
              const parentId = creating.parentId
              setCreating(null)
              void act(async () => {
                const { page } = await createHqPage({
                  title,
                  ...(parentId ? { parentId } : {}),
                })
                refresh()
                setView({ kind: 'page', id: page.id })
              })
            }}
          >
            <Input
              autoFocus
              aria-label='Page title'
              placeholder='Roadmap'
              value={newTitle}
              onChange={(event) => setNewTitle(event.target.value)}
            />
            <DialogFooter>
              <Button type='submit' disabled={!newTitle.trim()}>
                Create page
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {deletingPage?.title ?? 'this page'}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deletingPage?.children.length ? 'Its sub-pages are deleted too. ' : ''}
              Git keeps the history, so a commit can bring it back.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const id = deleting
                setDeleting(null)
                if (!id) return
                void act(async () => {
                  await deleteHqPage({ id })
                  setView(id.startsWith('journal/') ? { kind: 'journal' } : null)
                  refresh()
                })
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
