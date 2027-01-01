import { randomUUID } from 'node:crypto'
import type { ActivityProject } from '../../../../../../core/activity/projectActivity/projectActivity'
import { loadContent } from '../../../../core/content/contentIndex/contentIndex'
import {
  claimDueDirectPortfolioPublishes,
  recordPortfolioRun,
} from '../../../../core/publishing/portfolioSchedule/portfolioSchedule'
import {
  PORTFOLIO_DESTINATION,
  readPortfolioSite,
} from '../../../../core/publishing/portfolioSite/portfolioSite'
import {
  isDestinationPublished,
  removeScheduledSends,
} from '../../../../core/publishing/postSchedule/postSchedule'
import {
  POST_VIDEO_REQUIRED,
  hasPostVideo,
} from '../../../../core/publishing/postVideo/postVideo'
import {
  publishLockHolder,
  releasePublishLock,
  takePublishLock,
} from '../../../../core/publishing/publishLock/publishLock'
import {
  publishPortfolioBatch,
  type PortfolioBatchPost,
} from '../../../../core/publishing/publishPortfolioBatch/publishPortfolioBatch'
import type { PublishingAccount } from '../../../../core/publishing/publishingAdapters/publishingAdapters'
import { syncEditorialStatus } from '../../../../core/publishing/syncEditorialStatus/syncEditorialStatus'

type RunEntry = { id: string; conversationId?: string; error?: string }

/**
 * Runs all due portfolio publishes for a repo in one deterministic batch
 * (one validation run, one commit, one push) under a portfolio-scoped lock
 * so it never blocks browser or API sends. Returns `handled: false` if the
 * linked portfolio repo does not declare direct publishing metadata.
 */
export async function runDirectPortfolioBatch(props: {
  root: string
  project: ActivityProject
  accounts: PublishingAccount[]
  now?: Date
}): Promise<{ handled: boolean; started: RunEntry[] }> {
  const portfolioAccount = props.accounts.find(
    (item) =>
      item.connected &&
      item.destination === PORTFOLIO_DESTINATION &&
      item.mode === 'local' &&
      Boolean(item.path),
  )
  if (!portfolioAccount?.path) return { handled: false, started: [] }
  const read = await readPortfolioSite({ path: portfolioAccount.path }).catch(
    () => undefined,
  )
  if (!read?.site.directPublish) return { handled: false, started: [] }

  const site = read.site
  const now = props.now ?? new Date()
  const scope = `portfolio:${site.path}`
  const { holder } = await publishLockHolder({ now, scope })
  const { repositoryRoot } = props.project
  const { claimed } = await claimDueDirectPortfolioPublishes({
    repositoryRoot,
    now,
    hold: Boolean(holder),
  })
  if (!claimed.length) return { handled: true, started: [] }

  const lockId = `direct:${randomUUID()}`
  await takePublishLock({
    scope,
    root: props.root,
    conversationId: lockId,
    contentId: claimed[0]!.contentId,
    startedAt: now.toISOString(),
  })

  const started: RunEntry[] = []
  const batch: PortfolioBatchPost[] = []
  try {
    for (const item of claimed) {
      const { entry } = await loadContent({
        project: props.project,
        id: item.contentId,
      })
      if (
        isDestinationPublished({
          publications: entry.metadata.publications,
          destination: PORTFOLIO_DESTINATION,
          accountId: portfolioAccount.id,
        })
      ) {
        await recordPortfolioRun({
          repositoryRoot,
          id: item.id,
          status: 'cancelled',
          error: 'Already published to this destination.',
        }).catch(() => undefined)
        await removeScheduledSends({
          project: props.project,
          contentId: item.contentId,
          sends: [{ destination: PORTFOLIO_DESTINATION, scheduledAt: item.scheduledAt }],
        }).catch(() => undefined)
        continue
      }
      if (!hasPostVideo({ media: entry.metadata.media.map((media) => media.path) })) {
        await recordPortfolioRun({
          repositoryRoot,
          id: item.id,
          error: POST_VIDEO_REQUIRED,
        }).catch(() => undefined)
        await syncEditorialStatus({
          project: props.project,
          contentId: item.contentId,
        }).catch(() => undefined)
        started.push({ id: item.id, error: POST_VIDEO_REQUIRED })
        continue
      }
      batch.push({
        itemId: item.id,
        contentId: item.contentId,
        scheduledAt: item.scheduledAt,
        accountId: portfolioAccount.id,
      })
    }

    if (batch.length) {
      const { published } = await publishPortfolioBatch({
        project: props.project,
        site,
        posts: batch,
        now,
      })
      published.forEach((item) => started.push({ id: item.itemId }))
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    for (const post of batch) {
      await recordPortfolioRun({
        repositoryRoot,
        id: post.itemId,
        error: message,
      }).catch(() => undefined)
      await syncEditorialStatus({
        project: props.project,
        contentId: post.contentId,
      }).catch(() => undefined)
      started.push({ id: post.itemId, error: message })
    }
  } finally {
    await releasePublishLock({ scope, conversationId: lockId })
  }
  return { handled: true, started }
}
