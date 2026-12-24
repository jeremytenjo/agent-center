import { useEffect, useState } from 'react'
import {
  BrainIcon,
  ChevronDownIcon,
  FileDiffIcon,
  GlobeIcon,
  Loader2Icon,
  SquareTerminalIcon,
  WrenchIcon,
} from 'lucide-react'

import { MessageText } from '../ConversationMessage/MessageText/MessageText'
import { DiffLines } from '../../../sourceControl/ui/DiffLines/DiffLines'
import { cn } from 'cn'
import type { ConversationItem } from '../../lib/useConversation/useConversation'
import { fileChangeKindLabel } from '../../../../schemas/providerEvent.schema'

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
export function ConversationUpdate(props: {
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
