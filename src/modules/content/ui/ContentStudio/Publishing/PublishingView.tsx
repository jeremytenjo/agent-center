import { useId, useState } from 'react'
import { diffLines } from 'diff'
import useSWR from 'swr'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../../components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../../components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../../components/ui/table'
import type { PublishingRequest } from '../../../../../schemas/publishing.schema'
import type { PublishingPayload } from '../../../core/publishing/publishingAdapters/publishingAdapters'
import { StudioError, StudioSelect, StudioText } from '../StudioControls'
import { contentApi, type StudioList } from '../studioApi'
import { scheduledPublicationTime } from './utils/scheduledPublicationTime'
import { PublicationEvidenceFields } from './PublicationEvidenceFields'
import {
  confirmPublishing,
  publishingApi,
  type PublishingCatalog,
  type PublishingJob,
} from './publishingApi'

const statuses: Record<PublishingJob['status'], string> = {
  ready: 'Ready',
  scheduled: 'Scheduled',
  preparing: 'Preparing',
  publishing: 'Publishing',
  published: 'Published',
  draft: 'Remote draft',
  partial: 'Partially published',
  failed: 'Failed',
  reconcile: 'Needs reconciliation',
  recording: 'Recording evidence',
  cancelled: 'Cancelled',
  missed: 'Missed schedule',
  updating: 'Updating',
  removing: 'Deleting',
  removed: 'Deleted',
}
const cancellable = ['scheduled', 'ready', 'preparing', 'failed', 'missed']
const allOption = { value: 'all', label: 'All' }

