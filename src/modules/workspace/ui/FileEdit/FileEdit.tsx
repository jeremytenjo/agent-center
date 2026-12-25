import { type RefObject } from 'react'
import { XIcon } from 'lucide-react'
import { gotoLine } from '@codemirror/search'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../../components/ui/skeleton'
import { FileBreadcrumbs } from './FileBreadcrumbs'
import { FileEditStatusBar } from './FileEditStatusBar'
import { useFileEditor } from './useFileEditor/useFileEditor'
import { useFileEditorActions } from './useFileEditorActions/useFileEditorActions'
import { ChangePopup } from './ChangePopup/ChangePopup'

export type FileEditProps = {
  path: string
  line?: number
  column?: number
  onDirtyChange: (dirty: boolean) => void
  /** Lets a host render its own Save action for this editor. */
  saveRef?: RefObject<(() => void) | null>
  onSaved?: () => void
}

/** The notices above the editor: a disk conflict, an error, diagnostics and definition lookups. */
function FileEditNotices(props: {
  diskChanged: boolean
  saving: boolean
  error: string
  diagnosticError: string
  definitionStatus: string
  onReload: () => void
  onOverwrite: () => void
  onDismissError: () => void
  onDismissDiagnostics: () => void
}) {
  return (
    <>
      {props.diskChanged ? (
        <div
          role='alert'
          className='flex flex-wrap items-center justify-between gap-2 border-b border-warning/30 bg-warning/10 px-3 py-1.5 text-xs text-warning'
        >
          <span>This file changed on disk while you have unsaved edits.</span>
          <div className='flex items-center gap-1.5'>
            <Button type='button' size='xs' variant='secondary' onClick={props.onReload}>
              Reload from disk
            </Button>
            <Button
              type='button'
              size='xs'
              variant='destructive'
              disabled={props.saving}
              onClick={props.onOverwrite}
            >
              Overwrite disk
            </Button>
          </div>
        </div>
      ) : null}
      {props.error ? (
        <ErrorMessage
          size='sm'
          message={props.error}
          className='rounded-none border-x-0 border-t-0'
          action={
            <Button
              type='button'
              size='icon-xs'
              variant='ghost'
              aria-label='Dismiss error'
              onClick={props.onDismissError}
            >
              <XIcon className='size-3.5' />
            </Button>
          }
        />
      ) : null}
      {props.diagnosticError ? (
        <div
          role='status'
          className='flex items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-1 text-xs text-muted-foreground'
        >
          <span>{props.diagnosticError}</span>
          <Button
            type='button'
            size='icon-xs'
            variant='ghost'
            aria-label='Dismiss diagnostics notice'
            onClick={props.onDismissDiagnostics}
          >
            <XIcon className='size-3' />
          </Button>
        </div>
      ) : null}
      {props.definitionStatus ? (
        <p role='status' className='px-3 py-1 text-xs text-muted-foreground'>
          {props.definitionStatus}
        </p>
      ) : null}
    </>
  )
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
      <FileEditNotices
        diskChanged={diskChanged}
        saving={saving}
        error={error}
        diagnosticError={diagnosticError}
        definitionStatus={definitionStatus}
        onReload={() => void reloadFromDisk()}
        onOverwrite={() => void save({ forceOverwrite: true })}
        onDismissError={() => setError('')}
        onDismissDiagnostics={() => setDiagnosticError('')}
      />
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
        <ChangePopup
          popupRef={popupRef}
          popup={changePopup}
          fileName={props.path.split('/').pop() ?? props.path}
          total={hunks.current.length}
          onShow={showChange}
          onRevert={revertChange}
          onClose={() => setChangePopup(null)}
        />
      ) : null}
    </div>
  )
}
