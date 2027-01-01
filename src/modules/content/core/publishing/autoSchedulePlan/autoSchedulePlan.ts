import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type {
  PublicationSelection,
  PublishingPlan,
} from '../../../../../schemas/publishing.schema'
import { contentRequest } from '../../content/contentRequest/contentRequest'
import { plannedSends } from '../plannedSends/plannedSends'
import { repositoryRootOf } from '../portfolioSchedule/portfolioSchedule'
import { publishingRequest } from '../publishingRequest/publishingRequest'
import { readPublishesHere } from '../publishingPublisher/publishingPublisher'
import type { publishingCatalog } from '../publishingRequest/utils/publishingCatalog/publishingCatalog'
import type { publishingSelectionRequest } from '../publishingRequest/utils/publishingSelection/publishingSelection'
import {
  publishingPreferencesRoot,
  readPublishingPreferences,
} from '../publishingPreferences/publishingPreferences'

type Catalog = Awaited<ReturnType<typeof publishingCatalog>>
type Preview = Extract<
  Awaited<ReturnType<typeof publishingSelectionRequest>>,
  { preview: unknown }
>['preview']
type Posts = {
  entries: {
    id: string | null
    title: string | null
    media: { name: string; lfsPointer?: boolean }[]
  }[]
}

export type AutoScheduleResult = {
  enabled: boolean
  scheduled: number
  /** Sends left in the plan for the person, with the reason. */
  skipped: { title: string; destination: string; problem: string }[]
}

/**
 * Schedules an agent's publishing plan without a confirmation when the person
 * left automatic scheduling on. It resolves sends exactly like Content
 * Studio's Planned schedule, prepares every preview, and authorizes the ready
 * sends as one batch through the same publishing request. Sends it cannot
 * schedule (no account, a passed time, a preview error) stay in the plan.
 */
export async function autoSchedulePublishingPlan(props: {
  root: string
}): Promise<AutoScheduleResult> {
  const { preferences } = readPublishingPreferences(publishingPreferencesRoot())
  if (!preferences.autoSchedulePlans) return { enabled: false, scheduled: 0, skipped: [] }
  // Post schedules are committed; only the Mac chosen to publish the project schedules them.
  const repositoryRoot = repositoryRootOf(props.root) ?? props.root
  if (!readPublishesHere({ repositoryRoot }).publishes)
    return { enabled: false, scheduled: 0, skipped: [] }
  const { plan, problem } = (await publishingRequest({
    root: props.root,
    request: { operation: 'plan' },
  })) as { plan: PublishingPlan; problem?: string }
  if (problem || !plan.items.length) return { enabled: true, scheduled: 0, skipped: [] }
  const catalog = (await publishingRequest({
    root: props.root,
    request: { operation: 'catalog' },
  })) as Catalog
  const posts = (await contentRequest({
    root: props.root,
    request: { operation: 'list', filters: { category: 'posts', offset: 0, limit: 200 } },
  })) as unknown as Posts
  const { sends } = plannedSends({
    projectId: catalog.currentProjectId,
    items: plan.items,
    catalog,
    posts: posts.entries,
    chosen: {},
    options: () => ({}),
  })
  const ready: {
    selection: PublicationSelection
    fingerprint?: string
    agent?: boolean
  }[] = []
  const skipped: AutoScheduleResult['skipped'] = []
  for (const send of sends) {
    const skip = (problem: string) =>
      skipped.push({ title: send.title, destination: send.destinationLabel, problem })
    if (!send.selection) {
      skip(send.problem ?? 'This send cannot be scheduled.')
      continue
    }
    // Portfolio and computer-use (browser) sends run through the post's Content
    // Agent at send time: there is no API preview.
    if (send.destination === 'portfolio' || send.account?.mode === 'browser') {
      ready.push({
        selection: send.selection,
        ...(send.account?.mode === 'browser' ? { agent: true } : {}),
      })
      continue
    }
    const { preview } = (await publishingRequest({
      root: props.root,
      request: { operation: 'preview', selection: send.selection },
    })) as { preview: Preview }
    if (preview.errors.length) {
      const browserFallback = send.accounts.find(
        (entry) => entry.connected && entry.mode === 'browser',
      )
      if (browserFallback) {
        ready.push({
          selection: {
            projectId: catalog.currentProjectId,
            contentId: send.contentId,
            destination: send.destination,
            accountId: browserFallback.id,
            media: [],
            options: {},
            scheduledAt: send.scheduledAt,
            ...(send.timeZone ? { timeZone: send.timeZone } : {}),
          },
          agent: true,
        })
      } else {
        skip(preview.errors.join(' '))
      }
    } else ready.push({ selection: send.selection, fingerprint: preview.fingerprint })
  }
  if (ready.length)
    await publishingRequest({
      root: props.root,
      request: { operation: 'authorize-batch', selections: ready },
      trusted: true,
    })
  return { enabled: true, scheduled: ready.length, skipped }
}

/** The post files of a checkout: `content/posts/<slug>/index.md`, also inside feature folders. */
function postFiles(repositoryRoot: string): string[] {
  const posts = (root: string) => {
    try {
      return readdirSync(join(root, 'content', 'posts'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(root, 'content', 'posts', entry.name, 'index.md'))
    } catch {
      return []
    }
  }
  const features = (() => {
    try {
      return readdirSync(join(repositoryRoot, 'features'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(repositoryRoot, 'features', entry.name))
    } catch {
      return []
    }
  })()
  return [repositoryRoot, ...features].flatMap(posts)
}

/**
 * Registered projects whose posts plan sends (a front matter `schedule`) and
 * that this Mac publishes, with when those posts last changed. Reads only the
 * post files, so it never starts a server. One project per checkout reports
 * it, preferring the project at the repository root.
 */
export function peekPublishingPlans(props: { directories: string[] }): {
  plans: { directory: string; modifiedAt: number }[]
} {
  const checkouts = new Map<string, string>()
  for (const directory of props.directories) {
    const repositoryRoot = repositoryRootOf(directory)
    if (!repositoryRoot) continue
    const known = checkouts.get(repositoryRoot)
    if (!known || directory === repositoryRoot) checkouts.set(repositoryRoot, directory)
  }
  const plans = [...checkouts].flatMap(([repositoryRoot, directory]) => {
    if (!readPublishesHere({ repositoryRoot }).publishes) return []
    let modifiedAt = 0
    for (const file of postFiles(repositoryRoot)) {
      try {
        if (!/^schedule:/m.test(readFileSync(file, 'utf8').split(/^---$/m)[1] ?? ''))
          continue
        modifiedAt = Math.max(modifiedAt, statSync(file).mtimeMs)
      } catch {
        // A post that disappears mid-scan has nothing to schedule.
      }
    }
    return modifiedAt ? [{ directory, modifiedAt }] : []
  })
  return { plans }
}
