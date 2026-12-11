/** One change event from `/api/events`. */
export type ApiEvent = {
  type: string
  /** The last changed path; kept for older readers. */
  path?: string
  /** Every path that changed in the batch the server merged. */
  paths?: string[]
  /** project-files-changed: a file or folder was created, removed, or renamed. */
  structural?: boolean
  line?: number
  column?: number
  /** handoffs-changed: the newest handoff event sequence and the records it touched. */
  sequence?: number
  initiativeIds?: string[]
  handoffIds?: string[]
  at?: string
}

/** Which events a resource refetches on. */
export type ApiEventFilter = {
  types: string[]
  /** Only `features-changed` events that touch this feature (or the project config). */
  featureId?: string
}

function eventPaths(props: { event: ApiEvent }): string[] {
  if (props.event.paths?.length) return props.event.paths
  return props.event.path ? [props.event.path] : []
}

function touchesFeature(props: { path: string; featureId: string }): boolean {
  const segments = props.path.split(/[\\/]/)
  const name = segments.at(-1) ?? ''
  // The project config changes how every feature loads.
  return segments.includes(props.featureId) || name.startsWith('agent-center.config.')
}

/**
 * Whether a change event concerns a resource. A feature page only cares about
 * changes under its own feature directory, so one agent writing its state does
 * not make every open page refetch everything.
 */
export function matchesApiEvent(props: { event: ApiEvent; filter: ApiEventFilter }): {
  matches: boolean
} {
  if (!props.filter.types.includes(props.event.type)) return { matches: false }
  const featureId = props.filter.featureId
  if (!featureId || props.event.type !== 'features-changed') return { matches: true }
  const paths = eventPaths({ event: props.event })
  // A change without a path could be anything; refetch to be safe.
  if (paths.length === 0) return { matches: true }
  return { matches: paths.some((path) => touchesFeature({ path, featureId })) }
}
