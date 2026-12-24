import {
  ChevronRightIcon,
  ExternalLinkIcon,
  GlobeIcon,
  ImageIcon,
  PaperclipIcon,
  TestTube2Icon,
} from 'lucide-react'
import { useHandoffRunArtifacts } from '../../../../lib/useHandoffs/useHandoffs'
import { openWorkspaceBrowser } from '../../../../../workspace/lib/workspaceBrowser/workspaceBrowser'
import {
  ChatAttachment,
  ChatImage,
} from '../../../../../conversations/ui/ChatAttachment/ChatAttachment'
import { Button } from '../../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../../components/ui/collapsible'
import { StatusText } from '../../StatusText/StatusText'
import { formatTime } from '../../utils/handoffLabels/handoffLabels'
import { ProvenanceBadges } from '../ProvenanceBadges/ProvenanceBadges'

type RunArtifacts = NonNullable<ReturnType<typeof useHandoffRunArtifacts>['data']>

const testTone = { passed: 'good', failed: 'bad', not_run: 'neutral' } as const

export function TestsSection(props: { artifacts: RunArtifacts }) {
  const { artifacts } = props
  return (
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
                    Recorded process exit status only; does not independently verify test
                    assertions.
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
  )
}

export function ScreenshotsSection(props: { artifacts: RunArtifacts }) {
  const { artifacts } = props
  return (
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
  )
}

export function AttachmentsSection(props: { artifacts: RunArtifacts }) {
  const { artifacts } = props
  return (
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
  )
}

export function PreviewsSection(props: { artifacts: RunArtifacts }) {
  const { artifacts } = props
  return (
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
              <span className='truncate font-mono text-foreground' title={preview.url}>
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
  )
}

export function OtherReferencesSection(props: { artifacts: RunArtifacts }) {
  const { artifacts } = props
  return (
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
            {other.note ? <p className='text-[10px] text-warning'>{other.note}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
