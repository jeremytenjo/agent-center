import { useState } from 'react'
import { PlugZapIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../../../../components/ui/empty'

export type PortConflict = {
  port: number
  owner: { pid: number; path: string; name: string }
  freePort: number | null
}

/**
 * Shown in place of the project preview when its address is served by another
 * project, so the Browser never shows someone else's app as this one.
 */
export function PortConflictNotice(props: {
  conflict: PortConflict
  onMove: (port: number) => Promise<void>
  onOpenAnyway: () => void
  onRetry: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { port, owner, freePort } = props.conflict
  return (
    <Empty className='h-full'>
      <EmptyHeader>
        <EmptyMedia variant='icon'>
          <PlugZapIcon />
        </EmptyMedia>
        <EmptyTitle>
          Port {port} is used by {owner.name}
        </EmptyTitle>
        <EmptyDescription className='text-pretty'>
          This address shows the app running from{' '}
          <span className='font-mono text-xs break-all'>{owner.path}</span>, not this
          project.{' '}
          {freePort
            ? `Start this project’s preview on port ${freePort}, or stop the other app and retry.`
            : 'Stop the other app and retry.'}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {error ? <ErrorMessage message={error} /> : null}
        <div className='flex flex-wrap items-center justify-center gap-2'>
          {freePort ? (
            <Button
              size='sm'
              disabled={busy}
              onClick={() => {
                setBusy(true)
                setError('')
                props
                  .onMove(freePort)
                  .catch((failure: unknown) =>
                    setError(
                      failure instanceof Error
                        ? failure.message
                        : 'The preview could not move.',
                    ),
                  )
                  .finally(() => setBusy(false))
              }}
            >
              Use port {freePort}
            </Button>
          ) : null}
          <Button size='sm' variant='outline' onClick={props.onRetry}>
            Retry
          </Button>
          <Button size='sm' variant='ghost' onClick={props.onOpenAnyway}>
            Open anyway
          </Button>
        </div>
      </EmptyContent>
    </Empty>
  )
}
