import { useEffect, useMemo, useState } from 'react'
import { useHostCapability } from '@agent-center/utils/host/host/hostCapabilities'
import { ChevronLeftIcon } from 'lucide-react'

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
import { useApiResource } from '@agent-center/utils/api/useApiResource/useApiResource'
import { usePhoneLayout } from '@agent-center/utils/host/host/usePhoneLayout'
import { cn } from 'cn'
import type { HqPageSummary } from '../../../../schemas/hq.schema'
import { HqJournal } from '../HqJournal/HqJournal'
import { HqPageView } from '../HqPageView/HqPageView'
import { HqSidebar, type HqView } from '../HqSidebar/HqSidebar'
import { askPersonalAssistant } from '../utils/askPersonalAssistant/askPersonalAssistant'
import {
  createHqFolder,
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

const firstPage = (pages: HqPageSummary[]): HqPageSummary | undefined =>
  pages.reduce<HqPageSummary | undefined>(
    (found, page) => found ?? (!page.isFolder ? page : firstPage(page.children)),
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
  // The PostHog dashboard stays on the Mac, which holds the keys.
  const analyticsAvailable = useHostCapability('hq.analytics')
  const canManage = useHostCapability('hq.manage')
  const analytics = useApiResource<HqAnalyticsResponse>({
    path: analyticsAvailable ? '/api/hq/analytics' : null,
    events: HQ_EVENTS,
  })
  const [view, setView] = useState<HqView | null>(null)
  const [creating, setCreating] = useState<{
    kind: 'page' | 'folder'
    parentId?: string
  } | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  // On a phone the page list and a page take turns filling the screen.
  const phone = usePhoneLayout()
  const [phonePageOpen, setPhonePageOpen] = useState(false)
  const open = (next: HqView) => {
    setView(next)
    setPhonePageOpen(true)
  }

  const pages = data?.pages ?? []
  const pickerPages = useMemo(() => flatten(pages), [pages])

  // Open the first page, or the journal when there are no pages yet.
  useEffect(() => {
    if (view || !data) return
    const initial = firstPage(data.pages)
    setView(initial ? { kind: 'page', id: initial.id } : { kind: 'journal' })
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
  if (!data)
    return phone ? (
      <div
        role='status'
        aria-label='Loading HQ'
        className='flex h-full min-h-0 flex-col gap-3 p-4'
      >
        <Skeleton className='h-10 w-full rounded-md' />
        <div className='flex flex-col gap-2'>
          {['w-4/5', 'w-3/4', 'w-2/3', 'w-5/6', 'w-3/5'].map((width, index) => (
            <div key={index} className='flex items-center gap-2.5 px-2 py-2'>
              <Skeleton className='size-4 shrink-0 rounded' />
              <Skeleton className={`h-4 ${width}`} />
            </div>
          ))}
        </div>
      </div>
    ) : (
      <div role='status' aria-label='Loading HQ' className='flex h-full min-h-0'>
        <aside className='flex w-56 shrink-0 flex-col gap-3 border-r p-2'>
          <Skeleton className='h-8 w-full rounded-md' />
          <div className='flex flex-col gap-1.5'>
            <div className='flex items-center justify-between px-1'>
              <Skeleton className='h-3.5 w-14' />
              <Skeleton className='size-5 rounded' />
            </div>
            {['w-4/5', 'w-3/4', 'w-2/3', 'w-5/6', 'w-3/5'].map((width, index) => (
              <div key={index} className='flex items-center gap-2 px-2 py-1'>
                <Skeleton className='size-3.5 shrink-0 rounded' />
                <Skeleton className={`h-3.5 ${width}`} />
              </div>
            ))}
          </div>
        </aside>
        <main className='flex min-w-0 flex-1 flex-col gap-3 p-4'>
          <Skeleton className='h-8 w-2/5' />
          <div className='flex flex-wrap items-center gap-2'>
            <Skeleton className='h-4 w-16 rounded-full' />
            <Skeleton className='h-4 w-28' />
            <Skeleton className='h-4 w-36' />
          </div>
          <div className='mt-2 flex flex-col gap-3'>
            <Skeleton className='h-4 w-full max-w-2xl' />
            <Skeleton className='h-4 w-11/12 max-w-2xl' />
            <Skeleton className='h-4 w-4/5 max-w-xl' />
            <Skeleton className='mt-3 h-5 w-44' />
            <Skeleton className='h-4 w-full max-w-2xl' />
            <Skeleton className='h-4 w-3/4 max-w-xl' />
          </div>
        </main>
      </div>
    )

  const deletingPage = deleting ? findPage(pages, deleting) : undefined
  const Content = phone ? 'div' : 'main'

  return (
    <div className='flex h-full min-h-0'>
      <aside
        className={cn(
          phone ? 'w-full' : 'w-56 shrink-0 border-r',
          phone && phonePageOpen && 'hidden',
        )}
      >
        <HqSidebar
          pages={pages}
          view={view}
          phone={phone}
          canManage={canManage}
          onSelect={open}
          onCreate={(parentId) => {
            setNewTitle('')
            setCreating({ kind: 'page', ...(parentId ? { parentId } : {}) })
          }}
          onCreateFolder={(parentId) => {
            setNewTitle('')
            setCreating({ kind: 'folder', ...(parentId ? { parentId } : {}) })
          }}
          onDelete={setDeleting}
          onAsk={ask}
          onReorder={(order) =>
            void act(async () => {
              await orderHqPages({ order })
              refresh()
            })
          }
        />
      </aside>
      <Content
        className={cn(
          'flex min-w-0 flex-1 flex-col',
          phone && !phonePageOpen && 'hidden',
        )}
      >
        {phone ? (
          <div className='flex shrink-0 items-center border-b border-border px-2 py-1.5'>
            <Button
              variant='ghost'
              size='sm'
              className='h-9 touch-manipulation px-2'
              onClick={() => setPhonePageOpen(false)}
            >
              <ChevronLeftIcon data-icon='inline-start' />
              Pages
            </Button>
          </div>
        ) : null}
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
              canUploadImages={canManage}
              onOpenPage={(id) => open({ kind: 'page', id })}
            />
          ) : (
            <HqJournal onOpen={(id) => open({ kind: 'page', id })} />
          )}
        </div>
      </Content>
      <Dialog
        open={creating !== null}
        onOpenChange={(open) => {
          if (!open) setCreating(null)
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>
              {creating?.kind === 'folder'
                ? 'New folder'
                : creating?.parentId
                  ? 'New sub-page'
                  : 'New page'}
            </DialogTitle>
            <DialogDescription>
              {creating?.kind === 'folder'
                ? `Creates a folder in ${data.directory}/.`
                : `The title also names its file in ${data.directory}/.`}
            </DialogDescription>
          </DialogHeader>
          <form
            className='flex flex-col gap-3'
            onSubmit={(event) => {
              event.preventDefault()
              const title = newTitle.trim()
              if (!title || !creating) return
              const { kind, parentId } = creating
              setCreating(null)
              void act(async () => {
                if (kind === 'folder') {
                  await createHqFolder({
                    title,
                    ...(parentId ? { parentId } : {}),
                  })
                  refresh()
                  return
                }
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
              aria-label={creating?.kind === 'folder' ? 'Folder name' : 'Page title'}
              placeholder={creating?.kind === 'folder' ? 'Product' : 'Roadmap'}
              value={newTitle}
              onChange={(event) => setNewTitle(event.target.value)}
            />
            <DialogFooter>
              <Button type='submit' disabled={!newTitle.trim()}>
                {creating?.kind === 'folder' ? 'Create folder' : 'Create page'}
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
              Delete{' '}
              {deletingPage?.title ??
                (deletingPage?.isFolder ? 'this folder' : 'this page')}
              ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deletingPage?.children.length
                ? deletingPage.isFolder
                  ? 'All pages inside it are deleted too. '
                  : 'Its sub-pages are deleted too. '
                : ''}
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
                  if (
                    view?.kind === 'page' &&
                    (view.id === id || view.id.startsWith(`${id}/`))
                  )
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
