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
import { removeScheduledSends } from '../../core/publishing/postSchedule/postSchedule'
import { PORTFOLIO_DESTINATION } from '../../core/publishing/portfolioSite/portfolioSite'
import { syncEditorialStatus } from '../../core/publishing/syncEditorialStatus/syncEditorialStatus'

/**
 * Starts every due portfolio publish: sends the post's Content Agent the same
 * message as the Publish button, limited to the portfolio. Only the desktop
 * scheduler reaches this, through the host-token scheduled-runs route.
 */
export async function runDuePortfolioPublishes(props: {
  root: string
  project: ActivityProject
  conversationRunner: Pick<RouteServices['conversationRunner'], 'send'>
  now?: Date
}): Promise<{ started: { id: string; conversationId?: string; error?: string }[] }> {
  const repositoryRoot = props.project.repositoryRoot
  const { claimed } = await claimDuePortfolioPublishes({ repositoryRoot, now: props.now })
  const accounts = claimed.length
    ? publishingAccounts({ project: props.project }).list().accounts
    : []
  const started = []
  for (const item of claimed) {
    try {
      const account = accounts.find(
        (entry) => entry.id === item.accountId && entry.connected,
      )
      if (!account) throw new Error('The portfolio website is no longer linked.')
      const { entry } = await loadContent({ project: props.project, id: item.contentId })
      const { conversation } = await postConversation({
        root: props.root,
        project: props.project,
        contentId: entry.metadata.id,
        title: entry.metadata.title,
        create: true,
      })
      if (!conversation)
        throw new Error('Could not start the Content Agent conversation.')
      const { message } = buildPublishMessage({
        title: entry.metadata.title,
        path: entry.path,
        accounts: [account],
        scheduledAt: item.scheduledAt,
      })
      await props.conversationRunner.send({ conversationId: conversation.id, message })
      await recordPortfolioRun({
        repositoryRoot,
        id: item.id,
        conversationId: conversation.id,
      })
      // The Content Agent now owns this send and records its publication, so
      // the post's committed schedule entry is done.
      await removeScheduledSends({
        project: props.project,
        contentId: item.contentId,
        sends: [{ destination: PORTFOLIO_DESTINATION, scheduledAt: item.scheduledAt }],
      }).catch(() => undefined)
      started.push({ id: item.id, conversationId: conversation.id })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await recordPortfolioRun({ repositoryRoot, id: item.id, error: message }).catch(
        () => undefined,
      )
      started.push({ id: item.id, error: message })
      // A started publish stays Scheduled until its agent marks the post
      // published; one that never started goes back to Approved.
      await syncEditorialStatus({
        project: props.project,
        contentId: item.contentId,
      }).catch(() => undefined)
    }
  }
  return { started }
}
