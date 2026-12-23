import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import {
  BrainIcon,
  ChevronDownIcon,
  FileDiffIcon,
  GlobeIcon,
  Loader2Icon,
  SquareTerminalIcon,
  WrenchIcon,
} from 'lucide-react'

import { AgentPlanCard, type AgentPlanCardItem } from '../AgentPlanCard/AgentPlanCard'
import {
  AgentApprovalCard,
  AnsweredQuestionLines,
  AskedQuestionLines,
} from '../AgentInteractionCards/AgentInteractionCards'
import { ConversationFileChanges } from '../ConversationFileChanges/ConversationFileChanges'
import { ConversationMessage } from '../ConversationMessage/ConversationMessage'
import { OptimisticConversationMessage } from '../ConversationMessage/OptimisticConversationMessage/OptimisticConversationMessage'
import { MessageText } from '../ConversationMessage/MessageText/MessageText'
import { DiffLines } from '../../../sourceControl/ui/DiffLines/DiffLines'
import { StickyConversationMessage } from './StickyConversationMessage/StickyConversationMessage'
import { cn } from 'cn'
import type {
  ConversationApproval,
  ConversationItem,
  ConversationQuestion,
} from '../../lib/useConversation/useConversation'
import type { OptimisticChatMessage } from '../../lib/useOptimisticMessages/useOptimisticMessages'
import type { AgentConversationCta } from '../../../../schemas/agentType.schema'
import { fileChangeKindLabel } from '../../../../schemas/providerEvent.schema'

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

function activityText(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(activityText).filter(Boolean).join('\n')
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.text === 'string') return record.text
    try {
      return JSON.stringify(value, null, 2)
    } catch {
      return String(value)
    }
  }
  return value == null ? '' : String(value)
}

