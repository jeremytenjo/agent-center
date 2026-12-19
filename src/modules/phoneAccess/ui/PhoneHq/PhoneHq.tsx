import { useState } from 'react'
import useSWR from 'swr'
import { ChevronRight, FileText, Loader2Icon, Plus, X } from 'lucide-react'

import { GlassBadge, GlassButton } from '../../../../../vendor/liquid-glass'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from '../../../../lib/utils'
import type { HqEntrySummary, HqPage, HqPageSummary } from '../../../../schemas/hq.schema'
import { apiGet, apiPost } from '../../../../utils/api'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { PhoneProjectTabs } from '../PhoneProjectTabs/PhoneProjectTabs'
import { phoneHref } from '../phoneRoute/phoneRoute'

const flatten = (
  pages: HqPageSummary[],
  depth = 0,
): { page: HqPageSummary; depth: number }[] =>
  pages.flatMap((page) => [{ page, depth }, ...flatten(page.children, depth + 1)])

const INITIAL_JOURNAL_LIMIT = 10

/** A project's HQ on the phone: recent journal entries, the page tree, and creating a page. */
export function PhoneHq(props: { projectId: string; projectName: string }) {
  const pages = useSWR([props.projectId, '/api/hq/pages'], ([, path]) =>
    apiGet<{ pages: HqPageSummary[] }>({ path }),
  )
  const entries = useSWR([props.projectId, '/api/hq/entries'], ([, path]) =>
    apiGet<{ entries: HqEntrySummary[] }>({ path }),
  )
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [showAllEntries, setShowAllEntries] = useState(false)

  const error = pages.error ?? entries.error
  const link = (pageId: string) =>
    phoneHref({ name: 'hqPage', projectId: props.projectId, pageId })

  const createPage = async (): Promise<void> => {
    const trimmed = title.trim()
    if (!trimmed || submitting) return
    setSubmitting(true)
    setCreateError(null)
    try {
      const result = await apiPost<{ page: HqPage }>({
        path: '/api/hq/pages',
        body: { title: trimmed },
      })
      void pages.mutate()
      window.location.hash = link(result.page.id)
    } catch (reason) {
      setCreateError(reason instanceof Error ? reason.message : String(reason))
      setSubmitting(false)
    }
  }

  const allEntries = entries.data?.entries ?? []
  const visibleEntries = showAllEntries
    ? allEntries
    : allEntries.slice(0, INITIAL_JOURNAL_LIMIT)

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader
        title={props.projectName}
        subtitle='HQ'
        backHref='#/'
        action={
          <GlassButton
            size='md'
            material={creating ? 'clear' : 'tinted'}
            icon={creating ? <X /> : <Plus />}
            aria-label={creating ? 'Close new page form' : 'New HQ page'}
            aria-expanded={creating}
            className={cn(
              'size-11 touch-manipulation !px-0',
              creating ? '' : 'bg-primary text-primary-foreground',
            )}
            onClick={() => {
              setCreating((open) => !open)
              setCreateError(null)
            }}
          />
        }
      />
      <PhoneProjectTabs projectId={props.projectId} tab='hq' />
      <main className='flex flex-col gap-4 p-3 pb-[max(env(safe-area-inset-bottom,0px),1rem)]'>
        {creating ? (
          <form
            aria-label='New HQ page'
            className='flex flex-col gap-2.5 rounded-2xl border bg-card p-3 shadow-sm'
            onSubmit={(event) => {
              event.preventDefault()
              void createPage()
            }}
          >
            <label
              htmlFor='phone-hq-new-title'
              className='px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground'
            >
              New page
            </label>
            <input
              id='phone-hq-new-title'
              type='text'
              value={title}
              disabled={submitting}
              placeholder='Page title…'
              autoFocus
              onChange={(event) => setTitle(event.target.value)}
              className='h-11 w-full rounded-xl border bg-background px-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring/50 focus-visible:ring-2 focus-visible:ring-ring/25'
            />
            {createError ? (
              <p
                role='alert'
                className='rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-pretty text-destructive'
              >
                {createError}
              </p>
            ) : null}
            <div className='flex items-center justify-end gap-2'>
              <GlassButton
                size='sm'
                type='button'
                disabled={submitting}
                className='min-h-10 touch-manipulation'
                onClick={() => {
                  setCreating(false)
                  setTitle('')
                  setCreateError(null)
                }}
              >
                Cancel
              </GlassButton>
              <GlassButton
                size='sm'
                type='submit'
                material='tinted'
                disabled={submitting || !title.trim()}
                icon={
                  submitting ? (
                    <Loader2Icon className='motion-safe:animate-spin' />
                  ) : undefined
                }
                iconPosition='start'
                className='min-h-10 touch-manipulation bg-primary text-primary-foreground'
              >
                {submitting ? 'Creating…' : 'Create'}
              </GlassButton>
            </div>
          </form>
        ) : null}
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
              <h2 className='px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
                Journal
              </h2>
              {allEntries.length === 0 ? (
                <p className='px-1 text-sm text-muted-foreground'>No entries yet.</p>
              ) : (
                <>
                  {visibleEntries.map((entry) => (
                    <a
                      key={entry.id}
                      href={link(entry.id)}
                      className='flex min-h-14 touch-manipulation items-center gap-3 rounded-xl border bg-card px-4 py-3 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                    >
                      <span className='flex min-w-0 flex-1 flex-col gap-1'>
                        <span className='truncate text-[15px] font-medium'>
                          {entry.title}
                        </span>
                        <span className='flex items-center gap-2 text-xs text-muted-foreground'>
                          <GlassBadge>{entry.kind}</GlassBadge>
                          {entry.date}
                        </span>
                      </span>
                      <ChevronRight
                        aria-hidden='true'
                        className='size-4 shrink-0 text-muted-foreground'
                      />
                    </a>
                  ))}
                  {allEntries.length > INITIAL_JOURNAL_LIMIT ? (
                    <button
                      type='button'
                      onClick={() => setShowAllEntries((expanded) => !expanded)}
                      className='min-h-11 touch-manipulation rounded-xl border border-dashed px-4 py-2 text-xs font-medium text-muted-foreground transition-colors active:bg-muted active:text-foreground'
                    >
                      {showAllEntries
                        ? 'Show recent entries'
                        : `Show all ${allEntries.length} entries`}
                    </button>
                  ) : null}
                </>
              )}
            </section>
            <section className='flex flex-col gap-2'>
              <h2 className='px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
                Pages
              </h2>
              {pages.data.pages.length === 0 ? (
                <p className='px-1 text-sm text-muted-foreground'>
                  No pages yet. Tap + to create one.
                </p>
              ) : (
                flatten(pages.data.pages).map(({ page, depth }) => (
                  <a
                    key={page.id}
                    href={link(page.id)}
                    className='flex min-h-12 touch-manipulation items-center gap-3 rounded-xl border bg-card px-4 py-3 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                    style={{ marginLeft: `${Math.min(depth, 4) * 12}px` }}
                  >
                    {page.icon ? (
                      <span aria-hidden='true'>{page.icon}</span>
                    ) : (
                      <FileText
                        aria-hidden='true'
                        className='size-4 shrink-0 text-muted-foreground'
                      />
                    )}
                    <span className='min-w-0 flex-1 truncate text-[15px]'>
                      {page.title}
                    </span>
                    <ChevronRight
                      aria-hidden='true'
                      className='size-4 shrink-0 text-muted-foreground'
                    />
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
