import { useState } from 'react'
import { ChevronDownIcon, FileCodeIcon } from 'lucide-react'

import { Button } from '@agent-center/components/ui/button'
import { cn } from 'cn'
import { summarizeFileChanges } from '../../lib/fileChanges/fileChanges'
import { type ConversationItem } from '../../lib/useConversation/useConversation'

/**
 * The file changes a runtime reported for one stretch of work: how many files,
 * the added and removed line counts, and the path list. A row opens its diff in
 * Source control, where media files show as media, and View changes opens the
 * whole changes list there. The last row reveals the rest of the list.
 */
export function ConversationFileChanges(props: {
  items: ConversationItem[]
  /** Opens Source control on one file's diff, or on its changes list without a path. */
  onOpen?: (path?: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const summary = summarizeFileChanges(props.items)
  if (summary.files.length === 0) return null
  const visible = expanded ? summary.files : summary.files.slice(0, 4)
  const hidden = summary.files.length - visible.length
  return (
    <div className='overflow-hidden rounded-xl border border-border/70 bg-card/40'>
      <div className='flex items-center gap-3 p-3'>
        <span
          className='flex size-9 shrink-0 items-center justify-center rounded-lg bg-info/15 text-info'
          aria-hidden='true'
        >
          <FileCodeIcon className='size-4' />
        </span>
        <div className='min-w-0 flex-1'>
          <p className='text-sm font-medium'>
            Edited {summary.files.length} {summary.files.length === 1 ? 'file' : 'files'}
          </p>
          {summary.additions > 0 || summary.deletions > 0 ? (
            <p className='flex items-center gap-2 text-xs tabular-nums'>
              <span className='text-success'>+{summary.additions}</span>
              <span className='text-destructive'>−{summary.deletions}</span>
            </p>
          ) : null}
        </div>
        {props.onOpen ? (
          <Button
            type='button'
            variant='outline'
            size='sm'
            className='shrink-0'
            onClick={() => props.onOpen?.()}
          >
            View changes
          </Button>
        ) : null}
      </div>
      <ul className='border-t border-border/60'>
        {visible.map((file) => {
          const row = (
            <>
              <span
                className='min-w-0 flex-1 truncate font-mono text-muted-foreground'
                title={file.path}
              >
                {file.path}
              </span>
              {file.kind ? (
                <span className='shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground/70'>
                  {file.kind}
                </span>
              ) : null}
              <span className='shrink-0 tabular-nums'>
                <span className='text-success'>+{file.additions}</span>{' '}
                <span className='text-destructive'>−{file.deletions}</span>
              </span>
            </>
          )
          return (
            <li key={file.path} className='border-b border-border/40 last:border-b-0'>
              {props.onOpen ? (
                <button
                  type='button'
                  onClick={() => props.onOpen?.(file.path)}
                  aria-label={`Open ${file.path} in Source control`}
                  className='flex w-full items-center gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-muted/40'
                >
                  {row}
                </button>
              ) : (
                <div className='flex items-center gap-3 px-3 py-2 text-xs'>{row}</div>
              )}
            </li>
          )
        })}
      </ul>
      {summary.files.length > 4 ? (
        <button
          type='button'
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className='flex w-full items-center gap-2 border-t border-border/60 px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40'
        >
          <span>
            {expanded ? 'Show fewer files' : `All ${summary.files.length} files`}
          </span>
          {!expanded && hidden > 0 ? (
            <span className='tabular-nums opacity-70'>+{hidden} more</span>
          ) : null}
          <ChevronDownIcon
            aria-hidden='true'
            className={cn(
              'ml-auto size-3.5 shrink-0 transition-transform',
              expanded && 'rotate-180',
            )}
          />
        </button>
      ) : null}
    </div>
  )
}
