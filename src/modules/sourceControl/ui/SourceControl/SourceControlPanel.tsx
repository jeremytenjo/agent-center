import { useState, type CSSProperties } from 'react'
import { ChevronLeftIcon } from 'lucide-react'

import { BranchLabel } from './BranchLabel'
import { RemoteRepositoryLink } from './RemoteRepositoryLink'
import {
  SourceControlWorkspace,
  type SourceControlWorkspacePanel,
} from './SourceControlWorkspace'
import {
  sourceControlMaxWidth,
  sourceControlMinWidth,
  useSourceControlWidth,
} from './useSourceControlWidth/useSourceControlWidth'
import { useWorkingTree } from './useWorkingTree/useWorkingTree'
import { SourceControlChanges } from './SourceControlChanges/SourceControlChanges'
import { SourceControlDiffPanel } from './SourceControlDiffPanel/SourceControlDiffPanel'
import { ConfirmDialog } from '../../../../components/ui/ConfirmDialog/ConfirmDialog'
import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'

function diffName(path: string): string {
  return path.split('/').pop() ?? path
}

/** The branch, remote link and close button above the source control panels. */
function SourceControlHeader(props: {
  status: ReturnType<typeof useWorkingTree>['status']
  inline: boolean
  onClose: () => void
}) {
  const { status } = props
  return (
    <DialogHeader className='border-b border-border px-4 py-3'>
      <div className='flex items-center gap-2'>
        {status?.isRepo ? (
          <BranchLabel
            branch={status.branch}
            upstream={status.upstream}
            ahead={status.ahead}
            behind={status.behind}
          />
        ) : null}
        <div className='ml-auto flex shrink-0 items-center gap-1'>
          {status?.remoteLink ? <RemoteRepositoryLink link={status.remoteLink} /> : null}
          {!props.inline ? (
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label='Close source control'
              title='Close'
              onClick={() => props.onClose()}
            >
              <ChevronLeftIcon />
            </Button>
          ) : null}
        </div>
        {!props.inline ? (
          <DialogTitle className='sr-only'>Source control</DialogTitle>
        ) : null}
      </div>
      {!props.inline ? (
        <DialogDescription className='sr-only'>
          Review, commit, and push the repository changes.
        </DialogDescription>
      ) : null}
    </DialogHeader>
  )
}

export function SourceControlPanel(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  basePath?: string
  inline?: boolean
  /** A changed file whose diff opens with the panel, such as a row of an agent's changes card. */
  initialPath?: string | null
  /** Opens a file's diff while the panel stays open; a new `id` reopens the same path. */
  diffRequest?: { path: string; id: number } | null
}) {
  const drawerWidth = useSourceControlWidth()
  const sourceControl = useWorkingTree({
    open: props.open,
    basePath: props.basePath,
    inline: props.inline,
    initialPath: props.initialPath,
    diffRequest: props.diffRequest,
  })
  const [discardOpen, setDiscardOpen] = useState(false)
  const { status } = sourceControl

  const workspacePanels: SourceControlWorkspacePanel[] = [
    {
      id: 'changes',
      title: 'Changes',
      tooltip: 'Commit message and changed files',
      closable: false,
      content: (
        <SourceControlChanges
          status={status}
          feedback={sourceControl.feedback}
          busy={sourceControl.busy}
          message={sourceControl.message}
          onMessageChange={sourceControl.setMessage}
          activePath={sourceControl.activePanelId}
          onOpenFile={(file) => void sourceControl.openDiff(file)}
          onGenerate={() => void sourceControl.generate()}
          onCommit={() => void sourceControl.commit()}
          onPush={() => void sourceControl.push()}
          onDiscardAll={() => setDiscardOpen(true)}
        />
      ),
    },
    ...sourceControl.diffTabs.map((tab) => ({
      id: tab.path,
      title: diffName(tab.path),
      tooltip: tab.path,
      closable: true,
      content: (
        <SourceControlDiffPanel
          diff={tab}
          showOpenFile={Boolean(props.inline)}
          sourcePath={sourceControl.sourcePath}
        />
      ),
    })),
  ]

  const content = (
    <>
      <SourceControlHeader
        status={status}
        inline={Boolean(props.inline)}
        onClose={() => props.onOpenChange(false)}
      />
      <div className='min-h-0 flex-1'>
        <SourceControlWorkspace
          panels={workspacePanels}
          activeId={sourceControl.activePanelId}
          onActiveChange={sourceControl.setActiveTab}
          onClose={sourceControl.closeDiff}
        />
      </div>
    </>
  )

  return (
    <>
      {props.inline ? (
        <section
          aria-label='Source control'
          data-source-control
          className='flex h-full min-h-0 flex-col bg-background'
        >
          {content}
        </section>
      ) : (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
          <DialogContent
            showCloseButton={false}
            data-source-control
            style={
              { '--source-control-width': `${drawerWidth.width}px` } as CSSProperties
            }
            className='top-0 left-auto right-0 h-dvh w-full max-w-full translate-x-0 translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-0 rounded-none rounded-l-xl p-0 pt-[env(safe-area-inset-top,0px)] sm:w-(--source-control-width) sm:max-w-none'
          >
            <div
              role='separator'
              aria-orientation='vertical'
              aria-label='Resize source control'
              aria-valuemin={sourceControlMinWidth}
              aria-valuemax={sourceControlMaxWidth()}
              aria-valuenow={drawerWidth.width}
              tabIndex={0}
              title='Drag to resize'
              onPointerDown={drawerWidth.startResize}
              onKeyDown={drawerWidth.resizeWithKeyboard}
              className='absolute inset-y-0 left-0 z-20 hidden w-1.5 cursor-col-resize touch-none rounded-l-xl bg-transparent transition-colors hover:bg-primary/30 focus-visible:bg-primary/40 focus-visible:outline-none sm:block'
            />
            {content}
          </DialogContent>
        </Dialog>
      )}

      <ConfirmDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title='Discard all changes?'
        description='This removes staged, unstaged, and untracked files in the repository. It cannot be undone.'
        confirmLabel='Discard changes'
        onConfirm={() => {
          setDiscardOpen(false)
          void sourceControl.discard()
        }}
        contentProps={{ 'data-source-control': true, 'data-source-control-modal': true }}
      />
    </>
  )
}
