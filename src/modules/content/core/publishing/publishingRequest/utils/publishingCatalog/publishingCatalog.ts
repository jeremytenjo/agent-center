import { manageExternalSchedule } from '../../../../../../../core/activity/externalActivity/manageExternalSchedule/manageExternalSchedule'
import { loadContent } from '../../../../content/contentIndex/contentIndex'
import { contentError } from '../../../../content/contentRepository/utils/contentFiles'
import { publishingAccounts } from '../../../publishingAccounts/publishingAccounts'
import { PORTFOLIO_DESTINATION } from '../../../portfolioSite/portfolioSite'
import { defaultPublishingRegistry } from '../../../defaultPublishingRegistry/defaultPublishingRegistry'
import { publishingQueue } from '../../../publishingQueue/publishingQueue'
import {
  cancelPortfolioPublish,
  readPortfolioSchedule,
} from '../../../portfolioSchedule/portfolioSchedule'
import {
  publishingPreferencesRoot,
  readPublishingPreferences,
} from '../../../publishingPreferences/publishingPreferences'
import { syncEditorialStatus } from '../../../syncEditorialStatus/syncEditorialStatus'
import type { PublishingScope, RequestFor } from '../publishingScope/publishingScope'

let schedulerStatus:
  | {
      checkedAt: number
      status: Promise<{ supported: boolean; installed: boolean; diagnostic?: string }>
    }
  | undefined

function publishingSchedulerStatus() {
  if (!schedulerStatus || Date.now() - schedulerStatus.checkedAt > 30_000) {
    schedulerStatus = {
      checkedAt: Date.now(),
      status: manageExternalSchedule({ action: 'status', confirm: false }).catch(() => ({
        supported: process.platform === 'darwin',
        installed: false,
        diagnostic: 'Could not inspect the local activity scheduler.',
      })),
    }
  }
  return { status: schedulerStatus.status }
}

/** Destinations, accounts, jobs and schedules for the publishing views. */
export async function publishingCatalog(scope: PublishingScope<RequestFor<'catalog'>>) {
  const { request, project, projects, currentProjectId, all, projectId } = scope
  const everyProject = all && !projectId
  const scopes = everyProject ? projects : [project]
  // App settings list every personal account; a project lists what it may use.
  const accountList = scopes.flatMap(
    (item) =>
      publishingAccounts({ project: item }).list({ anyPersonal: everyProject }).accounts,
  )
  const usable = new Set(accountList.map((account) => account.id))
  // A project with a portfolio of its own is not offered the global one.
  const hasPortfolio = accountList.some(
    (account) => account.destination === PORTFOLIO_DESTINATION && account.connected,
  )
  // Global accounts this project does not use yet, to choose from: social
  // accounts it never selected, and the global portfolio once it unlinked it.
  const selectableAccounts = everyProject
    ? []
    : publishingAccounts({ project })
        .list({ anyPersonal: true })
        .accounts.filter(
          (account) =>
            !account.projectId &&
            account.connected &&
            !usable.has(account.id) &&
            (account.destination !== PORTFOLIO_DESTINATION || !hasPortfolio),
        )
  return {
    projects: projects.map((item) => ({ projectId: item.projectId, name: item.name })),
    currentProjectId,
    destinations: [...defaultPublishingRegistry.values()].map((adapter) => ({
      id: adapter.id,
      label: adapter.label,
      api: Boolean(adapter.publish),
      capabilities: adapter.capabilities,
      manualUrl: adapter.manualUrl,
      oauth: Boolean(adapter.oauth),
      options: adapter.options,
      accountTarget: adapter.accountTarget,
      accountTargetScope: adapter.accountTargetScope ?? 'project',
    })),
    accounts: [...new Map(accountList.map((account) => [account.id, account])).values()],
    selectableAccounts,
    scheduler: await publishingSchedulerStatus().status,
    preferences: readPublishingPreferences(publishingPreferencesRoot()).preferences,
    // Portfolio publishes run through the post's agent, not the queue.
    portfolioSchedules: (
      await readPortfolioSchedule({ repositoryRoot: project.repositoryRoot }).catch(
        () => ({ items: [] }),
      )
    ).items.filter((item) => !request.contentId || item.contentId === request.contentId),
    jobs: scopes.flatMap(
      (item) =>
        publishingQueue({ project: item, adapters: defaultPublishingRegistry }).list({
          contentId: request.contentId,
        }).jobs,
    ),
  }
}

/** Cancels a scheduled portfolio publish, or describes the confirmation. */
export async function cancelPortfolioRequest(
  scope: PublishingScope<RequestFor<'cancel-portfolio'>>,
) {
  const { request, project } = scope
  const props = { describe: scope.describe }
  const { items } = await readPortfolioSchedule({
    repositoryRoot: project.repositoryRoot,
  })
  const item = items.find(
    (entry) => entry.id === request.id && entry.status === 'scheduled',
  )
  if (!item) contentError({ message: 'That portfolio publish is no longer scheduled.' })
  if (props.describe) {
    const { entry } = await loadContent({ project, id: item.contentId }).catch(() => ({
      entry: undefined,
    }))
    return {
      confirmation: {
        title: 'Cancel the scheduled portfolio publish?',
        detail: [
          entry?.metadata.title ?? item.contentId,
          new Intl.DateTimeFormat(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: item.timeZone,
          }).format(new Date(item.scheduledAt)),
        ].join('\n'),
      },
    }
  }
  const result = await cancelPortfolioPublish({
    repositoryRoot: project.repositoryRoot,
    id: item.id,
  })
  await syncEditorialStatus({ project, contentId: item.contentId }).catch(() => undefined)
  return result
}
