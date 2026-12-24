import type { ReactNode } from 'react'
import { useSortable } from '@dnd-kit/react/sortable'
import { pointerIntersection } from '@dnd-kit/collision'
import {
  ChevronRightIcon,
  FilePlusIcon,
  FileTextIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  MessageCircleMoreIcon,
  PencilIcon,
  PlusIcon,
  StarIcon,
  StarOffIcon,
  Trash2Icon,
} from 'lucide-react'

import { DragHandle } from '../../../../../components/ui/DragHandle/DragHandle'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '../../../../../components/ui/context-menu'
import { cn } from 'cn'
import type { HqPageSummary } from '../../../../../schemas/hq.schema'

export const parentOf = (id: string): string =>
  id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : ''

/** What every row of the tree shares: expansion, selection and the page actions. */
export type HqTree = {
  expanded: Set<string>
  selectedPage: string | null
  canManage: boolean
  phone: boolean
  toggle: (id: string) => void
  expand: (id: string) => void
  onSelect: (id: string) => void
  onCreate: (parentId?: string) => void
  onCreateFolder: (parentId?: string) => void
  onRename: (page: HqPageSummary) => void
  onDelete: (id: string) => void
  onAsk: (props: { pageId: string; pageTitle: string }) => void
  onSetImportant: (props: { pageId: string; important: boolean }) => void
}

function SortableHqPage(props: {
  id: string
  index: number
  siblings: string[]
  disabled: boolean
  children: (props: {
    handleRef: (element: Element | null) => void
    isDropTarget: boolean
  }) => ReactNode
}) {
  const parent = `hq:${parentOf(props.id)}`
  const { ref, handleRef, isDropTarget, isDragSource } = useSortable({
    id: props.id,
    index: props.index,
    group: parent,
    type: parent,
    accept: parent,
    data: { siblings: props.siblings },
    disabled: props.disabled,
    collisionDetector: pointerIntersection,
  })
  return (
    <li ref={props.disabled ? undefined : ref} className='flex flex-col'>
      {props.children({ handleRef, isDropTarget: isDropTarget && !isDragSource })}
    </li>
  )
}

function HqPageIcon(props: { page: HqPageSummary; open: boolean }) {
  const iconClass = 'size-3.5 shrink-0 text-muted-foreground'
  if (props.page.icon)
    return (
      <span aria-hidden='true' className='w-4 text-center'>
        {props.page.icon}
      </span>
    )
  if (!props.page.isFolder)
    return <FileTextIcon aria-hidden='true' className={iconClass} />
  return props.open ? (
    <FolderOpenIcon aria-hidden='true' className={iconClass} />
  ) : (
    <FolderIcon aria-hidden='true' className={iconClass} />
  )
}

/** A page row's controls: drag handle, expand toggle, title and add button. */
function HqPageRow(props: {
  page: HqPageSummary
  tree: HqTree
  open: boolean
  selected: boolean
  draggable: boolean
  handleRef: (element: Element | null) => void
}) {
  const { page, tree, open, selected } = props
  const isFolder = Boolean(page.isFolder)
  const phone = tree.phone
  return (
    <>
      {props.draggable ? (
        <DragHandle
          label={`Drag to reorder ${page.title}`}
          handleRef={props.handleRef}
          className={phone ? 'size-8' : 'size-5'}
        />
      ) : null}
      <button
        type='button'
        aria-label={open ? `Collapse ${page.title}` : `Expand ${page.title}`}
        className={cn(
          'flex shrink-0 touch-manipulation items-center justify-center rounded text-muted-foreground',
          phone ? 'size-8' : 'size-5',
          !page.children.length && !isFolder && 'invisible',
        )}
        onClick={() => tree.toggle(page.id)}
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
        className={cn(
          'flex min-w-0 flex-1 touch-manipulation items-center gap-1.5 text-left',
          phone ? 'py-2' : 'py-1',
        )}
        aria-expanded={isFolder ? open : undefined}
        aria-current={selected ? 'page' : undefined}
        onClick={() => (isFolder ? tree.toggle(page.id) : tree.onSelect(page.id))}
      >
        <HqPageIcon page={page} open={open} />
        <span className='truncate'>{page.title}</span>
        {page.important ? (
          <StarIcon
            aria-label='Important'
            className='size-3 shrink-0 fill-warning text-warning'
          />
        ) : null}
      </button>
      <button
        type='button'
        aria-label={`Add a page inside ${page.title}`}
        title={isFolder ? 'Add page' : 'Add sub-page'}
        className={cn(
          'flex shrink-0 touch-manipulation items-center justify-center rounded text-muted-foreground',
          phone
            ? 'size-8 opacity-100'
            : 'size-5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
        )}
        onClick={() => {
          tree.expand(page.id)
          tree.onCreate(page.id)
        }}
      >
        <PlusIcon className={phone ? 'size-4' : 'size-3.5'} />
      </button>
    </>
  )
}

