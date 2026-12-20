import { useEffect, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { Card, CardAction, CardContent, CardHeader } from '../../../components/ui/card'
import { Skeleton } from '../../../components/ui/skeleton'
import { Switch } from '../../../components/ui/switch'
import { Section } from '../../../components/ui/Ui'
import { cn } from '../../../lib/utils'
import {
  keepAwakeStatusSchema,
  type KeepAwakeStatus,
  type KeepAwakeValidation,
} from '../../../schemas/keepAwake.schema'
import { desktopBridge } from '../../../lib/host/host'

type Action = 'enabling' | 'disabling' | 'validating'

/**
 * Lets Agent Center keep the Mac from falling asleep while it runs. The
 * desktop host holds the power assertion and checks it with
 * `pmset -g assertions`: turning it on saves only when the check passes, and
 * Validate runs the same check on demand.
 */
export function KeepAwakeSetting() {
  const bridge = desktopBridge()
  const [status, setStatus] = useState<KeepAwakeStatus | null>(null)
  const [busy, setBusy] = useState<Action | null>(null)
  const [result, setResult] = useState<{
    action: Action
    validation: KeepAwakeValidation
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!bridge?.keepAwakeStatus) return
    const refresh = () =>
      void bridge
        .keepAwakeStatus?.()
        .then((value) => setStatus(keepAwakeStatusSchema.parse(value)))
        .catch((reason: unknown) =>
          setError(reason instanceof Error ? reason.message : String(reason)),
        )
    refresh()
    const timer = window.setInterval(refresh, 5000)
    return () => window.clearInterval(timer)
  }, [bridge])

  const run = async (
    action: Action,
    call: () => Promise<unknown> | undefined,
  ): Promise<void> => {
    setBusy(action)
    setError(null)
    setResult(null)
    try {
      const next = keepAwakeStatusSchema.parse(await call())
      setStatus(next)
      if (next.validation) setResult({ action, validation: next.validation })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(null)
    }
  }

  if (!bridge?.keepAwakeStatus) return null
  if (!status && !error)
    return (
      <Card className='gap-0' role='status' aria-label='Loading keep awake setting'>
        <CardHeader aria-hidden='true' className='pb-3'>
          <Skeleton className='h-4 w-32' />
          <CardAction>
            <div className='flex items-center gap-3'>
              <Skeleton className='h-7 w-18 rounded-md' />
              <Skeleton className='h-5 w-9 rounded-full' />
            </div>
          </CardAction>
        </CardHeader>
        <CardContent aria-hidden='true' className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-4/5' />
        </CardContent>
      </Card>
    )

  const failurePrefix =
    result?.action === 'enabling' ? 'Not turned on: ' : 'Validation failed: '

  return (
    <Section
      title='Keep Mac awake'
      action={
        status ? (
          <div className='flex items-center gap-3'>
            <Button
              size='sm'
              variant='outline'
              disabled={busy !== null || !bridge.validateKeepAwake}
              onClick={() => void run('validating', () => bridge.validateKeepAwake?.())}
            >
              {busy === 'validating' ? 'Validating…' : 'Validate'}
            </Button>
            <Switch
              aria-label='Keep Mac awake'
              checked={
                busy === 'enabling' || (busy !== 'disabling' && status.settings.enabled)
              }
              disabled={busy !== null}
              onCheckedChange={(enabled) =>
                void run(enabled ? 'enabling' : 'disabling', () =>
                  bridge.saveKeepAwakeSettings?.({ enabled }),
                )
              }
            />
          </div>
        ) : null
      }
    >
      <div className='flex flex-col gap-1.5 text-sm text-muted-foreground'>
        <p className='text-pretty'>
          Stops the Mac from falling asleep while Agent Center is running, so agents and
          long tasks are not cut off. The display can still turn off. Turning it on first
          checks with pmset that macOS sees it.
        </p>
        {busy === 'enabling' ? (
          <p className='text-pretty'>Checking with pmset before turning it on…</p>
        ) : null}
        {result ? (
          <p
            role={result.validation.ok ? 'status' : 'alert'}
            className={cn(
              'text-pretty break-words',
              !result.validation.ok && 'text-destructive',
            )}
          >
            {result.validation.ok ? 'Validated. ' : failurePrefix}
            {result.validation.message}
          </p>
        ) : null}
        {error ? (
          <p role='alert' className='text-destructive'>
            {error}
          </p>
        ) : null}
      </div>
    </Section>
  )
}
