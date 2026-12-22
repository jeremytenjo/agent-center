import { relative, isAbsolute } from 'node:path'

import {
  peekPortfolioSchedules,
  peekPublishingSchedule,
  type PublishingCheckoutSchedule,
} from '../../../src/modules/content/core'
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
 * jobs, and portfolio publishes that start the post's Content Agent.
 */
export function publishingSource(props: {
  projects: () => { path: string; available: boolean }[]
  peek?: (props: { now: Date }) => { checkouts: PublishingCheckoutSchedule[] }
  peekPortfolio?: typeof peekPortfolioSchedules
}): ScheduleSource {
  const peek = props.peek ?? peekPublishingSchedule
  const peekPortfolio = props.peekPortfolio ?? peekPortfolioSchedules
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
      const next = scheduled
        .flatMap((item) => (item.nextAt ? [item.nextAt] : []))
        .sort((left, right) => Date.parse(left) - Date.parse(right))[0]
      return {
        due: [
          ...new Set(scheduled.filter((item) => item.due).map((item) => item.directory)),
        ],
        active: scheduled.length > 0,
        ...(next ? { next: { at: next, label: 'Scheduled post' } } : {}),
      }
    },
    async fire({ directory, server, fetch }) {
      await postScheduledRuns({
        fetch,
        server,
        path: '/api/content/publishing/scheduled-runs',
        directory,
      })
    },
  }
}
