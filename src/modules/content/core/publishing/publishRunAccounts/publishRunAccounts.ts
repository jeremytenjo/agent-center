import type { ContentMetadata } from '../../../../../schemas/content.schema'
import type { PublishingAccount } from '../publishingAdapters/publishingAdapters'
import { isDestinationPublished } from '../postSchedule/postSchedule'

/** Accounts an agent publishes to: computer-use socials and a linked website repository. */
const agentRun = (account: PublishingAccount): boolean =>
  account.connected &&
  (account.mode === 'browser' || (account.mode === 'local' && Boolean(account.path)))

/**
 * The accounts one agent-run publish posts a post to, read when the run starts:
 * the due queued sends' accounts plus every other agent-run account linked in
 * the project's settings. A linked account is left out when the post is already
 * published there, or when the post plans that destination for a later time
 * (that send runs then). `dueSends` are the post's planned sends the added
 * accounts cover, so the caller can remove them once the run starts.
 */
export function publishRunAccounts(props: {
  queued: PublishingAccount[]
  linked: PublishingAccount[]
  publications: ContentMetadata['publications']
  schedule: ContentMetadata['schedule']
  now: Date
}): {
  accounts: PublishingAccount[]
  dueSends: { destination: string; scheduledAt: string }[]
} {
  const now = props.now.getTime()
  const queuedIds = new Set(props.queued.map((account) => account.id))
  // Destinations that have a connected API account publish via API first; do not
  // sweep in their computer-use fallback automatically (it only runs if queued).
  const apiDestinations = new Set(
    props.linked
      .filter(
        (account) =>
          account.connected && account.mode !== 'browser' && account.mode !== 'local',
      )
      .map((account) => account.destination),
  )
  const added = props.linked.filter(
    (account) =>
      agentRun(account) &&
      !queuedIds.has(account.id) &&
      !(account.mode === 'browser' && apiDestinations.has(account.destination)) &&
      !isDestinationPublished({
        publications: props.publications,
        destination: account.destination,
        accountId: account.id,
      }) &&
      !props.schedule.some(
        (send) =>
          send.destination === account.destination && Date.parse(send.scheduledAt) > now,
      ),
  )
  const addedDestinations = new Set(added.map((account) => account.destination))
  return {
    accounts: [...props.queued, ...added],
    dueSends: props.schedule
      .filter(
        (send) =>
          addedDestinations.has(send.destination) && Date.parse(send.scheduledAt) <= now,
      )
      .map((send) => ({ destination: send.destination, scheduledAt: send.scheduledAt })),
  }
}
