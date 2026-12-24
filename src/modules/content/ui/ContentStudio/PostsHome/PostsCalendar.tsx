import { useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { cn } from 'cn'
import type { ContentReference } from '../studioApi'
import {
  dayKey,
  monthWeeks,
  type CalendarEvent,
} from './utils/calendarEvents/calendarEvents'

const kindLabels: Record<CalendarEvent['kind'], string> = {
  scheduled: 'Scheduled',
  published: 'Published',
}
/** Events a day cell lists before folding the rest into "+N more". */
const cellLimit = 3

const time = (date: Date) =>
  new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(date)

/** One post on the calendar, colored by whether it is scheduled or published. */
function CalendarEventButton(props: {
  event: CalendarEvent
  compact: boolean
  destinationLabel: (id: string) => string
  onOpen: (reference: ContentReference) => void
}) {
  const { event, compact } = props
  const destinations = event.destinations.map(props.destinationLabel).join(', ')
  return (
    <Button
      key={event.key}
      data-search-result
      variant='ghost'
      size='sm'
      title={`${kindLabels[event.kind]} ${time(event.at)} · ${destinations}`}
      aria-label={`${event.title}, ${kindLabels[event.kind].toLowerCase()} ${time(event.at)} on ${destinations}`}
      onClick={() => props.onOpen({ projectId: event.projectId, id: event.id })}
      className={cn(
        'h-auto w-full min-w-0 justify-start gap-1.5 border-l-2 px-1.5 py-1 text-left font-normal',
        event.kind === 'published'
          ? 'border-l-success bg-success/10 hover:bg-success/20'
          : 'border-l-warning bg-warning/10 hover:bg-warning/20',
        compact ? 'rounded-sm text-xs' : 'rounded-md text-sm',
      )}
    >
      <span className='shrink-0 text-muted-foreground tabular-nums'>
        {time(event.at)}
      </span>
      <span className='truncate'>{event.title}</span>
    </Button>
  )
}

/** The month's name, the controls that change it, and the color key. */
function CalendarHeader(props: {
  month: Date
  onToday: () => void
  onShift: (by: number) => void
}) {
  return (
    <header className='flex flex-wrap items-center gap-2'>
      <h3 className='text-base font-semibold' aria-live='polite'>
        {new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(
          props.month,
        )}
      </h3>
      <div className='ml-auto flex items-center gap-1'>
        <Button variant='outline' size='sm' onClick={props.onToday}>
          Today
        </Button>
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label='Previous month'
          onClick={() => props.onShift(-1)}
        >
          <ChevronLeftIcon />
        </Button>
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label='Next month'
          onClick={() => props.onShift(1)}
        >
          <ChevronRightIcon />
        </Button>
      </div>
      <div className='flex w-full items-center gap-3 text-xs text-muted-foreground'>
        <span className='flex items-center gap-1.5'>
          <span className='size-2 rounded-full bg-warning' aria-hidden />
          Scheduled
        </span>
        <span className='flex items-center gap-1.5'>
          <span className='size-2 rounded-full bg-success' aria-hidden />
          Published
        </span>
      </div>
    </header>
  )
}

/**
 * Scheduled and published posts by day. A post appears on the day it went
 * live, and on the day each send still ahead of it is due.
 */
export function PostsCalendar(props: {
  events: CalendarEvent[]
  destinationLabel: (id: string) => string
  onOpen: (reference: ContentReference) => void
}) {
  const [month, setMonth] = useState(() => {
    const today = new Date()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })
  const [expanded, setExpanded] = useState<string>()
  const { weeks } = monthWeeks({ month })
  const today = dayKey({ date: new Date() })
  const byDay = new Map<string, CalendarEvent[]>()
  props.events.forEach((event) => {
    const key = dayKey({ date: event.at })
    byDay.set(key, [...(byDay.get(key) ?? []), event])
  })
  const inMonth = (date: Date) => date.getMonth() === month.getMonth()
  const monthDays = weeks.flat().filter(inMonth)
  const agenda = monthDays.filter((date) => byDay.has(dayKey({ date })))
  const shift = (by: number) => {
    setExpanded(undefined)
    setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1))
  }
  const eventButton = (event: CalendarEvent, compact: boolean) => (
    <CalendarEventButton
      key={event.key}
      event={event}
      compact={compact}
      destinationLabel={props.destinationLabel}
      onOpen={props.onOpen}
    />
  )
  return (
    <section aria-label='Posts calendar' className='flex flex-col gap-3'>
      <CalendarHeader
        month={month}
        onToday={() => {
          const now = new Date()
          setExpanded(undefined)
          setMonth(new Date(now.getFullYear(), now.getMonth(), 1))
        }}
        onShift={shift}
      />
      {/* A month grid where there is room for it. */}
      <div
        role='grid'
        aria-label='Month'
        className='hidden overflow-hidden rounded-xl border bg-card @2xl:block'
      >
        <div role='row' className='grid grid-cols-7 border-b'>
          {weeks[0]!.map((date) => (
            <div
              key={date.getDay()}
              role='columnheader'
              className='px-2 py-1.5 text-xs font-medium text-muted-foreground'
            >
              {new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(date)}
            </div>
          ))}
        </div>
        {weeks.map((week) => (
          <div
            key={dayKey({ date: week[0]! })}
            role='row'
            className='grid grid-cols-7 border-b last:border-b-0'
          >
            {week.map((date) => {
              const key = dayKey({ date })
              const events = byDay.get(key) ?? []
              const open = expanded === key
              const shown = open ? events : events.slice(0, cellLimit)
              return (
                <div
                  key={key}
                  role='gridcell'
                  aria-label={new Intl.DateTimeFormat(undefined, {
                    dateStyle: 'full',
                  }).format(date)}
                  className={cn(
                    'flex min-h-28 min-w-0 flex-col gap-1 border-r p-1.5 last:border-r-0',
                    !inMonth(date) && 'bg-muted/30',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-6 items-center justify-center rounded-full text-xs tabular-nums',
                      inMonth(date) ? 'text-foreground' : 'text-muted-foreground',
                      key === today && 'bg-primary font-medium text-primary-foreground',
                    )}
                  >
                    {date.getDate()}
                  </span>
                  {shown.map((event) => eventButton(event, true))}
                  {events.length > cellLimit && (
                    <Button
                      variant='link'
                      size='sm'
                      className='h-auto justify-start p-0 px-1.5 text-xs text-muted-foreground'
                      onClick={() => setExpanded(open ? undefined : key)}
                    >
                      {open ? 'Show less' : `+${events.length - cellLimit} more`}
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      {/* A list of the month's days with posts on narrow screens. */}
      <div className='flex flex-col gap-3 @2xl:hidden'>
        {agenda.length ? (
          agenda.map((date) => {
            const key = dayKey({ date })
            return (
              <section
                key={key}
                aria-label={new Intl.DateTimeFormat(undefined, {
                  dateStyle: 'full',
                }).format(date)}
                className='flex flex-col gap-1.5'
              >
                <h4 className='flex items-center gap-2 text-sm font-medium'>
                  {new Intl.DateTimeFormat(undefined, {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                  }).format(date)}
                  {key === today && <Badge variant='secondary'>Today</Badge>}
                </h4>
                {byDay.get(key)!.map((event) => eventButton(event, false))}
              </section>
            )
          })
        ) : (
          <p className='rounded-xl border bg-card px-3 py-6 text-center text-sm text-muted-foreground'>
            No scheduled or published posts this month.
          </p>
        )}
      </div>
    </section>
  )
}
