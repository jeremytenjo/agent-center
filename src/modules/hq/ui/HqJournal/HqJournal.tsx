import { useState } from 'react'
import { BookOpenIcon } from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../../components/ui/skeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import { useApiResource } from '../../../../utils/api/useApiResource/useApiResource'
import type { HqEntryKind } from '../../../../schemas/hq.schema'
import { HQ_EVENTS, type HqEntriesResponse } from '../utils/hqApi/hqApi'

const KINDS: { id: HqEntryKind | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'standup', label: 'Standups' },
  { id: 'brief', label: 'Briefs' },
  { id: 'retro', label: 'Retros' },
  { id: 'step-back', label: 'Step-backs' },
  { id: 'note', label: 'Notes' },
]

const dayLabel = (date: string): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

/** The Personal Assistant's entries for this project, by day and kind. */
export function HqJournal(props: { onOpen: (id: string) => void }) {
  const [kind, setKind] = useState<HqEntryKind | 'all'>('all')
  const { data, error } = useApiResource<HqEntriesResponse>({
    path: kind === 'all' ? '/api/hq/entries' : `/api/hq/entries?kind=${kind}`,
    events: HQ_EVENTS,
  })
  const days = (data?.entries ?? []).reduce<Map<string, HqEntriesResponse['entries']>>(
    (map, entry) => map.set(entry.date, [...(map.get(entry.date) ?? []), entry]),
    new Map(),
  )

  return (
    <div className='flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4'>
      <div className='flex flex-col gap-1'>
        <h2 className='text-xl font-semibold'>Journal</h2>
        <p className='text-sm text-pretty text-muted-foreground'>
          Standups, briefs, retros and step-backs the Personal Assistant saved for this
          project. Each entry is a page you can edit.
        </p>
      </div>
      <div role='group' aria-label='Filter by kind' className='flex flex-wrap gap-1'>
        {KINDS.map((item) => (
          <Button
            key={item.id}
            size='sm'
            variant={kind === item.id ? 'secondary' : 'ghost'}
            aria-pressed={kind === item.id}
            onClick={() => setKind(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </div>
      {error ? (
        <ErrorMessage message={error} />
      ) : !data ? (
        <div
          role='status'
          aria-label='Loading journal entries'
          className='flex flex-col gap-4'
        >
          {[3, 2].map((count, groupIndex) => (
            <div key={groupIndex} className='flex flex-col gap-1'>
              <Skeleton className='h-3.5 w-36' />
              <div className='flex flex-col gap-1'>
                {Array.from({ length: count }, (_, rowIndex) => (
                  <div
                    key={rowIndex}
                    className='flex items-center gap-2 rounded-md border bg-card px-3 py-2'
                  >
                    <Skeleton className='h-5 w-16 shrink-0 rounded-full' />
                    <Skeleton className='h-4 flex-1 max-w-sm' />
                    {rowIndex % 2 === 0 ? (
                      <Skeleton className='ml-auto h-3.5 w-20 shrink-0' />
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : days.size === 0 ? (
        <EmptyState
          icon={<BookOpenIcon />}
          title='No entries yet'
          body='Scheduled jobs such as the daily standup save their results here.'
        />
      ) : (
        <ol className='flex flex-col gap-4'>
          {[...days.entries()].map(([date, entries]) => (
            <li key={date} className='flex flex-col gap-1'>
              <h3 className='text-xs font-medium text-muted-foreground'>
                {dayLabel(date)}
              </h3>
              <ul className='flex flex-col gap-1'>
                {entries.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type='button'
                      className='flex w-full items-center gap-2 rounded-md border bg-card px-3 py-2 text-left text-sm hover:bg-accent/60'
                      onClick={() => props.onOpen(entry.id)}
                    >
                      <Badge variant='secondary'>{entry.kind}</Badge>
                      <span className='min-w-0 flex-1 truncate'>{entry.title}</span>
                      {entry.job && (
                        <span className='truncate text-xs text-muted-foreground'>
                          {entry.job}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
