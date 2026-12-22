import { Fragment, type ReactNode } from 'react'
import { ChevronRightIcon } from 'lucide-react'

import { splitPinnedConversations } from '../../lib/sidebarConversations/sidebarConversations'
import { cn } from 'cn'

/**
 * A labelled group of `ConversationRow`s in an agents rail. The heading is
 * optional so an unlabelled list keeps the same spacing as a labelled one.
 */
export function ConversationSection(props: {
  label: string
  /** Shows the label as a heading; otherwise it only names the list. */
  showHeading?: boolean
  className?: string
  listClassName?: string
  children: ReactNode
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', props.className)}>
      {props.showHeading === false ? null : (
        <h3 className='px-1 text-xs font-medium text-muted-foreground'>{props.label}</h3>
      )}
      <ul
        role='list'
        aria-label={props.label}
        className={cn('flex flex-col gap-1.5', props.listClassName)}
      >
        {props.children}
      </ul>
    </div>
  )
}

/**
 * An ordered list split into a Pinned section and the rest. The rest gets its
 * heading only when a Pinned section sits above it, so an unpinned rail looks
 * like a plain list.
 */
export function PinnedConversationSections<T>(props: {
  items: T[]
  isPinned: (item: T) => boolean
  pinnedLabel?: string
  /** Names the unpinned list, for example Conversations or Agents. */
  label: string
  listClassName?: string
  renderItem: (item: T) => ReactNode
}) {
  const { pinned, rest } = splitPinnedConversations(props.items, props.isPinned)
  return (
    <Fragment>
      {pinned.length > 0 ? (
        <ConversationSection
          label={props.pinnedLabel ?? 'Pinned'}
          listClassName={props.listClassName}
        >
          {pinned.map(props.renderItem)}
        </ConversationSection>
      ) : null}
      {rest.length > 0 ? (
        <ConversationSection
          label={props.label}
          showHeading={pinned.length > 0}
          listClassName={props.listClassName}
        >
          {rest.map(props.renderItem)}
        </ConversationSection>
      ) : null}
    </Fragment>
  )
}

/** The collapsible Settled drawer under an agents rail list. */
export function SettledConversations(props: {
  count: number
  open: boolean
  onToggle: () => void
  /** Names the list for assistive technology. */
  listLabel?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('flex shrink-0 flex-col gap-1', props.className)}>
      <button
        type='button'
        onClick={props.onToggle}
        aria-expanded={props.open}
        className='flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted/50'
      >
        <span className='font-medium'>Settled</span>
        <span className='ml-auto tabular-nums'>{props.count}</span>
        <ChevronRightIcon
          aria-hidden='true'
          className={cn(
            'size-3.5 shrink-0 transition-transform',
            props.open && 'rotate-90',
          )}
        />
      </button>
      {props.open ? (
        <ul
          aria-label={props.listLabel}
          className='flex max-h-48 flex-col gap-1.5 overflow-y-auto'
        >
          {props.children}
        </ul>
      ) : null}
    </div>
  )
}
