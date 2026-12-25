import { useState } from 'react'
import {
  BarChart3Icon,
  MessageCircleMoreIcon,
  MoreHorizontalIcon,
  PlusIcon,
} from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Card, CardContent, CardHeader } from '../../../../components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import { Skeleton } from '../../../../components/ui/skeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import { useApiResource } from '../../../../utils/api/useApiResource/useApiResource'
import type { HqChartSpec, HqDashboard } from '../../../../schemas/hq.schema'
import { HqChartEditor } from '../HqChartEditor/HqChartEditor'
import { DashboardWidget } from './DashboardWidget/DashboardWidget'
import { PosthogConnect } from './PosthogConnect/PosthogConnect'
import { askPersonalAssistant } from '../utils/askPersonalAssistant/askPersonalAssistant'
import { startPosthogSetupConversation } from '../utils/startPosthogSetupConversation/startPosthogSetupConversation'
import {
  deleteHqChart,
  HQ_EVENTS,
  removeHqPosthogKey,
  saveHqDashboard,
  saveHqPosthogKey,
  saveHqPosthogSettings,
  seedHqDashboard,
  type HqAnalyticsResponse,
} from '../utils/hqApi/hqApi'

/** The project's PostHog dashboard: charts the person or the assistant made. */
export function HqAnalytics(props: { onAsk?: () => void } = {}) {
  const { data, error, refresh } = useApiResource<HqAnalyticsResponse>({
    path: '/api/hq/analytics',
    events: HQ_EVENTS,
  })
  const [editing, setEditing] = useState<{ chart?: HqChartSpec } | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const act = async (action: () => Promise<void>) => {
    setActionError(null)
    try {
      await action()
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      refresh()
    }
  }

  if (error)
    return (
      <div className='p-4'>
        <ErrorMessage message={error} />
      </div>
    )
  if (!data) return <AnalyticsSkeleton />

  const { settings, hasKey, dashboard, charts } = data.analytics
  const connected = Boolean(settings && hasKey)
  const byId = new Map(charts.map((chart) => [chart.id, chart]))
  const widgets = dashboard.widgets.filter((widget) => byId.has(widget.chartId))
  const unplaced = charts.filter(
    (chart) => !dashboard.widgets.some((widget) => widget.chartId === chart.id),
  )

  const saveWidgets = (next: HqDashboard['widgets']) =>
    act(() => saveHqDashboard({ dashboard: { widgets: next } }))
  const move = (index: number, by: number) => {
    const next = [...widgets]
    const [item] = next.splice(index, 1)
    next.splice(Math.max(0, Math.min(next.length, index + by)), 0, item!)
    void saveWidgets(next)
  }

  return (
    <div className='flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4'>
      <div className='flex flex-wrap items-start justify-between gap-2'>
        <div className='flex flex-col gap-1'>
          <h2 className='text-xl font-semibold'>Analytics</h2>
          <p className='text-sm text-pretty text-muted-foreground'>
            {connected
              ? `PostHog project ${settings!.projectId} at ${new URL(settings!.host).host}.`
              : 'Connect PostHog to see events, errors and charts for this project.'}
          </p>
        </div>
        {connected && (
          <AnalyticsHeaderActions
            onAsk={() => {
              if (props.onAsk) props.onAsk()
              else
                void act(async () => {
                  await askPersonalAssistant({})
                })
            }}
            onAdd={() => setEditing({})}
            onChangeConnection={() => setConnecting(true)}
            onRemoveKey={() => void act(() => removeHqPosthogKey())}
          />
        )}
      </div>
      {actionError && <ErrorMessage message={actionError} />}
      {(!connected || connecting) && (
        <PosthogConnect
          host={settings?.host}
          projectId={settings?.projectId}
          hasKey={hasKey}
          onCancel={connected ? () => setConnecting(false) : undefined}
          onSave={(input) =>
            act(async () => {
              await saveHqPosthogSettings({
                settings: { host: input.host, projectId: input.projectId },
              })
              if (input.key) await saveHqPosthogKey({ key: input.key })
              setConnecting(false)
            })
          }
          onSetupWithAgent={() =>
            act(async () => {
              await startPosthogSetupConversation()
            })
          }
        />
      )}
      {connected && widgets.length === 0 && (
        <EmptyState
          icon={<BarChart3Icon />}
          title='No charts on the dashboard'
          body='Start with error and event-volume charts, then add your own or ask the Personal Assistant for one.'
          action={
            <Button size='sm' onClick={() => void act(() => seedHqDashboard())}>
              Add starter charts
            </Button>
          }
        />
      )}
      {connected && widgets.length > 0 && (
        <div className='grid grid-cols-1 gap-3 md:grid-cols-6'>
          {widgets.map((widget, index) => (
            <DashboardWidget
              key={widget.chartId}
              chart={byId.get(widget.chartId)!}
              widget={widget}
              index={index}
              widgets={widgets}
              onEdit={(chart) => setEditing({ chart })}
              saveWidgets={saveWidgets}
              move={move}
              onDelete={(chart) => void act(() => deleteHqChart({ id: chart.id }))}
            />
          ))}
        </div>
      )}
      {connected && unplaced.length > 0 && (
        <UnplacedCharts
          charts={unplaced}
          onEdit={(chart) => setEditing({ chart })}
          onPlace={(chart) =>
            void saveWidgets([...dashboard.widgets, { chartId: chart.id, size: 'md' }])
          }
        />
      )}
      <HqChartEditor
        open={editing !== null}
        chart={editing?.chart}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
        onSaved={(chart) => {
          if (!editing?.chart)
            void saveWidgets([...dashboard.widgets, { chartId: chart.id, size: 'md' }])
          else refresh()
        }}
      />
    </div>
  )
}

