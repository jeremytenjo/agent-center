import { useState } from 'react'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BarChart3Icon,
  MessageCircleMoreIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SparklesIcon,
} from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import { Field, FieldDescription, FieldLabel } from '../../../../components/ui/field'
import { Input } from '../../../../components/ui/input'
import { Skeleton } from '../../../../components/ui/skeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import { useApiResource } from '@agent-center/utils/api/useApiResource/useApiResource'
import { cn } from 'cn'
import type { HqChartSpec, HqDashboard } from '../../../../schemas/hq.schema'
import { HqChart } from '../HqChart/HqChart'
import { HqChartEditor } from '../HqChartEditor/HqChartEditor'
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

type Size = HqDashboard['widgets'][number]['size']

const SPAN: Record<Size, string> = {
  sm: 'md:col-span-2',
  md: 'md:col-span-3',
  lg: 'md:col-span-6',
}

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
      <p role='alert' className='p-4 text-sm text-destructive'>
        {error}
      </p>
    )
  if (!data)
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
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              variant='outline'
              onClick={() => {
                if (props.onAsk) props.onAsk()
                else
                  void act(async () => {
                    await askPersonalAssistant({})
                  })
              }}
            >
              <MessageCircleMoreIcon data-icon='inline-start' />
              Ask for a chart
            </Button>
            <Button size='sm' onClick={() => setEditing({})}>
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
                <DropdownMenuItem onSelect={() => setConnecting(true)}>
                  Change connection
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant='destructive'
                  onSelect={() => void act(() => removeHqPosthogKey())}
                >
                  Remove key
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
      {actionError && (
        <p role='alert' className='text-sm text-destructive'>
          {actionError}
        </p>
      )}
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
          {widgets.map((widget, index) => {
            const chart = byId.get(widget.chartId)!
            return (
              <Card key={chart.id} className={cn('min-w-0', SPAN[widget.size])}>
                <CardHeader>
                  <CardTitle className='truncate'>{chart.title}</CardTitle>
                  {chart.description && (
                    <CardDescription className='truncate'>
                      {chart.description}
                    </CardDescription>
                  )}
                  <CardAction>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size='icon-sm'
                          variant='ghost'
                          aria-label={`${chart.title} options`}
                        >
                          <MoreHorizontalIcon />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align='end'>
                        <DropdownMenuItem onSelect={() => setEditing({ chart })}>
                          Edit chart
                        </DropdownMenuItem>
                        {(['sm', 'md', 'lg'] as const).map((size) => (
                          <DropdownMenuItem
                            key={size}
                            disabled={widget.size === size}
                            onSelect={() =>
                              void saveWidgets(
                                widgets.map((item) =>
                                  item.chartId === chart.id ? { ...item, size } : item,
                                ),
                              )
                            }
                          >
                            {size === 'sm' ? 'Small' : size === 'md' ? 'Medium' : 'Wide'}
                          </DropdownMenuItem>
                        ))}
                        <DropdownMenuItem
                          disabled={index === 0}
                          onSelect={() => move(index, -1)}
                        >
                          <ArrowLeftIcon />
                          Move earlier
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={index === widgets.length - 1}
                          onSelect={() => move(index, 1)}
                        >
                          <ArrowRightIcon />
                          Move later
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() =>
                            void saveWidgets(
                              widgets.filter((item) => item.chartId !== chart.id),
                            )
                          }
                        >
                          Remove from dashboard
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          variant='destructive'
                          onSelect={() => void act(() => deleteHqChart({ id: chart.id }))}
                        >
                          Delete chart
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </CardAction>
                </CardHeader>
                <CardContent>
                  <HqChart chartId={chart.id} chart={chart} />
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
      {connected && unplaced.length > 0 && (
        <div className='flex flex-col gap-2'>
          <h3 className='text-sm font-medium'>Other charts</h3>
          <ul className='flex flex-col gap-1'>
            {unplaced.map((chart) => (
              <li
                key={chart.id}
                className='flex items-center gap-2 rounded-md border px-3 py-2 text-sm'
              >
                <span className='min-w-0 flex-1 truncate'>{chart.title}</span>
                <Button size='sm' variant='ghost' onClick={() => setEditing({ chart })}>
                  Edit
                </Button>
                <Button
                  size='sm'
                  variant='outline'
                  onClick={() =>
                    void saveWidgets([
                      ...dashboard.widgets,
                      { chartId: chart.id, size: 'md' },
                    ])
                  }
                >
                  Add to dashboard
                </Button>
              </li>
            ))}
          </ul>
        </div>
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

function PosthogConnect(props: {
  host?: string
  projectId?: string
  hasKey: boolean
  onSave: (input: { host: string; projectId: string; key: string }) => Promise<void>
  onSetupWithAgent: () => Promise<void>
  onCancel?: () => void
}) {
  const [host, setHost] = useState(props.host ?? 'https://us.posthog.com')
  const [projectId, setProjectId] = useState(props.projectId ?? '')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [startingAgent, setStartingAgent] = useState(false)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Connect PostHog</CardTitle>
        <CardDescription className='text-pretty'>
          The host and project id are saved in hq/hq.json. The personal API key stays in
          this Mac&apos;s Keychain and never leaves Agent Center&apos;s server.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            setBusy(true)
            void props
              .onSave({ host: host.trim(), projectId: projectId.trim(), key: key.trim() })
              .finally(() => {
                setBusy(false)
                setKey('')
              })
          }}
        >
          <div className='grid gap-3 sm:grid-cols-2'>
            <Field>
              <FieldLabel htmlFor='hq-posthog-host'>Host</FieldLabel>
              <Input
                id='hq-posthog-host'
                value={host}
                onChange={(event) => setHost(event.target.value)}
              />
              <FieldDescription>
                https://us.posthog.com or https://eu.posthog.com
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor='hq-posthog-project'>Project id</FieldLabel>
              <Input
                id='hq-posthog-project'
                inputMode='numeric'
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
              />
              <FieldDescription>The number in your PostHog project URL.</FieldDescription>
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor='hq-posthog-key'>Personal API key</FieldLabel>
            <Input
              id='hq-posthog-key'
              type='password'
              autoComplete='off'
              placeholder={
                props.hasKey ? 'Saved. Paste a new key to replace it.' : 'phx_…'
              }
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
            <FieldDescription>
              Create one in PostHog under Settings → Personal API keys with query read
              access.
            </FieldDescription>
          </Field>
          <div className='flex flex-wrap gap-2'>
            <Button
              type='submit'
              disabled={
                busy ||
                startingAgent ||
                !projectId.trim() ||
                (!props.hasKey && !key.trim())
              }
            >
              Save connection
            </Button>
            <Button
              type='button'
              variant='outline'
              disabled={busy || startingAgent}
              onClick={() => {
                setStartingAgent(true)
                void props.onSetupWithAgent().finally(() => setStartingAgent(false))
              }}
            >
              <SparklesIcon data-icon='inline-start' />
              Setup with Agent
            </Button>
            {props.onCancel && (
              <Button type='button' variant='ghost' onClick={props.onCancel}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
