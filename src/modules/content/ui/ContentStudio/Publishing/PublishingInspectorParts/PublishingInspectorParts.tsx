import { Badge } from '../../../../../../components/ui/badge'
import { Button } from '../../../../../../components/ui/button'
import { Checkbox } from '../../../../../../components/ui/checkbox'
import { Field, FieldGroup, FieldLabel } from '../../../../../../components/ui/field'
import { Input } from '../../../../../../components/ui/input'
import { StudioError, StudioSelect, StudioText } from '../../StudioControls'
import { type StudioEntry } from '../../studioApi'
import { PublicationEvidenceFields } from '../PublicationEvidenceFields'
import type { usePublishingInspector } from '../usePublishingInspector/usePublishingInspector'

type Inspector = ReturnType<typeof usePublishingInspector>

/** The destination, account, thread, option, attachment and schedule fields. */
export function OneDestinationFields(props: {
  inspector: Inspector
  disabled: boolean
  entry: StudioEntry
}) {
  const {
    destination,
    setDestination,
    accountId,
    setAccountId,
    selected,
    setSelected,
    thread,
    setThread,
    options,
    setOptions,
    at,
    setAt,
    zone,
    setZone,
    working,
    timeId,
    catalog,
    adapter,
  } = props.inspector
  return (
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
            .filter((account) => account.destination === destination && account.connected)
            .map((account) => ({
              value: account.id,
              label:
                account.displayName + (account.username ? ' · @' + account.username : ''),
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
            <FieldLabel htmlFor={timeId}>Schedule date and time (optional)</FieldLabel>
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
  )
}

/** Each post of the prepared text, with its length and a copy action. */
export function PreviewPosts(props: { inspector: Inspector; disabled: boolean }) {
  const preview = props.inspector.preview
  if (!preview) return null
  const { setFeedback, run } = props.inspector
  return (
    <>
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
    </>
  )
}

/** The prepared media, shown inline when it is an image or a video. */
export function PreviewMedia(props: { inspector: Inspector; disabled: boolean }) {
  const preview = props.inspector.preview
  if (!preview) return null
  const { mediaUrl } = props.inspector
  return (
    <>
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
          {media.alt && <p className='text-xs text-muted-foreground'>{media.alt}</p>}
        </div>
      ))}
    </>
  )
}

/** Copying, exporting and opening the destination for manual publication. */
export function PreviewExports(props: { inspector: Inspector; disabled: boolean }) {
  const preview = props.inspector.preview
  if (!preview) return null
  const { working, setFeedback, adapter, run, download, bundle } = props.inspector
  return (
    <div className='flex flex-wrap gap-2'>
      <Button
        size='sm'
        variant='outline'
        disabled={working}
        onClick={() =>
          void run({
            work: async () => {
              await navigator.clipboard.writeText(preview.payload.text.join('\n\n'))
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
  )
}

/** The prepared preview and the action that confirms it. */
export function PublicationPreviewCard(props: {
  inspector: Inspector
  disabled: boolean
}) {
  const preview = props.inspector.preview
  if (!preview) return null
  const { working, adapter, native, confirm } = props.inspector
  return (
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
          <p className='text-xs text-muted-foreground'>{preview.payload.description}</p>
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
      <PreviewPosts inspector={props.inspector} disabled={props.disabled} />
      <PreviewMedia inspector={props.inspector} disabled={props.disabled} />
      {preview.warnings.map((warning) => (
        <p key={warning} className='text-xs text-muted-foreground'>
          {warning}
        </p>
      ))}
      {!!preview.errors.length && <StudioError error={preview.errors.join(' ')} />}
      <PreviewExports inspector={props.inspector} disabled={props.disabled} />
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
  )
}

/** The publications already recorded for the entry. */
export function PublicationRecords(props: { entry: StudioEntry }) {
  return (
    <>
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
    </>
  )
}
