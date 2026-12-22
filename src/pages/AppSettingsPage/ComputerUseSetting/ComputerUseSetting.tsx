import { useEffect, useState } from 'react'

import { Card, CardAction, CardContent, CardHeader } from '../../../components/ui/card'
import { Skeleton } from '../../../components/ui/skeleton'
import { Switch } from '../../../components/ui/switch'
import { Section } from '../../../components/ui/Ui'
import {
  computerUseStatusSchema,
  type ComputerUseStatus,
} from '../../../schemas/computerUse.schema'
import { apiGet, apiPost } from '@agent-center/utils/api/api/api'
import { ComputerUsePermissions } from './ComputerUsePermissions/ComputerUsePermissions'

/**
 * Turns computer use on for every agent conversation, whatever its provider.
 * Agents pick it up on their next turn.
 */
export function ComputerUseSetting() {
  const [status, setStatus] = useState<ComputerUseStatus | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    apiGet({
      path: '/api/computer-use',
      schema: computerUseStatusSchema,
      signal: controller.signal,
    })
      .then(setStatus)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : String(reason))
      })
    return () => controller.abort()
  }, [])

  const toggle = async (enabled: boolean): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      setStatus(
        await apiPost({
          path: '/api/computer-use',
          body: { enabled },
          schema: computerUseStatusSchema,
        }),
      )
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(false)
    }
  }

  if (!status && !error)
    return (
      <Card className='gap-0' role='status' aria-label='Loading computer use setting'>
        <CardHeader aria-hidden='true' className='pb-3'>
          <Skeleton className='h-4 w-28' />
          <CardAction>
            <Skeleton className='h-5 w-9 rounded-full' />
          </CardAction>
        </CardHeader>
        <CardContent aria-hidden='true' className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-3/4' />
        </CardContent>
      </Card>
    )
  if (status && !status.available) return null

  return (
    <Section
      title='Computer use'
      action={
        status ? (
          <Switch
            aria-label='Computer use'
            checked={status.enabled}
            disabled={saving || !status.installed}
            onCheckedChange={(checked) => void toggle(checked)}
          />
        ) : null
      }
    >
      <div className='flex flex-col gap-4'>
        <div className='flex flex-col gap-1.5 text-sm text-muted-foreground'>
          <p className='text-pretty'>
            Lets agents operate desktop apps on this computer, such as clicking menus and
            typing into dialogs, with every AI provider. Agents get it on their next turn.
          </p>
          {status && !status.installed ? (
            <p className='text-pretty'>Computer use is not available on this system.</p>
          ) : null}
          {error ? (
            <p role='alert' className='text-destructive'>
              {error}
            </p>
          ) : null}
        </div>
        {status?.installed ? <ComputerUsePermissions enabled={status.enabled} /> : null}
      </div>
    </Section>
  )
}
