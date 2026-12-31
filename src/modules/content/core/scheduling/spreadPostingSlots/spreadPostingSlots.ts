/** How far apart two projects' posts to one destination should be. */
export const SPREAD_GAP_MS = 15 * 60_000

/** How far a slot may move to keep clear of other projects' posts. */
const MAX_SHIFTS = 8

/**
 * Moves each posting slot later in 15-minute steps while another project
 * posts to one of the same destinations within 15 minutes of it, so several
 * projects sharing an account don't all post at 9:00. A slot that cannot be
 * cleared within two hours keeps its time; the publishing lock still runs
 * those sends one after another.
 */
export function spreadPostingSlots(props: {
  slots: string[]
  /** Destinations this project publishes to. */
  destinations: ReadonlySet<string>
  /** Sends other projects have planned. */
  others: { destination: string; scheduledAt: string }[]
  /** Times this project already posts at. */
  taken: (at: string) => boolean
}): { slots: string[] } {
  const busy = props.others
    .filter((send) => props.destinations.has(send.destination))
    .map((send) => Date.parse(send.scheduledAt))
  const chosen: number[] = []
  const clash = (at: number) =>
    busy.some((other) => Math.abs(other - at) < SPREAD_GAP_MS) ||
    chosen.includes(at) ||
    props.taken(new Date(at).toISOString())
  const slots = props.slots.map((slot) => {
    const original = Date.parse(slot)
    let at = original
    for (let shift = 0; shift < MAX_SHIFTS && clash(at); shift += 1) at += SPREAD_GAP_MS
    const result = clash(at) ? original : at
    chosen.push(result)
    return new Date(result).toISOString()
  })
  return { slots }
}
