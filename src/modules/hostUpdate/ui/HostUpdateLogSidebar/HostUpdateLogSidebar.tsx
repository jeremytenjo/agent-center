import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LoaderIcon, XIcon } from 'lucide-react'

import { Badge } from '@agent-center/components/ui/badge'
import { Button } from '@agent-center/components/ui/button'
import type {
  HostUpdateLog,
  HostUpdateSummary,
  HostView,
} from '@agent-center/utils/host/desktopBridgeTypes/desktopBridgeTypes'
import { useHostView } from '@agent-center/modules/hostUpdate/lib'

export type UpdateLogPanel =
  | { visible: false }
  | {
      visible: true
      title: string
      status: 'running' | 'succeeded' | 'failed'
      /** The commits being promoted, shown above the output. */
      summary?: HostUpdateSummary
      lines: string[]
      /** What happens next, once the update ended. */
      note?: string
    }

/**
 * What the update log sidebar shows. It is open while an update or promotion
 * runs, whichever app or terminal started it. Once the run ends it stays open
 * with the result, but only in a window that watched it run (`seenRun`) and
 * until it is closed (`dismissedRun`). Only Agent Center Preview shows it:
 * Agent Center updates itself quietly in the background.
 */
export function updateLogPanel(props: {
  view: HostView | undefined
  seenRun: string | null
  dismissedRun: string | null
}): UpdateLogPanel {
  const view = props.view
  if (!view?.available || view.build !== 'dev') return { visible: false }
  const title = 'Promoting Agent Center'
  const log: HostUpdateLog | null = view.updateLog ?? null
  const running = Boolean(view.preparing || view.update?.phase === 'preparing')
  if (running) {
    if (log && props.dismissedRun === log.startedAt && !log.finishedAt)
      return { visible: false }
    // Until the new run writes its log, the file still holds the last one.
    const current = log && !log.finishedAt ? log : null
    return {
      visible: true,
      title,
      status: 'running',
      summary: current?.summary,
      lines: current?.lines ?? ['Starting…'],
    }
  }
  if (!log?.finishedAt || props.seenRun !== log.startedAt) return { visible: false }
  if (props.dismissedRun === log.startedAt) return { visible: false }
  return {
    visible: true,
    title,
    status: log.ok ? 'succeeded' : 'failed',
    summary: log.summary,
    lines: log.lines,
    note: log.ok
      ? 'Agent Center shows Update; it restarts into this version when you click it.'
      : undefined,
  }
}

/** A fixed right sidebar with the output of a running Agent Center update. */
export function HostUpdateLogSidebar() {
  const { data } = useHostView()
  const [seenRun, setSeenRun] = useState<string | null>(null)
  const [dismissedRun, setDismissedRun] = useState<string | null>(null)
  const log = data?.available ? data.updateLog : null
  const running = Boolean(
    data?.available && (data.preparing || data.update?.phase === 'preparing'),
  )
  useEffect(() => {
    if (running && log && !log.finishedAt) setSeenRun(log.startedAt)
  }, [running, log?.startedAt, log?.finishedAt])

  const panel = updateLogPanel({ view: data, seenRun, dismissedRun })
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const lineCount = panel.visible ? panel.lines.length : 0
  useLayoutEffect(() => {
    const element = scroller.current
    // Follow new output unless the person scrolled up to read.
    if (element && pinned.current) element.scrollTop = element.scrollHeight
  }, [lineCount, panel.visible])

  if (!panel.visible) return null
  return (
    <aside
      aria-label={panel.title}
      className='flex h-full w-96 shrink-0 flex-col border-l border-border bg-background'
    >
      <div className='flex items-center justify-between gap-2 border-b border-border px-3 py-2'>
        <div className='flex min-w-0 items-center gap-2'>
          <h2 className='truncate text-sm font-medium'>{panel.title}</h2>
          {panel.status === 'running' ? (
            <Badge variant='info'>
              <LoaderIcon data-icon='inline-start' className='motion-safe:animate-spin' />
              Running
            </Badge>
          ) : panel.status === 'succeeded' ? (
            <Badge variant='success'>Done</Badge>
          ) : (
            <Badge variant='destructive'>Failed</Badge>
          )}
        </div>
        <Button
          type='button'
          variant='ghost'
          size='icon-xs'
          aria-label='Close update log'
          title='Close update log'
          onClick={() => setDismissedRun(log?.startedAt ?? null)}
        >
          <XIcon />
        </Button>
      </div>
      {panel.summary ? <UpdateSummary summary={panel.summary} /> : null}
      <div
        ref={scroller}
        role='log'
        aria-live='polite'
        onScroll={(event) => {
          const element = event.currentTarget
          pinned.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < 24
        }}
        className='min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-xs/5 break-words whitespace-pre-wrap text-muted-foreground'
      >
        {panel.lines.map((line, index) => (
          <div
            key={index}
            className={
              line.startsWith('✗')
                ? 'text-destructive'
                : line.startsWith('✓')
                  ? 'text-success'
                  : undefined
            }
          >
            {line}
          </div>
        ))}
      </div>
      {panel.note ? (
        <p className='border-t border-border px-3 py-2 text-xs text-pretty text-muted-foreground'>
          {panel.note}
        </p>
      ) : null}
    </aside>
  )
}

const short = (commit: string | null): string => (commit ?? '').slice(0, 7)

/** What the update brings in: the commits since the snapshot Agent Center runs. */
export function summaryHeading(summary: HostUpdateSummary): string {
  if (!summary.from) return `First build, from ${short(summary.to)}`
  const count = summary.total === 1 ? '1 change' : `${summary.total} changes`
  return `${count} · ${short(summary.from)} → ${short(summary.to)}`
}

function UpdateSummary(props: { summary: HostUpdateSummary }) {
  const { changes, total, from } = props.summary
  const more = total - changes.length
  return (
    <section
      aria-label='Changes being promoted'
      className='flex max-h-[40%] shrink-0 flex-col gap-1.5 overflow-y-auto border-b border-border px-3 py-2'
    >
      <h3 className='text-xs font-medium text-foreground'>
        {summaryHeading(props.summary)}
      </h3>
      {changes.length > 0 ? (
        <ul className='flex flex-col gap-1'>
          {!from ? (
            <li className='text-xs text-muted-foreground'>Latest commits:</li>
          ) : null}
          {changes.map((change) => (
            <li key={change.commit} className='flex gap-2 text-xs/5'>
              <span className='shrink-0 font-mono text-muted-foreground'>
                {change.commit}
              </span>
              <span className='min-w-0 text-pretty text-foreground'>
                {change.subject}
              </span>
            </li>
          ))}
          {from && more > 0 ? (
            <li className='text-xs text-muted-foreground'>and {more} more</li>
          ) : null}
        </ul>
      ) : null}
    </section>
  )
}
