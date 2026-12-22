import { type RefObject } from 'react'
import { ChevronDownIcon, ChevronUpIcon, Undo2Icon, XIcon } from 'lucide-react'
import { gotoLine } from '@codemirror/search'
import { Button } from '@agent-center/components/ui/button'
import { Skeleton } from '@agent-center/components/ui/skeleton'
import { FileBreadcrumbs } from './FileBreadcrumbs'
import { FileEditStatusBar } from './FileEditStatusBar'
import { useFileEditor } from './useFileEditor/useFileEditor'
import { useFileEditorActions } from './useFileEditorActions/useFileEditorActions'

export type FileEditProps = {
  path: string
  line?: number
  column?: number
  onDirtyChange: (dirty: boolean) => void
  /** Lets a host render its own Save action for this editor. */
  saveRef?: RefObject<(() => void) | null>
  onSaved?: () => void
}

export function FileEdit(props: FileEditProps) {
  const fileEditor = useFileEditor(props)
  const fileEditorActions = useFileEditorActions({ page: props, fileEditor })
  const {
    diskChanged,
    saving,
    error,
    setError,
    diagnosticError,
    setDiagnosticError,
    definitionStatus,
    host,
    cursor,
    diagnosticCounts,
    editorSettings,
    lineEnding,
    languageInfo,
    dirty,
    view,
    codeActionMenu,
    codeActionRef,
    changePopup,
    popupRef,
    hunks,
    setChangePopup,
  } = fileEditor
  const {
    reloadFromDisk,
    save,
    showLoadingSkeleton,
    toggleProblems,
    applyCodeAction,
    showChange,
    revertChange,
  } = fileEditorActions

  return (
    <div className='relative flex h-full min-h-0 flex-col bg-background'>
      <div className='flex h-8 shrink-0 items-center gap-2 border-b border-border px-3'>
        <FileBreadcrumbs path={props.path} />
      </div>
      {diskChanged ? (
        <div
          role='alert'
          className='flex flex-wrap items-center justify-between gap-2 border-b border-warning/30 bg-warning/10 px-3 py-1.5 text-xs text-warning'
        >
          <span>This file changed on disk while you have unsaved edits.</span>
          <div className='flex items-center gap-1.5'>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              onClick={() => void reloadFromDisk()}
            >
              Reload from disk
            </Button>
            <Button
              type='button'
              size='xs'
              variant='destructive'
              disabled={saving}
              onClick={() => void save({ forceOverwrite: true })}
            >
              Overwrite disk
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <div
          role='alert'
          className='flex items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive'
        >
          <span>{error}</span>
          <Button
            type='button'
            size='icon-xs'
            variant='ghost'
            aria-label='Dismiss error'
            onClick={() => setError('')}
          >
            <XIcon className='size-3.5' />
          </Button>
        </div>
      ) : null}
      {diagnosticError ? (
        <div
          role='status'
          className='flex items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-1 text-xs text-muted-foreground'
        >
          <span>{diagnosticError}</span>
          <Button
            type='button'
            size='icon-xs'
            variant='ghost'
            aria-label='Dismiss diagnostics notice'
            onClick={() => setDiagnosticError('')}
          >
            <XIcon className='size-3' />
          </Button>
        </div>
      ) : null}
      {definitionStatus ? (
        <p role='status' className='px-3 py-1 text-xs text-muted-foreground'>
          {definitionStatus}
        </p>
      ) : null}
      {showLoadingSkeleton ? (
        <div className='flex flex-1 flex-col gap-2.5 p-4' aria-busy='true'>
          <Skeleton className='h-4 w-48' />
          <Skeleton className='h-4 w-80 max-w-full' />
          <Skeleton className='h-4 w-64 max-w-full' />
          <Skeleton className='h-4 w-96 max-w-full' />
          <Skeleton className='h-4 w-56 max-w-full' />
          <Skeleton className='h-4 w-72 max-w-full' />
        </div>
      ) : null}
      <div
        ref={host}
        className={
          showLoadingSkeleton ? 'hidden' : 'min-h-0 flex-1 overflow-hidden text-sm'
        }
      />
      <FileEditStatusBar
        cursor={cursor}
        errors={diagnosticCounts.errors}
        warnings={diagnosticCounts.warnings}
        tabSize={editorSettings.tabSize}
        lineEnding={lineEnding}
        languageLabel={languageInfo.label}
        dirty={dirty}
        saving={saving}
        onToggleProblems={toggleProblems}
        onGoToLine={() => {
          if (view.current) gotoLine(view.current)
        }}
      />
      {codeActionMenu ? (
        <div
          ref={codeActionRef}
          role='menu'
          className='absolute z-50 w-72 overflow-hidden rounded-lg border border-border bg-popover p-1 shadow-xl'
          style={{ top: codeActionMenu.top, left: codeActionMenu.left }}
        >
          <div className='px-2 py-1 text-[11px] font-medium text-muted-foreground'>
            Quick fixes
          </div>
          {codeActionMenu.actions.map((action, index) => (
            <button
              key={`${index}-${action.title}`}
              type='button'
              role='menuitem'
              className='flex w-full items-center rounded-sm px-2 py-1.5 text-left text-xs text-popover-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none'
              onClick={() => applyCodeAction(action)}
            >
              <span className='truncate'>{action.title}</span>
            </button>
          ))}
        </div>
      ) : null}
      {changePopup ? (
        <div
          ref={popupRef}
          className='absolute left-2 z-50 w-[min(680px,calc(100%-1rem))] overflow-hidden rounded-lg border border-border bg-popover shadow-2xl'
          style={{ top: changePopup.top }}
        >
          <div className='flex flex-wrap items-center gap-2 border-b border-border/70 bg-muted/40 px-3 py-2 text-xs'>
            <span className='min-w-0 truncate font-mono font-medium'>
              {props.path.split('/').pop()}
            </span>
            <span className='text-muted-foreground'>Local Changes (Working Tree)</span>
            <span className='text-muted-foreground'>
              {changePopup.index + 1} of {hunks.current.length}{' '}
              {hunks.current.length === 1 ? 'change' : 'changes'}
            </span>
            <div className='ml-auto flex items-center gap-0.5'>
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                aria-label='Previous change'
                title='Previous change'
                onClick={() => showChange(changePopup.index - 1)}
              >
                <ChevronUpIcon />
              </Button>
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                aria-label='Next change'
                title='Next change'
                onClick={() => showChange(changePopup.index + 1)}
              >
                <ChevronDownIcon />
              </Button>
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                aria-label='Revert change'
                title='Revert change'
                onClick={revertChange}
              >
                <Undo2Icon />
              </Button>
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                aria-label='Close change preview'
                title='Close'
                onClick={() => setChangePopup(null)}
              >
                <XIcon />
              </Button>
            </div>
          </div>
          <div className='max-h-72 overflow-auto p-2 font-mono text-[11px] leading-relaxed'>
            {(changePopup.hunk.before
              ? changePopup.hunk.before.replace(/\n$/, '').split('\n')
              : []
            ).map((text, index) => (
              <div
                key={`before-${index}`}
                className='flex gap-2 rounded-sm bg-destructive/10 px-2 text-destructive'
              >
                <span className='w-8 shrink-0 text-right opacity-60'>
                  {changePopup.hunk.beforeStartLine + index}
                </span>
                <span className='w-3 shrink-0'>-</span>
                <span className='whitespace-pre-wrap'>{text || ' '}</span>
              </div>
            ))}
            {(changePopup.hunk.after
              ? changePopup.hunk.after.replace(/\n$/, '').split('\n')
              : []
            ).map((text, index) => (
              <div
                key={`after-${index}`}
                className='flex gap-2 rounded-sm bg-success/10 px-2 text-success'
              >
                <span className='w-8 shrink-0 text-right opacity-60'>
                  {changePopup.hunk.startLine + index}
                </span>
                <span className='w-3 shrink-0'>+</span>
                <span className='whitespace-pre-wrap'>{text || ' '}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