export function ConversationActivity(props: {
  item: ConversationItem
  compact: boolean
}) {
  const [open, setOpen] = useState(false)
  const { item } = props
  const activity = item.type
  if (activity === 'imageView' || activity === 'imageGeneration') return null
  const icon =
    activity === 'commandExecution' ? (
      <SquareTerminalIcon
        aria-hidden='true'
        className='size-4 shrink-0 text-muted-foreground'
      />
    ) : activity === 'fileChange' ? (
      <FileDiffIcon
        aria-hidden='true'
        className='size-4 shrink-0 text-muted-foreground'
      />
    ) : activity === 'mcpToolCall' ? (
      <WrenchIcon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
    ) : activity === 'webSearch' ? (
      <GlobeIcon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
    ) : (
      <BrainIcon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
    )
  const title =
    activity === 'commandExecution'
      ? 'Command'
      : activity === 'fileChange'
        ? `${item.changes?.length ?? 0} file change${(item.changes?.length ?? 0) === 1 ? '' : 's'}`
        : activity === 'mcpToolCall'
          ? [item.server, item.tool].filter(Boolean).join(' · ') || 'Tool call'
          : activity === 'webSearch'
            ? `Web search${item.query ? `: ${item.query}` : ''}`
            : 'Reasoning'
  return (
    <div className='rounded-xl border border-border/70 bg-card/40'>
      <button
        type='button'
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className='flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40'
      >
        {icon}
        <span className='min-w-0 flex-1 truncate'>{title}</span>
        {item.status ? (
          <span className='shrink-0 text-[10px] uppercase tracking-wide opacity-70'>
            {item.status}
          </span>
        ) : null}
        <ChevronDownIcon
          aria-hidden='true'
          className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>
      {open ? (
        <div className='flex flex-col gap-2 border-t border-border/60 px-3 py-2'>
          {activity === 'commandExecution' ? (
            <>
              {item.command ? (
                <pre className='overflow-x-auto rounded-lg bg-background/60 p-2 font-mono text-[11px] whitespace-pre-wrap break-words'>
                  {item.command}
                </pre>
              ) : null}
              {item.cwd ? (
                <p className='font-mono text-[10px] text-muted-foreground'>
                  In {item.cwd}
                </p>
              ) : null}
              {item.aggregatedOutput ? (
                <pre className='max-h-72 overflow-auto rounded-lg bg-background/60 p-2 font-mono text-[11px] whitespace-pre-wrap break-words'>
                  {item.aggregatedOutput}
                </pre>
              ) : null}
              <p className='text-[10px] text-muted-foreground'>
                {item.exitCode !== undefined
                  ? `Exit ${item.exitCode}`
                  : (item.status ?? '')}
                {item.durationMs ? ` · ${Math.round(item.durationMs / 100) / 10}s` : ''}
              </p>
            </>
          ) : null}
          {activity === 'fileChange'
            ? (item.changes ?? []).map((change) => {
                // Stored Codex changes may carry `kind` as `{ type, move_path }`.
                const kind = fileChangeKindLabel(change.kind)
                return (
                  <div key={change.path} className='flex flex-col gap-1'>
                    <p className='font-mono text-[11px] break-all text-foreground'>
                      {change.path}
                      {kind ? (
                        <span className='ml-2 text-muted-foreground'>{kind}</span>
                      ) : null}
                    </p>
                    {change.diff ? <DiffLines diff={change.diff} /> : null}
                  </div>
                )
              })
            : null}
          {activity === 'mcpToolCall' ? (
            <>
              <p className='text-[11px] text-muted-foreground'>Arguments</p>
              <pre className='max-h-48 overflow-auto rounded-lg bg-background/60 p-2 font-mono text-[11px] whitespace-pre-wrap break-words'>
                {activityText(item.arguments)}
              </pre>
              {item.result !== undefined ? (
                <>
                  <p className='text-[11px] text-muted-foreground'>Result</p>
                  <pre className='max-h-72 overflow-auto rounded-lg bg-background/60 p-2 font-mono text-[11px] whitespace-pre-wrap break-words'>
                    {activityText(item.result)}
                  </pre>
                </>
              ) : null}
              {item.error ? (
                <p className='text-[11px] text-destructive'>{activityText(item.error)}</p>
              ) : null}
            </>
          ) : null}
          {activity === 'webSearch' ? (
            <>
              {item.query ? <p className='text-[11px]'>{item.query}</p> : null}
              <p className='text-[10px] text-muted-foreground'>{item.status ?? ''}</p>
            </>
          ) : null}
          {activity === 'reasoning' ? (
            <pre className='max-h-72 overflow-auto rounded-lg bg-background/60 p-2 text-[11px] whitespace-pre-wrap break-words text-muted-foreground'>
              {activityText(item.summary) || activityText(item.content)}
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function ConversationActivityGroup(props: {
  items: ConversationItem[]
  compact: boolean
  working?: boolean
  startedAt?: string | null
  progress?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className='flex flex-col gap-2'>
      {props.working ? (
        <LiveAgentWork startedAt={props.startedAt} progress={props.progress} />
      ) : null}
      <div className='rounded-xl border border-border/70 bg-card/40'>
        <button
          type='button'
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className='flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40'
        >
          <SquareTerminalIcon aria-hidden='true' className='size-4 shrink-0' />
          <span className='font-medium'>
            {props.items.length} activity {props.items.length === 1 ? 'step' : 'steps'}
          </span>
          <ChevronDownIcon
            aria-hidden='true'
            className={cn(
              'ml-auto size-3.5 shrink-0 transition-transform',
              open && 'rotate-180',
            )}
          />
        </button>
        {open ? (
          <div className='flex flex-col gap-2 border-t border-border/60 p-2'>
            {props.items.map((item) => (
              <ConversationActivity key={item.id} item={item} compact={props.compact} />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** A short narration the agent wrote mid-turn, kept visible so the human stays in the loop. */
function ConversationUpdate(props: {
  item: ConversationItem
  featureId: string
  agentId: string | null
}) {
  return (
    <div className='border-l-2 border-border/70 pl-3 text-xs text-muted-foreground text-pretty'>
      <MessageText
        text={props.item.text ?? ''}
        featureId={props.featureId}
        agentId={props.agentId}
      />
    </div>
  )
}

function formatWorkingSeconds(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  if (minutes === 0) return `${seconds}s`
  const hours = Math.floor(minutes / 60)
  if (hours === 0) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`
  return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`
}

/** The single working state both conversation runtimes show. */
export function LiveAgentWork(props: { startedAt?: string | null; progress?: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const started = props.startedAt ? Date.parse(props.startedAt) : Number.NaN
  const elapsed = Number.isFinite(started)
    ? Math.max(0, Math.floor((now - started) / 1000))
    : null
  const label =
    elapsed === null ? 'Working…' : `Working for ${formatWorkingSeconds(elapsed)}`
  return (
    <div
      role='status'
      className='flex items-center gap-2 border-b border-border/60 pt-1 pb-2 text-xs text-muted-foreground tabular-nums'
    >
      <Loader2Icon aria-hidden='true' className='size-3.5 shrink-0 animate-spin' />
      <span className='min-w-0 truncate'>
        {props.progress ? `${label} — ${props.progress}` : label}
      </span>
    </div>
  )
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

  const renderGroup = (entry: ConversationGroup): ReactNode =>
    'changes' in entry ? (
      <ConversationFileChanges
        key={entry.changes[0].id}
        items={entry.changes}
        onOpen={props.actions.onOpenChanges}
      />
    ) : 'activity' in entry ? (
      <ConversationActivityGroup
        key={entry.activity[0].id}
        items={entry.activity}
        compact={props.compact}
        working={
          entry === lastGroup &&
          (Boolean(props.activityWorking?.active) || workingAboveActivity)
        }
        startedAt={
          workingAboveActivity
            ? props.working?.startedAt
            : props.activityWorking?.startedAt
        }
        progress={workingAboveActivity ? workingProgress : undefined}
      />
    ) : entry.item.answers?.length ? (
      <AnsweredQuestionLines key={entry.item.id} answers={entry.item.answers} />
    ) : entry.item.type === 'agentUpdate' ? (
      <ConversationUpdate
        key={entry.item.id}
        item={entry.item}
        featureId={props.actions.featureId ?? ''}
        agentId={props.actions.agentId ?? null}
      />
    ) : (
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
      />
    )

  // Each turn gives its sticky prompt a containing block, so the next prompt
  // pushes the previous one out of the viewport as its response ends.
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
    const content = renderGroup(entry)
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
    optimistic.forEach((message) => {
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

  const tail = (
    <>
      {props.plan ? (
        <AgentPlanCard
          title={props.plan.title}
          items={props.plan.items}
          working={Boolean(props.working?.active || props.activityWorking?.active)}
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
      ) : props.working?.active && !workingAboveActivity ? (
        <LiveAgentWork startedAt={props.working.startedAt} progress={workingProgress} />
      ) : null}
    </>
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
