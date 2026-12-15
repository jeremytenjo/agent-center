import { useState } from 'react'
import { ChevronDownIcon, FileCodeIcon } from 'lucide-react'

import { DiffLines } from '../DiffLines/DiffLines'
import { Button } from '../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog'
import { cn } from '../../lib/utils'
import { summarizeFileChanges } from '../../lib/fileChanges/fileChanges'
import type { ConversationItem } from '../../hooks/useConversation'
import { changedMedia } from '../../lib/changedMedia/changedMedia'
import {
  changedMediaSrc,
  type ChangedFilesSource,
} from './utils/changedMediaSrc/changedMediaSrc'

/** A changed image, video, or audio file, shown as the media itself. */
function ChangedMediaPreview(props: { path: string; src: string }) {
  const { kind } = changedMedia({ path: props.path })
  const frame = 'max-h-80 max-w-full rounded-lg border border-border/60 bg-muted/30'
  if (kind === 'video') return <video src={props.src} controls className={frame} />
  if (kind === 'audio') return <audio src={props.src} controls className='w-full' />
  return (
    <img
      src={props.src}
      alt={`Preview of ${props.path}`}
      className={cn(frame, 'object-contain')}
    />
  )
}

/**
 * The file changes a runtime reported for one stretch of work: how many files,
 * the added and removed line counts, and the path list. A row expands to show
 * its diff, or the media itself for a changed image, video, or audio file, and
 * the last row reveals the rest of the list.
 */
export function ConversationFileChanges(props: {
  items: ConversationItem[]
  source?: ChangedFilesSource
}) {
  const [expanded, setExpanded] = useState(false)
  const [openPath, setOpenPath] = useState<string | null>(null)
  const [viewOpen, setViewOpen] = useState(false)
  const summary = summarizeFileChanges(props.items)
  if (summary.files.length === 0) return null
  const visible = expanded ? summary.files : summary.files.slice(0, 4)
  const hidden = summary.files.length - visible.length
  const mediaFor = (file: { path: string; kind?: string }) => {
    const { src } = changedMediaSrc({
      path: file.path,
      kind: file.kind,
      source: props.source,
    })
    return src ? <ChangedMediaPreview path={file.path} src={src} /> : null
  }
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
        <Dialog open={viewOpen} onOpenChange={setViewOpen}>
          <DialogTrigger asChild>
            <Button type='button' variant='outline' size='sm' className='shrink-0'>
              View changes
            </Button>
          </DialogTrigger>
          <DialogContent className='flex max-h-[80vh] max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl'>
            <DialogHeader className='border-b border-border px-4 py-3'>
              <DialogTitle>Changes</DialogTitle>
              <DialogDescription className='tabular-nums'>
                Edited {summary.files.length}{' '}
                {summary.files.length === 1 ? 'file' : 'files'} ·{' '}
                <span className='text-success'>+{summary.additions}</span>{' '}
                <span className='text-destructive'>−{summary.deletions}</span>
              </DialogDescription>
            </DialogHeader>
            <div className='flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4'>
              {summary.files.map((file) => (
                <section key={file.path} className='flex flex-col gap-1.5'>
                  <div className='flex items-center gap-3'>
                    <span
                      className='min-w-0 flex-1 truncate font-mono text-xs text-foreground'
                      title={file.path}
                    >
                      {file.path}
                    </span>
                    <span className='shrink-0 text-xs tabular-nums'>
                      <span className='text-success'>+{file.additions}</span>{' '}
                      <span className='text-destructive'>−{file.deletions}</span>
                    </span>
                  </div>
                  {mediaFor(file) ??
                    (file.diff ? (
                      <DiffLines diff={file.diff} />
                    ) : (
                      <p className='text-xs text-muted-foreground'>
                        No diff recorded for this file.
                      </p>
                    ))}
                </section>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      </div>
      <ul className='border-t border-border/60'>
        {visible.map((file) => (
          <li key={file.path} className='border-b border-border/40 last:border-b-0'>
            <button
              type='button'
              onClick={() =>
                setOpenPath((current) => (current === file.path ? null : file.path))
              }
              aria-expanded={openPath === file.path}
              className='flex w-full items-center gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-muted/40'
            >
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
            </button>
            {openPath === file.path && (mediaFor(file) || file.diff) ? (
              <div className='px-3 pb-3'>
                {mediaFor(file) ?? <DiffLines diff={file.diff ?? ''} />}
              </div>
            ) : null}
          </li>
        ))}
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
