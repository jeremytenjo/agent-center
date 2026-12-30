import { useState } from 'react'
import useSWR from 'swr'
import { BotIcon, CalendarClockIcon } from 'lucide-react'
import type { PublishingPlan } from '../../../../../schemas/publishing.schema'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../../components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../../components/ui/table'
import { desktopBridge } from '../../../../../utils/host/host/host'
import { StudioError, StudioSelect } from '../StudioControls'
import { contentApi, type StudioList } from '../studioApi'
import {
  confirmPublishing,
  publishingApi,
  type PublicationPreview,
  type PublishingCatalog,
} from '../Publishing/publishingApi'
import { readRememberedOptions } from '../Publishing/utils/rememberedOptions/rememberedOptions'
import {
  plannedSends,
  type PlannedSend,
} from '../../../core/publishing/plannedSends/plannedSends'
import { startFixPlannedSendAgent } from './fixPlannedSend/fixPlannedSend'

const formatWhen = (send: PlannedSend) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: send.timeZone,
  }).format(new Date(send.scheduledAt))

/**
 * Previews every resolved send, then asks the person to confirm the batch once
 * in the native dialog. Nothing is confirmed while any preview has errors.
 */
async function authorizePlannedSends(props: {
  sends: PlannedSend[]
}): Promise<{ problems: Record<string, string>; scheduled: number }> {
  const resolved = props.sends.filter((send) => send.selection)
  const previews = await Promise.all(
    resolved.map(async (send) => {
      // Portfolio and computer-use accounts run through the Content Agent: no API preview.
      if (send.destination === 'portfolio' || send.account?.mode === 'browser')
        return { send, preview: undefined }
      const { preview } = await publishingApi<{ preview: PublicationPreview }>({
        body: { operation: 'preview', selection: send.selection },
      })
      return { send, preview }
    }),
  )
  const problems = Object.fromEntries(
    previews
      .filter((item) => item.preview?.errors.length)
      .map((item) => [item.send.key, item.preview!.errors.join(' ')]),
  )
  if (Object.keys(problems).length) return { problems, scheduled: 0 }
  const { result } = await confirmPublishing({
    request: {
      operation: 'authorize-batch',
      selections: previews.map((item) => ({
        selection: item.send.selection!,
        ...(item.preview ? { fingerprint: item.preview.fingerprint } : {}),
        ...(item.send.account?.mode === 'browser' ? { agent: true } : {}),
      })),
    },
  })
  return { problems, scheduled: result.cancelled ? 0 : previews.length }
}

/** The proposed plan, and the destinations and posts its sends refer to. */
function usePublishingPlan(props: { active: boolean; projectId?: string }) {
  const { projectId } = props
  const plan = useSWR<{
    plan: PublishingPlan
    problem?: string
    autoSchedule?: boolean
    publishesHere?: boolean
  }>(
    props.active && projectId ? ['publishing-plan', projectId] : null,
    () => publishingApi({ body: { operation: 'plan', projectId } }),
    { refreshInterval: 10_000, revalidateOnFocus: false },
  )
  const items = plan.data?.plan.items ?? []
  const catalog = useSWR<PublishingCatalog>(
    items.length && projectId ? ['publishing-plan-catalog', projectId] : null,
    () => publishingApi({ body: { operation: 'catalog', projectId } }),
    { revalidateOnFocus: false },
  )
  const posts = useSWR<StudioList>(
    items.length && projectId ? ['publishing-plan-posts', projectId] : null,
    () =>
      contentApi({
        body: {
          operation: 'list',
          projectId,
          filters: { category: 'posts', offset: 0, limit: 200 },
        },
      }),
    { revalidateOnFocus: false },
  )
  return { plan, items, catalog, posts }
}

