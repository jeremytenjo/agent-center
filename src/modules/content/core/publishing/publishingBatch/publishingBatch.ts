import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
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
import { schedulePortfolioPublishes } from '../portfolioSchedule/portfolioSchedule'
import { publishingPreview } from '../publishingPreview/publishingPreview'
import type { publishingQueue } from '../publishingQueue/publishingQueue'
import { runPublishingWorker } from '../runPublishingWorker/runPublishingWorker'

type Preview = Awaited<ReturnType<typeof publishingPreview>>['preview']
type Approved = { selection: PublicationSelection; fingerprint?: string }

/** Where an agent proposes a schedule: local state, never committed. */
export const publishingPlanPath = (props: { project: ActivityProject }) =>
  join(props.project.repositoryRoot, '.agent-center', 'publishing-plan.json')

/** The proposed schedule, or why it cannot be read. A missing file is an empty plan. */
export async function readPublishingPlan(props: { project: ActivityProject }): Promise<{
  plan: PublishingPlan
  problem?: string
}> {
  const empty: PublishingPlan = { schemaVersion: 1, items: [] }
  const text = await readFile(publishingPlanPath(props), 'utf8').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined
      throw error
    },
  )
  if (text === undefined) return { plan: empty }
  try {
    const parsed = publishingPlanSchema.safeParse(JSON.parse(text))
    if (parsed.success) return { plan: parsed.data }
    return {
      plan: empty,
      problem:
        'The publishing plan is invalid. ' +
        parsed.error.issues
          .map((issue) => issue.path.join('.') + ' ' + issue.message)
          .join(' '),
    }
  } catch {
    return { plan: empty, problem: 'The publishing plan is not valid JSON.' }
  }
}

export async function discardPublishingPlan(props: { project: ActivityProject }) {
  await rm(publishingPlanPath(props), { force: true })
  return { discarded: true }
}

/** Drops the planned sends a batch just scheduled, keeping the rest of the plan. */
async function removeScheduledFromPlan(props: {
  project: ActivityProject
  scheduled: PublicationSelection[]
}) {
  const { plan, problem } = await readPublishingPlan(props)
  if (problem || !plan.items.length) return
  const done = new Set(
    props.scheduled.map(
      (selection) => selection.contentId + '\n' + selection.destination,
    ),
  )
  const items = plan.items.filter(
    (item) => !done.has(item.contentId + '\n' + item.destination),
  )
  if (items.length === plan.items.length) return
  if (!items.length) return void (await discardPublishingPlan(props))
  const file = publishingPlanPath(props)
  await mkdir(join(props.project.repositoryRoot, '.agent-center'), { recursive: true })
  const temporary = file + '.' + process.pid + '.tmp'
  await writeFile(temporary, JSON.stringify({ ...plan, items }, null, 2) + '\n')
  await rename(temporary, file)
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
 * Portfolio sends are checked here instead of by a preview: the post must
 * exist, the linked portfolio must still be connected, and the time ahead.
 */
async function preparePortfolioSends(props: {
  project: ActivityProject
  selections: Approved[]
}) {
  const accounts = publishingAccounts({ project: props.project }).list().accounts
  const sends: Send[] = []
  const problems: string[] = []
  for (const { selection } of props.selections) {
    const entry = await loadContent({ project: props.project, id: selection.contentId })
      .then((result) => result.entry)
      .catch(() => undefined)
    const title = entry?.metadata.title ?? selection.contentId
    const account = accounts.find(
      (item) =>
        item.id === selection.accountId &&
        item.connected &&
        item.destination === PORTFOLIO_DESTINATION,
    )
    if (!entry) problems.push(title + ' on Portfolio: the post no longer exists.')
    else if (!account)
      problems.push(title + ' on Portfolio: link the portfolio website first.')
    else if (Date.parse(selection.scheduledAt!) <= Date.now())
      problems.push(title + ' on Portfolio: choose a time that has not passed.')
    else
      sends.push({
        scheduledAt: new Date(selection.scheduledAt!).toISOString(),
        timeZone: selection.timeZone,
        destination: 'Portfolio',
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
  const isPortfolio = (item: Approved) =>
    item.selection.destination === PORTFOLIO_DESTINATION
  const portfolio = await preparePortfolioSends({
    project: props.project,
    selections: props.selections.filter(isPortfolio),
  })
  if (portfolio.problems.length) contentError({ message: portfolio.problems.join(' ') })
  const { prepared } = await prepareApprovedPreviews({
    project: props.project,
    selections: props.selections.filter((item) => !isPortfolio(item)),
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
      ...portfolio.sends,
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
          ...(portfolio.sends.length
            ? [
                '',
                'At each portfolio time, the post’s Content Agent writes it into the website repository and pushes it.',
              ]
            : []),
        ].join('\n'),
      },
    }
  }
  const results = prepared.map((item) => props.queue.submit({ preview: item.preview }))
  const { scheduled } = await schedulePortfolioPublishes({
    repositoryRoot: props.project.repositoryRoot,
    items: props.selections.filter(isPortfolio).map(({ selection }) => ({
      contentId: selection.contentId,
      accountId: selection.accountId!,
      scheduledAt: selection.scheduledAt!,
      timeZone: selection.timeZone,
    })),
  })
  await removeScheduledFromPlan({
    project: props.project,
    scheduled: props.selections.map((item) => item.selection),
  }).catch(() => undefined)
  if (results.length)
    void runPublishingWorker({ project: props.project }).catch(() => undefined)
  return { queued: results.length + scheduled.length, results, portfolio: scheduled }
}
