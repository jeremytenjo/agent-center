import { statSync } from 'node:fs'
import { join } from 'node:path'
import type {
  PublicationSelection,
  PublishingPlan,
} from '../../../../../schemas/publishing.schema'
import { contentRequest } from '../../content/contentRequest/contentRequest'
import { plannedSends } from '../plannedSends/plannedSends'
import { repositoryRootOf } from '../portfolioSchedule/portfolioSchedule'
import { publishingRequest } from '../publishingRequest/publishingRequest'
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
  const ready: { selection: PublicationSelection; fingerprint?: string }[] = []
  const skipped: AutoScheduleResult['skipped'] = []
  for (const send of sends) {
    const skip = (problem: string) =>
      skipped.push({ title: send.title, destination: send.destinationLabel, problem })
    if (!send.selection) {
      skip(send.problem ?? 'This send cannot be scheduled.')
      continue
    }
    // The portfolio's agent writes the post at send time: there is no preview.
    if (send.destination === 'portfolio') {
      ready.push({ selection: send.selection })
      continue
    }
    const { preview } = (await publishingRequest({
      root: props.root,
      request: { operation: 'preview', selection: send.selection },
    })) as { preview: Preview }
    if (preview.errors.length) skip(preview.errors.join(' '))
    else ready.push({ selection: send.selection, fingerprint: preview.fingerprint })
  }
  if (ready.length)
    await publishingRequest({
      root: props.root,
      request: { operation: 'authorize-batch', selections: ready },
      trusted: true,
    })
  return { enabled: true, scheduled: ready.length, skipped }
}

/**
 * Registered projects with a pending publishing plan, and when each plan last
 * changed. Reads only file metadata, so it never starts a server. One project
 * per checkout reports it, preferring the project at the repository root.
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
    try {
      const stats = statSync(
        join(repositoryRoot, '.agent-center', 'publishing-plan.json'),
      )
      return stats.size > 0 ? [{ directory, modifiedAt: stats.mtimeMs }] : []
    } catch {
      return []
    }
  })
  return { plans }
}
