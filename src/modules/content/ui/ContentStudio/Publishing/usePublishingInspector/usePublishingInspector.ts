import { useId, useState } from 'react'
import useSWR from 'swr'
import type { PublicationSelection } from '../../../../../../schemas/publishing.schema'
import { type ContentReference, type StudioEntry } from '../../studioApi'
import {
  publishingApi,
  type PublicationPreview,
  type PublishingCatalog,
} from '../publishingApi'
import { desktopBridge } from '../../../../../../utils/host/host/host'
import { publishingInspectorActions } from '../utils/publishingInspectorActions/publishingInspectorActions'

/** State, catalog and the prepared preview for publishing one entry to one destination. */
export function usePublishingInspector(props: {
  entry: StudioEntry
  reference: ContentReference
  disabled: boolean
  onRecorded: () => void
}) {
  const [destination, setDestination] = useState('dev-to')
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
  const actions = publishingInspectorActions({
    reference: props.reference,
    onRecorded: props.onRecorded,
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
  })
  return {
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
    prepared,
    working,
    feedback,
    setFeedback,
    failure,
    timeId,
    catalog,
    error,
    adapter,
    preview,
    native,
    ...actions,
  }
}
