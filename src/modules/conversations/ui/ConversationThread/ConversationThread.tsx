import { type ReactNode, type RefObject } from 'react'

import { AgentPlanCard, type AgentPlanCardItem } from '../AgentPlanCard/AgentPlanCard'
import {
  AgentApprovalCard,
  AnsweredQuestionLines,
  AskedQuestionLines,
} from '../AgentInteractionCards/AgentInteractionCards'
import { ConversationFileChanges } from '../ConversationFileChanges/ConversationFileChanges'
import { ConversationMessage } from '../ConversationMessage/ConversationMessage'
import { OptimisticConversationMessage } from '../ConversationMessage/OptimisticConversationMessage/OptimisticConversationMessage'
import { StickyConversationMessage } from './StickyConversationMessage/StickyConversationMessage'
import { cn } from 'cn'
import type {
  ConversationApproval,
  ConversationItem,
  ConversationQuestion,
} from '../../lib/useConversation/useConversation'
import type { OptimisticChatMessage } from '../../lib/useOptimisticMessages/useOptimisticMessages'
import type { AgentConversationCta } from '../../../../schemas/agentType.schema'
import {
  ConversationActivityGroup,
  ConversationUpdate,
  LiveAgentWork,
} from '../ConversationActivity/ConversationActivity'

export type ConversationGroup =
  | { activity: ConversationItem[] }
  | { changes: ConversationItem[] }
  | { item: ConversationItem }

export const activityItemTypes = [
  'commandExecution',
  'mcpToolCall',
  'webSearch',
  'reasoning',
]

/** The checklist pinned to the end of a thread, with the step the working line names. */
export type ConversationPlan = {
  title: string
  items: AgentPlanCardItem[]
  activeText?: string
}

/** The agent's latest `agentPlan` item, shaped for the pinned checklist. */
export const agentPlanFromItems = (props: {
  items: ConversationItem[]
}): { plan: ConversationPlan | null } => {
  const latest = [...props.items].reverse().find((item) => item.type === 'agentPlan')
  if (!latest?.plan?.length) return { plan: null }
  const active = latest.plan.find((item) => item.status === 'in_progress')
  return {
    plan: {
      title: 'Plan',
      items: latest.plan.map((item, index) => ({
        id: `${index}`,
        text: item.text,
        status: item.status,
      })),
      activeText: active ? (active.activeText ?? active.text) : undefined,
    },
  }
}

/**
 * Group tool activity between assistant messages into one collapsible block.
 * File changes get their own group so a turn's edits read as one summary card.
 */
export const groupConversationItems = (
  items: ConversationItem[],
): ConversationGroup[] => {
  const groups: ConversationGroup[] = []
  let activity: ConversationItem[] = []
  for (const item of items) {
    // The plan is pinned to the end of the thread, not placed in the flow.
    if (item.type === 'agentPlan') continue
    if (item.type === 'fileChange') {
      if (activity.length > 0) {
        groups.push({ activity })
        activity = []
      }
      const last = groups[groups.length - 1]
      if (last && 'changes' in last) last.changes.push(item)
      else groups.push({ changes: [item] })
      continue
    }
    if (activityItemTypes.includes(item.type)) {
      activity.push(item)
      continue
    }
    if (activity.length > 0) {
      groups.push({ activity })
      activity = []
    }
    groups.push({ item })
  }
  if (activity.length > 0) groups.push({ activity })
  return groups
}

export type ConversationThreadActions = {
  featureId?: string
  agentId?: string | null
  /** Opens Source control on a changed file's diff, or on its changes list. */
  onOpenChanges?: (path?: string) => void
  attachments?: (
    item: ConversationItem,
  ) => { id: string; name: string; src: string }[] | undefined
  onEditMessage?: (text: string, attachmentNames?: string[]) => void
  onRetryMessage?: (text: string, attachmentNames: string[]) => void
  onRegenerate?: () => void
  onDeleteMessage?: (id: string) => void
  onCta?: (cta: AgentConversationCta) => void
  /** Sends a quick reply from an interactive checklist card in the latest agent message. */
  onSendReply?: (text: string) => void
}

type ThreadProps = Parameters<typeof ConversationThread>[0]

/**
 * Groups the thread into turns. Each turn gives its sticky prompt a containing
 * block, so the next prompt pushes the previous one out of the viewport as its
 * response ends.
 */