export function PublishingView(props: {
  active: boolean
  onOpen: (target: {
    projectId: string
    id: string
    category: 'posts' | 'changelog'
  }) => void
}) {
  const [scope, setScope] = useState('current')
  const [destination, setDestination] = useState('all')
  const [account, setAccount] = useState('all')
  const [feature, setFeature] = useState('')
  const [status, setStatus] = useState('all')
  const [date, setDate] = useState('')
  const [details, setDetails] = useState<PublishingJob>()
  const [replaceAt, setReplaceAt] = useState('')
  const [replaceZone, setReplaceZone] = useState('')
  const [accountAdapter, setAccountAdapter] = useState('x')
  const [reference, setReference] = useState('')
  const [target, setTarget] = useState('')
  const [clientId, setClientId] = useState('')
  const [mediaScope, setMediaScope] = useState(false)
  const [ownership, setOwnership] = useState<'personal' | 'project'>('personal')
  const [working, setWorking] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const [feedback, setFeedback] = useState('')
  const dateId = useId()
  const scheduleId = useId()
  const selection = scope === 'all' || scope === 'current' ? undefined : scope
  const catalog = useSWR<PublishingCatalog>(
    props.active ? ['publishing-view', scope] : null,
    () => publishingApi({ body: { operation: 'catalog', all: true } }),
    { refreshInterval: 4000 },
  )
  const projectId = selection ?? catalog.data?.currentProjectId
  const ready = useSWR<StudioList>(
    props.active && catalog.data ? ['publishing-ready', scope, feature] : null,
    () =>
      contentApi({
        body: {
          operation: 'list',
          projectId: scope === 'all' ? undefined : projectId,
          all: scope === 'all',
          filters: {
            status: 'approved',
            featureId: feature.trim() || undefined,
            limit: 20,
          },
        },
      }),
  )
  const jobDetail = useSWR<{
    job: PublishingJob & { payload: PublishingPayload }
    current?: { title: string; body: string }
  }>(
    details ? ['publishing-job', details.projectId, details.id] : null,
    () =>
      publishingApi({
        body: { operation: 'details', projectId: details?.projectId, jobId: details?.id },
      }),
    { refreshInterval: 4000 },
  )
  const job = jobDetail.data?.job ?? details
  const native = Boolean(window.agentCenterDesktop?.confirmPublishing)
  const capabilities = (item: PublishingJob) =>
    catalog.data?.destinations.find((entry) => entry.id === item.destination)
      ?.capabilities ?? []
  const accountDestination = catalog.data?.destinations.find(
    (item) => item.id === accountAdapter,
  )
  const label = (id: string) =>
    catalog.data?.destinations.find((item) => item.id === id)?.label ?? id
  const projectName = (id: string) =>
    catalog.data?.projects.find((item) => item.projectId === id)?.name ?? id
  const accountName = (id: string | null) =>
    id
      ? (catalog.data?.accounts.find((item) => item.id === id)?.displayName ??
        'Previously connected account')
      : 'Manual'
  const time = (job: PublishingJob) =>
    new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: job.timeZone,
    }).format(new Date(job.scheduledAt ?? job.parts[0]?.at ?? job.dueAt))
  const jobs = (catalog.data?.jobs ?? [])
    .filter(
      (item) =>
        (scope === 'all' || item.projectId === projectId) &&
        (destination === 'all' || item.destination === destination) &&
        (account === 'all' || (item.accountId ?? 'manual') === account) &&
        (!feature.trim() || item.featureId === feature.trim()) &&
        (status === 'all' || status === item.status) &&
        (!date ||
          new Intl.DateTimeFormat('en-CA', {
            dateStyle: 'short',
            timeZone: item.timeZone,
          }).format(new Date(item.scheduledAt ?? item.parts[0]?.at ?? item.dueAt)) ===
            date),
    )
    .sort((left, right) => {
      const active = (job: PublishingJob) =>
        ['scheduled', 'ready', 'preparing', 'publishing'].includes(job.status)
      return (
        Number(active(right)) - Number(active(left)) ||
        (active(left) ? left.dueAt - right.dueAt : right.createdAt - left.createdAt)
      )
    })

  async function action(props: { request: PublishingRequest }) {
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      const { result } = await confirmPublishing(props)
      if (!result.cancelled)
        setFeedback(
          result.verified === false
            ? 'The provider could not verify the recorded publication.'
            : 'Publishing action confirmed.',
        )
      await Promise.all([catalog.mutate(), jobDetail.mutate()])
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  async function reschedule() {
    const source = jobDetail.data?.job.payload
    if (!job || !source?.accountId) return
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      const timing = scheduledPublicationTime({ local: replaceAt, timeZone: replaceZone })
      const selection = {
        projectId: job.projectId,
        contentId: job.contentId,
        destination: job.destination,
        accountId: source.accountId,
        media: source.media.map((item) => item.name),
        options: source.options,
        segments: source.text.length > 1 ? source.text : undefined,
        ...timing,
      }
      const { preview } = await publishingApi<{
        preview: import('./publishingApi').PublicationPreview
      }>({
        body: { operation: 'preview', selection },
      })
      if (preview.errors.length) throw new Error(preview.errors.join(' '))
      if (preview.payload.revision !== source.revision)
        throw new Error(
          'The saved content changed. Cancel the old job and review a new preview in the editor.',
        )
      const { result } = await confirmPublishing({
        request: {
          operation: 'reschedule',
          jobId: job.id,
          selection,
          fingerprint: preview.fingerprint,
        },
      })
      await Promise.all([catalog.mutate(), jobDetail.mutate()])
      if (!result.cancelled) {
        setDetails(undefined)
        setFeedback('The replacement schedule was authorized.')
      }
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  async function editLive(props: { publishDraft: boolean }) {
    const source = jobDetail.data?.job.payload
    if (!job || !source?.accountId) return
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      const selection = {
        projectId: job.projectId,
        contentId: job.contentId,
        destination: job.destination,
        accountId: source.accountId,
        media: source.media.map((item) => item.name),
        options: props.publishDraft
          ? { ...source.options, draft: false }
          : source.options,
      }
      const { preview } = await publishingApi<{
        preview: import('./publishingApi').PublicationPreview
      }>({ body: { operation: 'preview', selection } })
      if (preview.errors.length) throw new Error(preview.errors.join(' '))
      const { result } = await confirmPublishing({
        request: {
          operation: 'update',
          jobId: job.id,
          selection,
          fingerprint: preview.fingerprint,
        },
      })
      await Promise.all([catalog.mutate(), jobDetail.mutate()])
      if (!result.cancelled)
        setFeedback(
          props.publishDraft
            ? 'The remote draft was published.'
            : 'The live publication was updated.',
        )
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  async function connectOAuth() {
    const connect = window.agentCenterDesktop?.connectPublishingOAuth
    if (!connect) return
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      const result = (await connect({
        clientId: clientId.trim(),
        projectId,
        destination: accountAdapter,
        ownership,
        media: mediaScope,
      })) as { cancelled?: boolean }
      if (!result.cancelled) setFeedback('Publishing account connected.')
      await catalog.mutate()
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  return (
    <div className='mx-auto flex max-w-6xl flex-col gap-4 p-4'>
      <Card size='sm'>
        <CardHeader>
          <CardTitle>Publishing queue</CardTitle>
          <CardDescription>
            Scheduled jobs have a 15-minute execution window and require an awake host,
            network access and valid credentials.
          </CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          {catalog.data?.scheduler && (
            <p className='text-xs text-muted-foreground'>
              {catalog.data.scheduler.installed
                ? 'The local background scheduler is enabled.'
                : 'Keep Agent Center open or enable the local background scheduler.'}
              {catalog.data.scheduler.diagnostic &&
                ' ' + catalog.data.scheduler.diagnostic}
            </p>
          )}
          <FieldGroup className='grid gap-2 sm:grid-cols-2 lg:grid-cols-3'>
            <StudioSelect
              label='Project scope'
              value={scope}
              onChange={setScope}
              options={[
                { value: 'current', label: 'Current project' },
                { value: 'all', label: 'All projects' },
                ...(catalog.data?.projects
                  .filter((item) => item.projectId !== catalog.data?.currentProjectId)
                  .map((item) => ({ value: item.projectId, label: item.name })) ?? []),
              ]}
            />
            <StudioSelect
              label='Destination'
              value={destination}
              onChange={setDestination}
              options={[
                allOption,
                ...(catalog.data?.destinations.map((item) => ({
                  value: item.id,
                  label: item.label,
                })) ?? []),
              ]}
            />
            <StudioSelect
              label='Account'
              value={account}
              onChange={setAccount}
              options={[
                allOption,
                { value: 'manual', label: 'Manual' },
                ...(catalog.data?.accounts.map((item) => ({
                  value: item.id,
                  label: item.displayName,
                })) ?? []),
              ]}
            />
            <StudioText
              label='Feature ID'
              value={feature}
              onChange={setFeature}
              placeholder='All features'
            />
            <StudioSelect
              label='Status'
              value={status}
              onChange={setStatus}
              options={[
                allOption,
                ...Object.entries(statuses).map(([value, label]) => ({ value, label })),
              ]}
            />
            <Field className='gap-1'>
              <FieldLabel htmlFor={dateId}>Publication date</FieldLabel>
              <Input
                id={dateId}
                type='date'
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </Field>
          </FieldGroup>
          <StudioError error={catalog.error ?? failure} />
          {feedback && (
            <p role='status' className='text-xs text-muted-foreground'>
              {feedback}
            </p>
          )}
          {jobs.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Content</TableHead>
                  <TableHead>Destination and account</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Button
                        variant='link'
                        size='sm'
                        className='h-auto p-0'
                        onClick={() => {
                          setDetails(item)
                          setReplaceAt('')
                          setReplaceZone(
                            item.timeZone ??
                              Intl.DateTimeFormat().resolvedOptions().timeZone,
                          )
                          setFeedback('')
                          setFailure(undefined)
                        }}
                      >
                        {item.title}
                      </Button>
                      <div className='text-xs text-muted-foreground'>
                        {projectName(item.projectId)}
                        {item.featureId ? ' · ' + item.featureId : ''}
                      </div>
                    </TableCell>
                    <TableCell>
                      {label(item.destination)}
                      <div className='text-xs text-muted-foreground'>
                        {accountName(item.accountId)}
                      </div>
                    </TableCell>
                    <TableCell>{time(item)}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          ['failed', 'missed', 'reconcile'].includes(item.status)
                            ? 'destructive'
                            : 'secondary'
                        }
                      >
                        {statuses[item.status]}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className='text-sm text-muted-foreground'>
              {catalog.isLoading
                ? 'Loading publishing jobs…'
                : 'No publication jobs match this scope.'}
            </p>
          )}
        </CardContent>
      </Card>
      <Card size='sm'>
        <CardHeader>
          <CardTitle>Approved content</CardTitle>
          <CardDescription>
            Open an entry to prepare a destination and review its exact payload.
          </CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-2'>
          <StudioError error={ready.error} />
          {ready.data?.entries.map(
            (entry) =>
              entry.id && (
                <div
                  key={entry.projectId + entry.id}
                  className='flex flex-wrap items-center justify-between gap-2'
                >
                  <Button
                    variant='link'
                    size='sm'
                    className='h-auto p-0'
                    onClick={() =>
                      props.onOpen({
                        projectId: entry.projectId,
                        id: entry.id!,
                        category: /(?:^|\/)changelog\//.test(entry.path)
                          ? 'changelog'
                          : 'posts',
                      })
                    }
                  >
                    {entry.title}
                  </Button>
                  <span className='text-xs text-muted-foreground'>
                    {projectName(entry.projectId)}
                    {entry.featureId ? ' · ' + entry.featureId : ''}
                  </span>
                </div>
              ),
          )}
          {ready.data && !ready.data.entries.length && (
            <p className='text-sm text-muted-foreground'>
              No approved entries in this scope.
            </p>
          )}
        </CardContent>
      </Card>
      <Card size='sm'>
        <CardHeader>
          <CardTitle>Publishing accounts</CardTitle>
          <CardDescription>
            In macOS Keychain, save your provider credential under service “Agent Center
            Publishing” followed by the destination ID. Enter the Keychain account name
            below.
          </CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          {catalog.data?.accounts
            .filter(
              (item) =>
                scope === 'all' || !item.projectId || item.projectId === projectId,
            )
            .map((item) => (
              <div key={item.id} className='flex flex-wrap items-center gap-2 text-sm'>
                <span>
                  {item.displayName}
                  {item.username ? ' · @' + item.username : ''}
                </span>
                <Badge variant='outline'>{label(item.destination)}</Badge>
                <Badge variant='secondary'>
                  {item.projectId ? projectName(item.projectId) : 'Personal'}
                </Badge>
                <span className='text-xs text-muted-foreground'>
                  {item.connected
                    ? item.expiresAt && item.expiresAt <= Date.now()
                      ? 'Credential expired'
                      : 'Connected'
                    : 'Disconnected'}
                  {' · Checked '}
                  {new Date(item.checkedAt).toLocaleDateString()}
                  {!!item.permissions.length && ' · ' + item.permissions.join(', ')}
                </span>
                {item.connected && (
                  <>
                    <Button
                      size='sm'
                      variant='ghost'
                      disabled={working || !native}
                      onClick={() =>
                        void action({
                          request: {
                            operation: 'check-account',
                            projectId: item.projectId ?? projectId,
                            accountId: item.id,
                          },
                        })
                      }
                    >
                      Check account
                    </Button>
                    <Button
                      size='sm'
                      variant='ghost'
                      disabled={working || !native}
                      onClick={() =>
                        void action({
                          request: {
                            operation: 'disconnect',
                            projectId: item.projectId ?? projectId,
                            accountId: item.id,
                          },
                        })
                      }
                    >
                      Disconnect
                    </Button>
                  </>
                )}
              </div>
            ))}
          <FieldGroup className='grid gap-2 sm:grid-cols-2'>
            <StudioSelect
              label='API destination'
              value={accountAdapter}
              onChange={(value) => {
                setAccountAdapter(value)
                setTarget('')
              }}
              options={
                catalog.data?.destinations
                  .filter((item) => item.api)
                  .map((item) => ({ value: item.id, label: item.label })) ?? []
              }
            />
            <StudioText
              label={'Keychain account name · ' + accountAdapter}
              value={reference}
              onChange={setReference}
            />
            {(!accountDestination?.accountTarget ||
              accountDestination.accountTargetScope === 'any') && (
              <StudioSelect
                label='Ownership'
                value={ownership}
                options={[
                  { value: 'personal', label: 'Personal' },
                  { value: 'project', label: 'Current project scope' },
                ]}
                onChange={(value) =>
                  setOwnership(value === 'project' ? 'project' : 'personal')
                }
              />
            )}
            {accountDestination?.accountTarget && (
              <StudioText
                label={accountDestination.accountTarget}
                value={target}
                onChange={setTarget}
              />
            )}
          </FieldGroup>
          <Button
            size='sm'
            className='self-start'
            disabled={
              !native ||
              working ||
              !reference.trim() ||
              Boolean(accountDestination?.accountTarget && !target.trim())
            }
            onClick={() =>
              void action({
                request: {
                  operation: 'connect',
                  projectId,
                  destination: accountAdapter,
                  credential: reference.trim(),
                  target: target.trim() || undefined,
                  ownership:
                    accountDestination?.accountTarget &&
                    accountDestination.accountTargetScope !== 'any'
                      ? 'project'
                      : ownership,
                },
              })
            }
          >
            Connect account
          </Button>
          {accountDestination?.oauth && window.agentCenterDesktop?.isMac && (
            <FieldGroup className='gap-2 border-t pt-3'>
              <StudioText
                label='OAuth public client ID'
                value={clientId}
                onChange={setClientId}
                disabled={working}
              />
              <p className='text-xs text-muted-foreground'>
                Developer app callback http://127.0.0.1:39178/agent-center-publishing
              </p>
              <label className='flex gap-2 text-sm'>
                <input
                  type='checkbox'
                  checked={mediaScope}
                  disabled={working}
                  onChange={(event) => setMediaScope(event.target.checked)}
                />
                Allow media uploads
              </label>
              <Button
                size='sm'
                variant='outline'
                className='self-start'
                disabled={
                  working ||
                  !clientId.trim() ||
                  !window.agentCenterDesktop.connectPublishingOAuth
                }
                onClick={() => void connectOAuth()}
              >
                Connect in browser
              </Button>
            </FieldGroup>
          )}
        </CardContent>
      </Card>
      <Dialog
        open={Boolean(job)}
        onOpenChange={(open) => {
          if (!open && !working) {
            setDetails(undefined)
            setFailure(undefined)
            setFeedback('')
          }
        }}
      >
        {job && (
          <DialogContent className='max-h-[85vh] overflow-auto'>
            <DialogHeader>
              <DialogTitle>{job.title}</DialogTitle>
              <DialogDescription>
                {label(job.destination)} · {accountName(job.accountId)} ·{' '}
                {statuses[job.status]}
              </DialogDescription>
            </DialogHeader>
            <div className='flex flex-col gap-2 text-sm'>
              <p>
                {time(job)} · {projectName(job.projectId)} · {job.attempts} attempts
              </p>
              <p className='text-xs text-muted-foreground'>
                Approved preview {job.fingerprint.slice(0, 12)}
              </p>
              {job.diagnostic && <p>{job.diagnostic}</p>}
              {job.parts.map((part, index) => (
                <div key={index} className='flex flex-wrap gap-2'>
                  {part.url ? (
                    <a
                      href={part.url}
                      target='_blank'
                      rel='noreferrer'
                      className='underline'
                    >
                      {part.id ?? 'Publication link'}
                    </a>
                  ) : (
                    <span>{part.id}</span>
                  )}
                  <Badge variant='outline'>
                    {part.verification.replaceAll('-', ' ')}
                  </Badge>
                </div>
              ))}
              {jobDetail.data?.job.payload.text.map((part, index) => (
                <pre
                  key={index}
                  className='max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 text-xs'
                >
                  {part}
                </pre>
              ))}
              {jobDetail.data?.current &&
                jobDetail.data.current.body.trimEnd() !==
                  jobDetail.data.job.payload.text.join('\n\n').trimEnd() && (
                  <details>
                    <summary className='cursor-pointer'>
                      Changes in current Markdown
                    </summary>
                    <pre className='my-2 max-h-44 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 text-xs'>
                      {diffLines(
                        jobDetail.data.job.payload.text.join('\n\n').trimEnd(),
                        jobDetail.data.current.body.trimEnd(),
                      ).map((change, index) => (
                        <span
                          key={index}
                          className={
                            change.added
                              ? 'text-success'
                              : change.removed
                                ? 'text-destructive'
                                : undefined
                          }
                        >
                          {change.added || change.removed
                            ? change.value
                                .split('\n')
                                .map((line) => (change.added ? '+ ' : '− ') + line)
                                .join('\n')
                            : change.value}
                        </span>
                      ))}
                    </pre>
                  </details>
                )}
              {job.accountId && ['scheduled', 'missed', 'ready'].includes(job.status) && (
                <details>
                  <summary className='cursor-pointer'>Reschedule</summary>
                  <FieldGroup className='mt-2 gap-2'>
                    <Field>
                      <FieldLabel htmlFor={scheduleId}>New date and time</FieldLabel>
                      <Input
                        id={scheduleId}
                        type='datetime-local'
                        value={replaceAt}
                        onChange={(event) => setReplaceAt(event.target.value)}
                      />
                    </Field>
                    <StudioText
                      label='Time zone'
                      value={replaceZone}
                      onChange={setReplaceZone}
                    />
                    <Button
                      variant='outline'
                      size='sm'
                      className='self-start'
                      disabled={!native || working || !replaceAt || !replaceZone}
                      onClick={() => void reschedule()}
                    >
                      Approve new time
                    </Button>
                  </FieldGroup>
                </details>
              )}
              <StudioError error={failure ?? jobDetail.error} />
              {feedback && <p role='status'>{feedback}</p>}
              <div className='flex flex-wrap gap-2'>
                {cancellable.includes(job.status) && !job.parts.length && (
                  <Button
                    variant='outline'
                    disabled={!native || working}
                    size='sm'
                    onClick={() =>
                      void action({
                        request: {
                          operation: 'cancel',
                          projectId: job.projectId,
                          jobId: job.id,
                        },
                      })
                    }
                  >
                    Cancel job
                  </Button>
                )}
                {(job.status === 'partial' ||
                  (job.status === 'reconcile' &&
                    (job.parts.length >=
                      (jobDetail.data?.job.payload.text.length ?? Infinity) ||
                      (!job.accountId && job.parts.length > 0)))) && (
                  <Button
                    variant='outline'
                    size='sm'
                    disabled={!native || working}
                    onClick={() =>
                      void action({
                        request: {
                          operation: 'recover',
                          projectId: job.projectId,
                          jobId: job.id,
                        },
                      })
                    }
                  >
                    {job.status === 'partial'
                      ? 'Continue remaining thread'
                      : 'Retry recording evidence'}
                  </Button>
                )}
                {['published', 'draft'].includes(job.status) &&
                  job.accountId &&
                  job.parts.length === 1 &&
                  capabilities(job).includes('update') && (
                    <>
                      <Button
                        variant='outline'
                        size='sm'
                        disabled={
                          !native ||
                          working ||
                          !jobDetail.data?.current ||
                          (jobDetail.data.current.title === job.title &&
                            jobDetail.data.current.body.trimEnd() ===
                              jobDetail.data.job.payload.text.join('\n\n').trimEnd())
                        }
                        onClick={() => void editLive({ publishDraft: false })}
                      >
                        Apply saved changes
                      </Button>
                      {job.status === 'draft' && (
                        <Button
                          variant='outline'
                          size='sm'
                          disabled={!native || working}
                          onClick={() => void editLive({ publishDraft: true })}
                        >
                          Publish remote draft
                        </Button>
                      )}
                    </>
                  )}
                {(['published', 'draft'].includes(job.status) ||
                  (job.status === 'removed' && job.diagnostic)) &&
                  job.accountId &&
                  capabilities(job).includes('delete') && (
                    <Button
                      variant='destructive'
                      size='sm'
                      disabled={!native || working}
                      onClick={() =>
                        void action({
                          request: {
                            operation: 'remove',
                            projectId: job.projectId,
                            jobId: job.id,
                          },
                        })
                      }
                    >
                      {job.status === 'removed'
                        ? 'Retry withdrawal record'
                        : 'Delete live publication'}
                    </Button>
                  )}
                {['published', 'draft'].includes(job.status) &&
                  job.accountId &&
                  catalog.data?.destinations
                    .find((item) => item.id === job.destination)
                    ?.capabilities.includes('verification') && (
                    <Button
                      variant='outline'
                      size='sm'
                      disabled={!native || working}
                      onClick={() =>
                        void action({
                          request: {
                            operation: 'verify',
                            projectId: job.projectId,
                            jobId: job.id,
                          },
                        })
                      }
                    >
                      Check remote publication
                    </Button>
                  )}
              </div>
              {job.status === 'reconcile' &&
                job.accountId &&
                job.parts.length < (jobDetail.data?.job.payload.text.length ?? 0) && (
                  <PublicationEvidenceFields
                    disabled={!native || working}
                    label='Record confirmed remote result'
                    onConfirm={(evidence) =>
                      void action({
                        request: {
                          operation: 'reconcile',
                          projectId: job.projectId,
                          jobId: job.id,
                          evidence,
                        },
                      })
                    }
                  />
                )}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  )
}
