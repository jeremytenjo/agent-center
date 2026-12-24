import { useEffect, useMemo, useState } from 'react'

import { useHostCapability } from '../../../../utils/host/host/hostCapabilities'
import { ChevronLeftIcon } from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import { useApiResource } from '../../../../utils/api/useApiResource/useApiResource'
import { usePhoneLayout } from '../../../../utils/host/host/usePhoneLayout'
import { cn } from 'cn'
import type { HqPageSummary } from '../../../../schemas/hq.schema'
import { HqJournal } from '../HqJournal/HqJournal'
import { HqPageView } from '../HqPageView/HqPageView'
import { HqSidebar, type HqView } from '../HqSidebar/HqSidebar'
import {
  CreateHqItemDialog,
  DeleteHqPageDialog,
  HqPanelSkeleton,
  type HqCreating,
} from './HqPanelParts/HqPanelParts'
import { askPersonalAssistant } from '../utils/askPersonalAssistant/askPersonalAssistant'
import {
  createHqFolder,
  createHqPage,
  deleteHqPage,
  HQ_EVENTS,
  orderHqPages,
  setHqPageImportant,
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

/** HQ's create, delete, reorder and ask actions, and the dialogs that start them. */
function useHqPanelActions(props: {
  view: HqView | null
  setView: (view: HqView | null) => void
  refresh: () => void
}) {
  const { view, setView, refresh } = props
  const [creating, setCreating] = useState<HqCreating | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const act = async (action: () => Promise<void>) => {
    setMessage(null)
    try {
      await action()
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const ask = (input: { pageId?: string; pageTitle?: string } = {}) =>
    void act(async () => {
      await askPersonalAssistant(input)
    })

  const create = (input: HqCreating & { title: string }) => {
    const { kind, parentId, title } = input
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
  }

  const remove = () => {
    const id = deleting
    setDeleting(null)
    if (!id) return
    void act(async () => {
      await deleteHqPage({ id })
      if (view?.kind === 'page' && (view.id === id || view.id.startsWith(`${id}/`)))
        setView(id.startsWith('journal/') ? { kind: 'journal' } : null)
      refresh()
    })
  }
  return {
    creating,
    setCreating,
    deleting,
    setDeleting,
    message,
    act,
    ask,
    create,
    remove,
  }
}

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

  const {
    creating,
    setCreating,
    deleting,
    setDeleting,
    message,
    act,
    ask,
    create,
    remove,
  } = useHqPanelActions({ view, setView, refresh })

  if (error && !data)
    return (
      <div role='alert' className='p-4 text-sm text-destructive'>
        Could not load HQ: {error}{' '}
        <button type='button' className='underline' onClick={refresh}>
          Retry
        </button>
      </div>
    )
  if (!data) return <HqPanelSkeleton phone={phone} />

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
          onCreate={(parentId) =>
            setCreating({ kind: 'page', ...(parentId ? { parentId } : {}) })
          }
          onCreateFolder={(parentId) =>
            setCreating({ kind: 'folder', ...(parentId ? { parentId } : {}) })
          }
          onDelete={setDeleting}
          onAsk={ask}
          onSetImportant={(input) =>
            void act(async () => {
              await setHqPageImportant({ id: input.pageId, important: input.important })
              refresh()
            })
          }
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
      <CreateHqItemDialog
        creating={creating}
        directory={data.directory}
        onClose={() => setCreating(null)}
        onCreate={create}
      />
      <DeleteHqPageDialog
        open={deleting !== null}
        page={deletingPage}
        onClose={() => setDeleting(null)}
        onDelete={remove}
      />
    </div>
  )
}
