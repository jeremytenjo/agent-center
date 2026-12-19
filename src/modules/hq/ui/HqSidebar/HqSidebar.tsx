import { useState } from 'react'
import { ContextMenu as ContextMenuPrimitive } from 'radix-ui'
import {
  BookOpenIcon,
  ChevronRightIcon,
  FilePlusIcon,
  FileTextIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  MessageSquareIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { cn } from '../../../../lib/utils'
import type { HqPageSummary } from '../../../../schemas/hq.schema'

export type HqView = { kind: 'page'; id: string } | { kind: 'journal' }

const parentOf = (id: string): string =>
  id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : ''

/**
 * HQ's navigation: Journal and the page tree. Pages expand to show sub-pages,
 * and dragging a page onto a sibling moves it there.
 */
export function HqSidebar(props: {
  pages: HqPageSummary[]
  view: HqView | null
  onSelect: (view: HqView) => void
  onCreate: (parentId?: string) => void
  onCreateFolder: (parentId?: string) => void
  onDelete: (id: string) => void
  onAsk: (props: { pageId: string; pageTitle: string }) => void
  onReorder: (order: string[]) => void
}) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const selectedPage = props.view?.kind === 'page' ? props.view.id : null

  const toggle = (id: string): void =>
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const drop = (siblings: HqPageSummary[], targetId: string): void => {
    const source = dragging
    setDragging(null)
    if (!source || source === targetId || parentOf(source) !== parentOf(targetId)) return
    const ids = siblings.map((page) => page.id).filter((id) => id !== source)
    ids.splice(ids.indexOf(targetId), 0, source)
    props.onReorder(ids)
  }

  const renderPages = (pages: HqPageSummary[], depth: number) =>
    pages.map((page) => {
      const isFolder = Boolean(page.isFolder)
      const open =
        expanded.has(page.id) || Boolean(selectedPage?.startsWith(`${page.id}/`))
      const selected = !isFolder && selectedPage === page.id
      return (
        <li key={page.id} className='flex flex-col'>
          <ContextMenuPrimitive.Root>
            <ContextMenuPrimitive.Trigger asChild>
              <div
                draggable
                onDragStart={(event) => {
                  setDragging(page.id)
                  event.dataTransfer.effectAllowed = 'move'
                }}
                onDragEnd={() => setDragging(null)}
                onDragOver={(event) => {
                  if (dragging && parentOf(dragging) === parentOf(page.id))
                    event.preventDefault()
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  drop(pages, page.id)
                }}
                className={cn(
                  'group flex items-center gap-1 rounded-md pr-1 text-sm hover:bg-accent/60',
                  selected && 'bg-accent text-accent-foreground',
                  dragging === page.id && 'opacity-50',
                )}
                style={{ paddingLeft: `${depth * 12 + 4}px` }}
              >
                <button
                  type='button'
                  aria-label={open ? `Collapse ${page.title}` : `Expand ${page.title}`}
                  className={cn(
                    'flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground',
                    !page.children.length && !isFolder && 'invisible',
                  )}
                  onClick={() => toggle(page.id)}
                >
                  <ChevronRightIcon
                    className={cn(
                      'size-3.5 transition-transform motion-reduce:transition-none',
                      open && 'rotate-90',
                    )}
                  />
                </button>
                <button
                  type='button'
                  className='flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left'
                  aria-expanded={isFolder ? open : undefined}
                  aria-current={selected ? 'page' : undefined}
                  onClick={() =>
                    isFolder
                      ? toggle(page.id)
                      : props.onSelect({ kind: 'page', id: page.id })
                  }
                >
                  {page.icon ? (
                    <span aria-hidden='true' className='w-4 text-center'>
                      {page.icon}
                    </span>
                  ) : isFolder ? (
                    open ? (
                      <FolderOpenIcon
                        aria-hidden='true'
                        className='size-3.5 shrink-0 text-muted-foreground'
                      />
                    ) : (
                      <FolderIcon
                        aria-hidden='true'
                        className='size-3.5 shrink-0 text-muted-foreground'
                      />
                    )
                  ) : (
                    <FileTextIcon
                      aria-hidden='true'
                      className='size-3.5 shrink-0 text-muted-foreground'
                    />
                  )}
                  <span className='truncate'>{page.title}</span>
                </button>
                <button
                  type='button'
                  aria-label={`Add a page inside ${page.title}`}
                  title={isFolder ? 'Add page' : 'Add sub-page'}
                  className='flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                  onClick={() => {
                    setExpanded((previous) => new Set(previous).add(page.id))
                    props.onCreate(page.id)
                  }}
                >
                  <PlusIcon className='size-3.5' />
                </button>
              </div>
            </ContextMenuPrimitive.Trigger>
            <ContextMenuPrimitive.Portal>
              <ContextMenuPrimitive.Content
                collisionPadding={8}
                className='z-50 min-w-44 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg'
              >
                {!isFolder && (
                  <ContextMenuPrimitive.Item
                    onSelect={() =>
                      props.onAsk({ pageId: page.id, pageTitle: page.title })
                    }
                    className='flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none focus:bg-accent focus:text-accent-foreground'
                  >
                    <MessageSquareIcon
                      aria-hidden='true'
                      className='size-3.5 shrink-0 text-muted-foreground'
                    />
                    <span>Ask about this</span>
                  </ContextMenuPrimitive.Item>
                )}
                <ContextMenuPrimitive.Item
                  onSelect={() => {
                    setExpanded((previous) => new Set(previous).add(page.id))
                    props.onCreate(page.id)
                  }}
                  className='flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none focus:bg-accent focus:text-accent-foreground'
                >
                  <FilePlusIcon
                    aria-hidden='true'
                    className='size-3.5 shrink-0 text-muted-foreground'
                  />
                  <span>{isFolder ? 'New page' : 'Add sub-page'}</span>
                </ContextMenuPrimitive.Item>
                {isFolder && (
                  <ContextMenuPrimitive.Item
                    onSelect={() => {
                      setExpanded((previous) => new Set(previous).add(page.id))
                      props.onCreateFolder(page.id)
                    }}
                    className='flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none focus:bg-accent focus:text-accent-foreground'
                  >
                    <FolderPlusIcon
                      aria-hidden='true'
                      className='size-3.5 shrink-0 text-muted-foreground'
                    />
                    <span>New folder</span>
                  </ContextMenuPrimitive.Item>
                )}
                <ContextMenuPrimitive.Separator className='my-1 h-px bg-border' />
                <ContextMenuPrimitive.Item
                  onSelect={() => props.onDelete(page.id)}
                  className='flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm text-destructive outline-none select-none focus:bg-destructive/10 focus:text-destructive'
                >
                  <Trash2Icon aria-hidden='true' className='size-3.5 shrink-0' />
                  <span>Delete</span>
                </ContextMenuPrimitive.Item>
              </ContextMenuPrimitive.Content>
            </ContextMenuPrimitive.Portal>
          </ContextMenuPrimitive.Root>
          {open &&
            (page.children.length > 0 ? (
              <ul className='flex flex-col'>{renderPages(page.children, depth + 1)}</ul>
            ) : isFolder ? (
              <p
                className='py-1 text-xs text-muted-foreground'
                style={{ paddingLeft: `${(depth + 1) * 12 + 24}px` }}
              >
                Empty
              </p>
            ) : null)}
        </li>
      )
    })

  const section = (view: HqView, label: string, Icon: typeof BookOpenIcon) => (
    <button
      type='button'
      className={cn(
        'flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60',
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
          <ul className='flex flex-col'>{renderPages(props.pages, 0)}</ul>
        )}
      </div>
    </nav>
  )
}
