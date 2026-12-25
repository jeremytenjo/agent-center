import { FileCodeIcon, FileDiffIcon } from 'lucide-react'
import {
  useHandoffRunArtifacts,
  useHandoffRunDiff,
} from '../../../../lib/useHandoffs/useHandoffs'
import type { HandoffArtifactFile } from '../../../../../../schemas/handoffView.schema'
import { PatchDiffView } from '../../../../../sourceControl/ui/PatchDiffView/PatchDiffView'
import { Button } from '../../../../../../components/ui/button'
import { ErrorMessage } from '../../../../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../../../../components/ui/skeleton'
import { ProvenanceBadges } from '../ProvenanceBadges/ProvenanceBadges'

type RunArtifacts = NonNullable<ReturnType<typeof useHandoffRunArtifacts>['data']>

export type SelectedDiff = {
  path: string
  source: 'turn_diff' | 'commit_range' | 'current_worktree'
}

function openFileInWorkspace(props: { path: string }) {
  window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
  window.dispatchEvent(
    new CustomEvent('workspace-open-file', { detail: { path: props.path } }),
  )
}

export function ArtifactsSkeleton() {
  return (
    <div
      className='flex min-w-0 flex-col gap-3'
      data-testid='handoff-artifacts'
      role='status'
      aria-label='Loading artifacts'
    >
      <div
        aria-hidden='true'
        className='flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2'
      >
        <div className='flex items-center justify-between gap-2'>
          <Skeleton className='h-3.5 w-28' />
          <Skeleton className='h-3.5 w-24' />
        </div>
        <Skeleton className='h-3 w-4/5' />
      </div>
      <div aria-hidden='true' className='flex min-w-0 flex-col gap-1.5'>
        <Skeleton className='h-4 w-28' />
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className='flex min-w-0 flex-col gap-1.5 rounded-md border border-border/60 bg-card/30 p-2'
          >
            <div className='flex items-center justify-between gap-2'>
              <Skeleton className='h-3.5 w-3/5' />
              <Skeleton className='h-3 w-12' />
            </div>
            <div className='flex items-center justify-between gap-2'>
              <Skeleton className='h-4 w-24 rounded-full' />
              <Skeleton className='h-5 w-16 rounded-md' />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function DiffViewer(props: {
  selectedDiff: SelectedDiff
  diffResource: ReturnType<typeof useHandoffRunDiff>
}) {
  const { selectedDiff, diffResource } = props
  return (
    <div
      className='flex min-w-0 flex-col gap-1.5 rounded-md border border-border p-2'
      data-testid='handoff-artifact-diff-viewer'
    >
      <div className='flex flex-wrap items-center justify-between gap-2 text-[11px]'>
        <span className='truncate font-mono font-medium'>{selectedDiff.path}</span>
        <span className='text-muted-foreground'>
          {diffResource.data?.label ?? 'Loading diff…'}
        </span>
      </div>
      {diffResource.loading && !diffResource.data ? (
        <div
          className='flex flex-col gap-1.5 py-1'
          role='status'
          aria-label='Loading diff'
        >
          {['w-5/6', 'w-2/3', 'w-11/12', 'w-3/4', 'w-1/2'].map((width, index) => (
            <Skeleton key={index} aria-hidden='true' className={`h-3 ${width}`} />
          ))}
        </div>
      ) : diffResource.error ? (
        <ErrorMessage size='sm' message={diffResource.error} />
      ) : diffResource.data?.unavailableReason ? (
        <p className='text-[11px] text-muted-foreground'>
          {diffResource.data.unavailableReason}
        </p>
      ) : diffResource.data ? (
        <div className='max-h-96 overflow-auto'>
          <PatchDiffView
            path={diffResource.data.path}
            diff={diffResource.data.diff}
            truncated={diffResource.data.truncated}
          />
        </div>
      ) : null}
    </div>
  )
}

function FileChangeItem(props: {
  file: HandoffArtifactFile
  canInspectDiff: boolean
  diffOpen: boolean
  onOpenDiff: () => void
}) {
  const { file, canInspectDiff, diffOpen } = props
  return (
    <li className='flex min-w-0 flex-col gap-1 rounded-md border border-border/60 bg-card/30 p-2 text-[11px]'>
      <div className='flex min-w-0 flex-wrap items-center gap-1.5'>
        <span
          className='min-w-0 flex-1 truncate font-mono text-foreground'
          title={file.path}
        >
          {file.path}
        </span>
        {file.changeType !== 'unknown' ? (
          <span className='text-[10px] uppercase text-muted-foreground'>
            {file.changeType}
          </span>
        ) : null}
        {file.addedLines !== null || file.removedLines !== null ? (
          <span className='font-mono text-[10px] tabular-nums'>
            {file.addedLines !== null ? (
              <span className='text-success'>+{file.addedLines}</span>
            ) : null}{' '}
            {file.removedLines !== null ? (
              <span className='text-destructive'>-{file.removedLines}</span>
            ) : null}
          </span>
        ) : null}
      </div>
      <div className='flex flex-wrap items-center gap-1.5'>
        <ProvenanceBadges items={file.provenance} />
        <span className='ml-auto flex items-center gap-1'>
          {canInspectDiff ? (
            <Button
              type='button'
              size='sm'
              variant={diffOpen ? 'secondary' : 'ghost'}
              className='h-5 px-1.5 text-[10px]'
              onClick={props.onOpenDiff}
            >
              {file.diffAvailable ? 'Diff' : 'Current worktree diff'}
            </Button>
          ) : null}
          {file.canOpenInEditor ? (
            <Button
              type='button'
              size='sm'
              variant='ghost'
              className='h-5 px-1.5 text-[10px]'
              onClick={() => openFileInWorkspace({ path: file.path })}
            >
              <FileCodeIcon data-icon='inline-start' aria-hidden />
              Open
            </Button>
          ) : null}
        </span>
      </div>
      {file.validationNote ? (
        <p className='text-[10px] text-warning'>{file.validationNote}</p>
      ) : null}
    </li>
  )
}

export function FileChangesSection(props: {
  artifacts: RunArtifacts
  selectedDiff: SelectedDiff | null
  diffResource: ReturnType<typeof useHandoffRunDiff>
  onOpenDiff: (file: HandoffArtifactFile) => void
}) {
  const { artifacts, selectedDiff } = props
  return (
    <section
      className='flex min-w-0 flex-col gap-1.5'
      data-testid='handoff-artifact-files'
    >
      <h4 className='flex items-center gap-1.5 text-xs font-semibold'>
        <FileDiffIcon aria-hidden className='size-3.5 text-muted-foreground' />
        File changes ({artifacts.files.length})
      </h4>
      <ul className='flex min-w-0 flex-col gap-1'>
        {artifacts.files.map((file) => (
          <FileChangeItem
            key={file.path}
            file={file}
            canInspectDiff={
              file.diffAvailable ||
              (artifacts.gitDiff.currentWorktreeAvailable && !file.validationNote)
            }
            diffOpen={selectedDiff?.path === file.path}
            onOpenDiff={() => props.onOpenDiff(file)}
          />
        ))}
      </ul>

      {selectedDiff ? (
        <DiffViewer selectedDiff={selectedDiff} diffResource={props.diffResource} />
      ) : null}
    </section>
  )
}
