import useSWR from 'swr'
import { ChevronRight, FileText } from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import type { HqEntrySummary, HqPageSummary } from '../../../../schemas/hq.schema'
import { apiGet } from '../../../../utils/api'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { PhoneProjectTabs } from '../PhoneProjectTabs/PhoneProjectTabs'
import { phoneHref } from '../phoneRoute/phoneRoute'

const flatten = (
  pages: HqPageSummary[],
  depth = 0,
): { page: HqPageSummary; depth: number }[] =>
  pages.flatMap((page) => [{ page, depth }, ...flatten(page.children, depth + 1)])

/** A project's HQ on the phone: recent journal entries and the page tree. */
export function PhoneHq(props: { projectId: string; projectName: string }) {
  const pages = useSWR([props.projectId, '/api/hq/pages'], ([, path]) =>
    apiGet<{ pages: HqPageSummary[] }>({ path }),
  )
  const entries = useSWR([props.projectId, '/api/hq/entries'], ([, path]) =>
    apiGet<{ entries: HqEntrySummary[] }>({ path }),
  )
  const error = pages.error ?? entries.error
  const link = (pageId: string) =>
    phoneHref({ name: 'hqPage', projectId: props.projectId, pageId })

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader title={props.projectName} subtitle='HQ' backHref='#/' />
      <PhoneProjectTabs projectId={props.projectId} tab='hq' />
      <main className='flex flex-col gap-4 p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]'>
        {error ? (
          <ErrorState
            message={error instanceof Error ? error.message : String(error)}
            onRetry={() => {
              void pages.mutate()
              void entries.mutate()
            }}
          />
        ) : !pages.data || !entries.data ? (
          [0, 1, 2].map((index) => <Skeleton key={index} className='h-14 rounded-xl' />)
        ) : (
          <>
            <section className='flex flex-col gap-2'>
              <h2 className='px-1 text-xs font-medium text-muted-foreground'>Journal</h2>
              {entries.data.entries.length === 0 ? (
                <p className='px-1 text-sm text-muted-foreground'>No entries yet.</p>
              ) : (
                entries.data.entries.slice(0, 10).map((entry) => (
                  <a
                    key={entry.id}
                    href={link(entry.id)}
                    className='flex min-h-14 items-center gap-3 rounded-xl border bg-card px-4 py-3 active:bg-muted'
                  >
                    <span className='flex min-w-0 flex-1 flex-col gap-1'>
                      <span className='truncate font-medium'>{entry.title}</span>
                      <span className='flex items-center gap-2 text-xs text-muted-foreground'>
                        <Badge variant='secondary'>{entry.kind}</Badge>
                        {entry.date}
                      </span>
                    </span>
                    <ChevronRight className='size-4 shrink-0 text-muted-foreground' />
                  </a>
                ))
              )}
            </section>
            <section className='flex flex-col gap-2'>
              <h2 className='px-1 text-xs font-medium text-muted-foreground'>Pages</h2>
              {pages.data.pages.length === 0 ? (
                <p className='px-1 text-sm text-muted-foreground'>No pages yet.</p>
              ) : (
                flatten(pages.data.pages).map(({ page, depth }) => (
                  <a
                    key={page.id}
                    href={link(page.id)}
                    className='flex min-h-12 items-center gap-3 rounded-xl border bg-card px-4 py-3 active:bg-muted'
                    style={{ marginLeft: `${depth * 12}px` }}
                  >
                    {page.icon ? (
                      <span aria-hidden='true'>{page.icon}</span>
                    ) : (
                      <FileText className='size-4 shrink-0 text-muted-foreground' />
                    )}
                    <span className='min-w-0 flex-1 truncate'>{page.title}</span>
                    <ChevronRight className='size-4 shrink-0 text-muted-foreground' />
                  </a>
                ))
              )}
            </section>
          </>
        )}
      </main>
    </div>
  )
}
