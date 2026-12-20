import { ChevronRight, SparklesIcon } from 'lucide-react'

import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from '../../../../lib/utils'
import type { EmailThreadSummary } from '../../../../schemas/email.schema'
import { useEmailShell } from '../emailData/emailData'
import { EmailListSkeleton } from '../EmailListSkeleton/EmailListSkeleton'
import { EmailThreadRow } from '../EmailThreadRow/EmailThreadRow'
import type { AgentState } from '../utils/emailSearchState/emailSearchState'

/** The "Ask the agent" row while the search has text; louder when it reads like a question. */
export function AskEmailAgentButton(props: {
  query: string
  question: boolean
  onAsk: () => void
}) {
  const { touch } = useEmailShell()
  return (
    <button
      data-search-result
      type='button'
      onClick={props.onAsk}
      className={cn(
        'flex w-full items-center gap-3 rounded-xl border px-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        touch ? 'touch-manipulation active:bg-muted' : 'hover:bg-primary/15',
        props.question
          ? cn('border-primary/40 bg-primary/10', touch ? 'min-h-16 py-3' : 'py-2.5')
          : cn('bg-card', touch ? 'min-h-12 py-2' : 'py-2'),
      )}
    >
      <span
        aria-hidden='true'
        className='flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary'
      >
        <SparklesIcon className='size-4' />
      </span>
      <span className='flex min-w-0 flex-1 flex-col'>
        <span className='text-sm font-medium'>Ask the agent</span>
        <span className='truncate text-xs text-muted-foreground'>
          Find “{props.query.trim()}”
        </span>
      </span>
      <ChevronRight
        aria-hidden='true'
        className='size-4 shrink-0 text-muted-foreground'
      />
    </button>
  )
}

/** The email agent's answer in search: its progress, summary, the queries it ran and its picks. */
export function EmailAgentAnswer(props: {
  agent: AgentState
  accountId: string
  contactPhotoEmails?: ReadonlySet<string>
  selectedThreadId?: string | null
  onOpen?: (thread: EmailThreadSummary) => void
  onRetry: () => void
  onLeave: () => void
  onRunQuery: (query: string) => void
}) {
  const { agent } = props
  const { touch } = useEmailShell()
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
          data-search-result
          type='button'
          onClick={props.onLeave}
          className='touch-manipulation text-xs font-medium text-primary hover:underline'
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
          <EmailListSkeleton rows={4} />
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
                    data-search-result
                    key={item}
                    type='button'
                    aria-label={`Search for ${item}`}
                    onClick={() => props.onRunQuery(item)}
                    className={cn(
                      'max-w-full touch-manipulation truncate rounded-full border bg-card font-mono text-[11px] hover:bg-muted active:bg-muted',
                      touch ? 'px-3 py-1.5' : 'px-2.5 py-1',
                    )}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {agent.result.threads.length > 0 ? (
            <ul
              role='list'
              aria-label='Agent matches'
              className={cn('flex flex-col', touch ? 'gap-2' : 'gap-0.5')}
            >
              {agent.result.threads.map(({ reason, ...thread }) => (
                <li key={thread.id}>
                  <EmailThreadRow
                    accountId={props.accountId}
                    thread={thread}
                    contactPhotoEmails={props.contactPhotoEmails}
                    reason={reason}
                    selected={thread.id === props.selectedThreadId}
                    onOpen={props.onOpen}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <button
              data-search-result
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
