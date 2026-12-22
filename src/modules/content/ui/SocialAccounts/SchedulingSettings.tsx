import { useState } from 'react'
import useSWR from 'swr'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/card'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Switch } from '../../../../components/ui/switch'
import { desktopBridge } from '@agent-center/utils/host/host/host'
import { StudioError } from '../ContentStudio/StudioControls'
import {
  confirmPublishing,
  publishingApi,
  type PublishingCatalog,
} from '../ContentStudio/Publishing/publishingApi'

/**
 * Whether schedules agents propose are applied without a confirmation. On by
 * default; changing it goes through the desktop's native confirmation.
 */
export function SchedulingSettings() {
  const catalog = useSWR<PublishingCatalog>(['publishing-accounts', 'all'], () =>
    publishingApi({ body: { operation: 'catalog', all: true } }),
  )
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const native = Boolean(desktopBridge()?.confirmPublishing)
  const enabled = catalog.data?.preferences.autoSchedulePlans

  const toggle = async (next: boolean) => {
    if (busy) return
    setBusy(true)
    setFailure(undefined)
    try {
      const { result } = await confirmPublishing({
        request: { operation: 'set-auto-schedule', enabled: next },
      })
      if (!result.cancelled) await catalog.mutate()
    } catch (error) {
      setFailure(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className='flex flex-col gap-4'>
      <StudioError error={failure ?? catalog.error} />
      <Card size='sm'>
        <CardHeader>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <div className='flex flex-col gap-1'>
              <CardTitle>Schedule planned posts automatically</CardTitle>
              <CardDescription className='text-pretty'>
                {native
                  ? 'When an agent proposes a publishing schedule, Agent Center schedules every send it can within a minute. Anything it cannot schedule waits under Planned schedule on the Posts page.'
                  : 'Open Agent Center desktop to change this setting.'}
              </CardDescription>
            </div>
            {enabled === undefined ? (
              <Skeleton className='h-5 w-9 rounded-full' />
            ) : (
              <Switch
                aria-label='Schedule planned posts automatically'
                checked={enabled}
                disabled={busy || !native}
                onCheckedChange={(next) => void toggle(next)}
              />
            )}
          </div>
        </CardHeader>
      </Card>
    </div>
  )
}
