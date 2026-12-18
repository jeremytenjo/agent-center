import { useEffect, useState } from 'react'

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '../../../components/ui/empty'
import { Skeleton } from '../../../components/ui/skeleton'
import { Switch } from '../../../components/ui/switch'
import { Section } from '../../../components/ui/Ui'
import {
  computerUseStatusSchema,
  type ComputerUseStatus,
} from '../../../schemas/computerUse.schema'
import { withAgentCenterParams } from '../../../lib/agentFeatureUrl'
import { apiGet, apiPost } from '../../../utils/api'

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

  if (!status && !error) return <Skeleton className='h-28 w-full' />
  if (status && !status.available)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Computer use needs the desktop app</EmptyTitle>
          <EmptyDescription className='text-pretty'>
            Agents can operate desktop apps when Agent Center runs as the desktop app.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )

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
      <div className='flex flex-col gap-1.5 text-sm text-muted-foreground'>
        <p className='text-pretty'>
          Lets agents operate desktop apps on this computer, such as clicking menus and
          typing into dialogs, with every AI provider. Agents get it on their next turn.
          On macOS it uses the Screen Recording and Accessibility access in{' '}
          <a
            href={withAgentCenterParams('#/settings/permissions')}
            className='text-foreground underline underline-offset-4'
          >
            Permissions
          </a>
          .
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
    </Section>
  )
}
