import { createHash } from 'node:crypto'

/** The stable id of the notification for one dedupe key. */
export function notificationIdForKey(props: { dedupeKey: string }): string {
  return `ntf-${createHash('sha1').update(props.dedupeKey).digest('hex').slice(0, 16)}`
}
