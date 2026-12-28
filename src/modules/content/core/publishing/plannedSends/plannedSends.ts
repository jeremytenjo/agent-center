import type {
  PublicationSelection,
  PublishingPlan,
} from '../../../../../schemas/publishing.schema'
import { matchesAccountKey } from '../accountKey/accountKey'

type Post = {
  id: string | null
  title: string | null
  media: { name: string; lfsPointer?: boolean }[]
}
type Account = {
  id: string
  destination: string
  connected: boolean
  displayName: string
  username?: string
}
type Catalog<A extends Account> = {
  destinations: {
    id: string
    label: string
    api: boolean
    capabilities?: readonly string[]
  }[]
  accounts: A[]
}

export type PlannedSend<A extends Account = Account> = {
  key: string
  title: string
  destinationLabel: string
  destination: string
  scheduledAt: string
  timeZone?: string
  /** Connected accounts this send could use, for the account picker. */
  accounts: A[]
  account?: A
  selection?: PublicationSelection
  problem?: string
}

const isVideo = (name: string) => /\.(mp4|webm|mov)$/i.test(name)

/**
 * Turns an agent's planned sends into publication selections: picks the
 * connected account (the plan's, the person's choice, or the only one) and
 * the post's attachments the destination accepts. A send it cannot resolve
 * carries the problem instead of a selection. Content Studio's Planned
 * schedule and the automatic scheduler both resolve plans through it.
 */
export function plannedSends<A extends Account>(props: {
  projectId: string
  items: PublishingPlan['items']
  catalog: Catalog<A>
  posts: Post[]
  /** Accounts the person picked, by destination. */
  chosen: Record<string, string>
  options: (props: { accountId: string }) => PublicationSelection['options']
}): { sends: PlannedSend<A>[] } {
  const sends = props.items.map((item, index): PlannedSend<A> => {
    // The linked portfolio is not a publishing API; its agent writes the post.
    const portfolio = item.destination === 'portfolio'
    const destination = portfolio
      ? { id: 'portfolio', label: 'Portfolio', api: true, capabilities: [] }
      : props.catalog.destinations.find((entry) => entry.id === item.destination)
    const post = props.posts.find((entry) => entry.id === item.contentId)
    const accounts = props.catalog.accounts.filter(
      (account) => account.connected && account.destination === item.destination,
    )
    // A committed account name means exactly that account; it never falls back to another.
    const named = item.account
      ? accounts.find((account) => matchesAccountKey({ key: item.account!, account }))?.id
      : undefined
    const accountId =
      item.accountId ??
      (item.account
        ? named
        : (props.chosen[item.destination] ??
          (accounts.length === 1 ? accounts[0]!.id : undefined)))
    const account = accounts.find((entry) => entry.id === accountId)
    const base = {
      key: index + '\n' + item.contentId + '\n' + item.destination,
      title: post?.title ?? item.contentId,
      destination: item.destination,
      destinationLabel: destination?.label ?? item.destination,
      scheduledAt: item.scheduledAt,
      timeZone: item.timeZone,
      accounts,
      account,
    }
    if (!post) return { ...base, problem: 'This post no longer exists.' }
    if (!destination?.api)
      return { ...base, problem: 'This destination cannot be scheduled.' }
    if (!accounts.length)
      return {
        ...base,
        problem: portfolio
          ? 'Link your portfolio website in Content Studio settings first.'
          : 'Connect an account for this destination first.',
      }
    if (!account) return { ...base, problem: 'Choose an account.' }
    if (Date.parse(item.scheduledAt) <= Date.now())
      return { ...base, problem: 'This time has already passed.' }
    if (portfolio)
      return {
        ...base,
        selection: {
          projectId: props.projectId,
          contentId: item.contentId,
          destination: item.destination,
          accountId: account.id,
          media: [],
          options: {},
          scheduledAt: item.scheduledAt,
          ...(item.timeZone ? { timeZone: item.timeZone } : {}),
        },
      }
    const capabilities: readonly string[] = destination.capabilities ?? []
    const media =
      item.media ??
      post.media
        .filter((asset) => !asset.lfsPointer)
        .map((asset) => asset.name)
        .filter((name) => capabilities.includes(isVideo(name) ? 'video' : 'images'))
    return {
      ...base,
      selection: {
        projectId: props.projectId,
        contentId: item.contentId,
        destination: item.destination,
        accountId: account.id,
        media,
        options: item.options ?? props.options({ accountId: account.id }),
        scheduledAt: item.scheduledAt,
        ...(item.timeZone ? { timeZone: item.timeZone } : {}),
      },
    }
  })
  return {
    sends: [...sends].sort(
      (a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt),
    ),
  }
}
