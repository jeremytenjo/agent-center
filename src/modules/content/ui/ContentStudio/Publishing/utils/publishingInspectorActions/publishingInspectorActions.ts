import { strToU8, zip } from 'fflate'
import type {
  PublicationSelection,
  PublishingRequest,
} from '../../../../../../../schemas/publishing.schema'
import { studioMediaUrl, type ContentReference } from '../../../studioApi'
import { scheduledPublicationTime } from '../../utils/scheduledPublicationTime'
import {
  confirmPublishing,
  publishingApi,
  type PublicationPreview,
} from '../../publishingApi'
type Prepared = {
  preview: PublicationPreview
  key: string
  selection: PublicationSelection
}

/** Downloads a blob under a file name. */
export function downloadBlob(props: { data: Blob; name: string }) {
  const url = URL.createObjectURL(props.data)
  const link = document.createElement('a')
  link.href = url
  link.download = props.name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Zips the publication text, its metadata and its media, checking each file's fingerprint. */
async function downloadPublicationBundle(props: {
  preview: PublicationPreview
  mediaUrl: (name: string) => string
}) {
  const { preview } = props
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
    const response = await fetch(props.mediaUrl(media.name))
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
  downloadBlob({
    data: new Blob([Uint8Array.from(archive)], { type: 'application/zip' }),
    name: 'publication.zip',
  })
}

/** Preparing, exporting and confirming a publication preview. */
export function publishingInspectorActions(props: {
  reference: ContentReference
  onRecorded: () => void
  selection: PublicationSelection
  key: string
  at: string
  zone: string
  preview: PublicationPreview | undefined
  prepared: Prepared | undefined
  setPrepared: (prepared: Prepared | undefined) => void
  setWorking: (working: boolean) => void
  setFeedback: (feedback: string) => void
  setFailure: (failure: unknown) => void
}) {
  const {
    selection,
    key,
    at,
    zone,
    preview,
    prepared,
    setPrepared,
    setWorking,
    setFeedback,
    setFailure,
  } = props
  const onRecorded = props.onRecorded
  const reference = props.reference
  async function run(task: { work: () => Promise<void> }) {
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      await task.work()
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

  const download = downloadBlob
  function mediaUrl(name: string) {
    return studioMediaUrl({ ...reference, name, token: preview?.entryToken })
  }
  function bundle() {
    if (!preview) return
    void run({
      work: async () => {
        await downloadPublicationBundle({ preview, mediaUrl })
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
        onRecorded()
      },
    })
  }
  return { run, prepare, download, mediaUrl, bundle, confirm }
}