/** Each planned send, with why it cannot be scheduled when it cannot. */
function PlannedSendsTable(props: {
  sends: PlannedSend[]
  problems: Record<string, string>
  fixingKey?: string
  onFix: (send: PlannedSend, problem: string) => void
}) {
  const { sends, problems, fixingKey, onFix } = props
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Post</TableHead>
          <TableHead>Destination</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Action</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sends.map((send) => {
          const problem = send.problem ?? problems[send.key]
          const fixing = fixingKey === send.key
          return (
            <TableRow key={send.key}>
              <TableCell className='whitespace-nowrap tabular-nums'>
                {formatWhen(send)}
              </TableCell>
              <TableCell className='max-w-72 truncate'>{send.title}</TableCell>
              <TableCell className='whitespace-nowrap'>
                {send.destinationLabel}
                {send.account && (
                  <span className='text-muted-foreground'>
                    {' · ' + send.account.displayName}
                  </span>
                )}
              </TableCell>
              <TableCell className='max-w-80'>
                {problem ? (
                  <span className='text-sm text-pretty text-destructive'>{problem}</span>
                ) : (
                  <Badge variant='secondary'>Ready</Badge>
                )}
              </TableCell>
              <TableCell className='whitespace-nowrap'>
                {problem ? (
                  <Button
                    size='xs'
                    variant='outline'
                    disabled={Boolean(fixingKey)}
                    onClick={() => onFix(send, problem)}
                  >
                    <BotIcon className='size-3.5' />
                    {fixing ? 'Starting…' : 'Fix with agent'}
                  </Button>
                ) : null}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function PlannedAccountPickers(props: {
  sends: PlannedSend[]
  chosen: Record<string, string>
  working: boolean
  onChange: (destination: string, accountId: string) => void
}) {
  const pickers = [
    ...new Map(
      props.sends
        .filter((send) => send.accounts.length > 1)
        .map((send) => [send.destination, send] as const),
    ).values(),
  ]
  return (
    <>
      {pickers.map((send) => (
        <div key={send.destination} className='max-w-xs'>
          <StudioSelect
            label={send.destinationLabel + ' account'}
            value={props.chosen[send.destination] ?? ''}
            placeholder='Choose an account'
            options={send.accounts.map((account) => ({
              value: account.id,
              label: account.displayName,
            }))}
            onChange={(value) => props.onChange(send.destination, value)}
            disabled={props.working}
          />
        </div>
      ))}
    </>
  )
}

/**
 * Sends planned in the posts' front matter `schedule` that this Mac has not
 * scheduled yet. With automatic scheduling on, the Mac chosen to publish the
 * project schedules what it can and only sends it could not schedule remain
 * here. Otherwise nothing is sent until the person reviews it and confirms
 * the whole batch once in the native dialog. On another Mac they are shown as
 * scheduled on the publishing Mac.
 */
export function PlannedSchedule(props: {
  active: boolean
  projectId?: string
  onScheduled: () => void
}) {
  const projectId = props.projectId
  const { plan, items, catalog, posts } = usePublishingPlan({
    active: props.active,
    projectId,
  })
  const [chosen, setChosen] = useState<Record<string, string>>({})
  const [problems, setProblems] = useState<Record<string, string>>({})
  const [working, setWorking] = useState(false)
  const [fixingKey, setFixingKey] = useState<string>()
  const [failure, setFailure] = useState<unknown>()
  const [feedback, setFeedback] = useState('')
  const native = Boolean(desktopBridge()?.confirmPublishing)

  if (!projectId || (!items.length && !plan.data?.problem)) {
    return feedback ? (
      <p role='status' className='text-sm text-muted-foreground'>
        {feedback}
      </p>
    ) : null
  }
  const { sends } =
    catalog.data && posts.data
      ? plannedSends({
          projectId,
          items,
          catalog: catalog.data,
          posts: posts.data.entries,
          chosen,
          options: ({ accountId }) =>
            readRememberedOptions({ projectId, accountId }).options,
        })
      : { sends: [] }
  const ready = sends.filter((send) => send.selection && !problems[send.key])

  async function run(work: () => Promise<void>) {
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      await work()
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  const schedule = () =>
    run(async () => {
      const outcome = await authorizePlannedSends({ sends })
      setProblems(outcome.problems)
      if (!outcome.scheduled) return
      setFeedback(
        `Scheduled ${outcome.scheduled} ${outcome.scheduled === 1 ? 'send' : 'sends'}. Follow them on the calendar.`,
      )
      await plan.mutate()
      props.onScheduled()
    })

  const discard = () =>
    run(async () => {
      await publishingApi({ body: { operation: 'discard-plan', projectId } })
      setProblems({})
      await plan.mutate()
    })

  const fixSend = (send: PlannedSend, problem: string) => {
    setFixingKey(send.key)
    setFailure(undefined)
    void startFixPlannedSendAgent({ send, problem })
      .catch((error) => setFailure(error))
      .finally(() => setFixingKey(undefined))
  }

  const blocked = sends.filter((send) => !send.selection || problems[send.key]).length
  return (
    <Card size='sm'>
      <CardHeader>
        <CardTitle className='flex items-center gap-2'>
          <CalendarClockIcon className='size-4 text-muted-foreground' />
          Planned schedule
        </CardTitle>
        <CardDescription className='text-pretty'>
          {items.length} planned {items.length === 1 ? 'send' : 'sends'} in this
          project&apos;s posts.{' '}
          {plan.data?.publishesHere === false
            ? 'Another Mac publishes this project’s scheduled posts; change it in Content Studio settings > Scheduling.'
            : plan.data?.autoSchedule && native
              ? 'Agent Center schedules them automatically; anything still listed here needs your attention.'
              : 'Nothing is published until you confirm them all at once.'}
        </CardDescription>
        <CardAction className='flex gap-2'>
          <Button
            size='sm'
            variant='outline'
            disabled={working}
            onClick={() => void discard()}
          >
            Discard
          </Button>
          <Button
            size='sm'
            disabled={!native || working || !sends.length || blocked > 0}
            onClick={() => void schedule()}
          >
            Schedule {ready.length} {ready.length === 1 ? 'send' : 'sends'}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className='flex flex-col gap-3'>
        {plan.data?.problem && <StudioError error={plan.data.problem} />}
        {!native && (
          <p className='text-xs text-muted-foreground'>
            Open Agent Center desktop to confirm the schedule.
          </p>
        )}
        <PlannedAccountPickers
          sends={sends}
          chosen={chosen}
          working={working}
          onChange={(destination, accountId) =>
            setChosen({ ...chosen, [destination]: accountId })
          }
        />
        {!!sends.length && (
          <PlannedSendsTable
            sends={sends}
            problems={problems}
            fixingKey={fixingKey}
            onFix={fixSend}
          />
        )}
        <StudioError error={failure} />
      </CardContent>
    </Card>
  )
}
