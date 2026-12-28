import { type ReactNode, useMemo, useState } from 'react'
import { ListFilterIcon } from 'lucide-react'

import { ConversationSection } from '../../../../modules/conversations/ui/ConversationSection/ConversationSection'
import { Button } from '../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import { capitalizeName } from '../../../../utils/lib/formatName/formatName'
import {
  type AgentTypeFilterOption,
  agentTypeFilterOptions,
  type SidebarConversationEntry,
} from '../../../../modules/conversations/lib/sidebarConversations/sidebarConversations'
import { FEATURE_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'
import { SCHEDULED_AGENT_TYPE_ID } from '../../../../modules/scheduledAgents/core/scheduledAgentType/scheduledAgentType'
import type { ListedAgentConversation, ListedFeature } from '../../agentCenterTypes'

type Entry = SidebarConversationEntry<ListedFeature, ListedAgentConversation>

/** Scheduled agents and their runs stay out of All agents; they have their own option. */
const inAllAgents = (typeId: string): boolean => typeId !== SCHEDULED_AGENT_TYPE_ID

/** Which conversations the rail lists: the active ones or the settled ones. */
export type ConversationStatusFilter = 'active' | 'settled'

/**
 * Narrows the agents rail to active or settled conversations, and to one agent
 * type. All agents leaves out Scheduled conversations, which always have their own option. Feature rows belong to the Feature
 * Agent type; the options are the types that have conversations, settled ones
 * included, so a type whose conversations are all settled can still be shown.
 */
export function useAgentTypeFilter(props: {
  features: ListedFeature[] | null | undefined
  conversations: ListedAgentConversation[]
  entries: Entry[]
  settled: ListedAgentConversation[]
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [status, setStatus] = useState<ConversationStatusFilter>('active')
  const hasSettled = props.conversations.some((conversation) =>
    Boolean(conversation.archivedAt),
  )
  const options = useMemo(
    () =>
      agentTypeFilterOptions([
        ...(props.features ?? []).map(() => ({
          typeId: FEATURE_AGENT_TYPE_ID,
          typeName: 'Feature Agent',
        })),
        ...props.conversations.map((conversation) => ({
          typeId: conversation.typeId,
          typeName: capitalizeName(conversation.typeName),
        })),
        // Always offered: All agents leaves Scheduled out, so this is where they are.
        { typeId: SCHEDULED_AGENT_TYPE_ID, typeName: 'Scheduled' },
      ]),
    [props.conversations, props.features],
  )
  // A filter for a type that no longer has conversations lists everything again.
  const active = options.find((option) => option.id === selected) ?? null
  const entries = active
    ? props.entries.filter((entry) =>
        entry.kind === 'feature'
          ? active.id === FEATURE_AGENT_TYPE_ID
          : entry.conversation.typeId === active.id,
      )
    : props.entries.filter(
        (entry) => entry.kind === 'feature' || inAllAgents(entry.conversation.typeId),
      )
  const settled = active
    ? props.settled.filter((conversation) => conversation.typeId === active.id)
    : props.settled.filter((conversation) => inAllAgents(conversation.typeId))
  // With nothing settled left, the Settled view falls back to the active list.
  const shownStatus: ConversationStatusFilter = hasSettled ? status : 'active'
  const isScheduled = (typeId: string) => !inAllAgents(typeId)
  // Scheduled conversations the current view would list once Scheduled is chosen.
  const scheduledCount =
    shownStatus === 'settled'
      ? props.settled.filter((conversation) => isScheduled(conversation.typeId)).length
      : props.entries.filter(
          (entry) => entry.kind !== 'feature' && isScheduled(entry.conversation.typeId),
        ).length
  // Finished Scheduled runs nobody has opened yet; the filter button shows the count.
  const scheduledUnreadCount = props.conversations.filter(
    (conversation) =>
      isScheduled(conversation.typeId) &&
      conversation.unread &&
      !conversation.workingSince,
  ).length
  return {
    options,
    active,
    select: setSelected,
    status: shownStatus,
    selectStatus: setStatus,
    hasSettled,
    scheduledCount,
    scheduledUnreadCount,
    entries,
    settled,
    /** Rows the current view lists. */
    listedCount: shownStatus === 'settled' ? settled.length : entries.length,
  }
}

/**
 * The filter button left of New Agent: active or settled conversations, then
 * the agent type. Hidden while there is nothing to choose between.
 */
export function AgentTypeFilterMenu(props: {
  options: AgentTypeFilterOption[]
  active: AgentTypeFilterOption | null
  onSelect: (typeId: string | null) => void
  status: ConversationStatusFilter
  onStatusChange: (status: ConversationStatusFilter) => void
  hasSettled: boolean
  /** Scheduled conversations in the current view, shown beside the Scheduled option. */
  scheduledCount?: number
  /** Unread Scheduled runs, shown as a badge on the filter button. */
  scheduledUnreadCount?: number
}) {
  const scheduled = props.options.find((option) => !inAllAgents(option.id))
  const others = props.options.filter((option) => inAllAgents(option.id))
  // Scheduled is never in All agents, so its option always shows.
  const showTypes = props.options.length >= 2 || Boolean(scheduled)
  if (!showTypes && !props.hasSettled) return null
  const applied = [
    ...(props.status === 'settled' ? ['Settled'] : []),
    ...(props.active ? [props.active.label] : []),
  ]
  const unread = props.scheduledUnreadCount ?? 0
  const unreadLabel = unread
    ? `${unread} unread scheduled ${unread === 1 ? 'run' : 'runs'}`
    : ''
  const label = [
    applied.length
      ? `Filter conversations: ${applied.join(', ')}`
      : 'Filter conversations',
    unreadLabel,
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant={applied.length ? 'secondary' : 'ghost'}
          size='icon-sm'
          className='relative shrink-0'
          aria-label={label}
          title={label}
        >
          <ListFilterIcon />
          {unread ? (
            <span
              aria-hidden
              className='absolute -top-1 -right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-medium text-primary-foreground tabular-nums'
            >
              {unread > 99 ? '99+' : unread}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='min-w-48'>
        {props.hasSettled ? (
          <>
            <DropdownMenuLabel>Show</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={props.status}
              onValueChange={(value) =>
                props.onStatusChange(value === 'settled' ? 'settled' : 'active')
              }
            >
              <DropdownMenuRadioItem value='active'>Active</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value='settled'>Settled</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </>
        ) : null}
        {props.hasSettled && showTypes ? <DropdownMenuSeparator /> : null}
        {showTypes ? (
          <>
            <DropdownMenuLabel>Agent type</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={props.active?.id ?? 'all'}
              onValueChange={(value) => props.onSelect(value === 'all' ? null : value)}
            >
              <DropdownMenuRadioItem value='all'>All agents</DropdownMenuRadioItem>
              {others.map((option) => (
                <DropdownMenuRadioItem key={option.id} value={option.id}>
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
              {scheduled ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuRadioItem value={scheduled.id}>
                    {scheduled.label}
                    {props.scheduledCount === undefined ? null : (
                      <DropdownMenuShortcut className='tracking-normal tabular-nums'>
                        {props.scheduledCount}
                      </DropdownMenuShortcut>
                    )}
                  </DropdownMenuRadioItem>
                </>
              ) : null}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The empty list while the filter hides every conversation. */
export function AgentTypeFilterEmpty(props: {
  active: AgentTypeFilterOption | null
  status: ConversationStatusFilter
  search: string
  onShowAll: () => void
}) {
  const kind = [
    props.status === 'settled' ? 'settled' : props.search ? '' : 'active',
    props.active?.label ?? '',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <div className='flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center'>
      <p className='text-sm text-muted-foreground'>
        {props.search
          ? `No ${kind} conversations match “${props.search}”.`
          : `No ${kind} conversations.`}
      </p>
      <Button variant='outline' size='sm' onClick={props.onShowAll}>
        {props.status === 'settled' ? 'Show active conversations' : 'Show all agents'}
      </Button>
    </div>
  )
}

/** The Settled view of the rail: settled conversations, or why there are none. */
export function SettledConversationList(props: {
  filter: Pick<
    ReturnType<typeof useAgentTypeFilter>,
    'active' | 'settled' | 'selectStatus'
  >
  search: string
  renderRow: (conversation: ListedAgentConversation) => ReactNode
}) {
  if (props.filter.settled.length === 0)
    return (
      <AgentTypeFilterEmpty
        active={props.filter.active}
        status='settled'
        search={props.search}
        onShowAll={() => props.filter.selectStatus('active')}
      />
    )
  return (
    <ConversationSection label='Settled'>
      {props.filter.settled.map((conversation) => props.renderRow(conversation))}
    </ConversationSection>
  )
}
