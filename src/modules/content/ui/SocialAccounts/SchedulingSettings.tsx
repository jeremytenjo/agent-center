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
import { desktopBridge } from '../../../../utils/host/host/host'
import { StudioError } from '../ContentStudio/StudioControls'
import {
  confirmPublishing,
  publishingApi,
  type PublishingCatalog,
} from '../ContentStudio/Publishing/publishingApi'

/**
 * Agent Center settings: whether planned posts are scheduled without a
 * confirmation. A project's settings (`projectId`): whether this Mac publishes
 * its scheduled posts. Both are on by default; changing either goes through
 * the desktop's native confirmation.
 */
export function SchedulingSettings(props: { projectId?: string }) {
  const catalog = useSWR<PublishingCatalog>(
    props.projectId ? null : ['publishing-accounts', 'all'],
    () => publishingApi({ body: { operation: 'catalog', all: true } }),
  )
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const native = Boolean(desktopBridge()?.confirmPublishing)
  const enabled = catalog.data?.preferences.autoSchedulePlans
  const plan = useSWR<{ publishesHere?: boolean }>(
    props.projectId ? ['publishing-plan', props.projectId] : null,
    () => publishingApi({ body: { operation: 'plan', projectId: props.projectId } }),
  )
  const publishesHere = plan.data?.publishesHere

  const toggle = async (
    next: boolean,
    operation: 'set-auto-schedule' | 'set-publisher',
  ) => {
    if (busy) return
    setBusy(true)
    setFailure(undefined)
    try {
      const { result } = await confirmPublishing({
        request:
          operation === 'set-publisher'
            ? { operation, enabled: next, projectId: props.projectId }
            : { operation, enabled: next },
      })
      if (!result.cancelled) await Promise.all([catalog.mutate(), plan.mutate()])
    } catch (error) {
      setFailure(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className='flex flex-col gap-4'>
      <StudioError error={failure ?? catalog.error ?? plan.error} />
      {props.projectId ? null : (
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
                  onCheckedChange={(next) => void toggle(next, 'set-auto-schedule')}
                />
              )}
            </div>
          </CardHeader>
        </Card>
      )}
      {props.projectId ? (
        <Card size='sm'>
          <CardHeader>
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <div className='flex flex-col gap-1'>
                <CardTitle>
                  Publish this project’s scheduled posts from this Mac
                </CardTitle>
                <CardDescription className='text-pretty'>
                  {native
                    ? 'Post schedules are saved in the project, so every Mac with it sees them. Keep this on for one Mac only, so each post is sent once.'
                    : 'Open Agent Center desktop to change this setting.'}
                </CardDescription>
              </div>
              {publishesHere === undefined ? (
                <Skeleton className='h-5 w-9 rounded-full' />
              ) : (
                <Switch
                  aria-label='Publish this project’s scheduled posts from this Mac'
                  checked={publishesHere}
                  disabled={busy || !native}
                  onCheckedChange={(next) => void toggle(next, 'set-publisher')}
                />
              )}
            </div>
          </CardHeader>
        </Card>
      ) : null}
    </div>
  )
}
