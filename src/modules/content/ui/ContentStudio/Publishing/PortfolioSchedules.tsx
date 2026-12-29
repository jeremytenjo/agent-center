import { useState } from 'react'
import useSWR from 'swr'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { desktopBridge } from '../../../../../utils/host/host/host'
import { openConversation } from '../../../../conversations/lib/openConversation/openConversation'
import { StudioError } from '../StudioControls'
import type { ContentReference } from '../studioApi'
import { confirmPublishing, publishingApi, type PublishingCatalog } from './publishingApi'

type Item = PublishingCatalog['portfolioSchedules'][number]

const statusLabels: Record<Item['status'], string> = {
  scheduled: 'Scheduled',
  started: 'Agent started',
  failed: 'Did not start',
  cancelled: 'Cancelled',
}

/**
 * A post's scheduled portfolio publishes. At each time the post's Content
 * Agent writes it into the portfolio repository, so this lists when, opens
 * the agent's conversation once it started, and cancels a pending one.
 */
export function PortfolioSchedules(props: {
  reference: ContentReference
  onChanged: () => void
}) {
  // Shares the post's publishing catalog request with its jobs list.
  const catalog = useSWR<PublishingCatalog>(
    ['publishing-post', props.reference.projectId, props.reference.id],
    () =>
      publishingApi({
        body: {
          operation: 'catalog',
          projectId: props.reference.projectId,
          contentId: props.reference.id,
        },
      }),
    { refreshInterval: 4000 },
  )
  const [working, setWorking] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const items = (catalog.data?.portfolioSchedules ?? []).filter(
    (item) => item.status !== 'cancelled',
  )
  if (!items.length) return null
  const native = Boolean(desktopBridge()?.confirmPublishing)

  const cancel = async (item: Item) => {
    setWorking(true)
    setFailure(undefined)
    try {
      const { result } = await confirmPublishing({
        request: {
          operation: 'cancel-portfolio',
          projectId: props.reference.projectId,
          id: item.id,
        },
      })
      if (result.cancelled) return
      await catalog.mutate()
      props.onChanged()
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className='flex flex-col gap-2' aria-label='Scheduled agent publishes'>
      <h3 className='text-sm font-medium'>Scheduled agent publishes</h3>
      {items.map((item) => {
        const destination = item.destination ?? 'portfolio'
        const label =
          destination === 'portfolio'
            ? 'Portfolio'
            : destination === 'x'
              ? 'Twitter (X)'
              : destination
        return (
          <div
            key={item.id}
            className='flex flex-wrap items-center justify-between gap-2 rounded-md border p-2'
          >
            <div className='flex min-w-0 flex-col gap-1'>
              <span className='text-xs font-medium text-muted-foreground'>{label}</span>
              <span className='text-sm tabular-nums'>
                {new Intl.DateTimeFormat(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: item.timeZone,
                }).format(new Date(item.scheduledAt))}
              </span>
              {item.error && (
                <span className='text-xs text-pretty text-destructive'>{item.error}</span>
              )}
            </div>
            <div className='flex items-center gap-2'>
              <Badge variant={item.status === 'failed' ? 'destructive' : 'secondary'}>
                {statusLabels[item.status]}
              </Badge>
              {item.conversationId && (
                <Button
                  size='sm'
                  variant='outline'
                  onClick={() =>
                    openConversation({ conversationId: item.conversationId! })
                  }
                >
                  Open chat
                </Button>
              )}
              {item.status === 'scheduled' && (
                <Button
                  size='sm'
                  variant='outline'
                  disabled={!native || working}
                  onClick={() => void cancel(item)}
                >
                  Cancel
                </Button>
              )}
            </div>
          </div>
        )
      })}
      <StudioError error={failure} />
    </section>
  )
}
