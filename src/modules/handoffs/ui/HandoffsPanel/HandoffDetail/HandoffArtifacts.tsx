import {
  ChevronRightIcon,
  ExternalLinkIcon,
  FileCodeIcon,
  FileDiffIcon,
  GlobeIcon,
  ImageIcon,
  PaperclipIcon,
  TestTube2Icon,
} from 'lucide-react'
import { useState } from 'react'

import {
  useHandoffRunArtifacts,
  useHandoffRunDiff,
} from '../../../lib/useHandoffs/useHandoffs'
import { openWorkspaceBrowser } from '@agent-center/modules/workspace/lib/workspaceBrowser/workspaceBrowser'
import type {
  HandoffArtifactFile,
  HandoffArtifactProvenance,
  HandoffView,
} from '@agent-center/schemas/handoffView.schema'
import {
  ChatAttachment,
  ChatImage,
} from '@agent-center/modules/conversations/ui/ChatAttachment/ChatAttachment'
import { PatchDiffView } from '@agent-center/modules/sourceControl/ui/PatchDiffView/PatchDiffView'
import { Badge } from '@agent-center/components/ui/badge'
import { Button } from '@agent-center/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@agent-center/components/ui/collapsible'
import { Skeleton } from '@agent-center/components/ui/skeleton'
import { StatusText } from '../StatusText/StatusText'
import { formatTime } from '../utils/handoffLabels/handoffLabels'
import type { ExecutionSelection } from '../utils/resolveExecutionSelection/resolveExecutionSelection'

const provenanceLabels: Record<HandoffArtifactProvenance, string> = {
  agent_reported: 'Agent-reported',
  runtime_observed: 'Runtime-observed',
  repository_derived: 'Repository-derived',
  user_provided: 'User-provided',
}

const testTone = { passed: 'good', failed: 'bad', not_run: 'neutral' } as const

function ProvenanceBadges(props: { items: HandoffArtifactProvenance[] }) {
  return (
    <span className='inline-flex flex-wrap items-center gap-1'>
      {props.items.map((item) => (
        <Badge
          key={item}
          variant={item === 'agent_reported' ? 'outline' : 'secondary'}
          className='h-4 px-1 text-[10px] font-normal'
        >
          {provenanceLabels[item]}
        </Badge>
      ))}
    </span>
  )
}