function threadTurns(props: {
  groups: ConversationGroup[]
  compact: boolean
  renderGroup: (entry: ConversationGroup) => ReactNode
  optimistic: OptimisticChatMessage[]
  optimisticActions: ThreadProps['optimisticActions']
}): { id: string; content: ReactNode[] }[] {
  const turns: { id: string; content: ReactNode[] }[] = []
  props.groups.forEach((entry) => {
    const id =
      'item' in entry
        ? entry.item.id
        : 'activity' in entry
          ? entry.activity[0].id
          : entry.changes[0].id
    const isPrompt =
      'item' in entry && entry.item.type === 'userMessage' && !entry.item.provenance
    const content = props.renderGroup(entry)
    if (isPrompt) {
      turns.push({
        id,
        content: [
          <StickyConversationMessage key={id} compact={props.compact}>
            {content}
          </StickyConversationMessage>,
        ],
      })
    } else {
      const turn = turns.at(-1)
      if (turn) turn.content.push(content)
      else turns.push({ id, content: [content] })
    }
  })
  const optimisticActions = props.optimisticActions
  if (optimisticActions) {
    props.optimistic.forEach((message) => {
      turns.push({
        id: message.id,
        content: [
          <StickyConversationMessage key={message.id} compact={props.compact}>
            <OptimisticConversationMessage
              message={message}
              compact={props.compact}
              onRetry={optimisticActions.onRetry}
              onDelete={optimisticActions.onDelete}
              resendBlockedReason={optimisticActions.resendBlockedReason}
            />
          </StickyConversationMessage>,
        ],
      })
    })
  }
  return turns
}

/** What follows the last turn: the pinned plan, then a question, approval or working row. */
function ThreadTail(props: {
  plan: ThreadProps['plan']
  question: ThreadProps['question']
  approval: ThreadProps['approval']
  working: ThreadProps['working']
  activityWorking: boolean
  workingAboveActivity: boolean
  workingProgress: string | undefined
}) {
  return (
    <>
      {props.plan ? (
        <AgentPlanCard
          title={props.plan.title}
          items={props.plan.items}
          working={Boolean(props.working?.active || props.activityWorking)}
        />
      ) : null}
      {props.question ? (
        <AskedQuestionLines question={props.question} />
      ) : props.approval ? (
        <AgentApprovalCard
          approval={props.approval.value}
          busy={props.approval.busy}
          error={props.approval.error}
          onRespond={props.approval.onRespond}
        />
      ) : props.working?.active && !props.workingAboveActivity ? (
        <LiveAgentWork
          startedAt={props.working.startedAt}
          progress={props.workingProgress}
        />
      ) : null}
    </>
  )
}

/** Returns the id of the latest idle agent message when inline option replies are allowed. */
function latestInteractiveOptionsId(props: {
  lastGroup: ConversationGroup | undefined
  canReply: boolean
  busy: boolean
}): string | null {
  if (!props.canReply || props.busy) return null
  const lastItem =
    props.lastGroup && 'item' in props.lastGroup ? props.lastGroup.item : null
  return lastItem?.type === 'agentMessage' ? lastItem.id : null
}

function renderThreadGroup(props: {
  entry: ConversationGroup
  lastGroup: ConversationGroup | undefined
  compact: boolean
  actions: ConversationThreadActions
  activityWorking: ThreadProps['activityWorking']
  working: ThreadProps['working']
  workingAboveActivity: boolean
  workingProgress: string | undefined
  activeOptionsMessageId: string | null
}): ReactNode {
  const { entry } = props
  if ('changes' in entry) {
    return (
      <ConversationFileChanges
        key={entry.changes[0].id}
        items={entry.changes}
        onOpen={props.actions.onOpenChanges}
      />
    )
  }
  if ('activity' in entry) {
    return (
      <ConversationActivityGroup
        key={entry.activity[0].id}
        items={entry.activity}
        compact={props.compact}
        working={
          entry === props.lastGroup &&
          (Boolean(props.activityWorking?.active) || props.workingAboveActivity)
        }
        startedAt={
          props.workingAboveActivity
            ? props.working?.startedAt
            : props.activityWorking?.startedAt
        }
        progress={props.workingAboveActivity ? props.workingProgress : undefined}
      />
    )
  }
  if (entry.item.answers?.length) {
    return <AnsweredQuestionLines key={entry.item.id} answers={entry.item.answers} />
  }
  if (entry.item.type === 'agentUpdate') {
    return (
      <ConversationUpdate
        key={entry.item.id}
        item={entry.item}
        featureId={props.actions.featureId ?? ''}
        agentId={props.actions.agentId ?? null}
      />
    )
  }
  return (
    <ConversationMessage
      key={entry.item.id}
      item={entry.item}
      featureId={props.actions.featureId ?? ''}
      agentId={props.actions.agentId ?? null}
      compact={props.compact}
      attachments={props.actions.attachments?.(entry.item)}
      onEditMessage={props.actions.onEditMessage}
      onRetryMessage={props.actions.onRetryMessage}
      onRegenerate={props.actions.onRegenerate}
      onDeleteMessage={props.actions.onDeleteMessage}
      onCta={props.actions.onCta}
      interactiveOptions={entry.item.id === props.activeOptionsMessageId}
      onSendReply={props.actions.onSendReply}
    />
  )
}

