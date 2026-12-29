import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import {
  publishingPlanSchema,
  type PublicationSelection,
  type PublishingPlan,
} from '../../../../../schemas/publishing.schema'
import { loadContent } from '../../content/contentIndex/contentIndex'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import type { PublishingAdapter } from '../publishingAdapters/publishingAdapters'
import { publishingAccounts } from '../publishingAccounts/publishingAccounts'
import { PORTFOLIO_DESTINATION } from '../portfolioSite/portfolioSite'
import {
  readPortfolioSchedule,
  schedulePortfolioPublishes,
} from '../portfolioSchedule/portfolioSchedule'
import {
  isDestinationPublished,
  readPostSchedules,
  removeScheduledSends,
} from '../postSchedule/postSchedule'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { publishingPreview } from '../publishingPreview/publishingPreview'
import type { publishingQueue } from '../publishingQueue/publishingQueue'
import { runPublishingWorker } from '../runPublishingWorker/runPublishingWorker'

type Preview = Awaited<ReturnType<typeof publishingPreview>>['preview']
type Approved = { selection: PublicationSelection; fingerprint?: string }

/**
 * Sends in the posts' committed schedules that this Mac has already handed to
 * its publishing queue or its portfolio schedule (and not cancelled).
 */
async function queuedHere(props: { project: ActivityProject }) {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const jobs = database
    .prepare(`
    SELECT content_id, destination, due_at FROM publishing_jobs
    WHERE project_id = ? AND checkout = ? AND status != 'cancelled'
  `)
    .all(props.project.projectId, props.project.repositoryRoot) as {
    content_id: string
    destination: string
    due_at: number
  }[]
  const { items } = await readPortfolioSchedule({
    repositoryRoot: props.project.repositoryRoot,
  }).catch(() => ({ items: [] }))
  const keys = new Set([
    ...jobs.map((job) => [job.content_id, job.destination, job.due_at].join('\n')),
    ...items
      .filter((item) => item.status !== 'cancelled')
      .map((item) =>
        [
          item.contentId,
          item.destination ?? PORTFOLIO_DESTINATION,
          Date.parse(item.scheduledAt),
        ].join('\n'),
      ),
  ])
  return (send: { contentId: string; destination: string; scheduledAt: string }) =>
    keys.has([send.contentId, send.destination, Date.parse(send.scheduledAt)].join('\n'))
}

/**
 * The plan: sends planned in the posts' front matter `schedule` that this Mac
 * has not scheduled yet. Sends already queued here stay in the posts (other
 * Macs show them as scheduled) until their publication is recorded.
 */
export async function readPublishingPlan(props: { project: ActivityProject }): Promise<{
  plan: PublishingPlan
  problem?: string
}> {
  const { sends } = await readPostSchedules(props)
  const queued = await queuedHere(props)
  const items = sends
    .filter((send) => !queued(send))
    .slice(0, 64)
    .map((send) => ({
      contentId: send.contentId,
      destination: send.destination,
      ...(send.account ? { account: send.account } : {}),
      scheduledAt: send.scheduledAt,
      ...(send.timeZone ? { timeZone: send.timeZone } : {}),
      ...(send.media ? { media: send.media } : {}),
    }))
  const parsed = publishingPlanSchema.safeParse({ schemaVersion: 1, items })
  if (parsed.success) return { plan: parsed.data }
  return {
    plan: { schemaVersion: 1, items: [] },
    problem:
      'A post schedule is invalid. ' +
      parsed.error.issues
        .map((issue) => issue.path.join('.') + ' ' + issue.message)
        .join(' '),
  }
}

/** Discards the planned sends this Mac has not scheduled, removing them from their posts. */
export async function discardPublishingPlan(props: { project: ActivityProject }) {
  const { plan } = await readPublishingPlan(props)
  const byPost = new Map<string, { destination: string; scheduledAt: string }[]>()
  for (const item of plan.items)
    byPost.set(item.contentId, [...(byPost.get(item.contentId) ?? []), item])
  for (const [contentId, sends] of byPost)
    await removeScheduledSends({ project: props.project, contentId, sends })
  return { discarded: true }
}

/**
 * Prepares every preview before anything is queued, so one stale or invalid
 * preview stops the whole request instead of leaving it half sent.
 */
export async function prepareApprovedPreviews(props: {
  project: ActivityProject
  selections: Approved[]
  adapterFor: (id: string) => PublishingAdapter
  label: (props: { adapter: PublishingAdapter; preview: Preview }) => string
}) {
  const prepared: { adapter: PublishingAdapter; preview: Preview }[] = []
  for (const item of props.selections) {
    const adapter = props.adapterFor(item.selection.destination)
    const { preview } = await publishingPreview({
      project: props.project,
      selection: item.selection,
      adapter,
    })
    prepared.push({ adapter, preview })
  }
  const problems = prepared.flatMap((item, index) => {
    const label = props.label(item)
    if (!item.preview.payload.accountId || !item.adapter.publish)
      return [label + ': choose a connected account.']
    if (item.preview.errors.length) return [label + ': ' + item.preview.errors.join(' ')]
    if (item.preview.fingerprint !== props.selections[index]!.fingerprint)
      return [label + ': the approved preview changed. Prepare fresh previews.']
    return []
  })
  if (problems.length) contentError({ message: problems.join(' ') })
  return { prepared }
}