function openFileInWorkspace(props: { path: string }) {
  window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
  window.dispatchEvent(
    new CustomEvent('workspace-open-file', { detail: { path: props.path } }),
  )
}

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
  const [selectedDiff, setSelectedDiff] = useState<{
    path: string
    source: 'turn_diff' | 'commit_range' | 'current_worktree'
  } | null>(null)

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

  if (resource.error && !resource.data) {
    return (
      <div className='flex min-w-0 flex-col gap-2' data-testid='handoff-artifacts'>
        <p role='alert' className='text-xs text-destructive'>
          Could not load artifacts: {resource.error}
        </p>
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
        <section
          className='flex min-w-0 flex-col gap-1.5'
          data-testid='handoff-artifact-files'
        >
          <h4 className='flex items-center gap-1.5 text-xs font-semibold'>
            <FileDiffIcon aria-hidden className='size-3.5 text-muted-foreground' />
            File changes ({artifacts.files.length})
          </h4>
          <ul className='flex min-w-0 flex-col gap-1'>
            {artifacts.files.map((file) => {
              const canInspectDiff =
                file.diffAvailable ||
                (artifacts.gitDiff.currentWorktreeAvailable && !file.validationNote)
              const diffOpen = selectedDiff?.path === file.path
              return (
                <li
                  key={file.path}
                  className='flex min-w-0 flex-col gap-1 rounded-md border border-border/60 bg-card/30 p-2 text-[11px]'
                >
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
                          onClick={() => openDiffFor(file)}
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
            })}
          </ul>

          {selectedDiff ? (
            <div
              className='flex min-w-0 flex-col gap-1.5 rounded-md border border-border p-2'
              data-testid='handoff-artifact-diff-viewer'
            >
              <div className='flex flex-wrap items-center justify-between gap-2 text-[11px]'>
                <span className='truncate font-mono font-medium'>
                  {selectedDiff.path}
                </span>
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
                <p role='alert' className='text-[11px] text-destructive'>
                  {diffResource.error}
                </p>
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
          ) : null}
        </section>
      ) : null}

      {/* 2. Tests & verification evidence */}
      {artifacts.tests.items.length > 0 ? (
        <section
          className='flex min-w-0 flex-col gap-1.5'
          data-testid='handoff-artifact-tests'
        >
          <h4 className='flex items-center gap-1.5 text-xs font-semibold'>
            <TestTube2Icon aria-hidden className='size-3.5 text-muted-foreground' />
            Tests & verification
          </h4>
          <p className='text-[11px] text-muted-foreground'>
            {artifacts.tests.summary.totalReported} reported ·{' '}
            {artifacts.tests.summary.reportedPassed} reported passed ·{' '}
            {artifacts.tests.summary.reportedFailed} reported failed
            {artifacts.tests.summary.reportedNotRun > 0
              ? ` · ${artifacts.tests.summary.reportedNotRun} not run`
              : ''}
            {' · '}
            {artifacts.tests.summary.runtimeCorrelated} with runtime evidence
          </p>
          <ul className='flex min-w-0 flex-col gap-1.5'>
            {artifacts.tests.items.map((item, idx) => (
              <li
                key={`${item.command}-${idx}`}
                className='flex min-w-0 flex-col gap-1 rounded-md border border-border/60 bg-card/30 p-2 text-[11px]'
              >
                <div className='flex flex-wrap items-center justify-between gap-1'>
                  <StatusText
                    label={`${item.reportedStatus.replace('_', ' ')}: ${item.command}`}
                    tone={testTone[item.reportedStatus]}
                    className='font-mono'
                  />
                  <ProvenanceBadges
                    items={
                      item.runtimeEvidence
                        ? ['agent_reported', 'runtime_observed']
                        : ['agent_reported']
                    }
                  />
                </div>
                {item.details ? (
                  <p className='text-muted-foreground [overflow-wrap:anywhere]'>
                    {item.details}
                  </p>
                ) : null}
                {item.runtimeEvidence ? (
                  <Collapsible>
                    <CollapsibleTrigger className='group flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground hover:underline'>
                      <ChevronRightIcon
                        aria-hidden
                        className='size-3 transition-transform group-data-[state=open]:rotate-90'
                      />
                      Runtime command evidence
                      {item.runtimeEvidence.exitCode !== null
                        ? ` · Exit ${item.runtimeEvidence.exitCode}`
                        : ` · ${item.runtimeEvidence.status}`}
                    </CollapsibleTrigger>
                    <CollapsibleContent className='mt-1 flex flex-col gap-1'>
                      <p className='text-[10px] text-muted-foreground'>
                        Recorded process exit status only; does not independently verify
                        test assertions.
                      </p>
                      {item.runtimeEvidence.outputPreview ? (
                        <pre className='max-h-48 overflow-auto rounded-lg bg-background/70 p-2 font-mono text-[10px] whitespace-pre-wrap break-words'>
                          {item.runtimeEvidence.outputPreview}
                          {item.runtimeEvidence.truncated ? '\n… [truncated]' : ''}
                        </pre>
                      ) : null}
                    </CollapsibleContent>
                  </Collapsible>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* 3. Screenshots */}
      {artifacts.screenshots.length > 0 ? (
        <section
          className='flex min-w-0 flex-col gap-1.5'
          data-testid='handoff-artifact-screenshots'
        >
          <h4 className='flex items-center gap-1.5 text-xs font-semibold'>
            <ImageIcon aria-hidden className='size-3.5 text-muted-foreground' />
            Screenshots ({artifacts.screenshots.length})
          </h4>
          <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
            {artifacts.screenshots.map((shot) => (
              <div
                key={shot.id}
                className='flex min-w-0 flex-col gap-1 rounded-md border border-border/60 bg-card/30 p-2 text-[11px]'
              >
                {shot.available && shot.previewUrl ? (
                  <ChatImage src={shot.previewUrl} alt={shot.label} thumbnail />
                ) : (
                  <p className='rounded-lg bg-muted/40 p-2 text-[10px] text-muted-foreground'>
                    {shot.unavailableReason ?? 'Screenshot unavailable.'}
                  </p>
                )}
                <div className='truncate font-medium' title={shot.path ?? shot.label}>
                  {shot.label}
                </div>
                <div className='flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground'>
                  <ProvenanceBadges items={[shot.provenance]} />
                  {shot.timestamp ? (
                    <span>{formatTime({ value: shot.timestamp }).text}</span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* 4. Attachments */}
      {artifacts.attachments.length > 0 ? (
        <section
          className='flex min-w-0 flex-col gap-1.5'
          data-testid='handoff-artifact-attachments'
        >
          <h4 className='flex items-center gap-1.5 text-xs font-semibold'>
            <PaperclipIcon aria-hidden className='size-3.5 text-muted-foreground' />
            Attachments ({artifacts.attachments.length})
          </h4>
          <ul className='flex flex-col gap-1.5 text-[11px]'>
            {artifacts.attachments.map((att) => (
              <li
                key={att.id}
                className='flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-card/30 p-2'
              >
                {att.available && att.downloadUrl ? (
                  <ChatAttachment src={att.downloadUrl} name={att.label} />
                ) : (
                  <span className='text-muted-foreground'>
                    {att.label} — {att.unavailableReason ?? 'Unavailable'}
                  </span>
                )}
                <ProvenanceBadges items={[att.provenance]} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* 5. Browser previews */}
      {artifacts.browserPreviews.length > 0 ? (
        <section
          className='flex min-w-0 flex-col gap-1.5'
          data-testid='handoff-artifact-previews'
        >
          <h4 className='flex items-center gap-1.5 text-xs font-semibold'>
            <GlobeIcon aria-hidden className='size-3.5 text-muted-foreground' />
            Browser previews ({artifacts.browserPreviews.length})
          </h4>
          <ul className='flex flex-col gap-1.5 text-[11px]'>
            {artifacts.browserPreviews.map((preview) => (
              <li
                key={preview.id}
                className='flex flex-col gap-1 rounded-md border border-border/60 bg-card/30 p-2'
              >
                <div className='flex flex-wrap items-center justify-between gap-1'>
                  <span
                    className='truncate font-mono text-foreground'
                    title={preview.url}
                  >
                    {preview.url}
                  </span>
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    className='h-6 px-1.5 text-[10px]'
                    onClick={() => openWorkspaceBrowser({ url: preview.url })}
                  >
                    <ExternalLinkIcon data-icon='inline-start' aria-hidden />
                    Open in Browser
                  </Button>
                </div>
                <div className='flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground'>
                  <ProvenanceBadges items={[preview.provenance]} />
                  <span>
                    {preview.status === 'live'
                      ? 'Live preview'
                      : preview.status === 'recorded_reference'
                        ? 'Recorded reference'
                        : 'Unavailable'}
                  </span>
                  {preview.note ? <span>· {preview.note}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* 6. Other / rejected references */}
      {artifacts.otherArtifacts.length > 0 ? (
        <section className='flex min-w-0 flex-col gap-1'>
          <h4 className='text-xs font-semibold'>Other recorded references</h4>
          <ul className='flex flex-col gap-1 text-[11px]'>
            {artifacts.otherArtifacts.map((other) => (
              <li
                key={other.id}
                className='flex flex-col gap-0.5 rounded-md border border-border/60 bg-muted/20 p-2'
              >
                <div className='flex flex-wrap items-center justify-between gap-1'>
                  <span className='truncate font-mono text-muted-foreground'>
                    {other.reference}
                  </span>
                  <ProvenanceBadges items={[other.provenance]} />
                </div>
                {other.note ? (
                  <p className='text-[10px] text-warning'>{other.note}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
