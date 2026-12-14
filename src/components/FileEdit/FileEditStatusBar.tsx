import { AlertCircleIcon, AlertTriangleIcon } from 'lucide-react'

export type CursorStatus = {
  line: number
  column: number
  selectedChars: number
  cursorCount: number
}

export function FileEditStatusBar(props: {
  cursor: CursorStatus
  errors: number
  warnings: number
  tabSize: number
  lineEnding: 'LF' | 'CRLF'
  languageLabel: string
  dirty: boolean
  saving: boolean
  onToggleProblems: () => void
  onGoToLine: () => void
}) {
  return (
    <div className='flex h-6 shrink-0 items-center justify-between gap-3 border-t border-border bg-muted/40 px-3 text-[11px] text-muted-foreground tabular-nums'>
      <div className='flex items-center gap-3'>
        <button
          type='button'
          className='inline-flex items-center gap-2 rounded-sm px-1 py-0.5 transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
          title='Toggle problems panel'
          onClick={props.onToggleProblems}
        >
          <span
            className={
              props.errors > 0
                ? 'inline-flex items-center gap-1 text-destructive'
                : 'inline-flex items-center gap-1'
            }
          >
            <AlertCircleIcon className='size-3' aria-hidden='true' />
            {props.errors}
          </span>
          <span
            className={
              props.warnings > 0
                ? 'inline-flex items-center gap-1 text-warning'
                : 'inline-flex items-center gap-1'
            }
          >
            <AlertTriangleIcon className='size-3' aria-hidden='true' />
            {props.warnings}
          </span>
        </button>
        <span className='text-muted-foreground/80'>
          {props.saving ? 'Saving…' : props.dirty ? 'Unsaved' : 'Saved'}
        </span>
      </div>
      <div className='flex items-center gap-3'>
        <button
          type='button'
          className='rounded-sm px-1 py-0.5 transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
          title='Go to line (Cmd+G)'
          onClick={props.onGoToLine}
        >
          Ln {props.cursor.line}, Col {props.cursor.column}
          {props.cursor.selectedChars > 0
            ? ` (${props.cursor.selectedChars} selected)`
            : ''}
          {props.cursor.cursorCount > 1 ? ` (${props.cursor.cursorCount} cursors)` : ''}
        </button>
        <span>Spaces: {props.tabSize}</span>
        <span>UTF-8</span>
        <span>{props.lineEnding}</span>
        <span>{props.languageLabel}</span>
      </div>
    </div>
  )
}