/**
 * One conversation thread used by every chat surface. Feature chats and general
 * agent conversations differ only in the actions and data they pass in.
 */
export function ConversationThread(props: {
  compact: boolean
  groups: ConversationGroup[]
  actions: ConversationThreadActions
  optimisticMessages?: OptimisticChatMessage[]
  optimisticActions?: {
    onRetry: (message: OptimisticChatMessage) => void
    onDelete: (id: string) => void
    /** Why Resend cannot run right now; omitted when it can. */
    resendBlockedReason?: string | null
  }
  activityWorking?: { active: boolean; startedAt?: string | null }
  working?: { active: boolean; startedAt?: string | null; progress?: string }
  /** A checklist pinned above the working line: the agent's plan, or a feature's tasks. */
  plan?: ConversationPlan | null
  /** A pending question: the thread shows one line per question; its card sits above the composer. */
  question?: ConversationQuestion | null
  approval?: {
    value: ConversationApproval
    busy: 'accept' | 'acceptForSession' | 'decline' | null
    error: string | null
    onRespond: (decision: 'accept' | 'acceptForSession' | 'decline') => void
  } | null
  before?: ReactNode
  empty?: ReactNode
  scrollRef?: RefObject<HTMLDivElement | null>
  onScroll?: () => void
  announce?: boolean
  className?: string
  ariaLabel?: string
}) {
  const optimistic = props.optimisticMessages ?? []
  const lastGroup = props.groups[props.groups.length - 1]
  const showEmpty =
    props.groups.length === 0 && optimistic.length === 0 && Boolean(props.empty)
  // Mid-turn updates already show the agent's narration, so the working row
  // drops its duplicate progress text when any are on screen.
  const showsUpdates = props.groups.some(
    (entry) => 'item' in entry && entry.item.type === 'agentUpdate',
  )
  // The plan's active step is the clearest progress label when there is one.
  const workingProgress =
    props.plan?.activeText ?? (showsUpdates ? undefined : props.working?.progress)
  // A live working row sits above the trailing activity group, not below it,
  // unless a plan is pinned there: then the row stays below the plan.
  const workingAboveActivity =
    Boolean(props.working?.active) &&
    !props.plan &&
    !props.question &&
    !props.approval &&
    optimistic.length === 0 &&
    lastGroup !== undefined &&
    'activity' in lastGroup

  const activeOptionsMessageId = latestInteractiveOptionsId({
    lastGroup,
    canReply: Boolean(props.actions.onSendReply),
    busy: Boolean(
      props.working?.active ||
      props.activityWorking?.active ||
      props.question ||
      props.approval ||
      optimistic.length > 0,
    ),
  })

  const renderGroup = (entry: ConversationGroup): ReactNode =>
    renderThreadGroup({
      entry,
      lastGroup,
      compact: props.compact,
      actions: props.actions,
      activityWorking: props.activityWorking,
      working: props.working,
      workingAboveActivity,
      workingProgress,
      activeOptionsMessageId,
    })

  const turns = threadTurns({
    groups: props.groups,
    compact: props.compact,
    renderGroup,
    optimistic,
    optimisticActions: props.optimisticActions,
  })

  const tail = (
    <ThreadTail
      plan={props.plan}
      question={props.question}
      approval={props.approval}
      working={props.working}
      activityWorking={Boolean(props.activityWorking?.active)}
      workingAboveActivity={workingAboveActivity}
      workingProgress={workingProgress}
    />
  )
  return (
    <div
      ref={props.scrollRef}
      onScroll={props.onScroll}
      role='region'
      aria-label={props.ariaLabel ?? 'Conversation messages'}
      {...(props.announce
        ? { 'aria-live': 'polite' as const, 'aria-relevant': 'additions text' as const }
        : {})}
      className={cn('flex min-h-0 flex-col gap-3', props.className)}
    >
      {props.before}
      {showEmpty ? props.empty : null}
      {turns.map((turn, index) => (
        <div key={turn.id} className='flex min-w-0 shrink-0 flex-col gap-[inherit]'>
          {turn.content}
          {index === turns.length - 1 ? tail : null}
        </div>
      ))}
      {turns.length === 0 ? tail : null}
    </div>
  )
}
