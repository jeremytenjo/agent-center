import { useState } from 'react'
import { DragDropProvider } from '@dnd-kit/react'
import { move } from '@dnd-kit/helpers'
import { BookOpenIcon, FilePlusIcon, FolderPlusIcon, PlusIcon } from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '../../../../components/ui/context-menu'
import { cn } from 'cn'
import { dragDropSensors } from '../../../../utils/lib/dragDropSensors/dragDropSensors'
import type { HqPageSummary } from '../../../../schemas/hq.schema'
import { HqPageTree, parentOf, type HqTree } from './HqPageTree/HqPageTree'

export type HqView = { kind: 'page'; id: string } | { kind: 'journal' }

/**
 * HQ's navigation: Journal and the page tree. Pages expand to show sub-pages,
 * and dragging a page onto a sibling moves it there.
 */
export function HqSidebar(props: {
  pages: HqPageSummary[]
  view: HqView | null
  phone?: boolean
  canManage?: boolean
  onSelect: (view: HqView) => void
  onCreate: (parentId?: string) => void
  onCreateFolder: (parentId?: string) => void
  onRename?: (page: HqPageSummary) => void
  onDelete: (id: string) => void
  onAsk: (props: { pageId: string; pageTitle: string }) => void
  onSetImportant: (props: { pageId: string; important: boolean }) => void
  onReorder: (order: string[]) => void
}) {
  const canManage = props.canManage !== false
  const phone = props.phone === true
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const selectedPage = props.view?.kind === 'page' ? props.view.id : null

  const toggle = (id: string): void =>
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const tree: HqTree = {
    expanded,
    selectedPage,
    canManage,
    phone,
    toggle,
    expand: (id) => setExpanded((previous) => new Set(previous).add(id)),
    onSelect: (id) => props.onSelect({ kind: 'page', id }),
    onCreate: props.onCreate,
    onCreateFolder: props.onCreateFolder,
    onRename: props.onRename ?? (() => undefined),
    onDelete: props.onDelete,
    onAsk: props.onAsk,
    onSetImportant: props.onSetImportant,
  }

  const section = (view: HqView, label: string, Icon: typeof BookOpenIcon) => (
    <button
      type='button'
      className={cn(
        'flex touch-manipulation items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent/60',
        phone ? 'py-2.5' : 'py-1.5',
        props.view?.kind === view.kind && 'bg-accent text-accent-foreground',
      )}
      aria-current={props.view?.kind === view.kind ? 'page' : undefined}
      onClick={() => props.onSelect(view)}
    >
      <Icon aria-hidden='true' className='size-4 text-muted-foreground' />
      {label}
    </button>
  )

  return (
    <DragDropProvider<{ siblings: string[] }>
      sensors={dragDropSensors}
      // The server owns the page order. Keep the rendered tree until the save completes.
      onDragOver={(event) => event.preventDefault()}
      onDragEnd={(event) => {
        const { source, target } = event.operation
        if (
          event.canceled ||
          !canManage ||
          !source ||
          !target ||
          typeof source.id !== 'string' ||
          typeof target.id !== 'string' ||
          parentOf(source.id) !== parentOf(target.id)
        )
          return
        const siblings = source.data.siblings
        const order = move(siblings, event)
        if (order.some((id, index) => id !== siblings[index])) props.onReorder(order)
      }}
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <nav
            aria-label='HQ'
            className='flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-2'
          >
            <div className='flex flex-col gap-0.5'>
              {section({ kind: 'journal' }, 'Journal', BookOpenIcon)}
            </div>
            <div className='flex flex-col gap-1'>
              <div className='flex items-center justify-between px-2'>
                <span className='text-xs font-medium text-muted-foreground'>Pages</span>
                <div className='flex items-center gap-0.5'>
                  <Button
                    size='icon-sm'
                    variant='ghost'
                    aria-label='New folder'
                    title='New folder'
                    onClick={() => props.onCreateFolder()}
                  >
                    <FolderPlusIcon />
                  </Button>
                  <Button
                    size='icon-sm'
                    variant='ghost'
                    aria-label='New page'
                    title='New page'
                    onClick={() => props.onCreate()}
                  >
                    <PlusIcon />
                  </Button>
                </div>
              </div>
              {props.pages.length === 0 ? (
                <p className='px-2 text-xs text-muted-foreground'>No pages yet</p>
              ) : (
                <ul className='flex flex-col'>
                  <HqPageTree pages={props.pages} depth={0} tree={tree} />
                </ul>
              )}
            </div>
          </nav>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem onSelect={() => props.onCreateFolder()}>
            <FolderPlusIcon
              aria-hidden='true'
              className='size-3.5 shrink-0 text-muted-foreground'
            />
            <span>New folder</span>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => props.onCreate()}>
            <FilePlusIcon
              aria-hidden='true'
              className='size-3.5 shrink-0 text-muted-foreground'
            />
            <span>New page</span>
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    </DragDropProvider>
  )
}
