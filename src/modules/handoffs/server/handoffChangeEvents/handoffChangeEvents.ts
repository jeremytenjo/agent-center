import type { ApiBroadcastEvent } from '../../../../server/api/routeContext/routeContext'
import {
  publishHandoffChanges,
  readHandoffChangeSignal,
  type HandoffChangeSignal,
} from '../../core/handoffChanges/handoffChanges'

/** The newest sequence each project root has broadcast, so one change is announced once. */
const announced = new Map<string, number>()

function announce(props: {
  root: string
  change: HandoffChangeSignal | null
  broadcast: (event: ApiBroadcastEvent) => void
}): void {
  const { change } = props
  if (!change || change.sequence <= (announced.get(props.root) ?? 0)) return
  announced.set(props.root, change.sequence)
  props.broadcast({
    type: 'handoffs-changed',
    sequence: change.sequence,
    initiativeIds: change.initiativeIds,
    handoffIds: change.handoffIds,
    at: change.at,
  })
}

/**
 * After an HTTP mutation: advance the change signal past the events it just
 * committed and announce them. The supervisor's next cycle then finds nothing
 * new, so the watcher does not announce the same change again.
 */
export async function announceHandoffChanges(props: {
  root: string
  broadcast: (event: ApiBroadcastEvent) => void
}): Promise<void> {
  const { change } = await publishHandoffChanges({ root: props.root }).catch(() => ({
    change: null,
  }))
  announce({ root: props.root, change, broadcast: props.broadcast })
}

/** When the project file watcher sees the supervisor rewrite the change signal. */
export async function announceHandoffChangeSignal(props: {
  root: string
  broadcast: (event: ApiBroadcastEvent) => void
}): Promise<void> {
  const { signal } = await readHandoffChangeSignal({ root: props.root })
  announce({ root: props.root, change: signal, broadcast: props.broadcast })
}
