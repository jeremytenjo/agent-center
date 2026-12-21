import type { RuntimeTurnEvent } from '../runtimeTurnHandlers/runtimeTurnHandlers'

/**
 * The error a turn's `final` event ends with, if any. A turn that ends with no
 * text says so, so the thread shows it instead of the run reading as idle or
 * interrupted; a stopped turn is not an error.
 */
export function finalTurnError(props: {
  event: Pick<RuntimeTurnEvent, 'text' | 'reason'>
  runtimeLabel: string
}): string | undefined {
  const { event, runtimeLabel } = props
  if (event.reason?.kind === 'error')
    return event.reason.error?.message ?? `${runtimeLabel} failed.`
  if (event.reason?.kind && !['completed', 'interrupted'].includes(event.reason.kind))
    return `${runtimeLabel} finished with ${event.reason.kind}.`
  if (event.text?.trim() || event.reason?.kind === 'interrupted') return undefined
  return `${runtimeLabel} finished without a response. The request may have partially completed; check its work before retrying.`
}
