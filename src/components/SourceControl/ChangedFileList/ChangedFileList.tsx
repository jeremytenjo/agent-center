import { useState } from 'react'
import { ChevronDownIcon, Undo2Icon } from 'lucide-react'

import { Button } from '../../ui/button'
import { cn } from '../../../lib/utils'
import type { SourceControlFile } from '../useSourceControlPanel/useSourceControlPanel'

const statusTone = (letter: string): string => {
  if (letter === 'D') return 'text-destructive'
  if (letter === 'A' || letter === 'U') return 'text-success'
  return 'text-foreground'
}

export type ChangedFileListProps = {
  files: SourceControlFile[]
  changedFiles: number
  activePath: string
  disabled: boolean
  onOpen: (file: SourceControlFile) => void
  onDiscardAll: () => void
}

/** The collapsible list of uncommitted files; a row opens that file's diff. */
export function ChangedFileList(props: ChangedFileListProps) {
  const [open, setOpen] = useState(true)

  return (
    <>
      <div className='flex items-center gap-1 border-t border-border pt-2.5'>
        <button
          type='button'
          onClick={() => setOpen((current) => !current)}
          className='flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left text-xs font-semibold hover:bg-muted'
          aria-expanded={open}
        >
          <ChevronDownIcon
            className={cn(
              'size-3.5 text-muted-foreground transition-transform',
              !open && '-rotate-90',
            )}
          />
          Changes
          <span className='ml-auto tabular-nums text-muted-foreground'>
            {props.changedFiles}
          </span>
        </button>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Discard all changes'
          title='Discard all changes'
          disabled={props.disabled || props.changedFiles === 0}
          onClick={props.onDiscardAll}
        >
          <Undo2Icon className='size-3.5' />
        </Button>
      </div>
      {open ? (
        props.files.length === 0 ? (
          <p className='rounded-md border border-dashed border-border px-2.5 py-2 text-xs text-muted-foreground'>
            No uncommitted changes.
          </p>
        ) : (
          <ul className='flex flex-col gap-0.5'>
            {props.files.map((file) => (
              <li key={file.path}>
                <ChangedFileRow
                  file={file}
                  active={props.activePath === file.path}
                  onOpen={() => props.onOpen(file)}
                />
              </li>
            ))}
          </ul>
        )
      ) : null}
    </>
  )
}

function ChangedFileRow(props: {
  file: SourceControlFile
  active: boolean
  onOpen: () => void
}) {
  const parts = props.file.path.split('/')
  const name = parts.pop() ?? props.file.path
  const directory = parts.join('/')
  return (
    <button
      type='button'
      onClick={props.onOpen}
      title={`View ${props.file.path}`}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted',
        props.active && 'bg-muted',
      )}
    >
      <span className='flex min-w-0 flex-1 items-baseline gap-1.5'>
        <span className='max-w-[62%] truncate text-xs font-medium'>{name}</span>
        {directory ? (
          <span className='min-w-0 flex-1 truncate text-[11px] text-muted-foreground'>
            {directory}
          </span>
        ) : null}
      </span>
      <span
        className={cn(
          'flex h-[18px] min-w-[18px] items-center justify-center rounded-lg bg-muted px-1 text-[11px] font-semibold',
          statusTone(props.file.status),
        )}
      >
        {props.file.status}
      </span>
    </button>
  )
}
