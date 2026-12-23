import { useId, useState } from 'react'
import useSWR from 'swr'
import { strToU8, zip } from 'fflate'
import type {
  PublicationSelection,
  PublishingRequest,
} from '../../../../../schemas/publishing.schema'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { Checkbox } from '../../../../../components/ui/checkbox'
import { Field, FieldGroup, FieldLabel } from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'
import { StudioError, StudioSelect, StudioText } from '../StudioControls'
import { studioMediaUrl, type ContentReference, type StudioEntry } from '../studioApi'
import { scheduledPublicationTime } from './utils/scheduledPublicationTime'
import { PublicationEvidenceFields } from './PublicationEvidenceFields'
import { PublishEverywhere } from './PublishEverywhere'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../../../../components/ui/tabs'
import {
  confirmPublishing,
  publishingApi,
  type PublicationPreview,
  type PublishingCatalog,
} from './publishingApi'
import { desktopBridge } from '../../../../../utils/host/host/host'

export function PublishingInspector(props: {
  entry: StudioEntry
  reference: ContentReference
  disabled: boolean
  onRecorded: () => void
}) {
  const [destination, setDestination] = useState('x')
  const [accountId, setAccountId] = useState('manual')
  const [selected, setSelected] = useState<string[]>([])
  const [thread, setThread] = useState(
    props.entry.metadata.contentStrategy === 'x-thread',
  )
  const [options, setOptions] = useState<PublicationSelection['options']>({})
  const [at, setAt] = useState('')
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [prepared, setPrepared] = useState<{
    preview: PublicationPreview
    key: string
    selection: PublicationSelection
  }>()
  const [working, setWorking] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [failure, setFailure] = useState<unknown>()
  const timeId = useId()
  const { data: catalog, error } = useSWR<PublishingCatalog>(
    ['publishing-catalog', props.reference.projectId],
    () =>
      publishingApi({
        body: { operation: 'catalog', projectId: props.reference.projectId },
      }),
  )
  const adapter = catalog?.destinations.find((item) => item.id === destination)
  const parts = props.entry.body.trimEnd().split(/\n\n/)
  const selection: PublicationSelection = {
    projectId: props.reference.projectId,
    contentId: props.reference.id,
    destination,
    accountId: accountId === 'manual' ? undefined : accountId,
    media: selected,
    options,
    segments:
      thread &&
      parts.length > 1 &&
      (accountId === 'manual' || adapter?.capabilities.includes('threads'))
        ? parts
        : undefined,
  }
  const key = JSON.stringify([props.entry.token, selection, at, zone])
  const preview = !props.disabled && prepared?.key === key ? prepared.preview : undefined
  const native = Boolean(desktopBridge()?.confirmPublishing)

  async function run(props: { work: () => Promise<void> }) {
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      await props.work()
    } catch (failure) {
      setFailure(failure)
    } finally {
      setWorking(false)
    }
  }
  function prepare() {
    void run({
      work: async () => {
        setPrepared(undefined)
        if (at)
          Object.assign(
            selection,
            scheduledPublicationTime({ local: at, timeZone: zone }),
          )
        const { preview } = await publishingApi<{ preview: PublicationPreview }>({
          body: { operation: 'preview', selection },
        })
        setPrepared({ preview, selection, key })
      },
    })
  }

  function download(props: { data: Blob; name: string }) {
    const url = URL.createObjectURL(props.data)
    const link = document.createElement('a')
    link.href = url
    link.download = props.name
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  function mediaUrl(name: string) {
    return studioMediaUrl({ ...props.reference, name, token: preview?.entryToken })
  }
  function bundle() {
    if (!preview) return
    void run({
      work: async () => {
        const files: Record<string, Uint8Array> = {
          'content.md': strToU8(preview.payload.text.join('\n\n')),
          'publication.json': strToU8(
            JSON.stringify(
              {
                destination: preview.payload.destination,
                title: preview.payload.title,
                description: preview.payload.description,
                fingerprint: preview.fingerprint,
                media: preview.payload.media.map((item) => ({
                  file: 'media/' + item.name,
                  alt: item.alt,
                })),
              },
              null,
              2,
            ),
          ),
        }
        await preview.payload.media.reduce(async (prior, media) => {
          await prior
          const response = await fetch(mediaUrl(media.name))
          if (!response.ok) throw new Error('Could not export ' + media.name)
          const bytes = await response.arrayBuffer()
          const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
            .map((byte) => byte.toString(16).padStart(2, '0'))
            .join('')
          if (hash !== media.fingerprint)
            throw new Error(media.name + ' changed. Prepare a new preview.')
          files['media/' + media.name] = new Uint8Array(bytes)
        }, Promise.resolve())
        const archive = await new Promise<Uint8Array>((resolve, reject) =>
          zip(files, { level: 0 }, (error, result) =>
            error ? reject(error) : resolve(result),
          ),
        )
        download({
          data: new Blob([Uint8Array.from(archive)], { type: 'application/zip' }),
          name: 'publication.zip',
        })
      },
    })
  }

  function confirm(
    operation: 'authorize' | 'record',
    evidence?: Extract<PublishingRequest, { operation: 'record' }>['evidence'],
  ) {
    if (!preview || !prepared) return
    const args = { selection: prepared.selection, fingerprint: preview.fingerprint }
    if (operation === 'record' && !evidence) return
    const request: PublishingRequest = evidence
      ? { operation: 'record', ...args, evidence }
      : { operation: 'authorize', ...args }
    void run({
      work: async () => {
        const { result } = await confirmPublishing({ request })
        if (result.cancelled) return
        setPrepared(undefined)
        setFeedback(
          operation === 'record'
            ? 'Publication evidence queued for repository recording.'
            : 'Publication authorized. Follow its status in Publishing.',
        )
        props.onRecorded()
      },
    })
  }

  return (
    <Tabs defaultValue='everywhere' className='gap-3'>
      <TabsList variant='line' aria-label='Publishing mode'>
        <TabsTrigger value='everywhere'>Everywhere</TabsTrigger>
        <TabsTrigger value='one'>One Destination</TabsTrigger>
      </TabsList>
      {props.disabled && (
        <p className='text-xs text-muted-foreground'>
          Save the current edits before preparing publication.
        </p>
      )}
      <TabsContent value='everywhere'>
        {catalog ? (
          <PublishEverywhere
            entry={props.entry}
            reference={props.reference}
            catalog={catalog}
            disabled={props.disabled}
            onPublished={props.onRecorded}
          />
        ) : (
          <StudioError error={error} />
        )}
      </TabsContent>
      <TabsContent value='one' className='flex flex-col gap-3'>
        <FieldGroup className='gap-2'>
          <StudioSelect
            label='Destination'
            value={destination}
            options={(catalog?.destinations ?? []).map((item) => ({
              value: item.id,
              label: item.label,
            }))}
            disabled={props.disabled || working}
            onChange={(value) => {
              setDestination(value)
              setAccountId('manual')
              setOptions({})
              setAt('')
            }}
          />
          <StudioSelect
            label='Publishing account'
            value={accountId}
            options={[
              { value: 'manual', label: 'Manual publication' },
              ...(catalog?.accounts ?? [])
                .filter(
                  (account) => account.destination === destination && account.connected,
                )
                .map((account) => ({
                  value: account.id,
                  label:
                    account.displayName +
                    (account.username ? ' · @' + account.username : ''),
                })),
            ]}
            disabled={props.disabled || working}
            onChange={(value) => {
              setAccountId(value)
              setAt('')
              setOptions({})
            }}
          />
          {(adapter?.capabilities.includes('threads') ||
            (accountId === 'manual' && thread)) && (
            <label className='flex items-center gap-2 text-sm'>
              <Checkbox
                checked={thread}
                disabled={props.disabled || working}
                onCheckedChange={(checked) => setThread(checked === true)}
              />
              Use blank lines to separate thread posts
            </label>
          )}
          {accountId !== 'manual' &&
            adapter?.options?.map((option) =>
              option.type === 'boolean' ? (
                <label key={option.id} className='flex items-center gap-2 text-sm'>
                  <Checkbox
                    checked={options[option.id] === true}
                    disabled={working || props.disabled}
                    onCheckedChange={(checked) =>
                      setOptions({ ...options, [option.id]: checked === true })
                    }
                  />
                  {option.label}
                </label>
              ) : (
                <StudioText
                  key={option.id}
                  label={option.label}
                  value={String(options[option.id] ?? '')}
                  disabled={working || props.disabled}
                  onChange={(value) => setOptions({ ...options, [option.id]: value })}
                />
              ),
            )}
          {!!props.entry.media.length && (
            <fieldset className='flex flex-col gap-1'>
              <legend className='mb-1 text-sm font-medium'>Attachments</legend>
              {props.entry.media.map((asset) => (
                <label key={asset.name} className='flex items-center gap-2 text-sm'>
                  <Checkbox
                    checked={selected.includes(asset.name)}
                    disabled={props.disabled || working || asset.lfsPointer}
                    onCheckedChange={(checked) =>
                      setSelected(
                        checked === true
                          ? [...selected, asset.name]
                          : selected.filter((name) => name !== asset.name),
                      )
                    }
                  />
                  {asset.name}
                  {asset.lfsPointer ? ' · Git LFS pointer' : ''}
                </label>
              ))}
            </fieldset>
          )}
          {accountId !== 'manual' && (
            <>
              <Field className='gap-1'>
                <FieldLabel htmlFor={timeId}>
                  Schedule date and time (optional)
                </FieldLabel>
                <Input
                  id={timeId}
                  type='datetime-local'
                  value={at}
                  onChange={(event) => setAt(event.target.value)}
                  disabled={props.disabled || working}
                />
              </Field>
              {at && (
                <StudioText
                  label='Schedule time zone'
                  value={zone}
                  onChange={setZone}
                  disabled={working || props.disabled}
                />
              )}
            </>
          )}
        </FieldGroup>
        <Button
          size='sm'
          variant='outline'
          className='self-start'
          disabled={!adapter || working || props.disabled}
          onClick={prepare}
        >
          Prepare preview
        </Button>
        <StudioError error={failure ?? error} />
        {feedback && (
          <p role='status' className='text-sm text-muted-foreground'>
            {feedback}
          </p>
        )}
        {preview && (
          <div className='flex flex-col gap-3 rounded-md border p-3'>
            <div className='flex flex-wrap gap-2'>
              <Badge variant='secondary'>{adapter?.label}</Badge>
              <Badge variant='outline'>
                {preview.account?.displayName ?? 'Manual publication'}
              </Badge>
            </div>
            <div className='flex flex-col gap-1'>
              <p className='text-sm font-medium'>{preview.payload.title}</p>
              {preview.payload.description && (
                <p className='text-xs text-muted-foreground'>
                  {preview.payload.description}
                </p>
              )}
              <p className='text-xs text-muted-foreground'>
                Revision {preview.payload.revision.slice(0, 12)} · Preview{' '}
                {preview.fingerprint.slice(0, 12)}
              </p>
              {preview.payload.scheduledAt && (
                <p className='text-xs text-muted-foreground'>
                  {new Intl.DateTimeFormat(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'long',
                    timeZone: preview.payload.timeZone,
                  }).format(new Date(preview.payload.scheduledAt))}
                </p>
              )}
            </div>
            {preview.payload.text.map((part, index) => (
              <div key={index} className='flex flex-col gap-1 rounded-md bg-muted p-2'>
                <p className='text-xs text-muted-foreground'>
                  {preview.payload.text.length > 1 ? 'Post ' + (index + 1) + ' · ' : ''}
                  {[...part].length} characters
                </p>
                <pre className='max-h-52 overflow-auto whitespace-pre-wrap break-words text-xs'>
                  {part}
                </pre>
                {preview.payload.text.length > 1 && (
                  <Button
                    variant='ghost'
                    size='sm'
                    className='self-start'
                    onClick={() =>
                      void run({
                        work: async () => {
                          await navigator.clipboard.writeText(part)
                          setFeedback('Post copied.')
                        },
                      })
                    }
                  >
                    Copy post {index + 1}
                  </Button>
                )}
              </div>
            ))}
            {preview.payload.media.map((media) => (
              <div key={media.name} className='flex flex-col gap-1'>
                {/\.(png|jpe?g|webp|gif|avif)$/i.test(media.name) && (
                  <img
                    src={mediaUrl(media.name)}
                    alt={media.alt ?? media.name}
                    className='max-h-36 rounded-md object-contain'
                  />
                )}
                {/\.(mp4|mov|webm)$/i.test(media.name) && (
                  <video
                    src={mediaUrl(media.name)}
                    aria-label={media.alt ?? media.name}
                    controls
                    preload='metadata'
                    className='max-h-36 rounded-md'
                  />
                )}
                <a
                  className='text-sm underline'
                  href={mediaUrl(media.name)}
                  download={media.name}
                >
                  {media.name}
                </a>
                {media.alt && (
                  <p className='text-xs text-muted-foreground'>{media.alt}</p>
                )}
              </div>
            ))}
            {preview.warnings.map((warning) => (
              <p key={warning} className='text-xs text-muted-foreground'>
                {warning}
              </p>
            ))}
            {!!preview.errors.length && <StudioError error={preview.errors.join(' ')} />}
            <div className='flex flex-wrap gap-2'>
              <Button
                size='sm'
                variant='outline'
                disabled={working}
                onClick={() =>
                  void run({
                    work: async () => {
                      await navigator.clipboard.writeText(
                        preview.payload.text.join('\n\n'),
                      )
                      setFeedback('Publication text copied.')
                    },
                  })
                }
              >
                {preview.payload.text.length > 1 ? 'Copy thread' : 'Copy text'}
              </Button>
              {['md', 'txt'].map((extension) => (
                <Button
                  key={extension}
                  size='sm'
                  variant='outline'
                  disabled={working}
                  onClick={() =>
                    download({
                      data: new Blob([preview.payload.text.join('\n\n')], {
                        type: 'text/plain',
                      }),
                      name: 'publication.' + extension,
                    })
                  }
                >
                  {extension === 'md' ? 'Export Markdown' : 'Export text'}
                </Button>
              ))}
              <Button size='sm' variant='outline' disabled={working} onClick={bundle}>
                Export bundle
              </Button>
              {(preview.publicBaseUrl || adapter?.manualUrl) && !preview.account && (
                <Button size='sm' variant='outline' asChild>
                  <a
                    href={preview.publicBaseUrl ?? adapter?.manualUrl}
                    target='_blank'
                    rel='noreferrer'
                  >
                    Open {adapter?.label}
                  </a>
                </Button>
              )}
            </div>
            {!native && (
              <p className='text-xs text-muted-foreground'>
                Open Agent Center desktop to confirm publication or record evidence.
              </p>
            )}
            {preview.account ? (
              <Button
                size='sm'
                className='self-start'
                disabled={!native || working || !!preview.errors.length}
                onClick={() => confirm('authorize')}
              >
                {preview.payload.scheduledAt ? 'Approve schedule' : 'Approve and publish'}
              </Button>
            ) : (
              <PublicationEvidenceFields
                disabled={!native || working || !!preview.errors.length}
                label='Confirm manual publication'
                onConfirm={(evidence) => confirm('record', evidence)}
              />
            )}
          </div>
        )}
        {props.entry.metadata.publications.map((record) => (
          <div
            className='flex flex-wrap items-center gap-2 text-xs'
            key={record.id ?? record.destination}
          >
            <Badge variant='outline'>{record.destination}</Badge>
            <span>
              {record.status} {record.verification?.replaceAll('-', ' ')}
            </span>
            {record.url && (
              <a className='underline' href={record.url} target='_blank' rel='noreferrer'>
                Publication
              </a>
            )}
            {record.fingerprint && (
              <span className='text-muted-foreground'>
                {record.fingerprint.slice(0, 12)}
              </span>
            )}
          </div>
        ))}
      </TabsContent>
    </Tabs>
  )
}
