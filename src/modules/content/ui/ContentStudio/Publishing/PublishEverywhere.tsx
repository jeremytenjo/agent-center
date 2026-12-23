import { useId, useState } from 'react'
import type { PublicationSelection } from '../../../../../schemas/publishing.schema'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { Checkbox } from '../../../../../components/ui/checkbox'
import { Field, FieldGroup, FieldLabel } from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'
import { StudioError, StudioText } from '../StudioControls'
import type { ContentReference, StudioEntry } from '../studioApi'
import { scheduledPublicationTime } from './utils/scheduledPublicationTime'
import {
  readRememberedOptions,
  writeRememberedOptions,
} from './utils/rememberedOptions/rememberedOptions'
import {
  confirmPublishing,
  publishingApi,
  type PublicationPreview,
  type PublishingCatalog,
} from './publishingApi'
import { desktopBridge } from '../../../../../utils/host/host/host'

type Account = PublishingCatalog['accounts'][number]
type Prepared = {
  key: string
  previews: {
    account: Account
    selection: PublicationSelection
    preview: PublicationPreview
  }[]
}

/**
 * Prepares the entry for every connected account at once and publishes it to
 * all of them after a single confirmation. Each destination formats the post
 * its own way; one with a problem is shown and left out.
 */
export function PublishEverywhere(props: {
  entry: StudioEntry
  reference: ContentReference
  catalog: PublishingCatalog
  disabled: boolean
  onPublished: () => void
}) {
  const projectId = props.reference.projectId
  const accounts = props.catalog.accounts.filter(
    (account) =>
      account.connected &&
      props.catalog.destinations.some(
        (destination) => destination.id === account.destination && destination.api,
      ),
  )
  const [excluded, setExcluded] = useState<string[]>([])
  const [options, setOptions] = useState<Record<string, PublicationSelection['options']>>(
    () =>
      Object.fromEntries(
        accounts.map((account) => [
          account.id,
          readRememberedOptions({ projectId, accountId: account.id }).options,
        ]),
      ),
  )
  const [media, setMedia] = useState<string[]>([])
  const [at, setAt] = useState('')
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [prepared, setPrepared] = useState<Prepared>()
  const [working, setWorking] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [failure, setFailure] = useState<unknown>()
  const timeId = useId()
  const native = Boolean(desktopBridge()?.confirmPublishing)

  const chosen = accounts.filter((account) => !excluded.includes(account.id))
  const destinationOf = (account: Account) =>
    props.catalog.destinations.find((item) => item.id === account.destination)
  const key = JSON.stringify([
    props.entry.token,
    chosen.map((a) => a.id),
    options,
    media,
    at,
    zone,
  ])
  const current = !props.disabled && prepared?.key === key ? prepared : undefined
  const ready = current?.previews.filter((item) => !item.preview.errors.length) ?? []

  const selectionFor = (account: Account): PublicationSelection => {
    const capabilities = destinationOf(account)?.capabilities ?? []
    return {
      projectId,
      contentId: props.reference.id,
      destination: account.destination,
      accountId: account.id,
      // Destinations without media support still get the post, without attachments.
      media: media.filter((name) =>
        capabilities.includes(/\.(mp4|webm|mov)$/i.test(name) ? 'video' : 'images'),
      ),
      options: options[account.id] ?? {},
      ...(at ? scheduledPublicationTime({ local: at, timeZone: zone }) : {}),
    }
  }

  async function run(runProps: { work: () => Promise<void> }) {
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      await runProps.work()
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  const prepare = () =>
    run({
      work: async () => {
        setPrepared(undefined)
        chosen.forEach((account) =>
          writeRememberedOptions({
            projectId,
            accountId: account.id,
            options: options[account.id] ?? {},
          }),
        )
        const previews = await Promise.all(
          chosen.map(async (account) => {
            const selection = selectionFor(account)
            const { preview } = await publishingApi<{ preview: PublicationPreview }>({
              body: { operation: 'preview', selection },
            })
            return { account, selection, preview }
          }),
        )
        setPrepared({ key, previews })
      },
    })

  const publish = () =>
    run({
      work: async () => {
        const { result } = await confirmPublishing({
          request: {
            operation: 'authorize-all',
            selections: ready.map((item) => ({
              selection: item.selection,
              fingerprint: item.preview.fingerprint,
            })),
          },
        })
        if (result.cancelled) return
        setPrepared(undefined)
        setFeedback(
          `Publication authorized for ${ready.length} destination${ready.length === 1 ? '' : 's'}. Follow their status in Publishing.`,
        )
        props.onPublished()
      },
    })

  if (!accounts.length)
    return (
      <p className='text-xs text-muted-foreground'>
        Connect publishing accounts in Publishing to post everywhere at once.
      </p>
    )

  return (
    <div className='flex flex-col gap-3'>
      <fieldset className='flex flex-col gap-2'>
        <legend className='mb-1 text-sm font-medium'>Destinations</legend>
        {accounts.map((account) => {
          const destination = destinationOf(account)
          const included = !excluded.includes(account.id)
          return (
            <div key={account.id} className='flex flex-col gap-2 rounded-md border p-2'>
              <label className='flex items-center gap-2 text-sm'>
                <Checkbox
                  checked={included}
                  disabled={props.disabled || working}
                  onCheckedChange={(checked) =>
                    setExcluded(
                      checked === true
                        ? excluded.filter((id) => id !== account.id)
                        : [...excluded, account.id],
                    )
                  }
                />
                <span className='font-medium'>{destination?.label}</span>
                <span className='truncate text-muted-foreground'>
                  {account.displayName}
                </span>
              </label>
              {included &&
                destination?.options?.map((option) =>
                  option.type === 'boolean' ? (
                    <label
                      key={option.id}
                      className='flex items-center gap-2 pl-6 text-sm'
                    >
                      <Checkbox
                        checked={options[account.id]?.[option.id] === true}
                        disabled={props.disabled || working}
                        onCheckedChange={(checked) =>
                          setOptions({
                            ...options,
                            [account.id]: {
                              ...options[account.id],
                              [option.id]: checked === true,
                            },
                          })
                        }
                      />
                      {option.label}
                    </label>
                  ) : (
                    <div key={option.id} className='pl-6'>
                      <StudioText
                        label={option.label}
                        value={String(options[account.id]?.[option.id] ?? '')}
                        disabled={props.disabled || working}
                        onChange={(value) =>
                          setOptions({
                            ...options,
                            [account.id]: { ...options[account.id], [option.id]: value },
                          })
                        }
                      />
                    </div>
                  ),
                )}
            </div>
          )
        })}
      </fieldset>
      {!!props.entry.media.length && (
        <fieldset className='flex flex-col gap-1'>
          <legend className='mb-1 text-sm font-medium'>Attachments</legend>
          {props.entry.media.map((asset) => (
            <label key={asset.name} className='flex items-center gap-2 text-sm'>
              <Checkbox
                checked={media.includes(asset.name)}
                disabled={props.disabled || working || asset.lfsPointer}
                onCheckedChange={(checked) =>
                  setMedia(
                    checked === true
                      ? [...media, asset.name]
                      : media.filter((name) => name !== asset.name),
                  )
                }
              />
              {asset.name}
            </label>
          ))}
          <p className='text-xs text-muted-foreground'>
            Destinations that cannot take attachments publish the text only.
          </p>
        </fieldset>
      )}
      <FieldGroup className='gap-2'>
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
            disabled={props.disabled || working}
          />
        )}
      </FieldGroup>
      <Button
        size='sm'
        variant='outline'
        className='self-start'
        disabled={props.disabled || working || !chosen.length}
        onClick={() => void prepare()}
      >
        Prepare all previews
      </Button>
      <StudioError error={failure} />
      {feedback && (
        <p role='status' className='text-sm text-muted-foreground'>
          {feedback}
        </p>
      )}
      {current?.previews.map((item) => (
        <details
          key={item.account.id}
          className='rounded-md border p-2'
          open={!!item.preview.errors.length}
        >
          <summary className='flex cursor-pointer flex-wrap items-center gap-2 text-sm'>
            <span className='font-medium'>{destinationOf(item.account)?.label}</span>
            {item.preview.errors.length ? (
              <Badge variant='destructive'>Skipped</Badge>
            ) : (
              <Badge variant='secondary'>
                {item.preview.payload.text.length > 1
                  ? item.preview.payload.text.length + ' posts'
                  : 'Ready'}
              </Badge>
            )}
          </summary>
          <div className='mt-2 flex flex-col gap-2'>
            {item.preview.payload.text.map((part, index) => (
              <pre
                key={index}
                className='max-h-40 overflow-auto rounded-md bg-muted p-2 text-xs break-words whitespace-pre-wrap'
              >
                {part}
              </pre>
            ))}
            {item.preview.warnings.map((warning) => (
              <p key={warning} className='text-xs text-muted-foreground'>
                {warning}
              </p>
            ))}
            {!!item.preview.errors.length && (
              <StudioError error={item.preview.errors.join(' ')} />
            )}
          </div>
        </details>
      ))}
      {current && (
        <>
          {!native && (
            <p className='text-xs text-muted-foreground'>
              Open Agent Center desktop to confirm publication.
            </p>
          )}
          <Button
            size='sm'
            className='self-start'
            disabled={!native || working || !ready.length}
            onClick={() => void publish()}
          >
            {(at ? 'Schedule on ' : 'Publish to ') +
              ready.length +
              (ready.length === 1 ? ' destination' : ' destinations')}
          </Button>
        </>
      )}
    </div>
  )
}