/** One line of the confirmation: when, where, which account and which post. */
type Send = {
  scheduledAt: string
  timeZone?: string
  destination: string
  account: string
  title: string
  contentId: string
}

/**
 * Portfolio and computer-use (browser) sends are checked here instead of by an
 * API preview: the post must exist, the account must still be connected, and
 * the scheduled time ahead.
 */
async function prepareAgentSends(props: {
  project: ActivityProject
  selections: Approved[]
  accounts: ReturnType<ReturnType<typeof publishingAccounts>['list']>['accounts']
}) {
  const sends: Send[] = []
  const problems: string[] = []
  for (const { selection } of props.selections) {
    const entry = await loadContent({ project: props.project, id: selection.contentId })
      .then((result) => result.entry)
      .catch(() => undefined)
    const title = entry?.metadata.title ?? selection.contentId
    const isPortfolio = selection.destination === PORTFOLIO_DESTINATION
    const account = props.accounts.find(
      (item) =>
        item.id === selection.accountId &&
        item.connected &&
        item.destination === selection.destination &&
        (isPortfolio || item.mode === 'browser'),
    )
    const label = isPortfolio
      ? 'Portfolio'
      : selection.destination === 'x'
        ? 'Twitter (X)'
        : selection.destination
    if (!entry) problems.push(title + ' on ' + label + ': the post no longer exists.')
    else if (!account)
      problems.push(
        title +
          ' on ' +
          label +
          (isPortfolio
            ? ': link the portfolio website first.'
            : ': connect the account first.'),
      )
    else if (Date.parse(selection.scheduledAt!) <= Date.now())
      problems.push(title + ' on ' + label + ': choose a time that has not passed.')
    else if (
      isDestinationPublished({
        publications: entry.metadata.publications,
        destination: selection.destination,
        accountId: selection.accountId,
      })
    )
      problems.push(title + ' on ' + label + ': already published to this destination.')
    else
      sends.push({
        scheduledAt: new Date(selection.scheduledAt!).toISOString(),
        timeZone: selection.timeZone,
        destination: label,
        account: account.displayName,
        title,
        contentId: selection.contentId,
      })
  }
  return { sends, problems }
}

/** Schedules several posts after one confirmation that lists every send. */
export async function authorizePublishingBatch(props: {
  project: ActivityProject
  projectName: string
  selections: Approved[]
  adapterFor: (id: string) => PublishingAdapter
  queue: ReturnType<typeof publishingQueue>
  describe?: boolean
}) {
  const accounts = publishingAccounts({ project: props.project }).list().accounts
  const isAgentSend = (item: Approved) => {
    if (item.selection.destination === PORTFOLIO_DESTINATION) return true
    const account = accounts.find(
      (entry) => entry.id === item.selection.accountId && entry.connected,
    )
    return account?.mode === 'browser'
  }
  const agentSelections = props.selections.filter(isAgentSend)
  const apiSelections = props.selections.filter((item) => !isAgentSend(item))
  const agent = await prepareAgentSends({
    project: props.project,
    selections: agentSelections,
    accounts,
  })
  if (agent.problems.length) contentError({ message: agent.problems.join(' ') })
  const { prepared } = await prepareApprovedPreviews({
    project: props.project,
    selections: apiSelections,
    adapterFor: props.adapterFor,
    label: ({ adapter, preview }) => `${preview.payload.title} on ${adapter.label}`,
  })
  if (props.describe) {
    const sends: Send[] = [
      ...prepared.map((item) => ({
        scheduledAt: item.preview.payload.scheduledAt!,
        timeZone: item.preview.payload.timeZone,
        destination: item.adapter.label,
        account: item.preview.account?.displayName ?? 'Unknown account',
        title: item.preview.payload.title,
        contentId: item.preview.payload.contentId,
      })),
      ...agent.sends,
    ].sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
    const posts = new Set(sends.map((send) => send.contentId)).size
    return {
      confirmation: {
        title:
          `Schedule ${posts} ${posts === 1 ? 'post' : 'posts'}` +
          (sends.length === posts ? '?' : ` as ${sends.length} publications?`),
        detail: [
          'Project ' + props.projectName,
          '',
          ...sends.map((send) =>
            [
              '• ' +
                new Intl.DateTimeFormat(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: send.timeZone,
                }).format(new Date(send.scheduledAt)),
              send.destination,
              send.account,
              send.title,
            ].join(' · '),
          ),
          ...(agent.sends.length
            ? [
                '',
                agentSelections.every(
                  (item) => item.selection.destination === PORTFOLIO_DESTINATION,
                )
                  ? 'At each portfolio time, the post’s Content Agent writes it into the website repository and pushes it.'
                  : 'At each scheduled time, the post’s Content Agent writes it to the portfolio repository or publishes it using computer use.',
              ]
            : []),
        ].join('\n'),
      },
    }
  }
  const results = prepared.map((item) => props.queue.submit({ preview: item.preview }))
  const { scheduled } = await schedulePortfolioPublishes({
    repositoryRoot: props.project.repositoryRoot,
    items: agentSelections.map(({ selection }) => ({
      contentId: selection.contentId,
      destination: selection.destination,
      accountId: selection.accountId!,
      scheduledAt: selection.scheduledAt!,
      timeZone: selection.timeZone,
    })),
  })
  if (results.length)
    void runPublishingWorker({ project: props.project }).catch(() => undefined)
  return { queued: results.length + scheduled.length, results, portfolio: scheduled }
}