/** A page's context menu: ask about it, add inside it, or delete it. */
function HqPageMenu(props: { page: HqPageSummary; tree: HqTree }) {
  const { page, tree } = props
  const isFolder = Boolean(page.isFolder)
  return (
    <ContextMenuContent>
      {!isFolder && (
        <ContextMenuItem
          onSelect={() => tree.onAsk({ pageId: page.id, pageTitle: page.title })}
        >
          <MessageCircleMoreIcon
            aria-hidden='true'
            className='size-3.5 shrink-0 text-muted-foreground'
          />
          <span>Ask about this</span>
        </ContextMenuItem>
      )}
      <ContextMenuItem
        onSelect={() => {
          tree.expand(page.id)
          tree.onCreate(page.id)
        }}
      >
        <FilePlusIcon
          aria-hidden='true'
          className='size-3.5 shrink-0 text-muted-foreground'
        />
        <span>{isFolder ? 'New page' : 'Add sub-page'}</span>
      </ContextMenuItem>
      {isFolder && (
        <ContextMenuItem
          onSelect={() => {
            tree.expand(page.id)
            tree.onCreateFolder(page.id)
          }}
        >
          <FolderPlusIcon
            aria-hidden='true'
            className='size-3.5 shrink-0 text-muted-foreground'
          />
          <span>New folder</span>
        </ContextMenuItem>
      )}
      {!isFolder && tree.canManage ? (
        <ContextMenuItem
          onSelect={() =>
            tree.onSetImportant({ pageId: page.id, important: !page.important })
          }
        >
          {page.important ? (
            <StarOffIcon
              aria-hidden='true'
              className='size-3.5 shrink-0 text-muted-foreground'
            />
          ) : (
            <StarIcon
              aria-hidden='true'
              className='size-3.5 shrink-0 text-muted-foreground'
            />
          )}
          <span>{page.important ? 'Remove important' : 'Mark as important'}</span>
        </ContextMenuItem>
      ) : null}
      {tree.canManage ? (
        <ContextMenuItem onSelect={() => tree.onRename(page)}>
          <PencilIcon
            aria-hidden='true'
            className='size-3.5 shrink-0 text-muted-foreground'
          />
          <span>Rename</span>
        </ContextMenuItem>
      ) : null}
      {tree.canManage ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem variant='destructive' onSelect={() => tree.onDelete(page.id)}>
            <Trash2Icon aria-hidden='true' className='size-3.5 shrink-0' />
            <span>Delete</span>
          </ContextMenuItem>
        </>
      ) : null}
    </ContextMenuContent>
  )
}

/** Pages at one depth, each sortable among its siblings and expandable to its sub-pages. */
export function HqPageTree(props: {
  pages: HqPageSummary[]
  depth: number
  tree: HqTree
}) {
  const { pages, depth, tree } = props
  return pages.map((page, index) => {
    const isFolder = Boolean(page.isFolder)
    const open =
      tree.expanded.has(page.id) || Boolean(tree.selectedPage?.startsWith(`${page.id}/`))
    const selected = !isFolder && tree.selectedPage === page.id
    return (
      <SortableHqPage
        key={page.id}
        id={page.id}
        index={index}
        siblings={pages.map((item) => item.id)}
        disabled={!tree.canManage || pages.length < 2}
      >
        {({ handleRef, isDropTarget }) => (
          <>
            <ContextMenu>
              <ContextMenuTrigger
                asChild
                onContextMenu={(event) => event.stopPropagation()}
              >
                <div
                  className={cn(
                    'group flex items-center gap-1 rounded-md pr-1 text-sm hover:bg-accent/60',
                    selected && 'bg-accent text-accent-foreground',
                    isDropTarget && 'bg-accent/60',
                  )}
                  style={{ paddingLeft: `${depth * 12 + 4}px` }}
                >
                  <HqPageRow
                    page={page}
                    tree={tree}
                    open={open}
                    selected={selected}
                    draggable={tree.canManage && pages.length > 1}
                    handleRef={handleRef}
                  />
                </div>
              </ContextMenuTrigger>
              <HqPageMenu page={page} tree={tree} />
            </ContextMenu>
            {open &&
              (page.children.length > 0 ? (
                <ul className='flex flex-col'>
                  <HqPageTree pages={page.children} depth={depth + 1} tree={tree} />
                </ul>
              ) : isFolder ? (
                <p
                  className='py-1 text-xs text-muted-foreground'
                  style={{ paddingLeft: `${(depth + 1) * 12 + 24}px` }}
                >
                  Empty
                </p>
              ) : null)}
          </>
        )}
      </SortableHqPage>
    )
  })
}