function AnalyticsSkeleton() {
  return (
    <div
      role='status'
      aria-label='Loading analytics'
      className='flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4'
    >
      <div className='flex flex-wrap items-start justify-between gap-2'>
        <div className='flex flex-col gap-1.5'>
          <Skeleton className='h-7 w-28' />
          <Skeleton className='h-4 w-72 max-w-full' />
        </div>
        <div className='flex flex-wrap gap-2'>
          <Skeleton className='h-8 w-32 rounded-md' />
          <Skeleton className='h-8 w-24 rounded-md' />
          <Skeleton className='size-8 rounded-md' />
        </div>
      </div>
      <div className='grid grid-cols-1 gap-3 md:grid-cols-6'>
        {Array.from({ length: 4 }, (_, index) => (
          <Card key={index} className='min-w-0 md:col-span-3'>
            <CardHeader>
              <Skeleton className='h-4 w-40' />
              <Skeleton className='h-3.5 w-56 max-w-full' />
            </CardHeader>
            <CardContent>
              <Skeleton className='h-64 w-full' />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}

function AnalyticsHeaderActions(props: {
  onAsk: () => void
  onAdd: () => void
  onChangeConnection: () => void
  onRemoveKey: () => void
}) {
  return (
    <div className='flex flex-wrap gap-2'>
      <Button size='sm' variant='outline' onClick={props.onAsk}>
        <MessageCircleMoreIcon data-icon='inline-start' />
        Ask for a chart
      </Button>
      <Button size='sm' onClick={props.onAdd}>
        <PlusIcon data-icon='inline-start' />
        Add chart
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size='icon-sm' variant='ghost' aria-label='Connection'>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          <DropdownMenuItem onSelect={props.onChangeConnection}>
            Change connection
          </DropdownMenuItem>
          <DropdownMenuItem variant='destructive' onSelect={props.onRemoveKey}>
            Remove key
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** Charts that exist but are not on the dashboard. */
function UnplacedCharts(props: {
  charts: HqChartSpec[]
  onEdit: (chart: HqChartSpec) => void
  onPlace: (chart: HqChartSpec) => void
}) {
  return (
    <div className='flex flex-col gap-2'>
      <h3 className='text-sm font-medium'>Other charts</h3>
      <ul className='flex flex-col gap-1'>
        {props.charts.map((chart) => (
          <li
            key={chart.id}
            className='flex items-center gap-2 rounded-md border px-3 py-2 text-sm'
          >
            <span className='min-w-0 flex-1 truncate'>{chart.title}</span>
            <Button size='sm' variant='ghost' onClick={() => props.onEdit(chart)}>
              Edit
            </Button>
            <Button size='sm' variant='outline' onClick={() => props.onPlace(chart)}>
              Add to dashboard
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}
