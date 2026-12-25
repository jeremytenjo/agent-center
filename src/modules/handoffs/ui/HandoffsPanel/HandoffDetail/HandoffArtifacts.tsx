import { useState } from 'react'
import { ErrorMessage } from '../../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  useHandoffRunArtifacts,
  useHandoffRunDiff,
} from '../../../lib/useHandoffs/useHandoffs'
import type {
  HandoffArtifactFile,
  HandoffView,
} from '../../../../../schemas/handoffView.schema'
import type { ExecutionSelection } from '../utils/resolveExecutionSelection/resolveExecutionSelection'
import {
  ArtifactsSkeleton,
  FileChangesSection,
  type SelectedDiff,
} from './HandoffArtifactFiles/HandoffArtifactFiles'
import {
  AttachmentsSection,
  OtherReferencesSection,
  PreviewsSection,
  ScreenshotsSection,
  TestsSection,
} from './HandoffArtifactEvidence/HandoffArtifactEvidence'

/**
 * Primary inspection surface for execution-attributed artifacts: file changes,
 * lazy-loaded Git diffs (distinguishing historical from current worktree),
 * test evidence with runtime correlation, screenshots, attachments, and
 * validated browser preview references.
 */
export function HandoffArtifacts(props: {
  view: HandoffView
  selection: ExecutionSelection
  activeTab: boolean
}) {
  const { view, selection } = props
  const run = selection.run
  const resource = useHandoffRunArtifacts({
    handoffId: view.handoff.id,
    runId: run?.id ?? null,
    enabled: props.activeTab && Boolean(run),
  })
  const [selectedDiff, setSelectedDiff] = useState<SelectedDiff | null>(null)

  const diffResource = useHandoffRunDiff({
    handoffId: view.handoff.id,
    runId: run?.id ?? null,
    path: selectedDiff?.path ?? null,
    source: selectedDiff?.source ?? 'turn_diff',
    enabled: props.activeTab && Boolean(selectedDiff && run),
  })

  if (!run) {
    return (
      <div className='flex min-w-0 flex-col gap-2' data-testid='handoff-artifacts'>
        <p className='text-xs text-muted-foreground'>
          No execution attempt exists for this revision yet, so no artifacts have been
          recorded.
        </p>
      </div>
    )
  }

  if (resource.loading && !resource.data) {
    return <ArtifactsSkeleton />
  }

  if (resource.error && !resource.data) {
    return (
      <div className='flex min-w-0 flex-col gap-2' data-testid='handoff-artifacts'>
        <ErrorMessage size='sm' message={`Could not load artifacts: ${resource.error}`} />
      </div>
    )
  }

  const artifacts = resource.data
  if (!artifacts) return null

  const hasAny =
    artifacts.files.length > 0 ||
    artifacts.tests.items.length > 0 ||
    artifacts.screenshots.length > 0 ||
    artifacts.attachments.length > 0 ||
    artifacts.browserPreviews.length > 0 ||
    artifacts.otherArtifacts.length > 0

  const openDiffFor = (file: HandoffArtifactFile) => {
    const source: 'turn_diff' | 'commit_range' | 'current_worktree' =
      file.diffSource !== 'none' ? file.diffSource : 'current_worktree'
    setSelectedDiff((current) =>
      current?.path === file.path && current.source === source
        ? null
        : { path: file.path, source },
    )
  }

  return (
    <div className='flex min-w-0 flex-col gap-3' data-testid='handoff-artifacts'>
      {/* Workspace & diff attribution bar */}
      <div className='flex flex-col gap-1 rounded-md border border-border/70 bg-muted/20 p-2 text-[11px]'>
        <div className='flex flex-wrap items-center justify-between gap-1'>
          <span className='font-medium'>
            Attempt {artifacts.attemptNumber} · Rev {artifacts.revision}
          </span>
          <span className='text-muted-foreground'>{artifacts.workspace.label}</span>
        </div>
        <div className='text-muted-foreground' data-testid='handoff-git-diff-attribution'>
          <span className='font-medium text-foreground'>Recorded by Agent Center</span> ·{' '}
          {artifacts.gitDiff.label}
          {artifacts.gitDiff.unavailableReason
            ? ` — ${artifacts.gitDiff.unavailableReason}`
            : ''}
        </div>
      </div>

      {!hasAny ? (
        <p className='text-xs text-muted-foreground'>
          No file changes, tests, screenshots, or other artifacts were recorded for this
          attempt.
        </p>
      ) : null}

      {/* 1. File changes & lazy Git diff preview */}
      {artifacts.files.length > 0 ? (
        <FileChangesSection
          artifacts={artifacts}
          selectedDiff={selectedDiff}
          diffResource={diffResource}
          onOpenDiff={openDiffFor}
        />
      ) : null}

      {/* 2. Tests & verification evidence */}
      {artifacts.tests.items.length > 0 ? <TestsSection artifacts={artifacts} /> : null}

      {/* 3. Screenshots */}
      {artifacts.screenshots.length > 0 ? (
        <ScreenshotsSection artifacts={artifacts} />
      ) : null}

      {/* 4. Attachments */}
      {artifacts.attachments.length > 0 ? (
        <AttachmentsSection artifacts={artifacts} />
      ) : null}

      {/* 5. Browser previews */}
      {artifacts.browserPreviews.length > 0 ? (
        <PreviewsSection artifacts={artifacts} />
      ) : null}

      {/* 6. Other / rejected references */}
      {artifacts.otherArtifacts.length > 0 ? (
        <OtherReferencesSection artifacts={artifacts} />
      ) : null}
    </div>
  )
}
