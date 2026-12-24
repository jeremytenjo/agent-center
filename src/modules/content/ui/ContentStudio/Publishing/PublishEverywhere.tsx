import { useState } from 'react'
import type { PublicationSelection } from '../../../../../schemas/publishing.schema'
import { Button } from '../../../../../components/ui/button'
import { StudioError } from '../StudioControls'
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
import {
  AttachmentsField,
  DestinationsField,
  PreparedPreview,
  ScheduleFields,
  type PreparedPreviewItem,
} from './PublishEverywhereParts/PublishEverywhereParts'

type Account = PublishingCatalog['accounts'][number]
type Prepared = { key: string; previews: PreparedPreviewItem[] }

/** The publication request for one account, with only the media it can take. */
function publicationSelection(props: {
  projectId: string
  contentId: string
  account: Account
  capabilities: string[]
  media: string[]
  options: PublicationSelection['options']
  at: string
  zone: string
}): PublicationSelection {
  const { account, capabilities, at, zone } = props
  return {
    projectId: props.projectId,
    contentId: props.contentId,
    destination: account.destination,
    accountId: account.id,
    // Destinations without media support still get the post, without attachments.
    media: props.media.filter((name) =>
      capabilities.includes(/\.(mp4|webm|mov)$/i.test(name) ? 'video' : 'images'),
    ),
    options: props.options,
    ...(at ? scheduledPublicationTime({ local: at, timeZone: zone }) : {}),
  }
}

function usePublishRun() {
  const [working, setWorking] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [failure, setFailure] = useState<unknown>()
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
  return { working, feedback, setFeedback, failure, run }
}

type AccountOptions = Record<string, PublicationSelection['options']>

/** Which accounts, options, attachments and time the post goes out with. */
function usePublishChoices(props: { accounts: Account[]; projectId: string }) {
  const [excluded, setExcluded] = useState<string[]>([])
  const [options, setOptions] = useState<AccountOptions>(() =>
    Object.fromEntries(
      props.accounts.map((account) => [
        account.id,
        readRememberedOptions({ projectId: props.projectId, accountId: account.id })
          .options,
      ]),
    ),
  )
  const [media, setMedia] = useState<string[]>([])
  const [at, setAt] = useState('')
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone)
  return {
    excluded,
    setExcluded,
    options,
    setOptions,
    media,
    setMedia,
    at,
    setAt,
    zone,
    setZone,
  }
}

/** Remembers each account's options and previews the post for every chosen account. */
async function previewAll(props: {
  projectId: string
  chosen: Account[]
  options: AccountOptions
  selectionFor: (account: Account) => PublicationSelection
}): Promise<PreparedPreviewItem[]> {
  const { projectId, options, selectionFor } = props
  props.chosen.forEach((account) =>
    writeRememberedOptions({
      projectId,
      accountId: account.id,
      options: options[account.id] ?? {},
    }),
  )
  return Promise.all(
    props.chosen.map(async (account) => {
      const selection = selectionFor(account)
      const { preview } = await publishingApi<{ preview: PublicationPreview }>({
        body: { operation: 'preview', selection },
      })
      return { account, selection, preview }
    }),
  )
}

/** Asks for one confirmation that publishes every ready preview. */
function authorizeAll(props: { ready: PreparedPreviewItem[] }) {
  return confirmPublishing({
    request: {
      operation: 'authorize-all',
      selections: props.ready.map((item) => ({
        selection: item.selection,
        fingerprint: item.preview.fingerprint,
      })),
    },
  })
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
  const choices = usePublishChoices({ accounts, projectId })
  const {
    excluded,
    setExcluded,
    options,
    setOptions,
    media,
    setMedia,
    at,
    setAt,
    zone,
    setZone,
  } = choices
  const [prepared, setPrepared] = useState<Prepared>()
  const { working, feedback, setFeedback, failure, run } = usePublishRun()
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

  const selectionFor = (account: Account): PublicationSelection =>
    publicationSelection({
      projectId,
      contentId: props.reference.id,
      account,
      capabilities: destinationOf(account)?.capabilities ?? [],
      media,
      options: options[account.id] ?? {},
      at,
      zone,
    })

  const prepare = () =>
    run({
      work: async () => {
        setPrepared(undefined)
        const previews = await previewAll({ projectId, chosen, options, selectionFor })
        setPrepared({ key, previews })
      },
    })

  const publish = () =>
    run({
      work: async () => {
        const { result } = await authorizeAll({ ready })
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
      <DestinationsField
        accounts={accounts}
        destinationOf={destinationOf}
        excluded={excluded}
        setExcluded={setExcluded}
        options={options}
        setOptions={setOptions}
        disabled={props.disabled || working}
      />
      {!!props.entry.media.length && (
        <AttachmentsField
          entry={props.entry}
          media={media}
          setMedia={setMedia}
          disabled={props.disabled || working}
        />
      )}
      <ScheduleFields
        at={at}
        setAt={setAt}
        zone={zone}
        setZone={setZone}
        disabled={props.disabled || working}
      />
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
        <PreparedPreview
          key={item.account.id}
          item={item}
          label={destinationOf(item.account)?.label}
        />
      ))}
      {current && (
        <PublishConfirm
          native={native}
          working={working}
          readyCount={ready.length}
          scheduled={Boolean(at)}
          onPublish={() => void publish()}
        />
      )}
    </div>
  )
}

function PublishConfirm(props: {
  native: boolean
  working: boolean
  readyCount: number
  scheduled: boolean
  onPublish: () => void
}) {
  const { native, readyCount } = props
  return (
    <>
      {!native && (
        <p className='text-xs text-muted-foreground'>
          Open Agent Center desktop to confirm publication.
        </p>
      )}
      <Button
        size='sm'
        className='self-start'
        disabled={!native || props.working || !readyCount}
        onClick={props.onPublish}
      >
        {(props.scheduled ? 'Schedule on ' : 'Publish to ') +
          readyCount +
          (readyCount === 1 ? ' destination' : ' destinations')}
      </Button>
    </>
  )
}
