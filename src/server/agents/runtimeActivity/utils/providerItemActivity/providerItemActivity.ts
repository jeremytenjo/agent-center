import type { ProviderEvent } from '../../../../../schemas/providerEvent.schema'
import type { RuntimeEvent } from '../activityBuffer/activityBuffer'

const STATUSES = [
  'running',
  'inProgress',
  'completed',
  'failed',
  'declined',
  'interrupted',
]

/**
 * The activity event for a provider tool or file item. A completed file change
 * is recorded on its own unless the turn counts changes in aggregate.
 */
export function providerItemActivity(props: {
  item: Extract<ProviderEvent, { kind: 'activity' }>
  aggregateFileChanges?: boolean
}): RuntimeEvent | undefined {
  const { item } = props
  const status = STATUSES.find((value) => value === item.status)
  if (
    item.type === 'fileChange' &&
    !props.aggregateFileChanges &&
    status === 'completed' &&
    item.changes?.length
  )
    return {
      key: `file:${item.id}`,
      type: 'file_changes',
      reference: { kind: 'provider_item', id: item.id },
      metadata: { count: item.changes.length },
    }
  if (item.type === 'fileChange') return undefined
  return {
    key: `tool:${item.id}:${status ?? ''}`,
    type: 'tool_activity',
    reference: { kind: 'provider_item', id: item.id },
    metadata: { kind: item.type, status },
  }
}
