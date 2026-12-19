import { SparklesIcon } from 'lucide-react'

import { ErrorState } from '../../../../../components/ui/Ui'
import { PhoneEmailInboxSkeleton } from '../../PhoneEmailSkeleton/PhoneEmailSkeleton'
import type { AgentState } from '../emailSearchState/emailSearchState'
import { SearchResultRow } from '../PhoneEmailSearchResult/PhoneEmailSearchResult'

/** The email agent's answer in search: its progress, summary, the queries it ran and its picks. */
export function AgentAnswerView(props: {
  agent: AgentState
  accountId: string
  contactPhotoEmails?: ReadonlySet<string>
  onRetry: () => void
  onLeave: () => void
  onRunQuery: (query: string) => void
}) {
  const { agent } = props
  return (
    <section
      aria-label='Agent answer'
      aria-busy={agent.status === 'running'}
      className='flex flex-col gap-3'
    >
      <div className='flex items-center justify-between px-1'>
        <h2 className='flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase'>
          <SparklesIcon aria-hidden='true' className='size-3.5 text-primary' />
          Agent
        </h2>
        <button
          type='button'
          onClick={props.onLeave}
          className='touch-manipulation text-xs font-medium text-primary'
        >
          Keyword results
        </button>
      </div>
      {agent.status === 'running' ? (
        <>
          <div
            role='status'
            className='flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3'
          >
            <SparklesIcon
              aria-hidden='true'
              className='mt-0.5 size-4 shrink-0 text-primary motion-safe:animate-pulse'
            />
            <span className='flex min-w-0 flex-col gap-0.5'>
              <span className='text-sm font-medium'>Looking through your mail…</span>
              <span className='text-xs text-pretty text-muted-foreground'>
                Searching for “{agent.request}” and reading the top emails in full.
              </span>
            </span>
          </div>
          <PhoneEmailInboxSkeleton />
        </>
      ) : agent.status === 'error' ? (
        <ErrorState message={agent.error} onRetry={props.onRetry} />
      ) : (
        <>
          <p
            aria-live='polite'
            className='rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-pretty'
          >
            {agent.result.summary}
          </p>
          {agent.result.queries.length > 0 ? (
            <div className='flex flex-col gap-1.5'>
              <span className='px-1 text-xs text-muted-foreground'>
                Searched Gmail for
              </span>
              <div className='flex flex-wrap gap-1.5'>
                {agent.result.queries.map((item) => (
                  <button
                    key={item}
                    type='button'
                    aria-label={`Search for ${item}`}
                    onClick={() => props.onRunQuery(item)}
                    className='max-w-full touch-manipulation truncate rounded-full border bg-card px-3 py-1.5 font-mono text-[11px] active:bg-muted'
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {agent.result.threads.length > 0 ? (
            <ul role='list' aria-label='Agent matches' className='flex flex-col gap-2'>
              {agent.result.threads.map((thread) => (
                <SearchResultRow
                  key={thread.id}
                  accountId={props.accountId}
                  thread={thread}
                  terms={[]}
                  contactPhotoEmails={props.contactPhotoEmails}
                  reason={thread.reason}
                  onOpen={() => undefined}
                />
              ))}
            </ul>
          ) : (
            <button
              type='button'
              onClick={props.onRetry}
              className='h-10 touch-manipulation self-center rounded-full border bg-card px-4 text-xs font-medium'
            >
              Try again
            </button>
          )}
        </>
      )}
    </section>
  )
}
