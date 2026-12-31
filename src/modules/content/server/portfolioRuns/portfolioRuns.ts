import type { ActivityProject } from '../../../../core/activity/projectActivity/projectActivity'
import type { RouteServices } from '../../../../server/api/routeContext/routeContext'
import { loadContent } from '../../core/content/contentIndex/contentIndex'
import { postConversation } from '../../core/content/postConversation/postConversation'
import { publishingAccounts } from '../../core/publishing/publishingAccounts/publishingAccounts'
import {
  claimDuePortfolioPublishes,
  recordPortfolioRun,
} from '../../core/publishing/portfolioSchedule/portfolioSchedule'
import { buildPublishMessage } from '../../core/publishing/publishMessage/publishMessage'
import {
  isDestinationPublished,
  removeScheduledSends,
} from '../../core/publishing/postSchedule/postSchedule'
import {
  POST_VIDEO_REQUIRED,
  hasPostVideo,
} from '../../core/publishing/postVideo/postVideo'
import { PORTFOLIO_DESTINATION } from '../../core/publishing/portfolioSite/portfolioSite'
import {
  publishLockHolder,
  takePublishLock,
} from '../../core/publishing/publishLock/publishLock'
import { syncEditorialStatus } from '../../core/publishing/syncEditorialStatus/syncEditorialStatus'

/** Fails a post's due sends when it has no video, so the agent never posts text only; they stay planned. */
async function refuseWithoutVideo(props: {
  project: ActivityProject
  contentId: string
  ids: string[]
}): Promise<{ failed: { id: string; error: string }[] }> {
  const { repositoryRoot } = props.project
  for (const id of props.ids)
    await recordPortfolioRun({ repositoryRoot, id, error: POST_VIDEO_REQUIRED }).catch(
      () => undefined,
    )
  await syncEditorialStatus({
    project: props.project,
    contentId: props.contentId,
  }).catch(() => undefined)
  return { failed: props.ids.map((id) => ({ id, error: POST_VIDEO_REQUIRED })) }
}

/**
 * Starts the earliest due agent-run publish (portfolio and computer-use social
 * accounts): the post's due destinations go to its Content Agent in one
 * message, and it takes the Mac-wide publishing lock. While another publish
 * holds the lock, due publishes wait for a later tick. Only the
 * desktop scheduler reaches this, through the host-token scheduled-runs route.
 */
export async function runDuePortfolioPublishes(props: {
  root: string
  project: ActivityProject
  conversationRunner: Pick<RouteServices['conversationRunner'], 'send'>
  now?: Date
}): Promise<{ started: { id: string; conversationId?: string; error?: string }[] }> {
  const repositoryRoot = props.project.repositoryRoot
  // Browser and desktop publishes run one at a time across every project.
  const { holder } = await publishLockHolder({ now: props.now })
  const { claimed } = await claimDuePortfolioPublishes({
    repositoryRoot,
    now: props.now,
    hold: Boolean(holder),
  })
  const accounts = claimed.length
    ? publishingAccounts({ project: props.project }).list().accounts
    : []
  const started: { id: string; conversationId?: string; error?: string }[] = []
  const byPost = new Map<string, typeof claimed>()
  for (const item of claimed)
    byPost.set(item.contentId, [...(byPost.get(item.contentId) ?? []), item])

  for (const [contentId, group] of byPost) {
    const ready: {
      item: (typeof claimed)[number]
      account: (typeof accounts)[number]
    }[] = []
    for (const item of group) {
      const account = accounts.find(
        (entry) => entry.id === item.accountId && entry.connected,
      )
      if (!account) {
        const message =
          (item.destination ?? PORTFOLIO_DESTINATION) === PORTFOLIO_DESTINATION
            ? 'The portfolio website is no longer linked.'
            : 'The scheduled publishing account is no longer connected.'
        await recordPortfolioRun({ repositoryRoot, id: item.id, error: message }).catch(
          () => undefined,
        )
        started.push({ id: item.id, error: message })
      } else {
        ready.push({ item, account })
      }
    }
    if (!ready.length) {
      await syncEditorialStatus({ project: props.project, contentId }).catch(
        () => undefined,
      )
      continue
    }
    try {
      const { entry } = await loadContent({ project: props.project, id: contentId })
      const alreadyPublished = ready.filter(({ item, account }) =>
        isDestinationPublished({
          publications: entry.metadata.publications,
          destination: item.destination ?? account.destination,
          accountId: account.id,
        }),
      )
      for (const { item, account } of alreadyPublished) {
        await recordPortfolioRun({
          repositoryRoot,
          id: item.id,
          status: 'cancelled',
          error: 'Already published to this destination.',
        }).catch(() => undefined)
        await removeScheduledSends({
          project: props.project,
          contentId: item.contentId,
          sends: [
            {
              destination: item.destination ?? account.destination,
              scheduledAt: item.scheduledAt,
            },
          ],
        }).catch(() => undefined)
      }
      const pending = ready.filter((entry) => !alreadyPublished.includes(entry))
      if (!pending.length) {
        await syncEditorialStatus({ project: props.project, contentId }).catch(
          () => undefined,
        )
        continue
      }
      if (!hasPostVideo({ media: entry.metadata.media.map((item) => item.path) })) {
        const ids = pending.map(({ item }) => item.id)
        const { failed } = await refuseWithoutVideo({ ...props, contentId, ids })
        started.push(...failed)
        continue
      }
      const { conversation } = await postConversation({
        root: props.root,
        project: props.project,
        contentId: entry.metadata.id,
        title: entry.metadata.title,
        create: true,
        scheduled: true,
      })
      if (!conversation)
        throw new Error('Could not start the Content Agent conversation.')
      const { message } = buildPublishMessage({
        title: entry.metadata.title,
        path: entry.path,
        accounts: pending.map((entry) => entry.account),
        scheduledAt: pending[0]!.item.scheduledAt,
      })
      await props.conversationRunner.send({ conversationId: conversation.id, message })
      await takePublishLock({
        root: props.root,
        conversationId: conversation.id,
        contentId,
        startedAt: (props.now ?? new Date()).toISOString(),
      })
      for (const { item, account } of pending) {
        await recordPortfolioRun({
          repositoryRoot,
          id: item.id,
          conversationId: conversation.id,
        })
        await removeScheduledSends({
          project: props.project,
          contentId: item.contentId,
          sends: [
            {
              destination: item.destination ?? account.destination,
              scheduledAt: item.scheduledAt,
            },
          ],
        }).catch(() => undefined)
        started.push({ id: item.id, conversationId: conversation.id })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      for (const { item } of ready) {
        await recordPortfolioRun({ repositoryRoot, id: item.id, error: message }).catch(
          () => undefined,
        )
        started.push({ id: item.id, error: message })
      }
      await syncEditorialStatus({
        project: props.project,
        contentId,
      }).catch(() => undefined)
    }
  }
  return { started }
}
