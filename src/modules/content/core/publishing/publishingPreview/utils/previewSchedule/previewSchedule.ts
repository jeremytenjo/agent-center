import type { PublicationSelection } from '../../../../../../../schemas/publishing.schema'
import type { PublishingAdapter } from '../../../publishingAdapters/publishingAdapters'

/** Checks a scheduled time and its time zone, and the destination's options, sorted by id. */
export function previewSchedule(props: {
  selection: PublicationSelection
  adapter: PublishingAdapter
  api: boolean
  executing?: boolean
  errors: string[]
}) {
  const { api, errors } = props
  let timeZone: string | undefined
  if (props.selection.scheduledAt) {
    if (!api) errors.push('Choose a connected API account to schedule publication.')
    if (!props.executing && Date.parse(props.selection.scheduledAt) <= Date.now())
      errors.push('Select a future publication time.')
    try {
      timeZone = new Intl.DateTimeFormat('en', {
        timeZone: props.selection.timeZone,
      }).resolvedOptions().timeZone
    } catch {
      errors.push('Enter a recognized IANA time zone.')
    }
  }
  const options = Object.fromEntries(
    Object.entries(props.selection.options).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  )
  Object.entries(options).forEach(([key, value]) => {
    const definition = props.adapter.options?.find((option) => option.id === key)
    if (
      !definition ||
      typeof value !== (definition.type === 'text' ? 'string' : 'boolean')
    )
      errors.push('Unsupported publication option: ' + key)
  })
  return { timeZone, options }
}
