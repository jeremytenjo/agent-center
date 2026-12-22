import { useEffect, useState } from 'react'
import { PatchDiff } from '@pierre/diffs/react'

import { Button } from '@agent-center/components/ui/button'
import { registerAgentCenterDiffThemes } from '../SourceControl/pierreTheme'
import { BinaryView, type BinarySide } from '../SourceControl/BinaryView'
import type { ProjectMedia } from '@agent-center/utils/project/projectMedia/projectMedia'

registerAgentCenterDiffThemes()

/**
 * Reusable unified/side-by-side Git diff viewer backed by `@pierre/diffs`.
 * Shared between SourceControlPanel and HandoffArtifacts.
 */
export function PatchDiffView(props: {
  path: string
  diff: string
  truncated?: boolean
  binary?: boolean
  media?: ProjectMedia | null
  workingAvailable?: boolean
  headAvailable?: boolean
  mediaUrl?: (side: BinarySide) => string
}) {
  const [layout, setLayout] = useState<'unified' | 'split'>('unified')
  const [dark, setDark] = useState(() =>
    typeof document !== 'undefined'
      ? document.documentElement.classList.contains('dark')
      : true,
  )
  useEffect(() => {
    const observer = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains('dark')),
    )
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })
    return () => observer.disconnect()
  }, [])

  if (props.binary && props.mediaUrl)
    return (
      <BinaryView
        path={props.path}
        media={props.media ?? null}
        workingAvailable={props.workingAvailable ?? false}
        headAvailable={props.headAvailable ?? false}
        mediaUrl={props.mediaUrl}
      />
    )
  if (!props.diff)
    return (
      <p className='text-sm text-muted-foreground'>
        No textual diff is available for this file.
      </p>
    )
  if (props.truncated)
    return (
      <div className='flex min-h-0 flex-1 flex-col gap-2'>
        <p role='status' className='text-sm text-warning'>
          This diff is truncated; only the beginning is shown.
        </p>
        <pre className='min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/20 p-3 font-mono text-xs'>
          {props.diff}
        </pre>
      </div>
    )
  if (!/^@@ /m.test(props.diff))
    return (
      <pre className='overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground'>
        {props.diff}
      </pre>
    )
  const normalizedPatch =
    /^--- /m.test(props.diff) && /^\+\+\+ /m.test(props.diff)
      ? props.diff
      : `--- a/${props.path}\n+++ b/${props.path}\n${props.diff}`
  return (
    <div className='flex min-h-0 flex-1 flex-col gap-2'>
      <div className='flex justify-end gap-1' role='group' aria-label='Diff layout'>
        <Button
          size='sm'
          variant={layout === 'unified' ? 'secondary' : 'ghost'}
          aria-pressed={layout === 'unified'}
          onClick={() => setLayout('unified')}
        >
          Unified
        </Button>
        <Button
          size='sm'
          variant={layout === 'split' ? 'secondary' : 'ghost'}
          aria-pressed={layout === 'split'}
          onClick={() => setLayout('split')}
        >
          Side by side
        </Button>
      </div>
      <div className='min-h-0 min-w-0 flex-1 overflow-auto rounded-lg border border-border'>
        <PatchDiff
          key={normalizedPatch.length}
          patch={normalizedPatch}
          options={{
            diffStyle: layout,
            theme: { dark: 'agent-center-dark', light: 'agent-center-light' },
            themeType: dark ? 'dark' : 'light',
            disableFileHeader: true,
            overflow: 'scroll',
          }}
        />
      </div>
    </div>
  )
}
