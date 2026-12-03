import type {
  ActivityEventInput,
  DevelopmentSession,
} from '../../../schemas/activity.schema'
import { ingestActivity } from '../activityStorage/activityStorage'
import { resolveActivityProject } from '../projectActivity/projectActivity'

type Batch = {
  events: ActivityEventInput[]
  sessions?: DevelopmentSession[]
}

const queues = new Map<string, Batch[]>()
const retries = new Map<string, ReturnType<typeof setTimeout>>()
const draining = new Map<string, Promise<void>>()

export function reportActivityFailure(): void {
  console.warn(
    '[development activity] Capture failed. Available source records can be reconciled.',
  )
}

export function flushActivityQueue(props: { root: string }): { flushed: Promise<void> } {
  const active = draining.get(props.root)
  if (active) return { flushed: active }
  const flushed = Promise.resolve()
    .then(async () => {
      const batches = queues.get(props.root)?.splice(0)
      if (!batches?.length) return
      try {
        const { project } = await resolveActivityProject({ root: props.root })
        ingestActivity({
          project,
          origin: 'live',
          events: batches.flatMap((batch) => batch.events),
          sessions: batches.flatMap((batch) => batch.sessions ?? []),
        })
      } catch {
        reportActivityFailure()
        const queue = queues.get(props.root) ?? []
        // Bound retry memory during an extended outage. Disk sources can be replayed.
        queues.set(props.root, [...batches, ...queue].slice(-256))
        schedule({ root: props.root, delay: 5000 })
      }
    })
    .finally(() => {
      draining.delete(props.root)
      if (!queues.get(props.root)?.length) queues.delete(props.root)
      else schedule({ root: props.root, delay: 0 })
    })
  draining.set(props.root, flushed)
  return { flushed }
}

function schedule(props: { root: string; delay: number }): void {
  if (retries.has(props.root)) return
  const timer = setTimeout(() => {
    retries.delete(props.root)
    void flushActivityQueue({ root: props.root }).flushed
  }, props.delay)
  if (props.delay > 0) timer.unref()
  retries.set(props.root, timer)
}

export function queueActivity(props: { root: string; projectBatch: () => Batch }): void {
  try {
    const batch = props.projectBatch()
    if (!batch.events.length && !batch.sessions?.length) return
    const queue = queues.get(props.root) ?? []
    queue.push(batch)
    if (queue.length > 256) queue.shift()
    queues.set(props.root, queue)
    schedule({ root: props.root, delay: 0 })
  } catch {
    reportActivityFailure()
  }
}
