import { relative, isAbsolute } from 'node:path'

import { peekPortfolioSchedules } from '../../../src/modules/content/core/publishing/portfolioSchedule/portfolioSchedule'
import { peekPublishingPlans } from '../../../src/modules/content/core/publishing/autoSchedulePlan/autoSchedulePlan'
import {
  peekPublishingSchedule,
  type PublishingCheckoutSchedule,
} from '../../../src/modules/content/core/publishing/peekPublishingSchedule/peekPublishingSchedule'
import { readPublishingPreferences } from '../../../src/modules/content/core/publishing/publishingPreferences/publishingPreferences'
import { postScheduledRuns, type ScheduleSource } from '../scheduler'

const inside = (props: { directory: string; root: string }): boolean => {
  const path = relative(props.root, props.directory)
  return path === '' || (!path.startsWith('..') && !isAbsolute(path))
}

/**
 * The registered project whose server publishes for a checkout: the project at
 * the repository root, or else the first one inside it.
 */
export function projectForCheckout(props: {
  checkout: string
  projects: { path: string; available: boolean }[]
}): { directory?: string } {
  const available = props.projects.filter((project) => project.available)
  const exact = available.find((project) => project.path === props.checkout)
  const nested = available.find((project) =>
    inside({ directory: project.path, root: props.checkout }),
  )
  const directory = (exact ?? nested)?.path
  return directory ? { directory } : {}
}

/**
 * Scheduled Content Studio posts in every registered project: publishing queue
 * jobs, portfolio publishes that start the post's Content Agent, and agent
 * publishing plans to schedule while automatic scheduling is on. A plan is
 * handed to its project once per change, so sends it could not schedule are
 * not retried until the plan changes again.
 */
export function publishingSource(props: {
  projects: () => { path: string; available: boolean }[]
  /** The global settings root that holds the publishing preferences. */
  globalRoot?: () => string
  peek?: (props: { now: Date }) => { checkouts: PublishingCheckoutSchedule[] }
  peekPortfolio?: typeof peekPortfolioSchedules
  peekPlans?: typeof peekPublishingPlans
  autoSchedule?: () => boolean
}): ScheduleSource {
  const peek = props.peek ?? peekPublishingSchedule
  const peekPortfolio = props.peekPortfolio ?? peekPortfolioSchedules
  const peekPlans = props.peekPlans ?? peekPublishingPlans
  const autoSchedule =
    props.autoSchedule ??
    (() =>
      readPublishingPreferences({ root: props.globalRoot?.() ?? null }).preferences
        .autoSchedulePlans)
  /** The plan version last handed to each project, by directory. */
  const handled = new Map<string, number>()
  /** Plans changed since they were last handed over, by directory. */
  let changedPlans = new Map<string, number>()
  return {
    id: 'publishing',
    async peek({ now }) {
      const projects = props.projects()
      const checkouts = peek({ now }).checkouts.flatMap((item) => {
        const { directory } = projectForCheckout({ checkout: item.checkout, projects })
        return directory ? [{ ...item, directory }] : []
      })
      const portfolio = (
        await peekPortfolio({
          directories: projects.filter((item) => item.available).map((item) => item.path),
          now,
        })
      ).projects
      const scheduled = [...checkouts, ...portfolio]
      changedPlans = new Map(
        autoSchedule()
          ? peekPlans({
              directories: projects
                .filter((item) => item.available)
                .map((item) => item.path),
            })
              .plans.filter((plan) => handled.get(plan.directory) !== plan.modifiedAt)
              .map((plan) => [plan.directory, plan.modifiedAt])
          : [],
      )
      const next = scheduled
        .flatMap((item) => (item.nextAt ? [item.nextAt] : []))
        .sort((left, right) => Date.parse(left) - Date.parse(right))[0]
      return {
        due: [
          ...new Set([
            ...changedPlans.keys(),
            ...scheduled.filter((item) => item.due).map((item) => item.directory),
          ]),
        ],
        active: scheduled.length > 0 || changedPlans.size > 0,
        ...(next ? { next: { at: next, label: 'Scheduled post' } } : {}),
      }
    },
    async fire({ directory, server, fetch }) {
      const plan = changedPlans.get(directory)
      if (plan !== undefined) {
        // Handed over even if it fails, so a broken plan is not retried every tick.
        handled.set(directory, plan)
        changedPlans.delete(directory)
        await postScheduledRuns({
          fetch,
          server,
          path: '/api/content/publishing/scheduled-plan',
          directory,
        })
      }
      await postScheduledRuns({
        fetch,
        server,
        path: '/api/content/publishing/scheduled-runs',
        directory,
      })
    },
  }
}
