import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, rm, rmdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { resolveActivityProject } from '../../core/activity/projectActivity/projectActivity'
import {
  readStoredTypes,
  typesFile,
  writeTypesFile,
} from '../../core/agents/agentTypes/agentTypeStore/agentTypeStore'
import {
  readMergeReviewStore,
  writeReviewStore,
} from '../../core/agents/mergeReview/mergeReviewStore/mergeReviewStore'
import { migrateLegacyFeatureStates } from '../../core/repositories/stateRepository/stateRepository'
import { projectDataDirectory } from '../../core/storage/projectDataDirectory/projectDataDirectory'
import { loadContent } from '../../modules/content/core/content/contentIndex/contentIndex'
import {
  addScheduledSends,
  isDestinationPublished,
} from '../../modules/content/core/publishing/postSchedule/postSchedule'
import {
  cancelPortfolioPublish,
  readPortfolioSchedule,
} from '../../modules/content/core/publishing/portfolioSchedule/portfolioSchedule'
import { PORTFOLIO_DESTINATION } from '../../modules/content/core/publishing/portfolioSite/portfolioSite'
import { convertLegacyScheduledAgents } from '../../modules/scheduledAgents/core/convertLegacyScheduledAgents/convertLegacyScheduledAgents'
import { publishingPlanSchema } from '../../schemas/publishing.schema'

type Step = { name: string; run: () => Promise<unknown> }

const legacyFolder = (root: string): string => join(resolve(root), '.agent-center')

/** Moves personal keyboard shortcuts to the global settings unless it has its own. */
async function moveKeyboardShortcuts(root: string): Promise<void> {
  const source = join(legacyFolder(root), 'keyboard-shortcuts.json')
  const globalRoot = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT?.trim()
  if (!existsSync(source) || !globalRoot || resolve(globalRoot) === resolve(root)) return
  const target = join(globalRoot, '.agent-center', 'keyboard-shortcuts.json')
  if (!existsSync(target)) {
    await mkdir(join(globalRoot, '.agent-center'), { recursive: true, mode: 0o700 })
    await copyFile(source, target)
  }
  await rm(source, { force: true })
}

/**
 * Writes each send this Mac still has queued for the portfolio, and any legacy
 * `publishing-plan.json` item, into its post's committed `schedule`, so other
 * Macs see it. The local queue keeps firing; a matching entry is not queued twice.
 */
async function moveScheduledSends(root: string): Promise<void> {
  const planFile = join(legacyFolder(root), 'publishing-plan.json')
  const planText = await readFile(planFile, 'utf8').catch(() => null)
  const plan = planText ? publishingPlanSchema.safeParse(JSON.parse(planText)) : null
  const { items } = await readPortfolioSchedule({ repositoryRoot: root }).catch(() => ({
    items: [],
  }))
  const now = Date.now()
  const sends = [
    ...items
      .filter((item) => item.status === 'scheduled' && Date.parse(item.scheduledAt) > now)
      .map((item) => ({
        contentId: item.contentId,
        scheduleItemId: item.id,
        accountId: item.accountId,
        send: {
          destination: item.destination ?? PORTFOLIO_DESTINATION,
          scheduledAt: item.scheduledAt,
          ...(item.timeZone ? { timeZone: item.timeZone } : {}),
        },
      })),
    ...(plan?.success ? plan.data.items : []).map((item) => ({
      contentId: item.contentId,
      scheduleItemId: undefined as string | undefined,
      accountId: undefined as string | undefined,
      send: {
        destination: item.destination,
        scheduledAt: item.scheduledAt,
        ...(item.account ? { account: item.account } : {}),
        ...(item.timeZone ? { timeZone: item.timeZone } : {}),
        ...(item.media ? { media: item.media } : {}),
      },
    })),
  ]
  if (sends.length) {
    const { project } = await resolveActivityProject({ root })
    for (const contentId of new Set(sends.map((item) => item.contentId))) {
      const entry = await loadContent({ project, id: contentId })
        .then((result) => result.entry)
        .catch(() => undefined)
      if (!entry) continue
      const group = sends.filter((item) => item.contentId === contentId)
      const pending = []
      for (const item of group) {
        if (
          isDestinationPublished({
            publications: entry.metadata.publications,
            destination: item.send.destination,
            accountId: item.accountId,
          })
        ) {
          if (item.scheduleItemId)
            await cancelPortfolioPublish({
              repositoryRoot: root,
              id: item.scheduleItemId,
            }).catch(() => undefined)
          continue
        }
        pending.push(item.send)
      }
      if (pending.length)
        await addScheduledSends({
          project,
          contentId,
          sends: pending,
        })
    }
  }
  if (plan?.success) await rm(planFile, { force: true })
}

/**
 * Converts settings a project kept in its untracked `.agent-center/` folder
 * into their tracked or personal homes: feature state and merge reviews beside
 * each feature, agent types in `agent-types/`, Scheduled agent pauses in their
 * schedule.json, keyboard shortcuts in the global settings, and planned sends
 * in their posts. Each step is independent and safe to repeat; the folder is
 * removed once nothing is left in it.
 */
export async function convertProjectSettings(props: {
  root: string
}): Promise<{ failed: string[] }> {
  const root = props.root
  // The global settings root keeps its settings in app data already.
  if (projectDataDirectory({ root }) === legacyFolder(root)) return { failed: [] }
  const steps: Step[] = [
    { name: 'feature state', run: () => migrateLegacyFeatureStates({ root }) },
    {
      name: 'merge reviews',
      run: async () => {
        if (!existsSync(join(legacyFolder(root), 'merge-reviews.json'))) return
        await writeReviewStore({ root, store: await readMergeReviewStore({ root }) })
      },
    },
    {
      name: 'agent types',
      run: async () => {
        if (!existsSync(typesFile({ root }))) return
        await writeTypesFile({ root, types: await readStoredTypes({ root }) })
      },
    },
    { name: 'scheduled agents', run: () => convertLegacyScheduledAgents({ root }) },
    { name: 'keyboard shortcuts', run: () => moveKeyboardShortcuts(root) },
    { name: 'scheduled posts', run: () => moveScheduledSends(root) },
  ]
  const failed: string[] = []
  for (const step of steps) {
    try {
      await step.run()
    } catch (error) {
      failed.push(step.name)
      console.warn(`Could not convert this project's ${step.name}`, error)
    }
  }
  const folder = legacyFolder(root)
  if ((await readdir(folder).catch(() => null))?.length === 0)
    await rmdir(folder).catch(() => undefined)
  return { failed }
}
