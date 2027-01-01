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
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import { capitalizeName } from '../../../../utils/lib/formatName/formatName'
import {
  type AgentTypeFilterOption,
  agentTypeFilterOptions,
  type SidebarConversationEntry,
} from '../../../../modules/conversations/lib/sidebarConversations/sidebarConversations'
import { FEATURE_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'
import {
  SCHEDULED_AGENT_TYPE_ID,
  listedUnderScheduled,
} from '../../../../modules/scheduledAgents/core/scheduledAgentType/scheduledAgentType'
import type { ListedAgentConversation, ListedFeature } from '../../agentCenterTypes'

type Entry = SidebarConversationEntry<ListedFeature, ListedAgentConversation>

/** Scheduled agents and their runs stay out of All agents; they have their own button. */
const inAllAgents = (typeId: string): boolean => typeId !== SCHEDULED_AGENT_TYPE_ID

/**
 * The filter a conversation belongs to: Scheduled for Scheduled agents and
 * nightly content runs, else its own type.
 */
const laneOf = (conversation: ListedAgentConversation): string =>
  listedUnderScheduled(conversation) ? SCHEDULED_AGENT_TYPE_ID : conversation.typeId

/** Which conversations the rail lists: the active ones or the settled ones. */
export type ConversationStatusFilter = 'active' | 'settled'

/**
 * Narrows the agents rail to active or settled conversations, and to one agent
 * type. All agents leaves out Scheduled conversations, which have their own
 * button (always shown; `hasScheduled` says whether the project has any). Feature rows belong to the Feature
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
        // Always offered: the Scheduled button stays visible and explains how to add one.
        { typeId: SCHEDULED_AGENT_TYPE_ID, typeName: 'Scheduled' },
        ...(props.features ?? []).map(() => ({
          typeId: FEATURE_AGENT_TYPE_ID,
          typeName: 'Feature Agent',
        })),
        ...props.conversations.map((conversation) =>
          listedUnderScheduled(conversation)
            ? { typeId: SCHEDULED_AGENT_TYPE_ID, typeName: 'Scheduled' }
            : {
                typeId: conversation.typeId,
                typeName: capitalizeName(conversation.typeName),
              },
        ),
      ]),
    [props.conversations, props.features],
  )
  // A filter for a type that no longer has conversations lists everything again.
  const active = options.find((option) => option.id === selected) ?? null
  const entries = active
    ? props.entries.filter((entry) =>
        entry.kind === 'feature'
          ? active.id === FEATURE_AGENT_TYPE_ID
          : laneOf(entry.conversation) === active.id,
      )
    : props.entries.filter(
        (entry) => entry.kind === 'feature' || inAllAgents(laneOf(entry.conversation)),
      )
  const settled = active
    ? props.settled.filter((conversation) => laneOf(conversation) === active.id)
    : props.settled.filter((conversation) => inAllAgents(laneOf(conversation)))
  // With nothing settled left, the Settled view falls back to the active list.
  const shownStatus: ConversationStatusFilter = hasSettled ? status : 'active'
  const isScheduled = listedUnderScheduled
  // The project has scheduled agents once any Scheduled conversation exists, settled included.
  const hasScheduled = props.conversations.some((conversation) =>
    isScheduled(conversation),
  )
  // Scheduled conversations the current view would list once Scheduled is chosen.
  const scheduledCount =
    shownStatus === 'settled'
      ? props.settled.filter((conversation) => isScheduled(conversation)).length
      : props.entries.filter(
          (entry) => entry.kind !== 'feature' && isScheduled(entry.conversation),
        ).length
  // Finished, unsettled Scheduled runs nobody has opened yet; the Scheduled button shows the count.
  const scheduledUnreadCount = props.conversations.filter(
    (conversation) =>
      isScheduled(conversation) &&
      conversation.unread &&
      !conversation.workingSince &&
      !conversation.archivedAt,
  ).length
  // Scheduled runs working right now; the Scheduled button shows a running badge.
  const scheduledRunningCount = props.conversations.filter(
    (conversation) =>
      isScheduled(conversation) && conversation.workingSince && !conversation.archivedAt,
  ).length
  return {
    options,
    active,
    select: setSelected,
    status: shownStatus,
    selectStatus: setStatus,
    hasSettled,
    hasScheduled,
    scheduledCount,
    scheduledUnreadCount,
    scheduledRunningCount,
    entries,
    settled,
    /** Rows the current view lists. */
    listedCount: shownStatus === 'settled' ? settled.length : entries.length,
  }
}

/**
 * The filter button left of New Agent: active or settled conversations, then
 * the agent type. Scheduled is not offered here: it has its own button
 * (`ScheduledAgentsButton`). Hidden while there is nothing to choose between.
 */
export function AgentTypeFilterMenu(props: {
  options: AgentTypeFilterOption[]
  active: AgentTypeFilterOption | null
  onSelect: (typeId: string | null) => void
  status: ConversationStatusFilter
  onStatusChange: (status: ConversationStatusFilter) => void
  hasSettled: boolean
}) {
  const others = props.options.filter((option) => inAllAgents(option.id))
  const showTypes = others.length >= 2
  if (!showTypes && !props.hasSettled) return null
  const typeApplied = props.active && inAllAgents(props.active.id) ? props.active : null
  const applied = [
    ...(props.status === 'settled' ? ['Settled'] : []),
    ...(typeApplied ? [typeApplied.label] : []),
  ]
  const label = applied.length
    ? `Filter conversations: ${applied.join(', ')}`
    : 'Filter conversations'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant={applied.length ? 'secondary' : 'ghost'}
          size='icon-sm'
          className='shrink-0'
          aria-label={label}
          title={label}
        >
          <ListFilterIcon />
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
              value={props.active ? (typeApplied?.id ?? '') : 'all'}
              onValueChange={(value) => props.onSelect(value === 'all' ? null : value)}
            >
              <DropdownMenuRadioItem value='all'>All agents</DropdownMenuRadioItem>
              {others.map((option) => (
                <DropdownMenuRadioItem key={option.id} value={option.id}>
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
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
